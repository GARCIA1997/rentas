import { prisma } from '../db/prisma.js';
import { buildReceiptHtml, generatePdfBuffer } from './pdfService.js';
import { enqueue } from '../whatsapp/outbox.js';
import { isBackfilled, receiptMessage } from '../whatsapp/messages.js';

const includeRelations = {
  tenant: { select: { id: true, fullName: true, phone: true } },
  property: { select: { id: true, name: true, address: true, city: true } },
  contract: { select: { id: true, penaltyRules: true, status: true } },
};

const computeStatus = (amountDue, amountPaid, dueDate, paidDate) => {
  if (paidDate && Number(amountPaid) >= Number(amountDue)) {
    return 'PAID';
  }
  if (new Date(dueDate) < new Date()) {
    return 'OVERDUE';
  }
  return 'PENDING';
};

export const listPayments = async () => {
  return prisma.rentPayment.findMany({ include: includeRelations, orderBy: { dueDate: 'desc' } });
};

export const getPayment = async (id) => {
  const payment = await prisma.rentPayment.findUnique({ where: { id }, include: includeRelations });
  if (!payment) {
    throw { status: 404, message: 'Payment not found' };
  }
  return payment;
};

export const createPayment = async (data) => {
  const contract = await prisma.contract.findUnique({ where: { id: data.contractId } });
  if (!contract) {
    throw { status: 400, message: 'Contract not found' };
  }

  const amountPaid = data.amountPaid ?? 0;
  const paidDate = data.paidDate ? new Date(data.paidDate) : null;

  return prisma.rentPayment.create({
    data: {
      contractId: data.contractId,
      tenantId: contract.tenantId,
      propertyId: contract.propertyId,
      amountDue: data.amountDue,
      amountPaid,
      dueDate: new Date(data.dueDate),
      paidDate,
      paymentMethod: data.paymentMethod ?? 'MANUAL',
      paymentType: data.paymentType ?? 'RENT',
      paymentNumber: data.paymentNumber,
      totalPaymentsInContract: data.totalPaymentsInContract,
      notes: data.notes,
      status: computeStatus(data.amountDue, amountPaid, data.dueDate, paidDate),
    },
    include: includeRelations,
  });
};

// Guarda el cambio y, si con él el pago quedó liquidado, encola su recibo en la misma
// transacción. `whatsappQueued` le dice a la app que ya no hace falta enviarlo a mano.
const saveAndQueueReceipt = (existing, data) =>
  prisma.$transaction(async (tx) => {
    const payment = await tx.rentPayment.update({ where: { id: existing.id }, data, include: includeRelations });
    const justPaid = existing.status !== 'PAID' && payment.status === 'PAID';
    if (!justPaid || isBackfilled(payment.dueDate, payment.createdAt)) return payment;
    const queued = await enqueue([receiptMessage(payment)], tx);
    return { ...payment, whatsappQueued: queued > 0 };
  });

export const updatePayment = async (id, data) => {
  const existing = await getPayment(id);

  const amountDue = data.amountDue ?? existing.amountDue;
  const amountPaid = data.amountPaid ?? existing.amountPaid;
  const dueDate = data.dueDate ?? existing.dueDate;
  const paidDate = data.paidDate !== undefined ? (data.paidDate ? new Date(data.paidDate) : null) : existing.paidDate;

  return saveAndQueueReceipt(existing, {
    amountDue,
    amountPaid,
    dueDate: new Date(dueDate),
    paidDate,
    paymentMethod: data.paymentMethod,
    paymentType: data.paymentType,
    notes: data.notes,
    status: computeStatus(amountDue, amountPaid, dueDate, paidDate),
  });
};

export const deletePayment = async (id) => {
  await getPayment(id);
  await prisma.rentPayment.delete({ where: { id } });
};

export const markAsPaid = async (id, paymentMethod) => {
  const existing = await getPayment(id);
  const paidDate = new Date();

  return saveAndQueueReceipt(existing, {
    amountPaid: existing.amountDue,
    paidDate,
    paymentMethod: paymentMethod ?? existing.paymentMethod,
    status: 'PAID',
  });
};

export const generateReceiptPdf = async (id) => {
  const payment = await getPayment(id);

  if (payment.status !== 'PAID') {
    throw { status: 400, message: 'Receipt can only be generated for paid payments' };
  }

  const html = buildReceiptHtml(payment);
  return generatePdfBuffer(html);
};

// Pagos vencidos: dueDate en el pasado y no pagados. No se filtra por status === 'OVERDUE'
// porque status sólo se recalcula al escribir el registro (ver computeStatus) y un pago sin
// tocar sigue en PENDING después de vencer.
export const getOverduePayments = async () => {
  const now = new Date();
  return prisma.rentPayment.findMany({
    where: {
      dueDate: { lt: now },
      status: { not: 'PAID' }
    },
    include: includeRelations,
    orderBy: { dueDate: 'asc' }
  });
};

// Get payments due within N days (default: 7 days)
export const getUpcomingPayments = async (daysAhead = 7) => {
  const now = new Date();
  const futureDate = new Date(now.getTime() + daysAhead * 24 * 60 * 60 * 1000);

  return prisma.rentPayment.findMany({
    where: {
      AND: [
        { dueDate: { gte: now, lte: futureDate } },
        { status: { not: 'PAID' } }
      ]
    },
    include: includeRelations,
    orderBy: { dueDate: 'asc' }
  });
};

export const generatePaymentsCSV = async () => {
  const payments = await prisma.rentPayment.findMany({
    include: includeRelations,
    orderBy: { dueDate: 'asc' }
  });

  const headers = ['Inquilino', 'Propiedad', 'Tipo de Pago', 'Monto', 'Fecha de Vencimiento', 'Fecha de Pago', 'Método de Pago', 'Estado'];

  const rows = payments.map(p => [
    p.tenant?.fullName || '',
    p.property?.name || '',
    p.paymentType || 'RENT',
    p.amountDue,
    new Date(p.dueDate).toLocaleDateString('es-MX'),
    p.paidDate ? new Date(p.paidDate).toLocaleDateString('es-MX') : '',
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
