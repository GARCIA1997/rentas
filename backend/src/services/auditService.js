import { AsyncLocalStorage } from 'async_hooks';
import { prisma } from '../db/prisma.js';

const PAGE_SIZE = 50;

// Quién hace la petición en curso. Lo fija authenticateJWT; fuera de una petición (tareas
// programadas) no hay nadie, y la bitácora lo anota como "Sistema".
const requestActor = new AsyncLocalStorage();

export const runAsActor = (user, callback) => requestActor.run(user, callback);

/**
 * Anota una operación delicada. Recibe la transacción de la operación: o quedan las dos, o
 * ninguna. `summary` se lee tal cual en la app.
 */
export const recordAudit = async (tx, { action, entityType, entityId, summary }) => {
  const actor = requestActor.getStore();
  await tx.auditLog.create({
    data: {
      actorId: actor?.id ?? null,
      actorName: actor ? `${actor.firstName} ${actor.lastName}`.trim() : 'Sistema',
      action,
      entityType,
      entityId,
      summary,
    },
  });
};

export const listAudit = async (cursor) => {
  const entries = await prisma.auditLog.findMany({
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: PAGE_SIZE + 1,
    ...(cursor && { cursor: { id: cursor }, skip: 1 }),
  });
  const items = entries.slice(0, PAGE_SIZE);
  return { items, nextCursor: entries.length > PAGE_SIZE ? items.at(-1).id : null };
};
