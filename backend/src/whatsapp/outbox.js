import { prisma } from '../db/prisma.js';
import { MAX_ATTEMPTS, retryDelayMs } from './policy.js';

export const SESSION_ID = 'default';

// Encola respetando el interruptor general y el consentimiento. Recibe el cliente de la
// transacción en curso, para que el mensaje exista si y sólo si el cambio se guardó.
// `skipDuplicates` es ON CONFLICT DO NOTHING: repetir un evento no aborta la transacción.
// Devuelve cuántos mensajes nuevos entraron.
export const enqueue = async (messages, tx = prisma) => {
  if (messages.length === 0) return 0;

  const session = await tx.whatsAppSession.findUnique({ where: { id: SESSION_ID }, select: { enabled: true } });
  if (!session?.enabled) return 0;

  const reachable = await tx.tenant.findMany({
    where: {
      id: { in: messages.map((m) => m.tenantId) },
      whatsappOptInAt: { not: null },
      phone: { not: null },
    },
    select: { id: true },
  });
  const reachableIds = new Set(reachable.map((t) => t.id));

  const { count } = await tx.whatsAppMessage.createMany({
    data: messages.filter((m) => reachableIds.has(m.tenantId)),
    skipDuplicates: true,
  });
  return count;
};

// Toma el siguiente mensaje. Con los envíos apagados sólo salen las pruebas. El updateMany
// condicionado evita entregar dos veces la misma fila si alguien más la tomó.
export const claimNext = async ({ onlyTests = false } = {}) => {
  const next = await prisma.whatsAppMessage.findFirst({
    where: { status: 'QUEUED', nextAttemptAt: { lte: new Date() }, ...(onlyTests && { kind: 'TEST' }) },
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
  return message && !message.hasDocument ? message.body : null;
};

// Quien responde BAJA deja de recibir avisos, incluidos los que ya estaban en cola.
export const optOutByPhone = async (phone) => {
  const tenants = await prisma.tenant.findMany({
    where: { phone, whatsappOptInAt: { not: null } },
    select: { id: true },
  });
  await optOut(tenants.map((t) => t.id));
  return tenants.length;
};

export const optOut = (tenantIds) =>
  prisma.$transaction([
    prisma.tenant.updateMany({ where: { id: { in: tenantIds } }, data: { whatsappOptInAt: null } }),
    prisma.whatsAppMessage.updateMany({
      where: { tenantId: { in: tenantIds }, status: 'QUEUED' },
      data: { status: 'CANCELLED', lastError: 'El inquilino retiró su autorización' },
    }),
  ]);
