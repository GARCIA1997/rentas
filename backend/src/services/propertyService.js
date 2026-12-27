import { prisma } from '../db/prisma.js';
import { sortAlphabetically } from '../utils/alphabetical.js';
import { recordAudit } from './auditService.js';

export const listProperties = async ({ isArchived = false } = {}) => {
  const properties = await prisma.property.findMany({
    where: { archivedAt: isArchived ? { not: null } : null },
    include: {
      contracts: {
        where: { status: 'ACTIVE' },
        include: { tenant: { select: { id: true, fullName: true } } },
        take: 1,
      },
    },
  });
  return sortAlphabetically(properties, 'name');
};

export const getProperty = async (id) => {
  const property = await prisma.property.findUnique({ where: { id } });

  if (!property) {
    throw { status: 404, message: 'Propiedad no encontrada' };
  }

  return property;
};

// Full profile view: current active contract (with tenant) plus contract
// history, for the property detail page.
export const getPropertyDetail = async (id) => {
  const property = await prisma.property.findUnique({
    where: { id },
    include: {
      contracts: {
        include: { tenant: { select: { id: true, fullName: true, phone: true } } },
        orderBy: { startDate: 'desc' },
      },
    },
  });

  if (!property) {
    throw { status: 404, message: 'Propiedad no encontrada' };
  }

  const activeContract = property.contracts.find((c) => c.status === 'ACTIVE') ?? null;

  return { ...property, activeContract };
};

export const createProperty = async (data, ownerId) => {
  return prisma.property.create({
    data: {
      ownerId,
      name: data.name,
      address: data.address,
      city: data.city,
      postalCode: data.postalCode,
      propertyType: data.propertyType,
      status: data.status ?? 'LIBRE',
      rentalPrice: data.rentalPrice,
      waterIncluded: data.waterIncluded ?? false,
      bedrooms: data.bedrooms ?? null,
      bathrooms: data.bathrooms ?? null,
      maintenanceNotes: data.maintenanceNotes,
    },
  });
};

export const updateProperty = async (id, data) => {
  await getProperty(id);

  return prisma.property.update({
    where: { id },
    data: {
      name: data.name,
      address: data.address,
      city: data.city,
      postalCode: data.postalCode,
      propertyType: data.propertyType,
      status: data.status,
      rentalPrice: data.rentalPrice,
      waterIncluded: data.waterIncluded,
      bedrooms: data.bedrooms,
      bathrooms: data.bathrooms,
      maintenanceNotes: data.maintenanceNotes,
    },
  });
};

export const deleteProperty = async (id) => {
  const { name } = await getProperty(id);

  const contracts = await prisma.contract.count({ where: { propertyId: id } });
  const expenses = await prisma.expense.count({ where: { propertyId: id } });
  if (contracts > 0 || expenses > 0) {
    throw {
      status: 409,
      message: 'Esta propiedad tiene contratos o gastos registrados y no se puede eliminar. Puedes archivarla.',
    };
  }

  await prisma.$transaction(async (tx) => {
    await tx.property.delete({ where: { id } });
    await recordAudit(tx, {
      action: 'DELETED',
      entityType: 'Property',
      entityId: id,
      summary: `Eliminó la propiedad ${name}`,
    });
  });
};

// Archivar es la salida para lo que ya tiene historial: deja de estorbar en listas y
// selectores, pero sus contratos y cobros siguen ahí.
export const setPropertyArchived = async (id, isArchived) => {
  const { name } = await getProperty(id);

  if (isArchived) {
    const openContracts = await prisma.contract.count({
      where: { propertyId: id, status: { in: ['ACTIVE', 'DRAFT'] } },
    });
    if (openContracts > 0) {
      throw { status: 409, message: 'Tiene un contrato activo o en borrador. Ciérralo antes de archivar.' };
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.property.update({ where: { id }, data: { archivedAt: isArchived ? new Date() : null } });
    await recordAudit(tx, {
      action: isArchived ? 'ARCHIVED' : 'UNARCHIVED',
      entityType: 'Property',
      entityId: id,
      summary: `${isArchived ? 'Archivó' : 'Restauró'} la propiedad ${name}`,
    });
  });
  return getProperty(id);
};
