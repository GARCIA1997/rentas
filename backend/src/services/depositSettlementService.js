import { prisma } from '../db/prisma.js';
import { settleDeposit, splitRefund } from '../utils/depositSettlement.js';
import { formatMoney } from '../utils/formatMoney.js';
import { addDays, mexicoToday } from '../utils/mexicoDate.js';
import { recordAudit } from './auditService.js';
import { contractChain } from './contractChain.js';
import { lockProperties } from './contractLock.js';
import { buildSettlementHtml } from './depositSettlementPdf.js';
import { getMyTenant } from './meService.js';
import { notifyUsers } from './notificationService.js';
import { formatDate, generatePdfBuffer } from './pdfService.js';
import { recordTransaction, syncPayment } from './rentPaymentService.js';

// Plazo de la cláusula estándar de depósito (deposit_return_text en pdfService.js).
const REFUND_DAYS = 30;

const notFound = { status: 404, message: 'Este contrato no tiene una liquidación del depósito' };

const contractSelect = {
  id: true,
  tenantId: true,
  propertyId: true,
  status: true,
  endDate: true,
  depositAmount: true,
  depositReturnPolicy: true,
  tenant: { select: { fullName: true, userId: true } },
  property: { select: { name: true, address: true, city: true, status: true } },
  representative: { select: { fullName: true } },
  handovers: { where: { type: 'DEVOLUCION', closedAt: { not: null } } },
  renewedContracts: { where: { status: 'DRAFT' }, select: { id: true } },
  transferredTo: {
    where: { status: { not: 'CANCELLED' } },
    select: {
      id: true,
      tenantId: true,
      propertyId: true,
      status: true,
      startDate: true,
      depositAmount: true,
      property: { select: { name: true } },
      rentPayments: { where: { paymentType: 'DEPOSIT' }, select: { id: true, amountDue: true, amountPaid: true, settlementId: true } },
    },
  },
  settlement: true,
};

const findContract = async (client, id) => {
  const contract = await client.contract.findUnique({ where: { id }, select: contractSelect });
  if (!contract) throw { status: 404, message: 'Ese contrato ya no existe' };
  return contract;
};

const describe = ({ tenant, property }) => `${tenant.fullName} en ${property.name}`;
const toDay = (date) => date.toISOString().slice(0, 10);

const conceptOf = ({ paymentType, lateFeeForId, dueDate, notes }) => {
  if (paymentType === 'RENT') return `Renta del ${formatDate(dueDate)}`;
  return lateFeeForId ? 'Recargo por mora' : notes || 'Cargo extra';
};

const present = ({ settlement, handovers, depositReturnPolicy }) => {
  const lines = settlement.lines;
  return {
    ...settlement,
    remainingDebt: settleDeposit(settlement.depositHeld, lines).remainingDebt,
    // Un contrato con política propia puede haber pactado otro plazo.
    refundDueDate: depositReturnPolicy?.description ? null : addDays(handovers[0].date, REFUND_DAYS),
  };
};

/** El contrato de la nueva propiedad, si puede recibir lo que sobre de este depósito. */
const transferTarget = ({ transferredTo: [next] }) => {
  if (next?.status !== 'ACTIVE' || Number(next.depositAmount) === 0) return null;
  const [deposit] = next.rentPayments;
  const pending = deposit ? deposit.amountDue.minus(deposit.amountPaid) : next.depositAmount;
  return { ...next, deposit, pending: Number(pending) };
};

/**
 * Estado de cuenta al devolver el inmueble, de toda la cadena de renovaciones. `blockers` son
 * decisiones sobre dinero que la app no puede tomar sola y hay que resolver antes.
 */
const buildStatement = async (client, contract) => {
  const [handover] = contract.handovers;
  if (!handover) throw { status: 400, message: 'Cierra primero el acta de devolución' };

  const contractIds = [];
  for await (const { id } of contractChain(client, contract.id)) contractIds.push(id);
  const payments = await client.rentPayment.findMany({
    where: { contractId: { in: contractIds } },
    include: { proofs: { where: { status: 'PENDING' }, select: { id: true } } },
    orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
  });

  const deposits = payments.filter(({ paymentType }) => paymentType === 'DEPOSIT');
  // En un cambio de propiedad la renta se debe hasta el día previo al nuevo contrato, aunque las
  // llaves se entreguen antes: al firmarlo ya se descontaron los días sin usar.
  const [next] = contract.transferredTo;
  const lastRentDay = next ? addDays(next.startDate, -1) : handover.date;
  const isAfterReturn = ({ paymentType, dueDate }) => paymentType === 'RENT' && dueDate > lastRentDay;
  const unpaid = payments.filter(({ paymentType, status }) => paymentType !== 'DEPOSIT' && status !== 'PAID');
  const futureRents = payments.filter((payment) => isAfterReturn(payment));
  const debts = unpaid.filter((payment) => !isAfterReturn(payment));

  const blockers = [];
  if (contract.renewedContracts.length > 0) {
    blockers.push('Este contrato tiene una renovación en borrador. Elimínala antes de liquidar.');
  }
  if (next?.status === 'DRAFT') {
    blockers.push(`El cambio a ${next.property.name} sigue en borrador. Fírmalo o elimínalo antes de liquidar.`);
  }
  for (const rent of futureRents.filter(({ status, amountPaid }) => status !== 'PAID' && amountPaid.gt(0))) {
    blockers.push(
      `La ${conceptOf(rent).toLowerCase()} vence después de la salida y tiene un abono de ${formatMoney(rent.amountPaid)}. Reviértelo en Pagos antes de liquidar.`
    );
  }
  if (debts.some(({ proofs }) => proofs.length > 0)) {
    blockers.push('Hay un comprobante de pago por revisar. Apruébalo o recházalo en Pagos.');
  }

  const target = transferTarget(contract);
  const deduction = Number(handover.depositDeduction ?? 0);
  const statement = {
    returnDate: handover.date,
    depositAgreed: contract.depositAmount,
    // null: la app no tiene registro del depósito y el administrador debe decir cuánto recibió.
    depositHeld: deposits.length > 0 ? deposits.reduce((sum, { amountPaid }) => sum + Number(amountPaid), 0) : null,
    // Parte del depósito que nunca se registró como recibida.
    depositBalance: deposits.reduce((sum, { amountDue, amountPaid }) => sum + Number(amountDue.minus(amountPaid)), 0),
    debts: debts.map((payment) => ({
      paymentId: payment.id,
      concept: conceptOf(payment),
      amount: Number(payment.amountDue.minus(payment.amountPaid)),
    })),
    suggestedDeductions: deduction > 0 ? [{ concept: handover.deductionReason, amount: deduction }] : [],
    // Rentas ya pagadas de fechas posteriores a la salida: no se devuelven solas.
    prepaidRent: futureRents
      .filter(({ status }) => status === 'PAID')
      .reduce((sum, { amountPaid }) => sum + Number(amountPaid), 0),
    voidedRents: futureRents.filter(({ status }) => status !== 'PAID').length,
    transfer: target && { contractId: target.id, property: target.property.name, pending: target.pending },
    blockers,
  };
  return { statement, deposits, voidedRentIds: futureRents.filter(({ status }) => status !== 'PAID').map(({ id }) => id) };
};

export const getSettlement = async (contractId) => {
  const contract = await findContract(prisma, contractId);
  const base = { contract: { id: contract.id, status: contract.status, tenant: contract.tenant.fullName, property: contract.property.name } };
  if (contract.settlement) return { ...base, settlement: present(contract), statement: null };

  const { statement } = await buildStatement(prisma, contract);
  return { ...base, settlement: null, statement };
};

// El mismo candado que la firma y la prórroga: ninguna corre mientras se cierran las cuentas.
const lockContract = async (tx, id) => {
  await lockProperties(tx, id);
  return findContract(tx, id);
};

// EXPIRED y no CANCELLED: lo que el depósito no cubrió se sigue cobrando.
const endContract = async (tx, contract, returnDate) => {
  if (contract.status === 'ACTIVE') {
    await tx.contract.update({
      where: { id: contract.id },
      data: { status: 'EXPIRED', ...(contract.endDate > returnDate && { endDate: returnDate }) },
    });
  }
  const stillRented = await tx.contract.count({ where: { propertyId: contract.propertyId, status: 'ACTIVE' } });
  if (stillRented === 0) {
    await tx.property.updateMany({ where: { id: contract.propertyId, status: 'OCUPADA' }, data: { status: 'LIBRE' } });
  }
};

// Lo que no se recibió del depósito deja de ser un cobro pendiente: ya no hay qué garantizar.
const closeDeposits = async (tx, deposits, settlementId) => {
  for (const { id, amountPaid } of deposits) {
    if (amountPaid.isZero()) {
      await tx.rentPayment.delete({ where: { id } });
    } else {
      await tx.rentPayment.update({ where: { id }, data: { amountDue: amountPaid, settlementId } });
      await syncPayment(tx, id, { sendsReceipt: false });
    }
  }
};

/**
 * Deja registrado el depósito de la nueva propiedad y le abona lo que se traspasa. Lo que falte
 * queda por cobrar. No es dinero nuevo: por eso el abono lleva el método DEPOSITO.
 */
const fundNextDeposit = async (tx, target, { amount, createdBy, settlementId }) => {
  const today = mexicoToday();
  const deposit =
    target.deposit ??
    (await tx.rentPayment.create({
      data: {
        contractId: target.id,
        tenantId: target.tenantId,
        propertyId: target.propertyId,
        amountDue: target.depositAmount,
        dueDate: target.startDate > today ? target.startDate : today,
        paymentMethod: 'MANUAL',
        paymentType: 'DEPOSIT',
      },
    }));
  if (amount > 0) await recordTransaction(tx, deposit.id, { amount, method: 'DEPOSITO', createdBy, settlementId });
};

/**
 * Cierra las cuentas del contrato: cobra los descuentos, los cubre junto con los adeudos usando
 * el depósito, termina el contrato y libera la propiedad. `expectedRefund` es lo que vio el
 * administrador; si entretanto cambió algún pago, no se liquida con otro importe.
 * `waivesDepositBalance` confirma que lo que falta del depósito no se recibió, y
 * `transfersDeposit` pasa lo que sobre al contrato de la nueva propiedad en vez de devolverlo.
 */
export const createSettlement = async (
  contractId,
  { depositHeld, deductions, expectedRefund, waivesDepositBalance, transfersDeposit },
  userId
) => {
  const contract = await prisma.$transaction(async (tx) => {
    const locked = await lockContract(tx, contractId);
    if (locked.settlement) throw { status: 409, message: 'El depósito de este contrato ya se liquidó' };
    const { statement, deposits, voidedRentIds } = await buildStatement(tx, locked);
    if (statement.blockers.length > 0) throw { status: 409, message: statement.blockers[0] };
    if (statement.depositBalance > 0 && !waivesDepositBalance) {
      throw { status: 409, message: `Faltan ${formatMoney(statement.depositBalance)} del depósito por registrar. Regístralos en Pagos o confirma que no los recibiste.` };
    }

    const held = statement.depositHeld ?? depositHeld;
    if (held === undefined) {
      throw { status: 400, field: 'depositHeld', message: 'Indica cuánto recibiste de depósito' };
    }
    const result = settleDeposit(held, [...statement.debts, ...deductions]);
    const target = transferTarget(locked);
    if (transfersDeposit && !target) {
      throw { status: 409, message: 'No hay un contrato vigente en otra propiedad al cual pasar el depósito' };
    }
    const { transferred, refund } = splitRefund(result.refund, transfersDeposit ? target.pending : 0);
    if (refund !== Number(expectedRefund)) {
      throw { status: 409, message: 'Los pagos de este contrato cambiaron. Revisa de nuevo el resultado antes de liquidar.' };
    }

    const settlement = await tx.depositSettlement.create({
      data: {
        contractId,
        depositHeld: held,
        appliedAmount: result.applied,
        transferredAmount: transferred,
        refundAmount: refund,
        lines: result.lines.map(({ concept, amount, applied }) => ({ concept, amount, applied })),
        createdBy: userId,
      },
    });
    for (const line of result.lines) {
      const paymentId = line.paymentId ?? (await chargeDeduction(tx, locked, line, settlement.id)).id;
      if (line.applied > 0) {
        await recordTransaction(tx, paymentId, {
          amount: line.applied,
          method: 'DEPOSITO',
          createdBy: userId,
          settlementId: settlement.id,
        });
      }
    }
    if (target) await fundNextDeposit(tx, target, { amount: transferred, createdBy: userId, settlementId: settlement.id });
    await closeDeposits(tx, deposits, settlement.id);
    await tx.rentPayment.deleteMany({ where: { id: { in: voidedRentIds } } });
    await endContract(tx, locked, statement.returnDate);

    await recordAudit(tx, {
      action: 'DEPOSIT_SETTLED',
      entityType: 'Contract',
      entityId: contractId,
      summary: `Liquidó el depósito de ${describe(locked)}: recibido ${formatMoney(held)}, descontado ${formatMoney(result.applied)}, ${transferred > 0 ? `traspasado a ${target.property.name} ${formatMoney(transferred)}, ` : ''}por devolver ${formatMoney(result.refund)}`,
    });
    return locked;
  });

  await notifyTenant(contract, 'CONTRACT_EXPIRED', `Se liquidó el depósito de ${contract.property.name}. Puedes descargar el detalle en Mi renta.`);
  return getSettlement(contractId);
};

const chargeDeduction = (tx, contract, { concept, amount }, settlementId) =>
  tx.rentPayment.create({
    data: {
      contractId: contract.id,
      tenantId: contract.tenantId,
      propertyId: contract.propertyId,
      amountDue: amount,
      dueDate: mexicoToday(),
      paymentMethod: 'MANUAL',
      paymentType: 'EXTRA',
      notes: concept,
      settlementId,
    },
  });

const notifyTenant = async ({ tenant }, type, message) => {
  if (tenant.userId) await notifyUsers([tenant.userId], type, message, '/profile');
};

/**
 * Deshace los importes para corregirlos. El contrato sigue terminado y la propiedad libre: el
 * inmueble ya se devolvió, y eso no cambia por haber sumado mal. El depósito de la nueva
 * propiedad se queda como cobro pendiente, listo para volver a recibir el traspaso.
 */
export const deleteSettlement = async (contractId) =>
  prisma.$transaction(async (tx) => {
    const contract = await lockContract(tx, contractId);
    const { settlement } = contract;
    if (!settlement) throw notFound;
    if (settlement.refundedAt) {
      throw { status: 409, message: 'La devolución del dinero ya está registrada. Quítala antes de deshacer la liquidación.' };
    }

    const transactions = await tx.paymentTransaction.findMany({
      where: { settlementId: settlement.id },
      select: { paymentId: true, payment: { select: { paymentType: true, settlementId: true } } },
    });
    if (transactions.some(({ payment }) => payment.paymentType === 'DEPOSIT' && payment.settlementId)) {
      throw { status: 409, message: 'El depósito traspasado ya se liquidó en el contrato de la nueva propiedad. Deshaz primero esa liquidación.' };
    }
    await tx.paymentTransaction.deleteMany({ where: { settlementId: settlement.id } });

    const deductions = await tx.rentPayment.findMany({
      where: { settlementId: settlement.id, paymentType: 'EXTRA' },
      select: { id: true, _count: { select: { transactions: true, proofs: { where: { status: 'PENDING' } } } } },
    });
    if (deductions.some(({ _count }) => _count.transactions > 0 || _count.proofs > 0)) {
      throw { status: 409, message: 'El inquilino ya pagó parte de un descuento. Revierte ese abono en Pagos antes de deshacer la liquidación.' };
    }
    const deductionIds = deductions.map(({ id }) => id);
    await tx.rentPayment.deleteMany({ where: { id: { in: deductionIds } } });
    for (const { paymentId } of transactions) {
      if (!deductionIds.includes(paymentId)) await syncPayment(tx, paymentId);
    }

    await tx.depositSettlement.delete({ where: { id: settlement.id } });
    await recordAudit(tx, {
      action: 'DEPOSIT_SETTLEMENT_REVERTED',
      entityType: 'Contract',
      entityId: contractId,
      summary: `Deshizo la liquidación del depósito de ${describe(contract)}, con ${formatMoney(settlement.refundAmount)} por devolver`,
    });
  });

/** Registra que el dinero ya se entregó al inquilino. */
export const addRefund = async (contractId, { refundedAt, method, notes }) => {
  const contract = await findContract(prisma, contractId);
  const { settlement } = contract;
  if (!settlement) throw notFound;
  if (Number(settlement.refundAmount) === 0) throw { status: 400, message: 'No hay dinero que devolver' };
  if (refundedAt.slice(0, 10) > toDay(mexicoToday())) {
    throw { status: 400, field: 'refundedAt', message: 'La fecha no puede ser futura' };
  }

  await prisma.$transaction(async (tx) => {
    const { count } = await tx.depositSettlement.updateMany({
      where: { id: settlement.id, refundedAt: null },
      data: { refundedAt: new Date(`${refundedAt.slice(0, 10)}T00:00:00.000Z`), refundMethod: method, refundNotes: notes || null },
    });
    if (count === 0) throw { status: 409, message: 'La devolución ya estaba registrada o la liquidación cambió' };
    await recordAudit(tx, {
      action: 'DEPOSIT_REFUNDED',
      entityType: 'Contract',
      entityId: contractId,
      summary: `Registró la devolución de ${formatMoney(settlement.refundAmount)} del depósito de ${describe(contract)}`,
    });
  });
  await notifyTenant(contract, 'PAYMENT_CONFIRMED', `Se registró la devolución de tu depósito por ${formatMoney(settlement.refundAmount)}.`);
  return getSettlement(contractId);
};

export const removeRefund = async (contractId) => {
  const contract = await findContract(prisma, contractId);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.depositSettlement.updateMany({
      where: { contractId, refundedAt: { not: null } },
      data: { refundedAt: null, refundMethod: null, refundNotes: null },
    });
    if (count === 0) throw { status: 404, message: 'No hay una devolución registrada' };
    await recordAudit(tx, {
      action: 'DEPOSIT_REFUND_REMOVED',
      entityType: 'Contract',
      entityId: contractId,
      summary: `Quitó el registro de la devolución del depósito de ${describe(contract)}`,
    });
  });
  return getSettlement(contractId);
};

export const getSettlementPdf = async (contractId) => {
  const contract = await findContract(prisma, contractId);
  if (!contract.settlement) throw notFound;
  return generatePdfBuffer(
    buildSettlementHtml({ settlement: present(contract), contract, returnDate: contract.handovers[0].date })
  );
};

export const getMySettlementPdf = async (userId, contractId) => {
  const tenant = await getMyTenant(userId);
  const count = await prisma.depositSettlement.count({ where: { contractId, contract: { tenantId: tenant.id } } });
  if (count === 0) throw notFound;
  return getSettlementPdf(contractId);
};
