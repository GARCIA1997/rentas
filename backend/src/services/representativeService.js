import { prisma } from '../db/prisma.js';
import { recordAudit } from './auditService.js';

export const listRepresentatives = async () => {
  return prisma.representative.findMany({
    orderBy: { createdAt: 'desc' },
  });
};

export const getRepresentative = async (id) => {
  const representative = await prisma.representative.findUnique({ where: { id } });

  if (!representative) {
    throw { status: 404, message: 'Representante no encontrado' };
  }

  return representative;
};

export const createRepresentative = async (data, createdBy) => {
  return prisma.representative.create({
    data: {
      fullName: data.fullName,
      position: data.position,
      idDocument: data.idDocument,
      phone: data.phone,
      email: data.email,
      signatureImageUrl: data.signatureImageUrl,
      isActive: data.isActive ?? true,
      createdBy,
    },
  });
};

export const updateRepresentative = async (id, data) => {
  await getRepresentative(id);

  return prisma.representative.update({
    where: { id },
    data: {
      fullName: data.fullName,
      position: data.position,
      idDocument: data.idDocument,
      phone: data.phone,
      email: data.email,
      signatureImageUrl: data.signatureImageUrl,
      isActive: data.isActive,
    },
  });
};

export const deleteRepresentative = async (id) => {
  const { fullName } = await getRepresentative(id);
  await prisma.$transaction(async (tx) => {
    await tx.representative.delete({ where: { id } });
    await recordAudit(tx, {
      action: 'DELETED',
      entityType: 'Representative',
      entityId: id,
      summary: `Eliminó al representante ${fullName}`,
    });
  });
};
