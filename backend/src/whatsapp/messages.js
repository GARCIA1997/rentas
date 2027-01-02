import { appUrl, legalUrl } from '../db/legalPages.js';
import { formatMoney } from '../utils/formatMoney.js';
import { addDays, mexicoToday } from '../utils/mexicoDate.js';
import { paymentConcept, receiptFolio } from '../utils/paymentConcept.js';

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

// Para un instante (no un día de calendario), como el vencimiento de un enlace.
const formatMexicoDay = (moment) => formatDay(mexicoToday(new Date(moment)));

const dayKey = (date) => new Date(date).toISOString().slice(0, 10);

const greeting = (tenant) => `Hola ${tenant.fullName.trim().split(/\s+/)[0]}`;

export const balanceOf = (payment) => Number(payment.amountDue) - Number(payment.amountPaid);

/** Une los párrafos y agrega el pie de todo aviso. Los vacíos se omiten. */
const compose = (...paragraphs) =>
  [...paragraphs, `Reglas, privacidad y términos: ${legalUrl()}\nResponde BAJA si no quieres recibir avisos por aquí.`]
    .filter(Boolean)
    .join('\n\n');

// Quien tiene cuenta puede mandar su comprobante; a los demás no se les ofrece.
const howToReport = (tenant) =>
  tenant.userId ? `Si ya pagaste, envía tu comprobante desde la app:\n${appUrl('/profile')}` : 'Si ya pagaste, avísanos para registrarlo.';

const details = (title, lines) => [`*${title}*`, ...lines.filter(Boolean)].join('\n');

// "Cargo extra" solo no dice qué se cobra.
const extraDetail = ({ paymentType, notes }) => paymentType === 'EXTRA' && notes && `Detalle: ${notes}`;

const reminder = (kind, payment, { intro, due, closing }) => ({
  kind,
  tenantId: payment.tenantId,
  referenceId: payment.id,
  // La fecha va en la clave: si el admin mueve el vencimiento, el aviso nuevo sí sale.
  dedupeKey: `${kind}:${payment.id}:${dayKey(payment.dueDate)}`,
  body: compose(
    `${greeting(payment.tenant)}, ${intro}`,
    details(paymentConcept(payment), [
      extraDetail(payment),
      `Propiedad: ${payment.property.name}`,
      due,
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
    due: `Fecha límite: ${formatWeekday(payment.dueDate)}`,
    closing: howToReport(payment.tenant),
  });

export const duePaymentMessage = (payment) =>
  reminder('PAYMENT_DUE', payment, {
    intro: 'hoy es la fecha límite de tu pago.',
    due: `Fecha límite: hoy, ${formatWeekday(payment.dueDate)}`,
    closing: howToReport(payment.tenant),
  });

export const overduePaymentMessage = (payment) =>
  reminder('PAYMENT_OVERDUE', payment, {
    intro: 'tienes un pago vencido.',
    due: `Venció: ${formatWeekday(payment.dueDate)}`,
    closing: `${howToReport(payment.tenant)}\n\nSi necesitas más tiempo, escríbenos.`,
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
      extraDetail(payment),
      `Propiedad: ${payment.property.name}`,
      `Fecha de pago: ${formatDay(payment.transactions.at(-1).paidAt)}`,
      `Folio: ${receiptFolio(payment.id)}`,
      `*Pagado: ${formatMoney(payment.amountPaid)}*`,
    ])
  ),
});

/** La copia con firmas: sale al firmar electrónicamente o al guardar la que se firmó en papel. */
export const contractSignedMessage = (contract) => ({
  kind: 'CONTRACT_SIGNED',
  tenantId: contract.tenantId,
  referenceId: contract.id,
  hasDocument: true,
  // Clave propia: antes se avisaba al activar el contrato, aunque no hubiera copia con firmas.
  dedupeKey: `CONTRACT_SIGNED:${contract.id}:copy`,
  body: compose(
    `${greeting(contract.tenant)}, tu contrato quedó firmado. Te compartimos tu copia con las firmas de ambas partes.`,
    details(contract.property.name, [
      `Inicia: ${formatDay(contract.startDate)}`,
      `Termina: ${formatDay(contract.endDate)}`,
      `Renta mensual: ${formatMoney(contract.monthlyRent)}`,
      `Día de pago: ${contract.paymentDay} de cada mes`,
    ])
  ),
});

/** La copia del arrendador, al teléfono del administrador que lo envió a firma. */
export const contractSignedAdminMessage = (contract, phone) => ({
  kind: 'CONTRACT_SIGNED',
  phone,
  referenceId: contract.id,
  hasDocument: true,
  dedupeKey: `CONTRACT_SIGNED:${contract.id}:admin`,
  body: `${contract.tenant.fullName} firmó el contrato de ${contract.property.name}. Ésta es tu copia con las firmas de ambas partes.`,
});

export const signatureRequestMessage = (signature, contract, url, now = new Date()) => ({
  kind: 'SIGNATURE_REQUEST',
  tenantId: contract.tenantId,
  phone: signature.tenantPhone,
  referenceId: signature.id,
  dedupeKey: `SIGNATURE_REQUEST:${signature.id}:${now.getTime()}`,
  body: compose(
    `${greeting(contract.tenant)}, tu contrato de ${contract.property.name} está listo para firmar.`,
    `Léelo y fírmalo desde tu teléfono:\n${url}`,
    `El enlace es personal y vence el ${formatMexicoDay(signature.expiresAt)}. Si prefieres firmar en papel, avísanos.`
  ),
});

// El código no se guarda aquí: los administradores ven los últimos mensajes en Ajustes.
export const CODE_PLACEHOLDER = '••••••';

/** `number` distingue cada código de la misma solicitud: uno nuevo deja sin efecto al anterior. */
export const signatureCodeKey = (id, number) => `SIGNATURE_CODE:${id}:${number}`;

export const signatureCodeMessage = ({ id, tenantPhone, contract }, number) => ({
  kind: 'SIGNATURE_CODE',
  tenantId: contract.tenantId,
  phone: tenantPhone,
  referenceId: id,
  dedupeKey: signatureCodeKey(id, number),
  body: `Tu código para firmar el contrato de ${contract.property.name} es *${CODE_PLACEHOLDER}*. Vence en 10 minutos.\n\nEs tu firma: no lo compartas con nadie, tampoco con el administrador.`,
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
