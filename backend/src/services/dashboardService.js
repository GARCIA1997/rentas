import { prisma } from '../db/prisma.js';
import { addDays, mexicoToday } from '../utils/mexicoDate.js';

export const getStats = async () => {
  const [
    totalProperties,
    occupiedCount,
    freeCount,
    maintenanceCount,
    activeTenants,
    activeRepresentatives,
  ] = await Promise.all([
    prisma.property.count({ where: { archivedAt: null } }),
    prisma.property.count({ where: { archivedAt: null, status: 'OCUPADA' } }),
    prisma.property.count({ where: { archivedAt: null, status: 'LIBRE' } }),
    prisma.property.count({ where: { archivedAt: null, status: 'MANTENIMIENTO' } }),
    prisma.tenant.count({ where: { archivedAt: null, status: 'ACTIVE' } }),
    prisma.representative.count({ where: { isActive: true } }),
  ]);

  return {
    properties: {
      total: totalProperties,
      ocupada: occupiedCount,
      libre: freeCount,
      mantenimiento: maintenanceCount,
    },
    activeTenants,
    activeRepresentatives,
  };
};

const MONTH_LABELS = [
  'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic',
];

// Lo cubierto con el depósito no es dinero nuevo: ya se contó cuando se recibió el depósito.
const receivedMoney = { method: { not: 'DEPOSITO' } };

// Monthly income for the last 6 months (including the current one), based on
// when money was actually received (each installment), not when it was due.
export const getMonthlyIncome = async () => {
  const now = mexicoToday();
  const rangeStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1));

  const transactions = await prisma.paymentTransaction.findMany({
    where: { paidAt: { gte: rangeStart }, ...receivedMoney },
    select: { amount: true, paidAt: true },
  });

  const buckets = new Map();
  for (let i = 5; i >= 0; i -= 1) {
    const bucketDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const key = `${bucketDate.getUTCFullYear()}-${bucketDate.getUTCMonth()}`;
    buckets.set(key, {
      month: `${MONTH_LABELS[bucketDate.getUTCMonth()]} ${bucketDate.getUTCFullYear()}`,
      total: 0,
    });
  }

  for (const { amount, paidAt } of transactions) {
    const key = `${paidAt.getUTCFullYear()}-${paidAt.getUTCMonth()}`;
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.total += Number(amount);
    }
  }

  return Array.from(buckets.values());
};

const balance = (sum) => Number(sum.amountDue ?? 0) - Number(sum.amountPaid ?? 0);

export const getPaymentStats = async () => {
  const today = mexicoToday();
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const sevenDaysFromNow = addDays(today, 7);

  // Un contrato expirado sigue contando: que termine la vigencia no borra lo que se debe.
  const contractFilter = { contract: { status: { not: 'CANCELLED' } } };

  // RentPayment.status sólo se recalcula al escribir el registro, así que un pago sin
  // tocar puede seguir en PENDING después de vencer (pasa en producción). Vencido/próximo
  // se decide por dueDate contra hoy — mismo criterio que paymentReminderService. PAID sí
  // es confiable: markAsPaid siempre lo escribe junto con paidDate.
  const overdueWhere = { status: { not: 'PAID' }, dueDate: { lt: today }, ...contractFilter };

  const [
    totalOverdue,
    totalUpcoming,
    thisMonthPaid,
    overdueByProperty,
  ] = await Promise.all([
    prisma.rentPayment.aggregate({
      where: overdueWhere,
      _sum: { amountDue: true, amountPaid: true },
    }),
    prisma.rentPayment.aggregate({
      where: {
        status: { not: 'PAID' },
        dueDate: { gte: today, lte: sevenDaysFromNow },
        ...contractFilter,
      },
      _sum: { amountDue: true, amountPaid: true },
    }),
    prisma.paymentTransaction.aggregate({
      where: { paidAt: { gte: monthStart }, ...receivedMoney },
      _sum: { amount: true },
    }),
    prisma.rentPayment.groupBy({
      by: ['propertyId'],
      where: overdueWhere,
      _count: true,
      _sum: { amountDue: true, amountPaid: true },
      orderBy: { _count: { id: 'desc' } },
      take: 5,
    }),
  ]);

  // Get property names for overdueByProperty
  const propertyIds = overdueByProperty.map((p) => p.propertyId);
  const properties = await prisma.property.findMany({
    where: { id: { in: propertyIds } },
    select: { id: true, name: true },
  });

  const propertyMap = new Map(properties.map((p) => [p.id, p.name]));

  return {
    totalOverdue: balance(totalOverdue._sum),
    totalUpcoming: balance(totalUpcoming._sum),
    thisMonthPaid: thisMonthPaid._sum.amount || 0,
    propertiesWithMostOverdue: overdueByProperty.map((p) => ({
      propertyId: p.propertyId,
      propertyName: propertyMap.get(p.propertyId) || 'Unknown',
      overdueCount: p._count,
      overdueAmount: balance(p._sum),
    })),
  };
};
