import { prisma } from '../db/prisma.js';
import { CODE_PLACEHOLDER, signatureCodeKey } from './messages.js';
import { MAX_ATTEMPTS, retryDelayMs } from './policy.js';

/** Solicitud a la que pertenece un código, sólo si sigue siendo el último y está vigente. */
export const findLiveCode = async ({ referenceId, dedupeKey }) => {
  const signature = await prisma.contractSignature.findUnique({ where: { id: referenceId } });
  if (!signature?.code || signature.codeExpiresAt < new Date()) return null;
  return signatureCodeKey(referenceId, signature.codesSent) === dedupeKey ? signature.code : null;
};

/** El texto que sale: la cola guarda los códigos tapados. Devuelve null si el código ya no sirve. */
export const renderBody = async (message) => {
  if (message.kind !== 'SIGNATURE_CODE') return message.body;
  const code = await findLiveCode(message);
  return code && message.body.replace(CODE_PLACEHOLDER, code);
};

export const SESSION_ID = 'default';

// Encola respetando el interruptor general y el consentimiento. Recibe el cliente de la
// transacción en curso, para que el mensaje exista si y sólo si el cambio se guardó.
// `skipDuplicates` es ON CONFLICT DO NOTHING: repetir un evento no aborta la transacción.
// Devuelve cuántos mensajes nuevos entraron.
export const enqueue = async (messages, tx = prisma) => {
  if (messages.length === 0) return 0;

  const session = await tx.whatsAppSession.findUnique({ where: { id: SESSION_ID }, select: { enabled: true, status: true } });
  // Sin número vinculado no se acumula nada que salga de golpe el día que se vincule.
  if (!session?.enabled || session.status === 'UNLINKED') return 0;

  const reachable = await tx.tenant.findMany({
    where: {
      id: { in: messages.map((m) => m.tenantId).filter(Boolean) },
      whatsappOptInAt: { not: null },
      phone: { not: null },
    },
    select: { id: true },
  });
  const reachableIds = new Set(reachable.map((t) => t.id));

  const { count } = await tx.whatsAppMessage.createMany({
    // Sin inquilino es una copia para un administrador: no necesita autorización.
    data: messages.filter((m) => !m.tenantId || reachableIds.has(m.tenantId)),
    skipDuplicates: true,
  });
  return count;
};

// Toma el siguiente mensaje, de ciertos tipos si se indican. El updateMany
// condicionado evita entregar dos veces la misma fila si alguien más la tomó.
export const claimNext = async (kinds) => {
  const next = await prisma.whatsAppMessage.findFirst({
    where: { status: 'QUEUED', nextAttemptAt: { lte: new Date() }, ...(kinds && { kind: { in: kinds } }) },
    orderBy: [{ nextAttemptAt: 'asc' }, { createdAt: 'asc' }],
    include: { tenant: { select: { phone: true, whatsappOptInAt: true } } },
  });
  if (!next) return null;

  const { count } = await prisma.whatsAppMessage.updateMany({
    where: { id: next.id, status: 'QUEUED' },
    data: { status: 'SENDING', attempts: { increment: 1 } },
  });
  return count === 1 ? { ...next, attempts: next.attempts + 1 } : null;
};

// El id se guarda antes de enviar para reusarlo en un reintento y casar los acuses.
export const saveProviderId = (id, providerMessageId) =>
  prisma.whatsAppMessage.update({ where: { id }, data: { providerMessageId } });

// El acuse puede llegar antes que esta escritura; por eso sólo aplica si sigue en SENDING.
export const markSent = (id) =>
  prisma.whatsAppMessage.updateMany({
    where: { id, status: 'SENDING' },
    data: { status: 'SENT', sentAt: new Date(), lastError: null },
  });

// updateMany y no update: si el inquilino se elimina a media entrega, su mensaje ya no existe y eso
// no debe detener al worker.
export const cancelMessage = (id, reason) =>
  prisma.whatsAppMessage.updateMany({ where: { id }, data: { status: 'CANCELLED', lastError: reason } });

export const failMessage = (message, error, { permanent = false } = {}) => {
  const giveUp = permanent || message.attempts >= MAX_ATTEMPTS;
  return prisma.whatsAppMessage.updateMany({
    where: { id: message.id },
    data: {
      status: giveUp ? 'FAILED' : 'QUEUED',
      lastError: String(error?.message ?? error).slice(0, 500),
      nextAttemptAt: new Date(Date.now() + retryDelayMs(message.attempts)),
    },
  });
};

// Los acuses pueden llegar repetidos o en desorden: el estado sólo avanza.
const ADVANCES_FROM = {
  SENT: ['SENDING', 'UNCONFIRMED'],
  DELIVERED: ['SENDING', 'UNCONFIRMED', 'SENT'],
  READ: ['SENDING', 'UNCONFIRMED', 'SENT', 'DELIVERED'],
  FAILED: ['SENDING', 'UNCONFIRMED', 'SENT'],
};

export const applyReceipt = async (providerMessageId, status) => {
  await prisma.whatsAppMessage.updateMany({
    where: { providerMessageId, status: { in: ADVANCES_FROM[status] } },
    data: { status, ...(status === 'FAILED' && { lastError: 'WhatsApp rechazó el mensaje' }) },
  });
  if (status !== 'FAILED') {
    await prisma.whatsAppMessage.updateMany({
      where: { providerMessageId, sentAt: null },
      data: { sentAt: new Date() },
    });
  }
};

// Al arrancar, lo que quedó en SENDING es de un worker que murió a media entrega.
export const flagInterrupted = () =>
  prisma.whatsAppMessage.updateMany({
    where: { status: 'SENDING' },
    data: { status: 'UNCONFIRMED', lastError: 'El envío se interrumpió; revisa el chat antes de reenviar' },
  });

export const countSentSince = (since) => prisma.whatsAppMessage.count({ where: { sentAt: { gte: since } } });

export const findSentText = async (providerMessageId) => {
  const message = await prisma.whatsAppMessage.findUnique({ where: { providerMessageId } });
  return message && !message.hasDocument ? renderBody(message) : null;
};

// Quien responde BAJA deja de recibir avisos, incluidos los que ya estaban en cola.
export const optOutByPhone = async (phone) => {
  const tenants = await prisma.tenant.findMany({
    // También quien aún no había autorizado: firmar en papel no debe incluirlo después.
    where: { phone, whatsappOptOutAt: null },
    select: { id: true },
  });
  await optOut(tenants.map((t) => t.id));
  return tenants.length;
};

export const optOut = async (tenantIds, tx) => {
  if (!tx) return prisma.$transaction((own) => optOut(tenantIds, own));
  await tx.tenant.updateMany({ where: { id: { in: tenantIds } }, data: { whatsappOptInAt: null, whatsappOptOutAt: new Date() } });
  await tx.whatsAppMessage.updateMany({
    // El código de firma lo pide él mismo y no depende de esta autorización.
    where: { tenantId: { in: tenantIds }, status: 'QUEUED', kind: { not: 'SIGNATURE_CODE' } },
    data: { status: 'CANCELLED', lastError: 'El inquilino retiró su autorización' },
  });
};

/**
 * Autoriza los avisos. `isExplicit` es una decisión expresa: del inquilino al firmar en su teléfono, o
 * del administrador en su perfil. Sin ella se respeta una baja anterior.
 */
export const optIn = (tenantId, { isExplicit = false } = {}, tx = prisma) =>
  tx.tenant.updateMany({
    where: { id: tenantId, whatsappOptInAt: null, ...(!isExplicit && { whatsappOptOutAt: null }) },
    data: { whatsappOptInAt: new Date(), whatsappOptOutAt: null },
  });
