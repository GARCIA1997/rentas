import { prisma } from '../db/prisma.js';
import { sendPushToUsers } from './pushService.js';
import { formatMoney } from '../utils/formatMoney.js';
import { addDays, mexicoToday } from '../utils/mexicoDate.js';
import { paymentConcept } from '../utils/paymentConcept.js';
import { balanceOf, formatWeekday } from '../whatsapp/messages.js';

// Cuántos días antes del vencimiento se manda el aviso de "próximo a vencer".
const UPCOMING_WINDOW_DAYS = 3;

// Sin enlace legal: en el teléfono el texto se corta y al tocarlo se abre la app, que ya lo tiene.
const notify = async (payment, verb) => {
  const { userId } = payment.tenant;
  const title = `${paymentConcept(payment)}: ${verb} el ${formatWeekday(payment.dueDate)}`;
  const body = `${payment.property.name}. Por pagar: ${formatMoney(balanceOf(payment))}.`;
  await prisma.notificationLog.create({
    data: { userId, notificationType: 'PAYMENT_REMINDER', whatsappMessage: `${title}. ${body}` },
  });
  await sendPushToUsers([userId], { title, body, url: '/dashboard' });
};

// Recordatorios de pago vía Web Push + notificación in-app. Se ejecuta una vez al día
// (ver scheduler.js). Cada pago recibe como máximo dos avisos en toda su vida: uno
// cuando falta poco para el vencimiento y otro si llega a vencerse sin pagarse — los
// campos `upcomingReminderSentAt`/`overdueReminderSentAt` en RentPayment son la marca
// de "ya se avisó" que evita reenviarlo en cada corrida.
//
// No se usa el campo `status` para decidir qué está vencido: sólo se recalcula al
// escribir el registro (crear/editar), así que un pago sin tocar puede seguir en
// PENDING mucho después de su fecha límite. Aquí se compara `dueDate` contra la fecha
// de hoy en México: un pago que vence hoy todavía no está vencido.
export const sendPaymentReminders = async () => {
  const now = new Date();
  const today = mexicoToday(now);
  const upcomingLimit = addDays(today, UPCOMING_WINDOW_DAYS + 1);

  const include = { tenant: { select: { userId: true } }, property: { select: { name: true } } };
  const unpaidWithTenant = {
    paidDate: null,
    tenant: { userId: { not: null } },
  };

  const [upcoming, overdue] = await Promise.all([
    prisma.rentPayment.findMany({
      where: {
        ...unpaidWithTenant,
        upcomingReminderSentAt: null,
        dueDate: { gte: today, lt: upcomingLimit },
      },
      include,
    }),
    prisma.rentPayment.findMany({
      where: {
        ...unpaidWithTenant,
        overdueReminderSentAt: null,
        dueDate: { lt: today },
      },
      include,
    }),
  ]);

  for (const payment of upcoming) {
    await notify(payment, 'vence');
    await prisma.rentPayment.update({ where: { id: payment.id }, data: { upcomingReminderSentAt: now } });
  }

  for (const payment of overdue) {
    await notify(payment, 'venció');
    await prisma.rentPayment.update({ where: { id: payment.id }, data: { overdueReminderSentAt: now } });
  }

  return { upcomingSent: upcoming.length, overdueSent: overdue.length };
};
