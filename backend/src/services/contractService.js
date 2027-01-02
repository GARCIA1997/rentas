import { Prisma } from '@prisma/client';
import { prisma } from '../db/prisma.js';
import fs from 'fs';
import path from 'path';
import { renderTemplate, buildContractVariables, generatePdfBuffer } from './pdfService.js';
import { calculateSuggestedRent, isContractRenewalEligible, RENEWAL_WINDOW_MONTHS } from '../utils/rentCalculation.js';
import { checkStatutoryCompliance } from '../db/legalFramework.js';
import { contractsOverlap } from '../utils/contractOverlap.js';
import { applyRentCredit } from '../utils/rentCredit.js';
import { addDays, mexicoToday } from '../utils/mexicoDate.js';
import { addMonths, termEnd } from '../utils/contractTerm.js';
import { recordAudit } from './auditService.js';
import { enqueue, optIn } from '../whatsapp/outbox.js';
import { contractSignedAdminMessage, contractSignedMessage } from '../whatsapp/messages.js';
import { getLegalProfile } from './legalProfileService.js';
import { lockProperties } from './contractLock.js';
import { assertNoPendingSignature, discardPendingSignature, removeSignatureFile } from './pendingSignature.js';
import { assertTransferable, closePreviousContract, notTransferred } from './contractTransferService.js';

const UPLOADS_DIR = path.join(process.cwd(), 'uploads', 'contracts');

const ensureUploadsDir = () => {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
};

const includeRelations = {
  // curp y address se capturan en el escaneo del INE y alimentan el contrato (CURP y
  // domicilio del arrendatario en las declaraciones) — sin seleccionarlos aquí llegaban
  // completos a la BD pero nunca al PDF, porque Prisma no trae columnas fuera del select.
  tenant: { select: { id: true, fullName: true, idDocument: true, phone: true, curp: true, address: true } },
  // propertyType alimenta el destino declarado y el plazo legal máximo del contrato (10 años
  // habitación / 15 comercio), y city determina la entidad y el código civil aplicable.
  property: {
    select: {
      id: true,
      name: true,
      address: true,
      city: true,
      postalCode: true,
      propertyType: true,
      // Alimentan la descripción del inmueble que pide la ley (Michoacán, Ley Inquilinaria art. 3).
      bedrooms: true,
      bathrooms: true,
    },
  },
  // Contra esta renta se revisa el tope de incremento.
  previousContract: { select: { id: true, monthlyRent: true } },
  transferredFrom: { select: { id: true, property: { select: { name: true } } } },
  transferredTo: {
    where: { status: { not: 'CANCELLED' } },
    select: { id: true, startDate: true, signedAt: true, property: { select: { name: true } } },
  },
  representative: { select: { id: true, fullName: true, position: true, idDocument: true } },
  settlement: { select: { id: true, createdAt: true } },
  signature: { select: { signedAt: true, expiresAt: true } },
};

const describeContract = ({ tenant, property }) => `${tenant.fullName} en ${property.name}`;

export const listContracts = async () => {
  return prisma.contract.findMany({ include: includeRelations, orderBy: { createdAt: 'desc' } });
};

// Adjunta las advertencias de cumplimiento legal (p. ej. depósito por encima del tope que
// fija la ley inquilinaria). Son informativas: no bloquean, pero el admin debe verlas antes
// de firmar, porque se trata de normas de orden público que no puede pactar en contra.
const withLegalWarnings = (contract) => ({
  ...contract,
  legalWarnings: checkStatutoryCompliance({
    city: contract.property?.city,
    propertyType: contract.property?.propertyType,
    monthlyRent: contract.monthlyRent,
    depositAmount: contract.depositAmount,
    durationMonths: contract.durationMonths,
    isFurnished: contract.isFurnished,
    furnitureRent: contract.furnitureRent,
    previousRent: contract.previousContract?.monthlyRent,
  }),
});

export const getContract = async (id) => {
  const contract = await prisma.contract.findUnique({ where: { id }, include: includeRelations });
  if (!contract) {
    throw { status: 404, message: 'Contrato no encontrado' };
  }
  return withLegalWarnings(contract);
};

export const getContractWithTemplate = async (id) => {
  const contract = await getContract(id);
  const template = await prisma.contractTemplate.findUnique({
    where: { id: contract.templateUsed },
    select: { name: true },
  });
  return { ...contract, templateName: template?.name ?? null };
};

// Las mismas advertencias, antes de crear el contrato: el asistente las muestra al revisar.
export const previewLegalWarnings = async ({ propertyId, ...terms }) => {
  const property = await prisma.property.findUnique({ where: { id: propertyId } });
  if (!property) {
    throw { status: 400, message: 'La propiedad no existe' };
  }
  return withLegalWarnings({ ...terms, property }).legalWarnings;
};

// Resuelve la plantilla de un contrato para un inmueble dado.
//
// Si se indicó una, se valida que exista y que aplique al tipo de inmueble: el clausulado
// de casa habitación declara un destino distinto al de local comercial, así que emparejarlos
// mal produce un contrato que dice algo falso. Si no se indicó ninguna, se elige la
// específica del tipo y, en su defecto, una agnóstica (propertyType null).
//
// Lo mismo aplica al mobiliario: una vivienda amueblada necesita la plantilla con inventario,
// y una vacía no puede usarla.
const resolveTemplateForProperty = async (templateId, property, isFurnished = false) => {
  if (templateId) {
    const template = await prisma.contractTemplate.findUnique({ where: { id: templateId } });
    if (!template) {
      throw { status: 400, field: 'templateId', message: 'La plantilla de contrato no existe' };
    }
    if (template.propertyType && template.propertyType !== property.propertyType) {
      throw {
        status: 400,
        field: 'templateId',
        message: `La plantilla "${template.name}" no aplica a este tipo de inmueble.`,
      };
    }
    if (template.isFurnished !== isFurnished) {
      throw {
        status: 400,
        field: 'templateId',
        message: isFurnished
          ? `La plantilla "${template.name}" no es para una vivienda amueblada.`
          : `La plantilla "${template.name}" es sólo para viviendas amuebladas.`,
      };
    }
    return template.id;
  }

  const candidates = await prisma.contractTemplate.findMany({
    where: { isFurnished, OR: [{ propertyType: property.propertyType }, { propertyType: null }] },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    select: { id: true, propertyType: true },
  });
  const fallback = candidates.find((template) => template.propertyType) ?? candidates[0];

  if (!fallback) {
    throw { status: 400, message: 'No hay una plantilla de contrato disponible para este tipo de inmueble.' };
  }
  return fallback.id;
};

// Mobiliario y renta de los muebles, ya coherentes entre sí. `inventory` también lo usa la
// plantilla detallada en una vivienda sin amueblar, así que se conserva aunque no lo esté.
const resolveFurnishings = ({ isFurnished = false, furnitureRent, inventory, monthlyRent }, property) => {
  const items = inventory?.length > 0 ? inventory : null;
  if (!isFurnished) return { isFurnished: false, furnitureRent: null, inventory: items };

  if (property.propertyType !== 'HOUSE') {
    throw { status: 400, field: 'isFurnished', message: 'Sólo una vivienda se puede rentar amueblada' };
  }
  if (!items) {
    throw { status: 400, field: 'inventory', message: 'Agrega al menos un mueble al inventario' };
  }
  const hasFurnitureRent = Number(furnitureRent) > 0;
  if (hasFurnitureRent && Number(furnitureRent) >= Number(monthlyRent)) {
    throw { status: 400, field: 'furnitureRent', message: 'La parte de los muebles debe ser menor que la renta total' };
  }
  return { isFurnished: true, furnitureRent: hasFurnitureRent ? furnitureRent : null, inventory: items };
};

// Builds the full-term monthly payment schedule for a contract
// First payment is due on startDate, subsequent payments on paymentDay of each following month
// El pago de depósito no forma parte de este calendario: lo genera markAsSigned aparte,
// porque las renovaciones reutilizan el depósito del contrato anterior.
const buildPaymentSchedule = (contract) => {
  const start = new Date(contract.startDate);
  const today = mexicoToday();

  return Array.from({ length: contract.durationMonths }, (_, i) => {
    let dueDate;

    if (i === 0) {
      // First payment is due on contract start date
      dueDate = new Date(start);
    } else {
      // Subsequent payments: i months after start, on the specified paymentDay
      dueDate = new Date(
        Date.UTC(
          start.getUTCFullYear(),
          start.getUTCMonth() + i,
          Math.min(contract.paymentDay, 28) // cap at 28 to avoid month-end issues
        )
      );
    }

    return {
      contractId: contract.id,
      tenantId: contract.tenantId,
      propertyId: contract.propertyId,
      paymentType: 'RENT',
      paymentNumber: i + 1, // 1-indexed: 1, 2, 3, ..., durationMonths
      totalPaymentsInContract: contract.durationMonths,
      amountDue: contract.monthlyRent,
      amountPaid: 0,
      dueDate,
      paymentMethod: 'MANUAL',
      status: dueDate < today ? 'OVERDUE' : 'PENDING',
    };
  });
};

export const createContract = async (data) => {
  const tenant = await prisma.tenant.findUnique({ where: { id: data.tenantId } });
  if (!tenant) {
    throw { status: 400, message: 'El inquilino no existe' };
  }

  const property = await prisma.property.findUnique({ where: { id: data.propertyId } });
  if (!property) {
    throw { status: 400, message: 'La propiedad no existe' };
  }

  if (data.representativeId) {
    const representative = await prisma.representative.findUnique({ where: { id: data.representativeId } });
    if (!representative) {
      throw { status: 400, message: 'El representante no existe' };
    }
  }

  const furnishings = resolveFurnishings(data, property);
  const templateUsed = await resolveTemplateForProperty(data.templateId, property, furnishings.isFurnished);

  if (tenant.archivedAt || property.archivedAt) {
    throw { status: 409, message: 'El inquilino o la propiedad están archivados. Restáuralos primero.' };
  }

  const startDate = new Date(data.startDate);

  return prisma.$transaction(async (tx) => {
    if (data.transferredFromId) {
      await lockProperties(tx, data.transferredFromId);
      await assertTransferable(tx, { ...data, startDate });
    }
    const contract = await tx.contract.create({
      data: {
        transferredFromId: data.transferredFromId || null,
        tenantId: data.tenantId,
        propertyId: data.propertyId,
        representativeId: data.representativeId || null,
        startDate,
        durationMonths: data.durationMonths,
        paymentDay: data.paymentDay,
        endDate: termEnd(startDate, data.durationMonths),
        monthlyRent: data.monthlyRent,
        depositAmount: data.depositAmount,
        waterIncluded: data.waterIncluded ?? false,
        hasParking: data.hasParking ?? false,
        autoRenewal: data.autoRenewal ?? false,
        penaltyRules: data.penaltyRules ?? null,
        depositReturnPolicy: data.depositReturnPolicy ?? null,
        ...furnishings,
        inventory: furnishings.inventory ?? Prisma.DbNull,
        convivanceRules: data.convivanceRules || null,
        witnessInfo: data.witnessInfo?.name ? data.witnessInfo : Prisma.DbNull,
        templateUsed,
        status: 'DRAFT',
      },
      include: includeRelations,
    });

    // No se generan los pagos aquí; se generarán cuando el contrato sea firmado (markAsSigned)
    // Esto permite cambios antes de firmar sin inconsistencias

    return withLegalWarnings(contract);
  });
};

export const updateContract = async (id, data) => {
  const contract = await getContract(id);

  if (contract.signedAt) {
    throw { status: 400, message: 'Un contrato firmado no se puede editar. Cancélalo para hacer cambios.' };
  }

  // Lo que no venga en la petición se queda como está.
  const furnishings = resolveFurnishings(
    {
      isFurnished: data.isFurnished ?? contract.isFurnished,
      furnitureRent: data.furnitureRent === undefined ? contract.furnitureRent : data.furnitureRent,
      inventory: data.inventory === undefined ? contract.inventory : data.inventory,
      monthlyRent: data.monthlyRent ?? contract.monthlyRent,
    },
    contract.property
  );
  const keepsTemplate = furnishings.isFurnished === contract.isFurnished;
  const templateUsed = await resolveTemplateForProperty(
    data.templateId || (keepsTemplate ? contract.templateUsed : null),
    contract.property,
    furnishings.isFurnished
  );

  const updateData = {
    representativeId: data.representativeId,
    monthlyRent: data.monthlyRent,
    depositAmount: data.depositAmount,
    waterIncluded: data.waterIncluded,
    hasParking: data.hasParking,
    autoRenewal: data.autoRenewal,
    penaltyRules: data.penaltyRules,
    depositReturnPolicy: data.depositReturnPolicy,
    ...furnishings,
    // Prisma distingue el null de JSON del de SQL: sin inventario se guarda el de SQL.
    inventory: furnishings.inventory ?? Prisma.DbNull,
    templateUsed,
    // El PDF ya generado describe los términos anteriores.
    documentUrl: null,
  };

  // If startDate or durationMonths change, recalculate endDate
  if (data.startDate || data.durationMonths) {
    const startDate = data.startDate ? new Date(data.startDate) : contract.startDate;
    const durationMonths = data.durationMonths ?? contract.durationMonths;

    updateData.startDate = startDate;
    updateData.durationMonths = durationMonths;
    updateData.endDate = termEnd(startDate, durationMonths);
  }

  // Payment day can also be updated
  if (data.paymentDay) {
    updateData.paymentDay = data.paymentDay;
  }

  // Con el candado de la firma: si se firma mientras se edita, la edición se rechaza en vez de
  // cambiar un contrato que ya generó sus pagos.
  return prisma.$transaction(async (tx) => {
    await lockForSigning(tx, id);
    await assertNoPendingSignature(tx, id);
    return tx.contract.update({ where: { id }, data: updateData, include: includeRelations });
  });
};

export const cancelContract = async (id, reason) => {
  const contract = await getContract(id);

  if (contract.status !== 'ACTIVE') {
    throw { status: 400, message: 'Sólo se puede cancelar un contrato vigente' };
  }

  return prisma.$transaction(async (tx) => {
    await tx.rentPayment.deleteMany({
      where: { contractId: id, status: { in: ['PENDING', 'OVERDUE'] }, amountPaid: 0 },
    });

    const cancelled = await tx.contract.update({
      where: { id },
      data: {
        status: 'CANCELLED',
        cancellationReason: reason,
        cancelledAt: new Date(),
      },
      include: includeRelations,
    });

    // Si ya hay otro contrato vigente (una renovación firmada), la propiedad sigue ocupada.
    const stillRented = await tx.contract.count({
      where: { propertyId: contract.propertyId, status: 'ACTIVE' },
    });
    if (stillRented === 0) {
      await tx.property.update({ where: { id: contract.propertyId }, data: { status: 'LIBRE' } });
    }

    await recordAudit(tx, {
      action: 'CANCELLED',
      entityType: 'Contract',
      entityId: id,
      summary: `Canceló el contrato de ${describeContract(contract)}. Motivo: ${reason}`,
    });

    return cancelled;
  });
};

/** `isElectronic` cambia el cierre: las firmas van en una hoja aparte y no sobre la línea. */
export const renderContractPdf = async (contract, { isElectronic = false } = {}) => {
  if (!contract.templateUsed) {
    throw { status: 400, message: 'El contrato no tiene una plantilla asignada' };
  }
  const template = await prisma.contractTemplate.findUnique({ where: { id: contract.templateUsed } });
  if (!template) {
    throw { status: 400, message: 'La plantilla del contrato ya no existe' };
  }
  const variables = buildContractVariables(contract, await getLegalProfile(), { isElectronic });
  return Buffer.from(await generatePdfBuffer(renderTemplate(template.templateContent, variables)));
};

const documentUrlOf = (id) => `/uploads/contracts/${id}.pdf`;

export const saveContractPdf = (id, pdfBuffer) => {
  ensureUploadsDir();
  fs.writeFileSync(path.join(UPLOADS_DIR, `${id}.pdf`), pdfBuffer);
};

export const generateContractPdf = async (id) => {
  const contract = await getContract(id);

  // El PDF de un contrato firmado es el que se firmó: volver a generarlo con la plantilla de
  // hoy cambiaría su texto. Sólo se genera si el archivo nunca existió o se perdió.
  if (contract.signedAt && contract.documentUrl && fs.existsSync(path.join(UPLOADS_DIR, `${contract.id}.pdf`))) {
    return contract;
  }
  // Ni el que ya tiene enfrente el inquilino: habría dos versiones del mismo contrato.
  await assertNoPendingSignature(prisma, id);

  saveContractPdf(id, await renderContractPdf(contract));
  return prisma.contract.update({
    where: { id },
    data: { documentUrl: documentUrlOf(id) },
    include: includeRelations,
  });
};

export const getContractPdfPath = async (id) => {
  const contract = await getContract(id);
  if (!contract.documentUrl) {
    throw { status: 404, message: 'El PDF de este contrato aún no se ha generado' };
  }
  return path.join(UPLOADS_DIR, `${contract.id}.pdf`);
};

export const removeContractPdf = (id) => fs.promises.rm(path.join(UPLOADS_DIR, `${id}.pdf`), { force: true });

// Serializa las firmas de una misma propiedad y relee el contrato ya con el candado: la
// segunda de dos peticiones simultáneas ve lo que dejó la primera.
export const lockContract = async (tx, id) => {
  await lockProperties(tx, id);
  await tx.$queryRaw`SELECT "id" FROM "Contract" WHERE "id" = ${id} FOR UPDATE`;
  const contract = await tx.contract.findUnique({ where: { id }, include: includeRelations });

  if (!contract) {
    throw { status: 404, message: 'Contrato no encontrado' };
  }
  return contract;
};

export const lockForSigning = async (tx, id) => {
  const contract = await lockContract(tx, id);
  if (contract.signedAt) {
    throw { status: 409, message: 'Este contrato ya está firmado' };
  }
  return contract;
};

export const assertPropertyAvailable = async (tx, contract) => {
  const activeContracts = await tx.contract.findMany({
    where: { propertyId: contract.propertyId, status: 'ACTIVE', id: { not: contract.id } },
    include: { tenant: { select: { fullName: true } } },
  });
  const conflict = activeContracts.find((active) => contractsOverlap(active, contract));

  if (conflict) {
    throw {
      status: 409,
      message: `La propiedad ya tiene un contrato vigente con ${conflict.tenant.fullName} en esas fechas. Cancélalo antes de firmar este.`,
    };
  }
};

const enqueueSignedCopies = async (tx, contract, adminPhone) => {
  const copies = [contractSignedMessage(contract)];
  if (adminPhone) copies.push(contractSignedAdminMessage(contract, adminPhone));
  await enqueue(copies, tx);
};

/**
 * Lo que pasa al firmar, en papel o electrónicamente: calendario de pagos, depósito, estado y aviso.
 * Recibe el contrato que devuelve `lockForSigning`. `signature` sólo viene en la electrónica:
 * { signedAt, adminPhone }.
 *
 * En un cambio de propiedad termina también el contrato anterior. Ahí el depósito no se cobra
 * salvo que se pida: se define al liquidar el anterior, cuando ya se sabe si hubo daños.
 */
export const activateContract = async (tx, contract, { signedDigitallyPhone, includeDeposit, rentCredit, signature = null }) => {
  const { id } = contract;
  await assertPropertyAvailable(tx, contract);
  const isTransfer = Boolean(contract.transferredFromId);
  const credit = isTransfer ? await closePreviousContract(tx, contract, rentCredit) : 0;

  // Generar el plan de pagos de renta
  const rentPayments = applyRentCredit(buildPaymentSchedule(contract), credit);
  await tx.rentPayment.createMany({ data: rentPayments });

  if ((includeDeposit ?? !isTransfer) && contract.depositAmount && Number(contract.depositAmount) > 0) {
    await tx.rentPayment.create({
      data: {
        contractId: contract.id,
        tenantId: contract.tenantId,
        propertyId: contract.propertyId,
        paymentType: 'DEPOSIT',
        amountDue: contract.depositAmount,
        amountPaid: 0,
        dueDate: new Date(contract.startDate),
        paymentMethod: 'MANUAL',
        status: 'PENDING',
      },
    });
  }

  // Marcar como firmado, cambiar status a ACTIVE, marcar propiedad como OCUPADA
  const signed = await tx.contract.update({
    where: { id },
    data: {
      signedAt: signature?.signedAt ?? new Date(),
      signedDigitallyPhone: !!signedDigitallyPhone,
      ...(signature && { documentUrl: documentUrlOf(id) }),
      status: 'ACTIVE',
    },
    include: includeRelations,
  });

  await tx.property.update({ where: { id: contract.propertyId }, data: { status: 'OCUPADA' } });

  // En papel se avisa al guardar la copia con firmas (signedCopyService).
  if (signature) await enqueueSignedCopies(tx, signed, signature.adminPhone);

  await recordAudit(tx, {
    action: 'SIGNED',
    entityType: 'Contract',
    entityId: id,
    summary: `${signature ? 'Firmó electrónicamente' : 'Marcó como firmado'} el contrato de ${describeContract(contract)}`,
  });

  return signed;
};

/**
 * La firma electrónica de un contrato que ya estaba activo sin copia firmada. Sólo agrega la firma:
 * sus pagos, su estado y la propiedad quedan como están.
 */
export const attachSignature = async (tx, contract, { signedAt, adminPhone }) => {
  const signed = await tx.contract.update({
    where: { id: contract.id },
    data: { signedAt, signedDigitallyPhone: true, documentUrl: documentUrlOf(contract.id) },
    include: includeRelations,
  });
  await enqueueSignedCopies(tx, signed, adminPhone);
  await recordAudit(tx, {
    action: 'SIGNED',
    entityType: 'Contract',
    entityId: contract.id,
    summary: `Firmó electrónicamente el contrato de ${describeContract(contract)}, que ya estaba activo`,
  });
};

/** Registra una firma hecha fuera de la app. Una firma electrónica a medias queda sin efecto. */
export const markAsSigned = async (id, { authorizesWhatsApp, ...options }) => {
  const { signed, discardedFile } = await prisma.$transaction(async (tx) => {
    const contract = await lockForSigning(tx, id);
    const discardedFile = await discardPendingSignature(tx, id);
    if (authorizesWhatsApp) await optIn(contract.tenantId, {}, tx);
    return { signed: await activateContract(tx, contract, options), discardedFile };
  });
  await removeSignatureFile(discardedFile);
  return signed;
};

// Get contracts that need renewal: ACTIVE and endDate within 2 months
export const getContractsNeedingRenewal = async () => {
  const today = mexicoToday();

  const contracts = await prisma.contract.findMany({
    where: {
      status: 'ACTIVE',
      endDate: {
        gte: today,
        lte: addMonths(today, RENEWAL_WINDOW_MONTHS),
      },
      ...notTransferred,
    },
    include: {
      tenant: { select: { id: true, fullName: true } },
      property: { select: { id: true, name: true } },
    },
    orderBy: { endDate: 'asc' },
  });

  // Enrich with suggested rent and days until end
  return contracts.map((contract) => ({
    ...contract,
    suggestedMonthlyRent: calculateSuggestedRent(contract.monthlyRent),
    daysUntilEnd: Math.round((contract.endDate - today) / (1000 * 60 * 60 * 24)),
  }));
};

// Renew a contract: creates new contract with inherited data, skips deposit
// previousContractId must be ACTIVE and eligible for renewal
export const renewContract = async (previousContractId, data) => {
  const previousContract = await getContract(previousContractId);

  if (!isContractRenewalEligible(previousContract)) {
    throw {
      status: 400,
      message: 'Sólo se puede renovar un contrato vigente al que le falten 2 meses o menos para terminar.',
    };
  }

  if (previousContract.transferredTo.length > 0) {
    throw { status: 409, message: 'Este inquilino se cambia de propiedad. Elimina el borrador del cambio si prefieres renovar.' };
  }

  // Validate that required fields are present before renewal
  const missingFields = [];
  if (!previousContract.templateUsed) missingFields.push('plantilla');
  if (!previousContract.paymentDay) missingFields.push('día de pago');
  if (!previousContract.tenantId) missingFields.push('inquilino');
  if (!previousContract.propertyId) missingFields.push('propiedad');

  if (missingFields.length > 0) {
    throw {
      status: 400,
      message: `No se puede renovar: al contrato anterior le falta ${missingFields.join(', ')}.`,
    };
  }

  // La plantilla se hereda, pero se revalida: si el contrato anterior quedó mal emparejado
  // o el inmueble cambió de tipo, la renovación arrastraría un clausulado equivocado.
  const templateUsed = await resolveTemplateForProperty(
    previousContract.templateUsed,
    previousContract.property,
    previousContract.isFurnished
  );

  const { monthlyRent, durationMonths, representativeId } = data;

  if (!monthlyRent || !durationMonths) {
    throw { status: 400, message: 'Indica la renta mensual y la duración' };
  }

  // La parte de los muebles sube en la misma proporción que la renta.
  const furnitureRent = previousContract.furnitureRent
    ? Math.round((Number(previousContract.furnitureRent) * monthlyRent * 100) / Number(previousContract.monthlyRent)) / 100
    : null;

  // La renovación empieza al día siguiente de que termina el contrato anterior.
  const newStartDate = addDays(previousContract.endDate, 1);

  return prisma.$transaction(async (tx) => {
    // Create new contract with inherited data from previous contract
    const newContract = await tx.contract.create({
      data: {
        tenantId: previousContract.tenantId,
        propertyId: previousContract.propertyId,
        previousContractId: previousContractId,
        representativeId: representativeId || previousContract.representativeId,
        startDate: newStartDate,
        durationMonths,
        paymentDay: previousContract.paymentDay, // Inherit payment day
        endDate: termEnd(newStartDate, durationMonths),
        monthlyRent,
        depositAmount: previousContract.depositAmount, // Inherit for reference, but won't charge
        waterIncluded: previousContract.waterIncluded,
        hasParking: previousContract.hasParking,
        autoRenewal: previousContract.autoRenewal,
        penaltyRules: previousContract.penaltyRules,
        depositReturnPolicy: previousContract.depositReturnPolicy,
        terms: previousContract.terms,
        inventory: previousContract.inventory,
        isFurnished: previousContract.isFurnished,
        furnitureRent,
        utilities: previousContract.utilities,
        convivanceRules: previousContract.convivanceRules,
        witnessInfo: previousContract.witnessInfo,
        landlordsInfo: previousContract.landlordsInfo,
        templateUsed,
        status: 'DRAFT',
      },
      include: includeRelations,
    });

    return withLegalWarnings(newContract);
  });
};
