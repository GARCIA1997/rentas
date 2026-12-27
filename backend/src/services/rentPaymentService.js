import { Prisma } from '@prisma/client';
import { prisma } from '../db/prisma.js';
import { generatePdfBuffer } from './pdfService.js';
import { buildReceiptHtml } from './receiptPdf.js';
import { addDays, mexicoToday } from '../utils/mexicoDate.js';
import { calculateLateFee } from '../utils/lateFee.js';
import { formatMoney } from '../utils/formatMoney.js';
import { recordAudit } from './auditService.js';
import { enqueue } from '../whatsapp/outbox.js';
import { isBackfilled, receiptMessage } from '../whatsapp/messages.js';

const includeRelations = {
  tenant: { select: { id: true, fullName: true, phone: true } },
  property: { select: { id: true, name: true, address: true, city: true } },
  contract: { select: { id: true, penaltyRules: true, status: true } },
  lateFee: { select: { id: true, amountDue: true, status: true } },
  proofs: {
    where: { status: 'PENDING' },
    select: { id: true, amount: true, paidAt: true, mimeType: true, createdAt: true },
  },
};

const includeDetail = {
  ...includeRelations,
  transactions: { orderBy: [{ paidAt: 'asc' }, { createdAt: 'asc' }] },
};

const describePayment = ({ amountDue, dueDate, tenant }) =>
  `${formatMoney(amountDue)} de ${tenant.fullName}, con vencimiento el ${new Date(dueDate).toLocaleDateString('es-MX', { timeZone: 'UTC' })}`;

const computeStatus = (isSettled, dueDate) => {
  if (isSettled) return 'PAID';
  return new Date(dueDate) < mexicoToday() ? 'OVERDUE' : 'PENDING';
};

// Bloquea la fila mientras dura la transacción: dos abonos simultáneos no pueden sumar más
// que el saldo.
const lockPayment = async (tx, id) => {
  await tx.$queryRaw`SELECT "id" FROM "RentPayment" WHERE "id" = ${id} FOR UPDATE`;
  const payment = await tx.rentPayment.findUnique({ where: { id }, include: includeDetail });
  if (!payment) {
    throw { status: 404, message: 'Pago no encontrado' };
  }
  return payment;
};

// Único lugar que escribe amountPaid, paidDate y status: los deriva de los abonos.
// paidDate sólo existe cuando el pago quedó liquidado; en ese momento se encola su recibo en la
// misma transacción, y `whatsappQueued` le dice a la app que ya no hace falta enviarlo a mano.
export const syncPayment = async (tx, id, { sendsReceipt = true } = {}) => {
  const { transactions, amountDue, dueDate, paymentMethod, status: previousStatus } = await tx.rentPayment.findUnique({
    where: { id },
    include: { transactions: { orderBy: [{ paidAt: 'asc' }, { createdAt: 'asc' }] } },
  });
  const amountPaid = transactions.reduce((sum, { amount }) => sum.plus(amount), new Prisma.Decimal(0));
  const isSettled = transactions.length > 0 && amountPaid.gte(amountDue);
  const last = transactions.at(-1);

  const payment = await tx.rentPayment.update({
    where: { id },
    data: {
      amountPaid,
      paidDate: isSettled ? last.paidAt : null,
      paymentMethod: last?.method ?? paymentMethod,
      status: computeStatus(isSettled, dueDate),
    },
    include: includeDetail,
  });

  const justSettled = isSettled && previousStatus !== 'PAID';
  if (!sendsReceipt || !justSettled || isBackfilled(payment.dueDate, payment.createdAt)) return payment;
  const queued = await enqueue([receiptMessage(payment)], tx);
  return { ...payment, whatsappQueued: queued > 0 };
};

// La liquidación del depósito es una foto de estos importes: se corrige deshaciéndola, no por partes.
const assertNotSettled = ({ paymentType, settlementId, transactions }) => {
  const isSettledDeposit = paymentType === 'DEPOSIT' && settlementId;
  if (isSettledDeposit || transactions.some((item) => item.settlementId)) {
    throw { status: 409, message: 'Este pago es parte de la liquidación del depósito. Deshazla desde el contrato para cambiarlo.' };
  }
};

const toPaidAt = (value) => {
  const today = mexicoToday();
  if (!value) return today;
  const paidAt = new Date(`${String(value).slice(0, 10)}T00:00:00.000Z`);
  if (paidAt > today) {
    throw { status: 400, message: 'La fecha del pago no puede ser futura' };
  }
  return paidAt;
};

/**
 * Registra un abono dentro de una transacción ya abierta. Sin `amount`, cubre todo el saldo.
 * Con `settlementId` lo cubre el depósito: no se envía recibo, porque no se recibió dinero.
 */
export const recordTransaction = async (
  tx,
  paymentId,
  { amount, method, paidAt, notes, createdBy, proofId, settlementId }
) => {
  const payment = await lockPayment(tx, paymentId);
  const balance = payment.amountDue.minus(payment.amountPaid);
  const received = amount === undefined ? balance : new Prisma.Decimal(amount).toDecimalPlaces(2);

  if (balance.lte(0)) {
    throw { status: 400, message: 'Este pago ya está liquidado' };
  }
  if (received.lte(0) || received.gt(balance)) {
    throw { status: 400, message: `El monto debe ser mayor a cero y no superar el saldo de $${balance.toFixed(2)}` };
  }

  await tx.paymentTransaction.create({
    data: {
      paymentId,
      amount: received,
      method: method ?? payment.paymentMethod,
      paidAt: toPaidAt(paidAt),
      notes,
      createdBy,
      proofId,
      settlementId,
    },
  });
  return syncPayment(tx, paymentId, { sendsReceipt: !settlementId });
};

const suggestLateFee = (payment) => {
  if (payment.paymentType !== 'RENT' || payment.lateFee) return null;
  return calculateLateFee({
    amountDue: payment.amountDue,
    dueDate: payment.dueDate,
    transactions: payment.transactions,
    percentage: payment.contract.penaltyRules?.latePaymentPercentage,
    until: payment.paidDate ?? mexicoToday(),
  });
};

export const listPayments = async () => {
  return prisma.rentPayment.findMany({ include: includeRelations, orderBy: { dueDate: 'desc' } });
};

export const getPayment = async (id) => {
  const payment = await prisma.rentPayment.findUnique({ where: { id }, include: includeDetail });
  if (!payment) {
    throw { status: 404, message: 'Pago no encontrado' };
  }
  return { ...payment, suggestedLateFee: suggestLateFee(payment) };
};

export const createPayment = async (data) => {
  const contract = await prisma.contract.findUnique({ where: { id: data.contractId } });
  if (!contract) {
    throw { status: 400, message: 'Contrato no encontrado' };
  }

  return prisma.rentPayment.create({
    data: {
      contractId: data.contractId,
      tenantId: contract.tenantId,
      propertyId: contract.propertyId,
      amountDue: data.amountDue,
      dueDate: new Date(data.dueDate),
      paymentMethod: data.paymentMethod ?? 'MANUAL',
      paymentType: data.paymentType ?? 'RENT',
      paymentNumber: data.paymentNumber,
      totalPaymentsInContract: data.totalPaymentsInContract,
      notes: data.notes,
      status: computeStatus(false, data.dueDate),
    },
    include: includeRelations,
  });
};

export const updatePayment = async (id, data) =>
  prisma.$transaction(async (tx) => {
    const existing = await lockPayment(tx, id);
    assertNotSettled(existing);
    if (data.amountDue !== undefined && existing.amountPaid.gt(data.amountDue)) {
      throw { status: 400, message: 'El monto no puede ser menor a lo ya abonado' };
    }

    await tx.rentPayment.update({
      where: { id },
      data: {
        amountDue: data.amountDue,
        dueDate: data.dueDate ? new Date(data.dueDate) : undefined,
        paymentMethod: data.paymentMethod,
        paymentType: data.paymentType,
        notes: data.notes,
      },
    });
    const isNewAmount = data.amountDue !== undefined && !existing.amountDue.equals(data.amountDue);
    const isNewDate = data.dueDate && +new Date(data.dueDate) !== +existing.dueDate;
    if (isNewAmount || isNewDate) {
      const after = {
        ...existing,
        amountDue: data.amountDue ?? existing.amountDue,
        dueDate: data.dueDate ?? existing.dueDate,
      };
      await recordAudit(tx, {
        action: 'PAYMENT_CHANGED',
        entityType: 'RentPayment',
        entityId: id,
        summary: `Cambió el cobro de ${describePayment(existing)}. Quedó en ${describePayment(after)}`,
      });
    }
    return syncPayment(tx, id);
  });

export const deletePayment = async (id) => {
  const payment = await getPayment(id);
  if (payment.transactions.length > 0) {
    throw { status: 400, message: 'Este pago tiene abonos registrados. Reviértelos antes de eliminarlo.' };
  }
  await prisma.$transaction(async (tx) => {
    await tx.rentPayment.delete({ where: { id } });
    await recordAudit(tx, {
      action: 'DELETED',
      entityType: 'RentPayment',
      entityId: id,
      summary: `Eliminó el cobro de ${describePayment(payment)}`,
    });
  });
};

export const addTransaction = async (id, data, userId) =>
  prisma.$transaction((tx) => recordTransaction(tx, id, { ...data, createdBy: userId }));

export const markAsPaid = async (id, paymentMethod, userId) =>
  prisma.$transaction((tx) => recordTransaction(tx, id, { method: paymentMethod, createdBy: userId }));

/** Quita un abono, o todos si no se indica cuál. */
export const removeTransactions = async (id, transactionId) =>
  prisma.$transaction(async (tx) => {
    const payment = await lockPayment(tx, id);
    const removed = payment.transactions.filter((item) => !transactionId || item.id === transactionId);
    assertNotSettled({ ...payment, transactions: removed });
    const { count } = await tx.paymentTransaction.deleteMany({
      where: { paymentId: id, ...(transactionId && { id: transactionId }) },
    });
    if (transactionId && count === 0) {
      throw { status: 404, message: 'Abono no encontrado' };
    }
    if (count > 0) {
      const amount = removed.reduce((sum, item) => sum + Number(item.amount), 0);
      await recordAudit(tx, {
        action: 'PAYMENT_REVERTED',
        entityType: 'RentPayment',
        entityId: id,
        summary: `Revirtió ${formatMoney(amount)} abonados al cobro de ${describePayment(payment)}`,
      });
    }
    return syncPayment(tx, id);
  });

// El recargo es un cobro aparte y lo decide el administrador: la renta original conserva su
// monto y su recibo, y condonarlo es simplemente eliminar ese cobro.
export const chargeLateFee = async (id, amount) =>
  prisma.$transaction(async (tx) => {
    const payment = await lockPayment(tx, id);
    if (payment.paymentType !== 'RENT') {
      throw { status: 400, message: 'El recargo por mora sólo aplica a rentas' };
    }
    if (payment.lateFee) {
      throw { status: 400, message: 'Esta renta ya tiene un recargo' };
    }
    const suggested = suggestLateFee(payment);
    if (!suggested) {
      throw { status: 400, message: 'Esta renta no tiene mora, o su contrato no pactó un recargo' };
    }

    return tx.rentPayment.create({
      data: {
        contractId: payment.contractId,
        tenantId: payment.tenantId,
        propertyId: payment.propertyId,
        amountDue: amount ?? suggested.amount,
        dueDate: mexicoToday(),
        paymentMethod: 'MANUAL',
        paymentType: 'EXTRA',
        notes: `Recargo por mora (${suggested.percentage}% mensual, ${suggested.months} ${suggested.months === 1 ? 'mes' : 'meses'})`,
        lateFeeForId: id,
      },
      include: includeRelations,
    });
  });

/** Recibo de lo cobrado hasta hoy: de un pago liquidado o, con saldo pendiente, de sus abonos. */
export const generateReceiptPdf = async (id) => {
  const payment = await prisma.rentPayment.findUnique({
    where: { id },
    include: {
      ...includeDetail,
      contract: { select: { representative: { select: { fullName: true, position: true } } } },
    },
  });
  if (!payment) {
    throw { status: 404, message: 'Pago no encontrado' };
  }
  if (payment.transactions.length === 0) {
    throw { status: 400, message: 'Todavía no hay nada cobrado de este pago' };
  }
  return generatePdfBuffer(buildReceiptHtml(payment));
};

// Pagos vencidos: dueDate en el pasado y no pagados. No se filtra por status === 'OVERDUE'
// porque status sólo se recalcula al escribir el registro (ver computeStatus) y un pago sin
// tocar sigue en PENDING después de vencer.
export const getOverduePayments = async () => {
  return prisma.rentPayment.findMany({
    where: {
      dueDate: { lt: mexicoToday() },
      status: { not: 'PAID' }
    },
    include: includeRelations,
    orderBy: { dueDate: 'asc' }
  });
};

// Get payments due within N days (default: 7 days)
export const getUpcomingPayments = async (daysAhead = 7) => {
  const today = mexicoToday();

  return prisma.rentPayment.findMany({
    where: {
      AND: [
        { dueDate: { gte: today, lte: addDays(today, daysAhead) } },
        { status: { not: 'PAID' } }
      ]
    },
    include: includeRelations,
    orderBy: { dueDate: 'asc' }
  });
};

const formatDay = (date) => new Date(date).toLocaleDateString('es-MX', { timeZone: 'UTC' });

export const generatePaymentsCSV = async () => {
  const payments = await prisma.rentPayment.findMany({
    include: includeRelations,
    orderBy: { dueDate: 'asc' }
  });

  const headers = ['Inquilino', 'Propiedad', 'Tipo de Pago', 'Monto', 'Abonado', 'Fecha de Vencimiento', 'Fecha de Pago', 'Método de Pago', 'Estado'];

  const rows = payments.map(p => [
    p.tenant?.fullName || '',
    p.property?.name || '',
    p.paymentType || 'RENT',
    p.amountDue,
    p.amountPaid,
    formatDay(p.dueDate),
    p.paidDate ? formatDay(p.paidDate) : '',
    p.paymentMethod || '',
    p.status
  ]);

  const csvContent = [
    headers,
    ...rows
  ]
    .map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    .join('\n');

  return '﻿' + csvContent; // Add BOM for Excel UTF-8 support
};
