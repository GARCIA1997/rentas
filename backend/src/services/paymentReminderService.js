import { prisma } from '../db/prisma.js';
import { notifyUsers } from './notificationService.js';
import { formatMoney } from '../utils/formatMoney.js';
import { mexicoToday } from '../utils/mexicoDate.js';
import { paymentConcept } from '../utils/paymentConcept.js';
import { noticeStage, payableNow } from '../utils/paymentNotice.js';
import { balanceOf, formatWeekday } from '../whatsapp/messages.js';

// Cada pago recibe como máximo un aviso por etapa; la marca evita repetirlo en cada corrida.
const STAGES = {
  upcoming: { sentAt: 'upcomingReminderSentAt', when: (date) => `vence el ${formatWeekday(date)}` },
  due: { sentAt: 'dueReminderSentAt', when: () => 'vence hoy' },
  overdue: { sentAt: 'overdueReminderSentAt', when: (date) => `venció el ${formatWeekday(date)}` },
};

// Recordatorios de pago en la app y por push, una vez al día (ver scheduler.js). Sin enlace legal:
// en el teléfono el texto se corta y al tocarlo se abre la app, que ya lo tiene.
export const sendPaymentReminders = async (now = new Date()) => {
  const today = mexicoToday(now);
  const payments = await prisma.rentPayment.findMany({
    where: { ...payableNow(today), tenant: { userId: { not: null } } },
    include: { tenant: { select: { userId: true } }, property: { select: { name: true } } },
  });

  const sent = { upcoming: 0, due: 0, overdue: 0 };
  for (const payment of payments) {
    const stage = noticeStage(payment, today);
    const { sentAt, when } = STAGES[stage];
    if (payment[sentAt]) continue;
    await notifyUsers(
      [payment.tenant.userId],
      'PAYMENT_REMINDER',
      `${payment.property.name}. Por pagar: ${formatMoney(balanceOf(payment))}.`,
      '/dashboard',
      `${paymentConcept(payment)}: ${when(payment.dueDate)}`
    );
    await prisma.rentPayment.update({ where: { id: payment.id }, data: { [sentAt]: now } });
    sent[stage] += 1;
  }
  return sent;
};
