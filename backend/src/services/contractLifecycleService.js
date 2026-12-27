import { prisma } from '../db/prisma.js';
import { addMonths, paymentDateIn, termEnd } from '../utils/contractTerm.js';
import { addDays, mexicoToday } from '../utils/mexicoDate.js';
import { recordAudit } from './auditService.js';
import { signedTransfer } from './contractTransferService.js';
import { notifyAdmins } from './notificationService.js';

// En la prórroga mes a mes, la renta se genera con esta anticipación para que alcancen a
// salir sus recordatorios.
const MONTHLY_LEAD_DAYS = 7;
// Las rentas más viejas que esto no se generan solas: si la prórroga empezó hace meses, el
// administrador ya las cobró por fuera y al inquilino le llegarían avisos de deuda falsa.
const MAX_BACKFILL_DAYS = 7;

const lifecycleSelect = {
  id: true,
  tenantId: true,
  propertyId: true,
  startDate: true,
  endDate: true,
  durationMonths: true,
  renewalPeriodMonths: true,
  paymentDay: true,
  monthlyRent: true,
  autoRenewal: true,
  tenant: { select: { fullName: true } },
  property: { select: { name: true } },
  renewedContracts: { where: { status: 'DRAFT' }, select: { id: true } },
  transferredTo: { where: signedTransfer, select: { id: true } },
};

const describe = (contract) => `${contract.tenant.fullName} en ${contract.property.name}`;

/**
 * Rentas del periodo que sigue a `endDate`. Al entrar en prórroga, el primer pago no puede
 * vencer antes de que empiece el periodo.
 */
export const buildExtensionPayments = (contract, { lastNumber, isFirst, today }) => {
  const periodStart = addDays(contract.endDate, 1);
  const lastOfPeriod = lastNumber + contract.renewalPeriodMonths;

  return Array.from({ length: contract.renewalPeriodMonths }, (_, i) => {
    const regularDate = paymentDateIn(addMonths(periodStart, i), contract.paymentDay);
    const dueDate = isFirst && i === 0 && regularDate < periodStart ? periodStart : regularDate;
    return {
      contractId: contract.id,
      tenantId: contract.tenantId,
      propertyId: contract.propertyId,
      paymentType: 'RENT',
      paymentNumber: lastNumber + i + 1,
      totalPaymentsInContract: lastOfPeriod,
      amountDue: contract.monthlyRent,
      dueDate,
      paymentMethod: 'MANUAL',
      status: dueDate < today ? 'OVERDUE' : 'PENDING',
    };
  });
};

const isDueForExtension = (contract, { isFirst, today }) => {
  if (contract.endDate < today) return true;
  if (isFirst || contract.renewalPeriodMonths > 1) return false;
  const nextPayment = paymentDateIn(addDays(contract.endDate, 1), contract.paymentDay);
  return nextPayment <= addDays(today, MONTHLY_LEAD_DAYS);
};

// Un contrato activo posterior en la misma propiedad (su renovación u otro inquilino) lo sustituye.
const findSuccessor = (client, contract) =>
  client.contract.findFirst({
    where: {
      propertyId: contract.propertyId,
      status: 'ACTIVE',
      id: { not: contract.id },
      startDate: { gt: contract.startDate },
    },
    select: { id: true },
  });

/** Prorroga un periodo. Devuelve null si no toca, o cuántas rentas viejas dejó sin generar. */
const extendOnePeriod = (id, today) =>
  prisma.$transaction(async (tx) => {
    // El mismo candado que la firma: no se prorroga mientras se firma quien lo sustituye.
    await tx.$queryRaw`
      SELECT "Property"."id" FROM "Property"
      JOIN "Contract" ON "Contract"."propertyId" = "Property"."id"
      WHERE "Contract"."id" = ${id} FOR UPDATE`;
    const contract = await tx.contract.findFirst({
      where: { id, status: 'ACTIVE', autoRenewal: true },
      select: lifecycleSelect,
    });
    if (!contract || contract.renewedContracts.length > 0 || (await findSuccessor(tx, contract))) return null;

    const { _max } = await tx.rentPayment.aggregate({
      where: { contractId: id, paymentType: 'RENT' },
      _max: { paymentNumber: true },
    });
    const lastNumber = Math.max(_max.paymentNumber ?? 0, contract.durationMonths);
    const isFirst = +contract.endDate <= +addMonths(contract.startDate, contract.durationMonths);
    if (!isDueForExtension(contract, { isFirst, today })) return null;

    const payments = buildExtensionPayments(contract, { lastNumber, isFirst, today });
    const current = payments.filter(({ dueDate }) => dueDate >= addDays(today, -MAX_BACKFILL_DAYS));
    await tx.rentPayment.createMany({ data: current });
    await tx.contract.update({
      where: { id },
      data: { endDate: termEnd(addDays(contract.endDate, 1), contract.renewalPeriodMonths) },
    });
    return { contract, isFirst, skipped: payments.length - current.length };
  });

const extendContract = async ({ id }, today) => {
  let first = null;
  let skipped = 0;
  let extended = false;
  for (let period = await extendOnePeriod(id, today); period; period = await extendOnePeriod(id, today)) {
    extended = true;
    if (period.isFirst) first = period.contract;
    skipped += period.skipped;
  }

  if (first) {
    const missing = skipped > 0 ? ` No se generaron ${skipped} rentas de meses pasados: regístralas si faltan.` : '';
    await notifyAdmins(
      'CONTRACT_EXPIRED',
      `Terminó el plazo del contrato de ${describe(first)} y se prorrogó automáticamente.${missing}`,
      `/contracts/${id}`
    );
  }
  return extended;
};

// La propiedad no se libera sola: que el contrato termine no significa que el inquilino ya
// entregó, así que se avisa al administrador.
const expireContract = async (contract, isReplaced) => {
  const { count } = await prisma.contract.updateMany({
    where: { id: contract.id, status: 'ACTIVE' },
    data: { status: 'EXPIRED' },
  });
  if (count > 0 && !isReplaced) {
    await notifyAdmins(
      'CONTRACT_EXPIRED',
      contract.transferredTo.length > 0
        ? `Terminó el contrato de ${describe(contract)} por cambio de propiedad. Levanta el acta de devolución y liquida el depósito.`
        : `Terminó el contrato de ${describe(contract)}. Haz uno nuevo o libera la propiedad.`,
      `/contracts/${contract.id}`
    );
  }
  return count > 0;
};

/**
 * Revisión diaria de los contratos que llegan a su término: los de renovación automática se
 * prorrogan y generan sus rentas; los demás, y los que ya tienen quien los sustituya, se
 * cierran. Uno con renovación en borrador se queda como está hasta que se firme o se elimine.
 */
export const processContractTerms = async (today = mexicoToday()) => {
  const contracts = await prisma.contract.findMany({
    where: {
      status: 'ACTIVE',
      OR: [
        { endDate: { lt: today } },
        // La prórroga mes a mes se adelanta a lo más un mes y la anticipación.
        { autoRenewal: true, renewalPeriodMonths: 1, endDate: { lt: addDays(today, 31 + MONTHLY_LEAD_DAYS) } },
      ],
    },
    select: lifecycleSelect,
  });

  const result = { expired: 0, extended: 0 };
  for (const contract of contracts) {
    const isFinished = contract.endDate < today;
    const successor = await findSuccessor(prisma, contract);

    if (successor || !contract.autoRenewal) {
      if (isFinished && (await expireContract(contract, Boolean(successor)))) result.expired += 1;
    } else if (contract.renewedContracts.length > 0) {
      if (+contract.endDate === +addDays(today, -1)) {
        await notifyAdmins(
          'CONTRACT_EXPIRED',
          `Terminó el plazo del contrato de ${describe(contract)} y su renovación sigue en borrador. Fírmala o elimínala.`,
          `/contracts/${contract.renewedContracts[0].id}`
        );
      }
    } else if (await extendContract(contract, today)) {
      result.extended += 1;
    }
  }
  return result;
};

/** Registra el aviso de no continuar: el contrato terminará en su fecha en vez de prorrogarse. */
export const stopAutoRenewal = async (id) =>
  prisma.$transaction(async (tx) => {
    const { count } = await tx.contract.updateMany({
      where: { id, status: 'ACTIVE', autoRenewal: true },
      data: { autoRenewal: false },
    });
    if (count === 0) {
      throw { status: 409, message: 'Este contrato no tiene una renovación automática que detener' };
    }
    const contract = await tx.contract.findUnique({ where: { id }, select: lifecycleSelect });
    await recordAudit(tx, {
      action: 'RENEWAL_STOPPED',
      entityType: 'Contract',
      entityId: id,
      summary: `Detuvo la renovación automática del contrato de ${describe(contract)}`,
    });
  });
