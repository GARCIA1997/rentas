import { addDays } from '../utils/mexicoDate.js';

// Construye cada mensaje como un registro para la cola: texto, referencia y clave de
// idempotencia. Funciones puras: no tocan la base ni saben cómo se envía.

const OPT_OUT = 'Responde BAJA si no quieres recibir avisos por aquí.';

const formatMoney = (amount) =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(Number(amount));

export const formatDay = (date) =>
  new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(date));

const dayKey = (date) => new Date(date).toISOString().slice(0, 10);

const greeting = (tenant) => `Hola ${tenant.fullName.trim().split(/\s+/)[0]}`;

const conceptOf = (payment) =>
  payment.lateFeeForId ? 'tu recargo por mora' : ({ RENT: 'tu pago de renta', DEPOSIT: 'tu depósito en garantía' })[payment.paymentType] ?? 'tu cargo extra';

const balanceOf = (payment) => Number(payment.amountDue) - Number(payment.amountPaid);

const reminder = (kind, payment, sentence) => ({
  kind,
  tenantId: payment.tenantId,
  referenceId: payment.id,
  // La fecha va en la clave: si el admin mueve el vencimiento, el aviso nuevo sí sale.
  dedupeKey: `${kind}:${payment.id}:${dayKey(payment.dueDate)}`,
  body: `${greeting(payment.tenant)}, ${sentence}\n\n${OPT_OUT}`,
});

export const upcomingPaymentMessage = (payment) =>
  reminder(
    'PAYMENT_UPCOMING',
    payment,
    `te recordamos que ${conceptOf(payment)} de ${payment.property.name} por ${formatMoney(balanceOf(payment))} vence el ${formatDay(payment.dueDate)}.`
  );

export const overduePaymentMessage = (payment) =>
  reminder(
    'PAYMENT_OVERDUE',
    payment,
    `${conceptOf(payment)} de ${payment.property.name} venció el ${formatDay(payment.dueDate)} y tiene un saldo pendiente de ${formatMoney(balanceOf(payment))}. Si ya pagaste, avísanos para registrarlo.`
  );

export const receiptMessage = (payment) => ({
  kind: 'PAYMENT_RECEIPT',
  tenantId: payment.tenantId,
  referenceId: payment.id,
  hasDocument: true,
  // El abono que liquidó va en la clave: un pago revertido y vuelto a registrar, aunque sea
  // con la misma fecha, merece su recibo nuevo.
  dedupeKey: `PAYMENT_RECEIPT:${payment.id}:${payment.transactions.at(-1).id}`,
  body: `${greeting(payment.tenant)}, recibimos ${conceptOf(payment)} de ${payment.property.name} por ${formatMoney(payment.amountPaid)}. Te compartimos tu recibo. ¡Gracias!\n\n${OPT_OUT}`,
});

export const contractSignedMessage = (contract) => ({
  kind: 'CONTRACT_SIGNED',
  tenantId: contract.tenantId,
  referenceId: contract.id,
  // Sin representante el PDF saldría con el arrendador "No asignado".
  hasDocument: Boolean(contract.representativeId),
  dedupeKey: `CONTRACT_SIGNED:${contract.id}`,
  body: `${greeting(contract.tenant)}, tu contrato de ${contract.property.name} quedó activo a partir del ${formatDay(contract.startDate)}, con una renta mensual de ${formatMoney(contract.monthlyRent)}.${contract.representativeId ? ' Te compartimos una copia.' : ''}\n\n${OPT_OUT}`,
});

// Uno con renovación automática no termina: se prorroga salvo que alguien avise.
const contractTermNotice = ({ autoRenewal, endDate, property }) =>
  autoRenewal
    ? `el plazo de tu contrato de ${property.name} termina el ${formatDay(endDate)} y se renueva automáticamente. Si no quieres continuar, avísanos con tiempo.`
    : `tu contrato de ${property.name} termina el ${formatDay(endDate)}. Si quieres renovarlo, avísanos con tiempo.`;

export const contractExpiringMessage = (contract, noticeDays) => ({
  kind: 'CONTRACT_EXPIRING',
  tenantId: contract.tenantId,
  referenceId: contract.id,
  dedupeKey: `CONTRACT_EXPIRING:${contract.id}:${noticeDays}`,
  body: `${greeting(contract.tenant)}, ${contractTermNotice(contract)}\n\n${OPT_OUT}`,
});

export const reportUpdateMessage = ({ tenantId, tenant, reportId, eventId, text }) => ({
  kind: 'REPORT_UPDATE',
  tenantId,
  referenceId: reportId,
  dedupeKey: `REPORT_UPDATE:${eventId}`,
  body: `${greeting(tenant)}, ${text}\n\n${OPT_OUT}`,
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
