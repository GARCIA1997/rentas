import { prisma } from '../db/prisma.js';
import { addDays, mexicoToday } from '../utils/mexicoDate.js';
import { notTransferred } from '../services/contractTransferService.js';
import { enqueue } from '../whatsapp/outbox.js';
import { contractExpiringMessage, overduePaymentMessage, upcomingPaymentMessage } from '../whatsapp/messages.js';

const UPCOMING_WINDOW_DAYS = 3;
// Acota el vencido para que activar WhatsApp no cobre de golpe toda la deuda vieja.
const OVERDUE_WINDOW_DAYS = 7;
// De menor a mayor: a cada contrato le toca el aviso más próximo que ya cumple.
const CONTRACT_NOTICE_DAYS = [30, 60];

const reachableTenant = { whatsappOptInAt: { not: null }, phone: { not: null } };

const paymentMessages = async (today) => {
  const payments = await prisma.rentPayment.findMany({
    where: {
      status: { not: 'PAID' },
      dueDate: { gte: addDays(today, -OVERDUE_WINDOW_DAYS), lt: addDays(today, UPCOMING_WINDOW_DAYS + 1) },
      tenant: reachableTenant,
      contract: { status: { in: ['ACTIVE', 'EXPIRED'] } },
    },
    include: { tenant: { select: { fullName: true } }, property: { select: { name: true } } },
  });
  return payments.map((p) => (p.dueDate < today ? overduePaymentMessage(p) : upcomingPaymentMessage(p)));
};

const contractMessages = async (today) => {
  const contracts = await prisma.contract.findMany({
    where: {
      status: 'ACTIVE',
      endDate: { gte: today, lte: addDays(today, Math.max(...CONTRACT_NOTICE_DAYS)) },
      tenant: reachableTenant,
      renewedContracts: { none: { status: { not: 'CANCELLED' } } },
      ...notTransferred,
    },
    include: { tenant: { select: { fullName: true } }, property: { select: { name: true } } },
  });
  return contracts.map((c) =>
    contractExpiringMessage(c, CONTRACT_NOTICE_DAYS.find((days) => c.endDate <= addDays(today, days)))
  );
};

// Corre a diario (ver scheduler.js). No lleva marca de "ya avisado": la clave de
// idempotencia de cada mensaje impide encolarlo dos veces, y si un día no corre, al
// siguiente se pone al corriente. A diferencia del push, no exige cuenta en la app.
export const queueDailyNotices = async (now = new Date()) => {
  const today = mexicoToday(now);
  const [payments, contracts] = await Promise.all([paymentMessages(today), contractMessages(today)]);
  return enqueue([...payments, ...contracts]);
};
