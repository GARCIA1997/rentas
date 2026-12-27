import { prisma } from '../db/prisma.js';
import { formatMoney } from '../utils/formatMoney.js';
import { recordAudit } from './auditService.js';

const includeRelations = { property: { select: { id: true, name: true } } };

const toDay = (value) => new Date(`${String(value).slice(0, 10)}T00:00:00.000Z`);

const assertPropertyExists = async (propertyId) => {
  const property = await prisma.property.findUnique({ where: { id: propertyId }, select: { id: true } });
  if (!property) {
    throw { status: 400, message: 'Propiedad no encontrada' };
  }
};

export const listExpenses = async ({ propertyId, from }) =>
  prisma.expense.findMany({
    where: { propertyId, date: from ? { gte: toDay(from) } : undefined },
    include: includeRelations,
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
  });

export const createExpense = async ({ propertyId, category, amount, date, description }, userId) => {
  await assertPropertyExists(propertyId);
  return prisma.expense.create({
    data: { propertyId, category, amount, date: toDay(date), description, createdBy: userId },
    include: includeRelations,
  });
};

export const updateExpense = async (id, { category, amount, date, description }) =>
  prisma.expense.update({
    where: { id },
    data: { category, amount, date: toDay(date), description },
    include: includeRelations,
  });

export const deleteExpense = async (id) => {
  await prisma.$transaction(async (tx) => {
    const { amount, property } = await tx.expense.delete({ where: { id }, include: includeRelations });
    await recordAudit(tx, {
      action: 'DELETED',
      entityType: 'Expense',
      entityId: id,
      summary: `Eliminó un gasto de ${formatMoney(amount)} en ${property.name}`,
    });
  });
};
