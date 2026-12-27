import { prisma } from '../db/prisma.js';
import { recordAudit } from './auditService.js';
import { createPasswordReset } from './passwordService.js';
import { getTenant } from './tenantService.js';

const getTenantWithAccount = async (id) => {
  const tenant = await getTenant(id);
  if (!tenant.userId) {
    throw { status: 409, message: 'Este inquilino no tiene cuenta en la app' };
  }
  return tenant;
};

export const createTenantPasswordReset = async (id) => {
  const { userId } = await getTenantWithAccount(id);
  return createPasswordReset(userId);
};

// Quitar el acceso corta también las sesiones abiertas y los avisos push. La cuenta se
// conserva desactivada para poder devolverlo sin otra invitación.
export const setTenantAccess = async (id, isEnabled) => {
  const { userId, fullName } = await getTenantWithAccount(id);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: isEnabled ? { status: 'ACTIVE' } : { status: 'INACTIVE', sessionVersion: { increment: 1 } },
    });
    if (!isEnabled) {
      await tx.pushSubscription.deleteMany({ where: { userId } });
      await tx.passwordReset.deleteMany({ where: { userId } });
    }
    await recordAudit(tx, {
      action: isEnabled ? 'ACCESS_RESTORED' : 'ACCESS_REVOKED',
      entityType: 'Tenant',
      entityId: id,
      summary: `${isEnabled ? 'Devolvió' : 'Quitó'} el acceso a la app a ${fullName}`,
    });
  });
  return getTenant(id);
};
