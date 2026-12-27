import { prisma } from '../db/prisma.js';
import { SESSION_ID } from './outbox.js';

// Si el worker no late en este tiempo se da por caído y otro puede tomar el número.
export const LEASE_MS = 45_000;

const where = { id: SESSION_ID };

export const getSession = () => prisma.whatsAppSession.upsert({ where, create: where, update: {} });

export const updateSession = (data) => prisma.whatsAppSession.update({ where, data });

export const isWorkerOnline = (session, now = new Date()) =>
  Boolean(session.heartbeatAt) && now.getTime() - session.heartbeatAt.getTime() < LEASE_MS;

// Dos sockets con las mismas credenciales se desconectan entre sí y corrompen la sesión.
// Renueva el arrendamiento propio o toma uno vencido; false = otro worker lo tiene.
export const acquireLease = async (workerId) => {
  await getSession();
  const { count } = await prisma.whatsAppSession.updateMany({
    where: {
      ...where,
      OR: [{ workerId }, { workerId: null }, { heartbeatAt: { lt: new Date(Date.now() - LEASE_MS) } }],
    },
    data: { workerId, heartbeatAt: new Date() },
  });
  return count === 1;
};

export const releaseLease = (workerId) =>
  prisma.whatsAppSession.updateMany({ where: { ...where, workerId }, data: { workerId: null, heartbeatAt: null } });

// Lee y consume la orden en un paso condicionado, para no ejecutarla dos veces.
export const takeCommand = async () => {
  const { command, commandPhone } = await getSession();
  if (!command) return null;
  const { count } = await prisma.whatsAppSession.updateMany({
    where: { ...where, command },
    data: { command: null, commandPhone: null },
  });
  return count === 1 ? { command, phone: commandPhone } : null;
};
