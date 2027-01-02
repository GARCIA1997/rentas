import { prisma } from '../db/prisma.js';
import { addDays, mexicoToday } from '../utils/mexicoDate.js';
import { notTransferred } from '../services/contractTransferService.js';
import { hasSignedCopy, noticeStage, payableNow } from '../utils/paymentNotice.js';
import { enqueue } from '../whatsapp/outbox.js';
import { contractExpiringMessage, duePaymentMessage, overduePaymentMessage, upcomingPaymentMessage } from '../whatsapp/messages.js';

// De menor a mayor: a cada contrato le toca el aviso más próximo que ya cumple.
const CONTRACT_NOTICE_DAYS = [30, 60];

const reachableTenant = { whatsappOptInAt: { not: null }, phone: { not: null } };

const paymentMessage = { upcoming: upcomingPaymentMessage, due: duePaymentMessage, overdue: overduePaymentMessage };

const paymentMessages = async (today) => {
  const payments = await prisma.rentPayment.findMany({
    where: { ...payableNow(today), tenant: reachableTenant },
    include: { tenant: { select: { fullName: true, userId: true } }, property: { select: { name: true } } },
  });
  return payments.map((payment) => paymentMessage[noticeStage(payment, today)](payment));
};

const contractMessages = async (today) => {
  const contracts = await prisma.contract.findMany({
    where: {
      status: 'ACTIVE',
      endDate: { gte: today, lte: addDays(today, Math.max(...CONTRACT_NOTICE_DAYS)) },
      tenant: reachableTenant,
      renewedContracts: { none: { status: { not: 'CANCELLED' } } },
      ...notTransferred,
      ...hasSignedCopy,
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
