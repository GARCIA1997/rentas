import fs from 'fs/promises';
import { prisma } from '../db/prisma.js';
import { generateReceiptPdf } from '../services/rentPaymentService.js';
import { getSignedCopyPath } from '../services/signedCopyService.js';
import { mexicoToday } from '../utils/mexicoDate.js';
import { receiptFolio } from '../utils/paymentConcept.js';
import * as outbox from './outbox.js';
import { isExpired } from './policy.js';

// Error que un reintento no arregla (p. ej. el número no tiene WhatsApp).
export class PermanentError extends Error {}

const REMINDERS = ['PAYMENT_UPCOMING', 'PAYMENT_DUE', 'PAYMENT_OVERDUE'];
const UNSIGNED = 'El contrato no tiene su copia con firmas';

// Entre encolar y enviar pueden pasar horas: se revisa que el mensaje todavía sea cierto.
const reasonToCancel = async (message, now) => {
  if (message.kind === 'TEST') return null;
  // El código lo pide el propio inquilino desde la página de firma: eso autoriza ese mensaje.
  if (message.kind === 'SIGNATURE_CODE') return (await outbox.findLiveCode(message)) ? null : 'El código ya no sirve';
  if (message.tenantId && !message.tenant?.whatsappOptInAt) return 'El inquilino retiró su autorización';
  if (isExpired(message.queuedAt)) return 'Caducó antes de poder enviarse';

  if (message.kind === 'SIGNATURE_REQUEST') {
    const pending = await prisma.contractSignature.count({
      where: { id: message.referenceId, signedAt: null, expiresAt: { gt: new Date() }, contract: { status: { notIn: ['CANCELLED', 'EXPIRED'] } } },
    });
    return pending > 0 ? null : 'La solicitud de firma ya no está vigente';
  }

  if (REMINDERS.includes(message.kind) || message.kind === 'PAYMENT_RECEIPT') {
    const payment = await prisma.rentPayment.findUnique({
      where: { id: message.referenceId },
      select: { status: true, dueDate: true, contract: { select: { status: true, signedCopy: { select: { id: true } } } } },
    });
    if (!payment) return 'El pago ya no existe';
    if (!payment.contract.signedCopy) return UNSIGNED;
    if (REMINDERS.includes(message.kind) && payment.status === 'PAID') return 'El pago ya se registró';
    if (REMINDERS.includes(message.kind) && payment.contract.status === 'CANCELLED') return 'El contrato se canceló';
    // "Hoy" y "próximo" dejan de ser ciertos si el mensaje sale otro día.
    if (['PAYMENT_UPCOMING', 'PAYMENT_DUE'].includes(message.kind) && payment.dueDate < mexicoToday(now)) return 'La fecha límite ya pasó';
    if (message.kind === 'PAYMENT_RECEIPT' && payment.status !== 'PAID') return 'El pago se revirtió';
  }

  if (message.kind === 'CONTRACT_SIGNED' || message.kind === 'CONTRACT_EXPIRING') {
    const contract = await prisma.contract.findUnique({
      where: { id: message.referenceId },
      select: { status: true, signedCopy: { select: { id: true } } },
    });
    if (contract?.status !== 'ACTIVE') return 'El contrato ya no está activo';
    if (!contract.signedCopy) return UNSIGNED;
  }
  return null;
};

export const buildDocument = async (message) => {
  if (!message.hasDocument) return null;
  if (message.kind === 'PAYMENT_RECEIPT') {
    return {
      content: Buffer.from(await generateReceiptPdf(message.referenceId)),
      fileName: `recibo-${receiptFolio(message.referenceId)}.pdf`,
    };
  }
  return { content: await fs.readFile(await getSignedCopyPath(message.referenceId)), fileName: 'contrato-firmado.pdf' };
};

// Entrega un mensaje ya tomado de la cola. `provider` es el único que conoce WhatsApp.
export const deliver = async (message, provider, { loadDocument = buildDocument, now = new Date() } = {}) => {
  try {
    const reason = await reasonToCancel(message, now);
    if (reason) {
      await outbox.cancelMessage(message.id, reason);
      return 'CANCELLED';
    }

    const phone = message.phone ?? message.tenant?.phone;
    if (!phone) throw new PermanentError('El inquilino no tiene teléfono');

    const text = await outbox.renderBody(message);
    if (!text) throw new PermanentError('El código ya no sirve');
    const document = await loadDocument(message);
    const messageId = message.providerMessageId ?? provider.newMessageId();
    await outbox.saveProviderId(message.id, messageId);
    await provider.send({ phone, text, document, messageId });
  } catch (error) {
    // Los servicios lanzan { status, message }: un 4xx no cambia por reintentarlo.
    const permanent = error instanceof PermanentError || (error?.status >= 400 && error.status < 500);
    await outbox.failMessage(message, error, { permanent });
    return 'FAILED';
  }

  await outbox.markSent(message.id);
  return 'SENT';
};
