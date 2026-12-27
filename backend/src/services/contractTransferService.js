import { prisma } from '../db/prisma.js';
import { formatMoney } from '../utils/formatMoney.js';
import { addDays, mexicoToday } from '../utils/mexicoDate.js';
import { unusedRent } from '../utils/rentCredit.js';
import { recordAudit } from './auditService.js';
import { formatDate } from './pdfService.js';

/** Cambio de propiedad que ya se firmó. En borrador, el contrato anterior sigue como si nada. */
export const signedTransfer = { signedAt: { not: null }, status: { not: 'CANCELLED' } };
export const notTransferred = { transferredTo: { none: signedTransfer } };

const previousSelect = {
  id: true,
  tenantId: true,
  propertyId: true,
  status: true,
  startDate: true,
  endDate: true,
  monthlyRent: true,
  autoRenewal: true,
  tenant: { select: { fullName: true } },
  property: { select: { name: true } },
  settlement: { select: { id: true } },
  renewedContracts: { where: { status: { not: 'CANCELLED' } }, select: { status: true } },
  transferredTo: { where: { status: { not: 'CANCELLED' } }, select: { id: true } },
};

/**
 * Valida que el inquilino pueda pasar de `transferredFromId` al contrato indicado. Se revisa al
 * crear el borrador y otra vez al firmarlo, porque entretanto pudo cambiar cualquiera de los dos.
 */
export const assertTransferable = async (client, { id, transferredFromId, tenantId, propertyId, startDate }) => {
  const previous = await client.contract.findUnique({ where: { id: transferredFromId }, select: previousSelect });
  if (!previous) throw { status: 400, message: 'El contrato anterior ya no existe' };
  if (previous.tenantId !== tenantId) {
    throw { status: 400, field: 'tenantId', message: 'El cambio de propiedad debe ser del mismo inquilino' };
  }
  if (previous.propertyId === propertyId) {
    throw { status: 400, field: 'propertyId', message: 'Elige una propiedad distinta a la actual' };
  }
  if (!['ACTIVE', 'EXPIRED'].includes(previous.status)) {
    throw { status: 409, message: 'Sólo se puede cambiar de propiedad desde un contrato firmado que no esté cancelado' };
  }
  if (previous.settlement) {
    throw { status: 409, message: 'El depósito del contrato anterior ya se liquidó. Haz un contrato nuevo.' };
  }
  if (previous.renewedContracts.length > 0) {
    const isDraft = previous.renewedContracts.every(({ status }) => status === 'DRAFT');
    throw {
      status: 409,
      message: isDraft
        ? 'El contrato anterior tiene una renovación en borrador. Elimínala antes de cambiar de propiedad.'
        : 'El contrato anterior ya se renovó. Haz el cambio desde el contrato vigente.',
    };
  }
  if (previous.transferredTo.some((other) => other.id !== id)) {
    throw { status: 409, message: 'Este inquilino ya tiene un cambio de propiedad desde ese contrato' };
  }
  if (startDate <= previous.startDate) {
    throw { status: 400, field: 'startDate', message: `El cambio debe ser posterior al ${formatDate(previous.startDate)}, inicio del contrato anterior` };
  }
  // Terminarlo antes del cambio dejaría sin cobrar las rentas que todavía iba a generar su prórroga.
  if (previous.status === 'ACTIVE' && previous.autoRenewal && startDate > addDays(previous.endDate, 1)) {
    throw {
      status: 409,
      field: 'startDate',
      message: `El contrato anterior se prorroga por periodos y el actual termina el ${formatDate(previous.endDate)}. El cambio puede ser a más tardar al día siguiente.`,
    };
  }
  return previous;
};

const planClosure = async (client, contract) => {
  const previous = await assertTransferable(client, contract);
  const rents = await client.rentPayment.findMany({
    where: { contractId: previous.id, paymentType: 'RENT' },
    include: { lateFee: { select: { amountPaid: true } }, proofs: { where: { status: 'PENDING' }, select: { id: true } } },
  });
  const isAfterMove = ({ dueDate }) => dueDate >= contract.startDate;
  const voided = rents.filter(isAfterMove);
  const lastDay = addDays(contract.startDate, -1);

  const hasMoney = ({ amountPaid, lateFee }) => amountPaid.gt(0) || lateFee?.amountPaid.gt(0);
  const blockers = [];
  if (voided.some(hasMoney)) {
    blockers.push(`Hay rentas de ${previous.property.name} con pagos y fecha posterior al cambio. Reviértelos en Pagos y regístralos en el contrato nuevo.`);
  }
  if (voided.some(({ proofs }) => proofs.length > 0)) {
    blockers.push(`Hay un comprobante por revisar de una renta de ${previous.property.name} posterior al cambio. Recházalo en Pagos.`);
  }

  return {
    previous,
    voided,
    blockers,
    endDate: previous.endDate < lastDay ? previous.endDate : lastDay,
    suggestedCredit: unusedRent({ ...previous, rents: rents.filter((rent) => !isAfterMove(rent)), moveDate: contract.startDate }),
  };
};

/** Lo que pasará con el contrato anterior al firmar el nuevo. */
export const previewTransfer = async (id) => {
  const contract = await prisma.contract.findUnique({ where: { id } });
  if (!contract?.transferredFromId || contract.signedAt) {
    throw { status: 404, message: 'Este contrato no tiene un cambio de propiedad por firmar' };
  }
  const { previous, voided, blockers, endDate, suggestedCredit } = await planClosure(prisma, contract);
  return { property: previous.property.name, endDate, voidedRents: voided.length, suggestedCredit, blockers };
};

/**
 * Termina el contrato anterior el día previo al cambio y elimina sus rentas posteriores. No libera
 * la propiedad ni toca el depósito: eso es de la liquidación, con el acta de devolución. Devuelve
 * el descuento para las primeras rentas del contrato nuevo.
 */
export const closePreviousContract = async (tx, contract, rentCredit) => {
  const { previous, voided, blockers, endDate, suggestedCredit } = await planClosure(tx, contract);
  if (blockers.length > 0) throw { status: 409, message: blockers[0] };

  const credit = rentCredit ?? suggestedCredit;
  if (credit >= Number(contract.monthlyRent) * contract.durationMonths) {
    throw { status: 400, field: 'rentCredit', message: 'El descuento debe ser menor que el total de las rentas del contrato' };
  }

  const { count } = await tx.rentPayment.deleteMany({
    where: { id: { in: voided.map(({ id }) => id) }, amountPaid: 0 },
  });
  if (count !== voided.length) {
    throw { status: 409, message: 'Los pagos del contrato anterior cambiaron. Vuelve a intentarlo.' };
  }

  await tx.contract.update({
    where: { id: previous.id },
    data: {
      endDate,
      autoRenewal: false,
      ...(endDate < mexicoToday() && { status: 'EXPIRED' }),
    },
  });
  await recordAudit(tx, {
    action: 'TRANSFERRED',
    entityType: 'Contract',
    entityId: previous.id,
    summary: `Cambió a ${previous.tenant.fullName} de ${previous.property.name} a ${contract.property.name} el ${formatDate(contract.startDate)}, con ${formatMoney(credit)} de descuento por días ya cobrados`,
  });
  return credit;
};
