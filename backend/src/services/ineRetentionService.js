import { prisma } from '../db/prisma.js';
import { addMonths } from '../utils/contractTerm.js';
import { mexicoToday } from '../utils/mexicoDate.js';
import { recordAudit } from './auditService.js';
import { removeIneFiles } from './tenantService.js';

const endedAt = ({ status, cancelledAt, endDate }) => (status === 'CANCELLED' ? cancelledAt : endDate);

/** Sin fecha de término no se sabe si ya pasó el plazo, así que las fotos se conservan. */
export const endedBefore = (contracts, limit) =>
  contracts.every((contract) => {
    const end = endedAt(contract);
    return end !== null && end < limit;
  });

/**
 * Borra las fotos del INE de quien ya no renta: su último contrato terminó hace más de
 * `months` y no debe nada. Sin plazo configurado no borra, porque no se puede deshacer.
 */
export const purgeExpiredInePhotos = async (
  months = Number(process.env.INE_RETENTION_MONTHS),
  today = mexicoToday()
) => {
  if (!Number.isInteger(months) || months <= 0) return 0;
  const limit = addMonths(today, -months);

  const candidates = await prisma.tenant.findMany({
    where: {
      OR: [{ ineFrontUrl: { not: null } }, { ineBackUrl: { not: null } }],
      contracts: { some: {}, every: { status: { in: ['EXPIRED', 'CANCELLED'] } } },
      rentPayments: { none: { status: { not: 'PAID' } } },
    },
    select: { id: true, fullName: true, contracts: { select: { status: true, cancelledAt: true, endDate: true } } },
  });
  const expired = candidates.filter(({ contracts }) => endedBefore(contracts, limit));

  for (const { id, fullName } of expired) {
    await prisma.$transaction(async (tx) => {
      await tx.tenant.update({ where: { id }, data: { ineFrontUrl: null, ineBackUrl: null } });
      await recordAudit(tx, {
        action: 'INE_PHOTOS_PURGED',
        entityType: 'Tenant',
        entityId: id,
        summary: `Borró las fotos del INE de ${fullName}: pasaron ${months} meses desde su último contrato`,
      });
    });
    await removeIneFiles(id);
  }
  return expired.length;
};
