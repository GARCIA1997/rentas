import crypto from 'crypto';
import bcryptjs from 'bcryptjs';
import { prisma } from '../db/prisma.js';
import { recordAudit } from './auditService.js';
import { issueTokens } from './authService.js';

const RESET_TTL_HOURS = 24;

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

// Cambiar la contraseña cierra las demás sesiones: si alguien más la tenía, queda fuera.
const setPassword = async (tx, userId, password) =>
  tx.user.update({
    where: { id: userId },
    data: { passwordHash: await bcryptjs.hash(password, 10), sessionVersion: { increment: 1 } },
  });

export const changePassword = async (userId, { currentPassword, newPassword }) => {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!(await bcryptjs.compare(currentPassword, user.passwordHash))) {
    throw { status: 400, message: 'La contraseña actual no es correcta', field: 'currentPassword' };
  }
  return issueTokens(await setPassword(prisma, userId, newPassword));
};

/** Crea el enlace y anula los anteriores. Devuelve el token: es la única vez que se ve. */
export const createPasswordReset = async (userId) => {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.status !== 'ACTIVE') {
    throw { status: 409, message: 'La cuenta no existe o no tiene acceso' };
  }

  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + RESET_TTL_HOURS * 60 * 60 * 1000);
  await prisma.$transaction(async (tx) => {
    await tx.passwordReset.deleteMany({ where: { userId } });
    await tx.passwordReset.create({ data: { tokenHash: hashToken(token), userId, expiresAt } });
    await recordAudit(tx, {
      action: 'PASSWORD_RESET_CREATED',
      entityType: 'User',
      entityId: userId,
      summary: `Creó un enlace para que ${user.firstName} ${user.lastName} elija otra contraseña`,
    });
  });
  return { token, expiresAt };
};

const findUsableReset = async (client, token) => {
  const reset = await client.passwordReset.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });
  if (!reset || reset.usedAt || reset.expiresAt < new Date() || reset.user.status !== 'ACTIVE') {
    throw { status: 410, message: 'Este enlace ya no sirve. Pide uno nuevo al administrador.' };
  }
  return reset;
};

export const getPasswordReset = async (token) => {
  const { user } = await findUsableReset(prisma, token);
  return { firstName: user.firstName, phone: user.phone };
};

export const consumePasswordReset = async (token, password) => {
  const user = await prisma.$transaction(async (tx) => {
    const reset = await findUsableReset(tx, token);
    // La condición sobre usedAt es el candado: de dos envíos simultáneos, sólo uno lo usa.
    const { count } = await tx.passwordReset.updateMany({
      where: { id: reset.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (count === 0) {
      throw { status: 410, message: 'Este enlace ya se usó.' };
    }
    return setPassword(tx, reset.userId, password);
  });
  return issueTokens(user);
};
