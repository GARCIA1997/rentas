import { prisma } from '../db/prisma.js';

const ID = 'default';
const PUBLIC_FIELDS = { responsibleName: true, address: true, email: true, phone: true, updatedAt: true };

// null mientras el administrador no lo capture en Ajustes.
export const getLegalProfile = () =>
  prisma.legalProfile.findUnique({ where: { id: ID }, select: PUBLIC_FIELDS });

export const saveLegalProfile = ({ responsibleName, address, email, phone }) => {
  const data = { responsibleName, address, email, phone: phone || null };
  return prisma.legalProfile.upsert({
    where: { id: ID },
    update: data,
    create: { id: ID, ...data },
    select: PUBLIC_FIELDS,
  });
};
