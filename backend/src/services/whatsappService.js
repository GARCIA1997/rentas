import QRCode from 'qrcode';
import { prisma } from '../db/prisma.js';
import { testMessage } from '../whatsapp/messages.js';
import { getSession, isWorkerOnline, updateSession } from '../whatsapp/session.js';

const assertWorkerOnline = async () => {
  const session = await getSession();
  if (!isWorkerOnline(session)) {
    throw { status: 409, message: 'El servicio de WhatsApp está apagado. Actívalo en el servidor.' };
  }
  return session;
};

export const getStatus = async () => {
  const [session, authorizedTenants, unsignedContracts, pending] = await Promise.all([
    getSession(),
    prisma.tenant.count({ where: { whatsappOptInAt: { not: null }, phone: { not: null } } }),
    prisma.contract.count({ where: { status: 'ACTIVE', signedCopy: { is: null } } }),
    prisma.whatsAppMessage.count({ where: { status: { in: ['QUEUED', 'SENDING'] } } }),
  ]);
  const { enabled, status, phone, qr, pairingCode, lastError, command } = session;
  return {
    workerOnline: isWorkerOnline(session),
    isBusy: command !== null,
    enabled,
    status,
    phone,
    pairingCode,
    lastError,
    qrImage: qr ? await QRCode.toDataURL(qr, { margin: 1, width: 480 }) : null,
    authorizedTenants,
    unsignedContracts,
    pending,
  };
};

// Hay un solo número para todos los administradores. La condición va en el propio UPDATE para
// que dos admins a la vez no se pisen, ni se reemplace un número ya vinculado sin querer.
export const requestLink = async (phone) => {
  const { id } = await assertWorkerOnline();
  const { count } = await prisma.whatsAppSession.updateMany({
    where: { id, command: null, status: { in: ['UNLINKED', 'LOGGED_OUT', 'BLOCKED'] } },
    data: { command: 'LINK', commandPhone: phone || null, qr: null, pairingCode: null, lastError: null },
  });
  if (count === 0) {
    throw { status: 409, message: 'Ya hay un número vinculado o en proceso. Desvincúlalo antes de ligar otro.' };
  }
  return getStatus();
};

// El interruptor no cambia: los envíos están encendidos salvo que alguien los apague.
export const requestUnlink = async () => {
  await assertWorkerOnline();
  await updateSession({ command: 'UNLINK', commandPhone: null });
  return getStatus();
};

export const setEnabled = async (enabled) => {
  const session = await getSession();
  if (enabled && session.status !== 'CONNECTED') {
    throw { status: 409, message: 'Vincula un número antes de activar los envíos' };
  }
  await updateSession({ enabled });
  return getStatus();
};

// Va al teléfono del propio admin y sale aunque los envíos a inquilinos estén apagados.
export const sendTest = async (userId) => {
  const session = await assertWorkerOnline();
  if (session.status !== 'CONNECTED') throw { status: 409, message: 'Vincula un número antes de probar' };
  const { phone } = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { phone: true } });
  return prisma.whatsAppMessage.create({ data: testMessage(phone) });
};

export const listMessages = () =>
  prisma.whatsAppMessage.findMany({
    orderBy: { createdAt: 'desc' },
    take: 50,
    select: {
      id: true,
      kind: true,
      body: true,
      status: true,
      lastError: true,
      hasDocument: true,
      createdAt: true,
      sentAt: true,
      tenant: { select: { id: true, fullName: true } },
    },
  });

export const retryMessage = async (id) => {
  const requeued = { status: 'QUEUED', attempts: 0, queuedAt: new Date(), nextAttemptAt: new Date(), lastError: null };
  // El que quedó sin confirmar conserva su id: si sí había llegado, WhatsApp puede
  // reconocerlo como el mismo mensaje. A uno rechazado le toca un id nuevo.
  const [unconfirmed, rejected] = await prisma.$transaction([
    prisma.whatsAppMessage.updateMany({ where: { id, status: 'UNCONFIRMED' }, data: requeued }),
    prisma.whatsAppMessage.updateMany({
      where: { id, status: { in: ['FAILED', 'CANCELLED'] } },
      data: { ...requeued, providerMessageId: null },
    }),
  ]);
  if (unconfirmed.count + rejected.count === 0) throw { status: 409, message: 'Ese mensaje no se puede reenviar' };
  return prisma.whatsAppMessage.findUnique({ where: { id } });
};
