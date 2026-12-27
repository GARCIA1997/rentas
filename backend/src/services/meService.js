import { prisma } from '../db/prisma.js';
import { currentContract } from '../utils/currentContract.js';
import path from 'path';
import { generateReceiptPdf } from './rentPaymentService.js';

const CONTRACTS_DIR = path.join(process.cwd(), 'uploads', 'contracts');

export const getMyTenant = async (userId) => {
  const tenant = await prisma.tenant.findFirst({
    where: { userId },
    include: {
      contracts: {
        where: { status: 'ACTIVE' },
        include: {
          property: { select: { id: true, name: true, address: true, city: true, propertyType: true } },
        },
      },
    },
  });

  if (!tenant) {
    throw { status: 404, message: 'Tu cuenta aún no está ligada a un inquilino' };
  }

  const { contracts, ...tenantFields } = tenant;
  return { ...tenantFields, currentProperty: currentContract(contracts)?.property ?? null };
};

export const getMyContracts = async (userId) => {
  const tenant = await getMyTenant(userId);
  return prisma.contract.findMany({
    where: { tenantId: tenant.id },
    include: {
      property: { select: { id: true, name: true, address: true, city: true } },
      representative: { select: { id: true, fullName: true, position: true } },
      signedCopy: { select: { id: true, createdAt: true } },
      settlement: { select: { id: true, createdAt: true } },
      handovers: { where: { closedAt: { not: null } }, select: { id: true, type: true, date: true }, orderBy: { date: 'asc' } },
    },
    orderBy: { createdAt: 'desc' },
  });
};

export const getMyPayments = async (userId) => {
  const tenant = await getMyTenant(userId);
  return prisma.rentPayment.findMany({
    where: { tenantId: tenant.id },
    include: {
      property: { select: { id: true, name: true } },
      contract: { select: { id: true, status: true } },
      transactions: {
        select: { id: true, amount: true, method: true, paidAt: true },
        orderBy: { paidAt: 'asc' },
      },
      proofs: {
        select: { id: true, amount: true, paidAt: true, status: true, rejectionReason: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      },
    },
    orderBy: { dueDate: 'desc' },
  });
};

export const getMyContractPdfPath = async (userId, contractId) => {
  const tenant = await getMyTenant(userId);
  const contract = await prisma.contract.findUnique({ where: { id: contractId } });

  if (!contract || contract.tenantId !== tenant.id) {
    throw { status: 404, message: 'Contrato no encontrado' };
  }
  if (!contract.documentUrl) {
    throw { status: 404, message: 'El PDF aún no se ha generado' };
  }

  return path.join(CONTRACTS_DIR, `${contract.id}.pdf`);
};

export const getMyReceiptPdf = async (userId, paymentId) => {
  const tenant = await getMyTenant(userId);
  const count = await prisma.rentPayment.count({ where: { id: paymentId, tenantId: tenant.id } });
  if (count === 0) {
    throw { status: 404, message: 'Pago no encontrado' };
  }
  return generateReceiptPdf(paymentId);
};

export const getMySettings = async (userId) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      phone: true,
      email: true,
      notificationsEnabled: true,
    },
  });

  if (!user) {
    throw { status: 404, message: 'Usuario no encontrado' };
  }

  return user;
};

export const updateMySettings = async (userId, data) => {
  const updateData = {};

  if ('notificationsEnabled' in data) {
    updateData.notificationsEnabled = !!data.notificationsEnabled;
  }

  if (Object.keys(updateData).length === 0) {
    return getMySettings(userId);
  }

  await prisma.user.update({
    where: { id: userId },
    data: updateData,
  });

  return getMySettings(userId);
};
