import { randomUUID } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import { prisma } from '../db/prisma.js';
import { mexicoToday } from '../utils/mexicoDate.js';
import { getMyTenant } from './meService.js';
import { notifyAdmins, notifyUsers } from './notificationService.js';
import { recordTransaction } from './rentPaymentService.js';

const PROOFS_DIR = path.join(process.cwd(), 'uploads', 'payment-proofs');
const MAX_LONG_EDGE = 2000;

const includeRelations = {
  payment: {
    select: {
      id: true,
      amountDue: true,
      amountPaid: true,
      dueDate: true,
      paymentType: true,
      tenant: { select: { id: true, fullName: true, userId: true } },
      property: { select: { id: true, name: true } },
    },
  },
};

const money = (amount) => `$${Number(amount).toLocaleString('es-MX')}`;

// Se decide por el contenido, no por el tipo que declara el cliente. Las imágenes se
// recodifican, lo que además descarta la ubicación GPS del EXIF.
const prepareFile = async (buffer) => {
  if (buffer.subarray(0, 5).toString('latin1') === '%PDF-') {
    return { buffer, mimeType: 'application/pdf', extension: 'pdf' };
  }
  try {
    const image = await sharp(buffer)
      .rotate()
      .resize(MAX_LONG_EDGE, MAX_LONG_EDGE, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
    return { buffer: image, mimeType: 'image/jpeg', extension: 'jpg' };
  } catch {
    throw { status: 400, message: 'El comprobante debe ser una imagen o un PDF válido' };
  }
};

export const submitProof = async (userId, paymentId, { file, amount, paidAt }) => {
  const tenant = await getMyTenant(userId);
  const payment = await prisma.rentPayment.findUnique({
    where: { id: paymentId },
    include: { property: { select: { name: true } }, contract: { select: { status: true } } },
  });
  if (!payment || payment.tenantId !== tenant.id) {
    throw { status: 404, message: 'Pago no encontrado' };
  }
  if (payment.status === 'PAID' || payment.contract.status === 'CANCELLED') {
    throw { status: 400, message: 'Este pago ya no admite comprobantes' };
  }
  if (Number(amount) > Number(payment.amountDue) - Number(payment.amountPaid)) {
    throw { status: 400, message: 'El monto supera el saldo pendiente' };
  }
  const paidDay = new Date(`${paidAt.slice(0, 10)}T00:00:00.000Z`);
  if (paidDay > mexicoToday()) {
    throw { status: 400, message: 'La fecha del pago no puede ser futura' };
  }

  const { buffer, mimeType, extension } = await prepareFile(file.buffer);
  const fileName = `${randomUUID()}.${extension}`;
  const filePath = path.join(PROOFS_DIR, fileName);
  await fs.mkdir(PROOFS_DIR, { recursive: true });
  await fs.writeFile(filePath, buffer);

  let proof;
  try {
    proof = await prisma.$transaction(async (tx) => {
      // El candado evita que un doble toque deje dos comprobantes en revisión.
      await tx.$queryRaw`SELECT "id" FROM "RentPayment" WHERE "id" = ${paymentId} FOR UPDATE`;
      const pending = await tx.paymentProof.count({ where: { paymentId, status: 'PENDING' } });
      if (pending > 0) {
        throw { status: 400, message: 'Ya enviaste un comprobante de este pago y está en revisión' };
      }
      return tx.paymentProof.create({
        data: { paymentId, amount, paidAt: paidDay, fileName, mimeType },
        select: { id: true, amount: true, paidAt: true, status: true, createdAt: true },
      });
    });
  } catch (error) {
    await fs.rm(filePath, { force: true });
    throw error;
  }

  await notifyAdmins(
    'PAYMENT_PROOF',
    `${tenant.fullName} envió un comprobante de ${money(amount)} por ${payment.property.name}.`,
    '/payments'
  );
  return proof;
};

export const listPendingProofs = async () =>
  prisma.paymentProof.findMany({
    where: { status: 'PENDING' },
    select: { id: true, amount: true, paidAt: true, mimeType: true, createdAt: true, ...includeRelations },
    orderBy: { createdAt: 'asc' },
  });

export const getProofFile = async (id) => {
  const proof = await prisma.paymentProof.findUnique({ where: { id } });
  if (!proof) {
    throw { status: 404, message: 'Comprobante no encontrado' };
  }
  return { filePath: path.join(PROOFS_DIR, proof.fileName), mimeType: proof.mimeType };
};

// El cambio de estado condicionado a PENDING es el candado: si dos administradores
// resuelven el mismo comprobante, el segundo no encuentra nada que actualizar.
const resolveProof = async (tx, id, data) => {
  const { count } = await tx.paymentProof.updateMany({
    where: { id, status: 'PENDING' },
    data: { ...data, reviewedAt: new Date() },
  });
  if (count === 0) {
    throw { status: 400, message: 'Este comprobante ya fue revisado' };
  }
  return tx.paymentProof.findUnique({ where: { id }, include: includeRelations });
};

const notifyTenant = async (proof, message) => {
  const { userId } = proof.payment.tenant;
  if (userId) await notifyUsers([userId], 'PAYMENT_PROOF', message, '/profile');
};

export const approveProof = async (id, adminId) => {
  const { proof, payment } = await prisma.$transaction(async (tx) => {
    const approved = await resolveProof(tx, id, { status: 'APPROVED', reviewedBy: adminId });
    const updated = await recordTransaction(tx, approved.paymentId, {
      amount: approved.amount,
      method: 'TRANSFERENCIA',
      paidAt: approved.paidAt.toISOString(),
      createdBy: adminId,
      proofId: id,
    });
    return { proof: approved, payment: updated };
  });

  await notifyTenant(proof, `Tu pago de ${money(proof.amount)} fue confirmado.`);
  return payment;
};

export const rejectProof = async (id, adminId, reason) => {
  const proof = await prisma.$transaction((tx) =>
    resolveProof(tx, id, { status: 'REJECTED', reviewedBy: adminId, rejectionReason: reason })
  );
  await notifyTenant(proof, `Tu comprobante de ${money(proof.amount)} fue rechazado: ${reason}`);
};
