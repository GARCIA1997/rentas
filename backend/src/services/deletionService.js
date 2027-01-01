import { prisma } from '../db/prisma.js';
import { matchesName } from '../utils/confirmation.js';
import { formatMoney } from '../utils/formatMoney.js';
import { recordAudit } from './auditService.js';
import { removeContractPdf } from './contractService.js';
import { removePhotoFiles } from './handoverService.js';
import { removeProofFile } from './paymentProofService.js';
import { removeSignatureFile } from './pendingSignature.js';
import { describePayment } from './rentPaymentService.js';
import { removeSignedCopyFile } from './signedCopyService.js';
import { removeIneFiles } from './tenantService.js';

// La base usa RESTRICT: nada con historial se borra en cascada ni por accidente. Éste es el único
// lugar que elimina contratos, pagos e inquilinos con todo lo suyo, en orden y en una transacción.

const count = (total, singular, plural) => `${total} ${total === 1 ? singular : plural}`;

const contractSelect = {
  id: true,
  propertyId: true,
  status: true,
  signedAt: true,
  tenant: { select: { fullName: true } },
  property: { select: { name: true } },
  renewedContracts: { where: { status: { not: 'CANCELLED' } }, select: { id: true } },
  transferredFrom: { select: { property: { select: { name: true } } } },
  transferredTo: { where: { status: { not: 'CANCELLED' } }, select: { property: { select: { name: true } } } },
  signedCopy: { select: { fileName: true } },
  signature: { select: { fileName: true } },
  handovers: { select: { photos: { select: { fileName: true } } } },
  settlement: { select: { id: true } },
};

const paymentSelect = {
  id: true,
  transactions: { select: { amount: true, method: true } },
  proofs: { select: { fileName: true } },
};

// Los abonos DEPOSITO no son dinero nuevo: ya se contaron al recibir el depósito.
const summarizePayments = (payments) => ({
  payments: payments.length,
  collected: payments
    .flatMap(({ transactions }) => transactions)
    .filter(({ method }) => method !== 'DEPOSITO')
    .reduce((sum, { amount }) => sum + Number(amount), 0),
});

// Propiedades que quedan libres: las que ocupaba uno de estos contratos y nadie más tiene rentadas.
const findFreedProperties = async (client, contractIds) => {
  const properties = await client.property.findMany({
    where: { status: 'OCUPADA', contracts: { some: { id: { in: contractIds }, signedAt: { not: null }, status: { not: 'CANCELLED' } } } },
    select: {
      id: true,
      name: true,
      contracts: {
        where: { signedAt: { not: null }, status: { not: 'CANCELLED' } },
        select: { id: true, status: true },
        orderBy: { startDate: 'desc' },
      },
    },
  });
  return properties.filter(({ contracts }) => {
    const isRentedByOther = contracts.some(({ id, status }) => status === 'ACTIVE' && !contractIds.includes(id));
    return !isRentedByOther && contractIds.includes(contracts[0].id);
  });
};

// Una liquidación puede cubrir pagos de contratos anteriores o traspasar el depósito a otro. Si
// sólo se borrara un lado, las cuentas del otro quedarían mal.
const findSharedSettlement = (client, contractIds) => {
  const isInside = { in: contractIds };
  const isOutside = { notIn: contractIds };
  return client.depositSettlement.findFirst({
    where: {
      OR: [
        {
          contractId: isInside,
          OR: [{ payments: { some: { contractId: isOutside } } }, { transactions: { some: { payment: { contractId: isOutside } } } }],
        },
        {
          contractId: isOutside,
          OR: [{ payments: { some: { contractId: isInside } } }, { transactions: { some: { payment: { contractId: isInside } } } }],
        },
      ],
    },
    select: { contract: { select: { property: { select: { name: true } } } } },
  });
};

const inspectContracts = async (client, where) => {
  const contracts = await client.contract.findMany({ where, select: contractSelect });
  const contractIds = contracts.map(({ id }) => id);
  const payments = await client.rentPayment.findMany({ where: { contractId: { in: contractIds } }, select: paymentSelect });
  const handovers = contracts.flatMap((contract) => contract.handovers);
  const freedProperties = await findFreedProperties(client, contractIds);
  return {
    contracts,
    contractIds,
    payments,
    freedProperties,
    summary: {
      contracts: contracts.length,
      activeContracts: contracts.filter(({ status }) => status === 'ACTIVE').length,
      ...summarizePayments(payments),
      signedCopies: contracts.filter(({ signedCopy }) => signedCopy).length,
      handovers: handovers.length,
      settlements: contracts.filter(({ settlement }) => settlement).length,
      freedProperties: freedProperties.map(({ name }) => name),
    },
  };
};

const removePayments = async (tx, payments) => {
  const ids = payments.map(({ id }) => id);
  await tx.paymentTransaction.deleteMany({ where: { paymentId: { in: ids } } });
  await tx.rentPayment.deleteMany({ where: { id: { in: ids } } });
};

const removeContracts = async (tx, { contractIds, payments, freedProperties }) => {
  const where = { contractId: { in: contractIds } };
  await removePayments(tx, payments);
  await tx.depositSettlement.deleteMany({ where });
  await tx.handover.deleteMany({ where });
  await tx.signedCopy.deleteMany({ where });
  await tx.contractSignature.deleteMany({ where });
  await tx.contract.deleteMany({ where: { id: { in: contractIds } } });
  await tx.property.updateMany({ where: { id: { in: freedProperties.map(({ id }) => id) } }, data: { status: 'LIBRE' } });
};

// Después de confirmar la transacción. Si un archivo falla, lo eliminado ya no existe en la base:
// se anota en el registro del servidor en vez de decir que no se eliminó.
const removeFiles = async (removals) => {
  const results = await Promise.allSettled(removals);
  results
    .filter(({ status }) => status === 'rejected')
    .forEach(({ reason }) => console.error('No se pudo borrar un archivo de un registro eliminado:', reason));
};

const proofRemovals = (payments) => payments.flatMap(({ proofs }) => proofs).map(({ fileName }) => removeProofFile(fileName));

const contractFileRemovals = ({ contracts, payments }) => [
  ...proofRemovals(payments),
  ...contracts.map(({ id }) => removeContractPdf(id)),
  ...contracts.filter(({ signedCopy }) => signedCopy).map(({ signedCopy }) => removeSignedCopyFile(signedCopy.fileName)),
  ...contracts.map(({ signature }) => removeSignatureFile(signature?.fileName)),
  ...contracts
    .flatMap(({ handovers }) => handovers)
    .flatMap(({ photos }) => photos)
    .map(({ fileName }) => removePhotoFiles(fileName)),
];

const assertDeletable = ({ blockers, needsName, name }, confirmation) => {
  if (blockers.length > 0) throw { status: 409, message: blockers[0] };
  if (needsName && !matchesName(confirmation, name)) {
    throw { status: 400, field: 'confirmation', message: `Escribe "${name}" para confirmar` };
  }
};

// ---- Contratos ----

const planContract = async (client, id) => {
  const inspection = await inspectContracts(client, { id });
  const [contract] = inspection.contracts;
  if (!contract) throw { status: 404, message: 'Contrato no encontrado' };

  const blockers = [];
  if (contract.renewedContracts.length > 0) {
    blockers.push('Este contrato tiene una renovación. Elimina primero la renovación.');
  }
  if (contract.transferredTo.length > 0) {
    blockers.push(`El inquilino cambió de este contrato al de ${contract.transferredTo[0].property.name}. Elimina primero ese otro contrato.`);
  }
  const shared = await findSharedSettlement(client, [id]);
  if (shared) {
    blockers.push(`La liquidación del depósito de ${shared.contract.property.name} incluye dinero de otro contrato. Deshazla antes de eliminar éste.`);
  }

  return {
    ...inspection,
    preview: {
      name: contract.tenant.fullName,
      needsName: Boolean(contract.signedAt) || inspection.payments.length > 0,
      blockers,
      ...inspection.summary,
      // Firmar el cambio terminó el contrato anterior, y borrar el nuevo no lo revive.
      endedProperty: (contract.signedAt && contract.transferredFrom?.property.name) || null,
    },
  };
};

export const previewContractDeletion = async (id) => (await planContract(prisma, id)).preview;

// Mismo orden de candados que la firma y la liquidación (propiedad, contrato, pagos). Mientras se
// borra, nadie firma, liquida ni abona sobre estos contratos.
const lockContracts = async (tx, { tenantId = null, contractId = null }) => {
  await tx.$queryRaw`
    SELECT "id" FROM "Property"
    WHERE "id" IN (SELECT "propertyId" FROM "Contract" WHERE "tenantId" = ${tenantId} OR "id" = ${contractId})
    ORDER BY "id" FOR UPDATE`;
  if (tenantId) await tx.$queryRaw`SELECT "id" FROM "Tenant" WHERE "id" = ${tenantId} FOR UPDATE`;
  await tx.$queryRaw`
    SELECT "id" FROM "Contract" WHERE "tenantId" = ${tenantId} OR "id" = ${contractId} ORDER BY "id" FOR UPDATE`;
  await tx.$queryRaw`
    SELECT "id" FROM "RentPayment" WHERE "tenantId" = ${tenantId} OR "contractId" = ${contractId} ORDER BY "id" FOR UPDATE`;
};

const describePayments = ({ payments, collected }) =>
  `${count(payments, 'pago', 'pagos')} (${formatMoney(collected)} cobrados)`;

export const deleteContract = async (id, confirmation) => {
  const plan = await prisma.$transaction(async (tx) => {
    await lockContracts(tx, { contractId: id });
    const locked = await planContract(tx, id);
    assertDeletable(locked.preview, confirmation);
    await removeContracts(tx, locked);

    const [contract] = locked.contracts;
    const place = `${contract.tenant.fullName} en ${contract.property.name}`;
    await recordAudit(tx, {
      action: 'DELETED',
      entityType: 'Contract',
      entityId: id,
      summary: locked.preview.needsName
        ? `Eliminó el contrato de ${place} con ${describePayments(locked.preview)}`
        : `Eliminó el borrador de contrato de ${place}`,
    });
    return locked;
  });
  await removeFiles(contractFileRemovals(plan));
};

// ---- Inquilinos ----

const planTenant = async (client, id) => {
  const tenant = await client.tenant.findUnique({
    where: { id },
    select: { fullName: true, userId: true, ineFrontUrl: true, ineBackUrl: true, _count: { select: { maintenanceReports: true } } },
  });
  if (!tenant) throw { status: 404, message: 'Inquilino no encontrado' };

  // Dos perfiles pueden compartir cuenta: se elimina con el último.
  const ownAccount = tenant.userId
    ? await client.user.findFirst({
        where: { id: tenant.userId, role: 'INQUILINO', tenants: { every: { id } } },
        select: { id: true },
      })
    : null;
  const inspection = await inspectContracts(client, { tenantId: id });

  return {
    ...inspection,
    accountId: ownAccount?.id,
    preview: {
      name: tenant.fullName,
      needsName: true,
      // Se van todos sus contratos juntos, así que ninguno queda ligado a uno eliminado.
      blockers: [],
      ...inspection.summary,
      hasAccess: Boolean(ownAccount),
      hasInePhotos: Boolean(tenant.ineFrontUrl || tenant.ineBackUrl),
      reports: tenant._count.maintenanceReports,
    },
  };
};

export const previewTenantDeletion = async (id) => (await planTenant(prisma, id)).preview;

export const deleteTenant = async (id, confirmation) => {
  const plan = await prisma.$transaction(async (tx) => {
    await lockContracts(tx, { tenantId: id });
    const locked = await planTenant(tx, id);
    const { preview, accountId } = locked;
    assertDeletable(preview, confirmation);

    await removeContracts(tx, locked);
    // Reportes, invitaciones y mensajes de WhatsApp sí van en cascada con el inquilino.
    await tx.tenant.delete({ where: { id } });
    // Sin la cuenta, sus sesiones abiertas dejan de servir en la siguiente petición.
    if (accountId) await tx.user.delete({ where: { id: accountId } });

    const parts = [
      accountId && 'su acceso',
      preview.contracts > 0 && count(preview.contracts, 'contrato', 'contratos'),
      preview.payments > 0 && describePayments(preview),
      preview.reports > 0 && count(preview.reports, 'reporte', 'reportes'),
    ].filter(Boolean);
    await recordAudit(tx, {
      action: 'DELETED',
      entityType: 'Tenant',
      entityId: id,
      summary: `Eliminó al inquilino ${preview.name}${parts.length > 0 ? `, con ${parts.join(', ')}` : ''}`,
    });
    return locked;
  });
  await removeFiles([...contractFileRemovals(plan), removeIneFiles(id)]);
};

// ---- Pagos ----

const planPayment = async (client, id) => {
  const payment = await client.rentPayment.findUnique({
    where: { id },
    select: {
      ...paymentSelect,
      amountDue: true,
      dueDate: true,
      settlementId: true,
      tenant: { select: { fullName: true } },
      lateFee: { select: { ...paymentSelect, amountDue: true, settlementId: true } },
    },
  });
  if (!payment) throw { status: 404, message: 'Pago no encontrado' };

  // El recargo no tiene sentido sin la renta que lo originó.
  const payments = [payment, payment.lateFee].filter(Boolean);
  const isSettled = payments.some(
    ({ settlementId, transactions }) => settlementId || transactions.some(({ method }) => method === 'DEPOSITO')
  );
  const summary = summarizePayments(payments);
  return {
    payment,
    payments,
    preview: {
      name: payment.tenant.fullName,
      needsName: summary.collected > 0,
      blockers: isSettled ? ['Este pago es parte de la liquidación del depósito. Deshazla desde el contrato para eliminarlo.'] : [],
      ...summary,
      amountDue: payment.amountDue,
      lateFee: payment.lateFee?.amountDue ?? null,
    },
  };
};

export const previewPaymentDeletion = async (id) => (await planPayment(prisma, id)).preview;

export const deletePayment = async (id, confirmation) => {
  const { payments } = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "RentPayment" WHERE "id" = ${id} OR "lateFeeForId" = ${id} ORDER BY "id" FOR UPDATE`;
    const locked = await planPayment(tx, id);
    const { payment, preview } = locked;
    assertDeletable(preview, confirmation);
    await removePayments(tx, locked.payments);

    const extras = [
      preview.collected > 0 && `${formatMoney(preview.collected)} ya cobrados`,
      payment.lateFee && `su recargo de ${formatMoney(payment.lateFee.amountDue)}`,
    ].filter(Boolean);
    await recordAudit(tx, {
      action: 'DELETED',
      entityType: 'RentPayment',
      entityId: id,
      summary: `Eliminó el cobro de ${describePayment(payment)}${extras.length > 0 ? `, con ${extras.join(' y ')}` : ''}`,
    });
    return locked;
  });
  await removeFiles(proofRemovals(payments));
};
