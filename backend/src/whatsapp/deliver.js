import fs from 'fs/promises';
import { prisma } from '../db/prisma.js';
import { generateReceiptPdf } from '../services/rentPaymentService.js';
import { generateContractPdf, getContractPdfPath } from '../services/contractService.js';
import { receiptFolio } from '../utils/paymentConcept.js';
import * as outbox from './outbox.js';
import { isExpired } from './policy.js';

// Error que un reintento no arregla (p. ej. el número no tiene WhatsApp).
export class PermanentError extends Error {}

const REMINDERS = ['PAYMENT_UPCOMING', 'PAYMENT_OVERDUE'];

// Entre encolar y enviar pueden pasar horas: se revisa que el mensaje todavía sea cierto.
const reasonToCancel = async (message) => {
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
      select: { status: true },
    });
    if (!payment) return 'El pago ya no existe';
    if (REMINDERS.includes(message.kind) && payment.status === 'PAID') return 'El pago ya se registró';
    if (message.kind === 'PAYMENT_RECEIPT' && payment.status !== 'PAID') return 'El pago se revirtió';
  }

  if (message.kind === 'CONTRACT_SIGNED' || message.kind === 'CONTRACT_EXPIRING') {
    const contract = await prisma.contract.findUnique({
      where: { id: message.referenceId },
      select: { status: true },
    });
    if (contract?.status !== 'ACTIVE') return 'El contrato ya no está activo';
  }
  return null;
};

// Un contrato firmado se manda tal como se generó; regenerarlo podría cambiar el texto si la
// plantilla se editó después de la firma.
const contractPdf = async (contractId) => {
  const existing = await getContractPdfPath(contractId)
    .then((path) => fs.readFile(path))
    .catch(() => null);
  if (existing) return existing;
  await generateContractPdf(contractId);
  return fs.readFile(await getContractPdfPath(contractId));
};

export const buildDocument = async (message) => {
  if (!message.hasDocument) return null;
  if (message.kind === 'PAYMENT_RECEIPT') {
    return {
      content: Buffer.from(await generateReceiptPdf(message.referenceId)),
      fileName: `recibo-${receiptFolio(message.referenceId)}.pdf`,
    };
  }
  return { content: await contractPdf(message.referenceId), fileName: 'contrato.pdf' };
};

// Entrega un mensaje ya tomado de la cola. `provider` es el único que conoce WhatsApp.
export const deliver = async (message, provider, { loadDocument = buildDocument } = {}) => {
  try {
    const reason = await reasonToCancel(message);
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
