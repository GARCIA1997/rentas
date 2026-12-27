import { legalUrl } from '../db/legalPages.js';
import { formatMoney } from '../utils/formatMoney.js';
import { addDays } from '../utils/mexicoDate.js';
import { paymentConcept } from '../utils/paymentConcept.js';

// Construye cada mensaje como un registro para la cola: texto, referencia y clave de
// idempotencia. Funciones puras: no tocan la base ni saben cómo se envía.
//
// frontend/lib/whatsappMessages.ts escribe el recordatorio y el recibo que se mandan a mano, con
// este mismo formato: se cambian juntos.

const dayFormat = (options) => {
  const format = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long', timeZone: 'UTC', ...options });
  return (date) => format.format(new Date(date));
};

export const formatDay = dayFormat({ year: 'numeric' });

// "martes 5 de enero": para una fecha cercana el día de la semana orienta más que el año.
export const formatWeekday = (date) => dayFormat({ weekday: 'long' })(date).replace(',', '');

const dayKey = (date) => new Date(date).toISOString().slice(0, 10);

const greeting = (tenant) => `Hola ${tenant.fullName.trim().split(/\s+/)[0]}`;

export const balanceOf = (payment) => Number(payment.amountDue) - Number(payment.amountPaid);

/** Une los párrafos y agrega el pie de todo aviso. Los vacíos se omiten. */
const compose = (...paragraphs) =>
  [...paragraphs, `Reglas, privacidad y términos: ${legalUrl()}\nResponde BAJA si no quieres recibir avisos por aquí.`]
    .filter(Boolean)
    .join('\n\n');

const details = (title, lines) => [`*${title}*`, ...lines.filter(Boolean)].join('\n');

const reminder = (kind, payment, { intro, dueLabel, closing }) => ({
  kind,
  tenantId: payment.tenantId,
  referenceId: payment.id,
  // La fecha va en la clave: si el admin mueve el vencimiento, el aviso nuevo sí sale.
  dedupeKey: `${kind}:${payment.id}:${dayKey(payment.dueDate)}`,
  body: compose(
    `${greeting(payment.tenant)}, ${intro}`,
    details(paymentConcept(payment), [
      `Propiedad: ${payment.property.name}`,
      `${dueLabel}: ${formatWeekday(payment.dueDate)}`,
      Number(payment.amountPaid) > 0 &&
        `Importe: ${formatMoney(payment.amountDue)}\nAbonado: ${formatMoney(payment.amountPaid)}`,
      `*Por pagar: ${formatMoney(balanceOf(payment))}*`,
    ]),
    closing
  ),
});

export const upcomingPaymentMessage = (payment) =>
  reminder('PAYMENT_UPCOMING', payment, {
    intro: 'te recordamos tu próximo pago.',
    dueLabel: 'Fecha límite',
    closing: 'Si ya pagaste, avísanos para registrarlo.',
  });

export const overduePaymentMessage = (payment) =>
  reminder('PAYMENT_OVERDUE', payment, {
    intro: 'tienes un pago vencido.',
    dueLabel: 'Venció',
    closing: 'Si ya pagaste, avísanos para registrarlo. Si necesitas más tiempo, escríbenos.',
  });

export const receiptMessage = (payment) => ({
  kind: 'PAYMENT_RECEIPT',
  tenantId: payment.tenantId,
  referenceId: payment.id,
  hasDocument: true,
  // El abono que liquidó va en la clave: un pago revertido y vuelto a registrar, aunque sea
  // con la misma fecha, merece su recibo nuevo.
  dedupeKey: `PAYMENT_RECEIPT:${payment.id}:${payment.transactions.at(-1).id}`,
  body: compose(
    `${greeting(payment.tenant)}, recibimos tu pago. ¡Gracias! Te compartimos tu recibo.`,
    details(paymentConcept(payment), [
      `Propiedad: ${payment.property.name}`,
      `Fecha de pago: ${formatDay(payment.transactions.at(-1).paidAt)}`,
      `*Pagado: ${formatMoney(payment.amountPaid)}*`,
    ])
  ),
});

export const contractSignedMessage = (contract) => ({
  kind: 'CONTRACT_SIGNED',
  tenantId: contract.tenantId,
  referenceId: contract.id,
  // Sin representante el PDF saldría con el arrendador "No asignado".
  hasDocument: Boolean(contract.representativeId),
  dedupeKey: `CONTRACT_SIGNED:${contract.id}`,
  body: compose(
    `${greeting(contract.tenant)}, tu contrato quedó activo.${contract.representativeId ? ' Te compartimos una copia.' : ''}`,
    details(contract.property.name, [
      `Inicia: ${formatDay(contract.startDate)}`,
      `Termina: ${formatDay(contract.endDate)}`,
      `Renta mensual: ${formatMoney(contract.monthlyRent)}`,
      `Día de pago: ${contract.paymentDay} de cada mes`,
    ])
  ),
});

export const contractExpiringMessage = (contract, noticeDays) => ({
  kind: 'CONTRACT_EXPIRING',
  tenantId: contract.tenantId,
  referenceId: contract.id,
  dedupeKey: `CONTRACT_EXPIRING:${contract.id}:${noticeDays}`,
  body: compose(
    `${greeting(contract.tenant)}, se acerca el fin del plazo de tu contrato.`,
    details(contract.property.name, [`Termina: ${formatDay(contract.endDate)}`]),
    // Uno con renovación automática no termina: se prorroga salvo que alguien avise.
    contract.autoRenewal
      ? 'Se renueva automáticamente. Si no quieres continuar, avísanos con tiempo.'
      : 'Si quieres renovarlo, avísanos con tiempo.'
  ),
});

export const reportUpdateMessage = ({ tenantId, tenant, reportId, eventId, text }) => ({
  kind: 'REPORT_UPDATE',
  tenantId,
  referenceId: reportId,
  dedupeKey: `REPORT_UPDATE:${eventId}`,
  body: compose(`${greeting(tenant)}, ${text}`),
});

export const testMessage = (phone, now = new Date()) => ({
  kind: 'TEST',
  phone,
  dedupeKey: `TEST:${now.toISOString()}`,
  body: 'Mensaje de prueba de KsaRed. El envío por WhatsApp funciona.',
});

// Dar de alta un contrato que ya venía corriendo genera pagos viejos; registrarlos es poner
// al día el sistema, no un evento que haya que avisarle al inquilino.
const BACKFILL_GRACE_DAYS = 31;
export const isBackfilled = (businessDate, recordedAt) =>
  new Date(businessDate) < addDays(new Date(recordedAt), -BACKFILL_GRACE_DAYS);
