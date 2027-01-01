import { Prisma } from '@prisma/client';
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

// undefined la deja como está y null la quita.
const signatureData = (signature) => (signature === null ? Prisma.DbNull : signature);

// Con ella se pueden firmar contratos a nombre de otra persona: queda quién la guardó o la quitó.
const auditSignature = (tx, { id, fullName }, signature) =>
  recordAudit(tx, {
    action: signature ? 'SIGNATURE_SAVED' : 'SIGNATURE_REMOVED',
    entityType: 'Representative',
    entityId: id,
    summary: `${signature ? 'Guardó' : 'Quitó'} la firma del representante ${fullName}`,
  });

export const createRepresentative = async (data, createdBy) => {
  return prisma.$transaction(async (tx) => {
    const representative = await tx.representative.create({
      data: {
        fullName: data.fullName,
        position: data.position,
        idDocument: data.idDocument,
        phone: data.phone,
        email: data.email,
        signatureImageUrl: data.signatureImageUrl,
        isActive: data.isActive ?? true,
        signature: signatureData(data.signature),
        createdBy,
      },
    });
    if (data.signature) await auditSignature(tx, representative, data.signature);
    return representative;
  });
};

export const updateRepresentative = async (id, data) => {
  await getRepresentative(id);

  return prisma.$transaction(async (tx) => {
    const representative = await tx.representative.update({
      where: { id },
      data: {
        fullName: data.fullName,
        position: data.position,
        idDocument: data.idDocument,
        phone: data.phone,
        email: data.email,
        signatureImageUrl: data.signatureImageUrl,
        isActive: data.isActive,
        signature: signatureData(data.signature),
      },
    });
    if (data.signature !== undefined) await auditSignature(tx, representative, data.signature);
    return representative;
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
