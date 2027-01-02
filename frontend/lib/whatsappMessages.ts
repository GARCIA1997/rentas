import type { RentPayment } from './api';
import { formatMoney } from './formatMoney.ts';

// Lo que el administrador manda a mano por WhatsApp. Mismo formato que los avisos automáticos de
// backend/src/whatsapp/messages.js: se cambian juntos.

type MessagePayment = Pick<
  RentPayment,
  'amountDue' | 'amountPaid' | 'dueDate' | 'paymentType' | 'lateFeeForId' | 'settlementId' | 'status' | 'tenant' | 'property'
>;

const format = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', ...options }).format(new Date(date));

const conceptOf = ({ paymentType, lateFeeForId, settlementId, dueDate }: MessagePayment) => {
  if (lateFeeForId) return 'Recargo por mora';
  if (paymentType === 'DEPOSIT') return 'Depósito en garantía';
  if (paymentType === 'EXTRA') return settlementId ? 'Cargo al terminar el contrato' : 'Cargo extra';
  return `Renta de ${format(dueDate, { month: 'long', year: 'numeric' })}`;
};

const greeting = ({ tenant }: MessagePayment) => `Hola ${tenant?.fullName.trim().split(/\s+/)[0] ?? ''}`.trim();

const balanceOf = ({ amountDue, amountPaid }: MessagePayment) => Number(amountDue) - Number(amountPaid || 0);

const compose = (payment: MessagePayment, legalUrl: string, intro: string, lines: string[], closing?: string) =>
  [
    `${greeting(payment)}, ${intro}`,
    [`*${conceptOf(payment)}*`, `Propiedad: ${payment.property?.name ?? '—'}`, ...lines].join('\n'),
    closing,
    `Reglas, privacidad y términos: ${legalUrl}`,
  ]
    .filter(Boolean)
    .join('\n\n');

export const reminderText = (payment: MessagePayment, { daysLeft, legalUrl }: { daysLeft: number; legalUrl: string }) => {
  const isOverdue = daysLeft < 0;
  const isToday = daysLeft === 0;
  const day = format(payment.dueDate, { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');
  const partial =
    Number(payment.amountPaid) > 0
      ? [`Importe: ${formatMoney(payment.amountDue)}`, `Abonado: ${formatMoney(payment.amountPaid)}`]
      : [];
  return compose(
    payment,
    legalUrl,
    isOverdue ? 'tienes un pago vencido.' : isToday ? 'hoy es la fecha límite de tu pago.' : 'te recordamos tu próximo pago.',
    [`${isOverdue ? 'Venció' : 'Fecha límite'}: ${isToday ? 'hoy, ' : ''}${day}`, ...partial, `*Por pagar: ${formatMoney(balanceOf(payment))}*`],
    `Si ya pagaste, avísanos para registrarlo.${isOverdue ? ' Si necesitas más tiempo, escríbenos.' : ''}`
  );
};

export const receiptText = (payment: MessagePayment, legalUrl: string) => {
  const balance = balanceOf(payment);
  return compose(payment, legalUrl, 'recibimos tu pago. ¡Gracias! Te compartimos tu recibo.', [
    `*Pagado: ${formatMoney(payment.amountPaid)}*`,
    ...(balance > 0 ? [`Saldo pendiente: ${formatMoney(balance)}`] : []),
  ]);
};
