import fs from 'fs/promises';
import { prisma } from '../db/prisma.js';
import { mexicoToday } from '../utils/mexicoDate.js';
import { buildHandoverHtml } from './handoverPdf.js';
import { getMyTenant } from './meService.js';
import { generatePdfBuffer } from './pdfService.js';
import { normalizePhoto, removeUpload, saveUpload, uploadPath } from './uploadStorage.js';

const FOLDER = 'handovers';
const MAX_PHOTOS = 40;

// La cuadrícula del acta usa miniaturas: 40 fotos completas serían unos 10 MB por visita.
const thumbName = (fileName) => `thumb-${fileName}`;
const removePhotoFiles = (fileName) =>
  Promise.all([removeUpload(FOLDER, fileName), removeUpload(FOLDER, thumbName(fileName))]);

const summary = { id: true, contractId: true, type: true, date: true, closedAt: true, _count: { select: { photos: true } } };
const photoSelect = { select: { id: true, area: true, createdAt: true }, orderBy: { createdAt: 'asc' } };
const notFound = { status: 404, message: 'Esa acta ya no existe' };

// Una renovación no vuelve a entregar el inmueble: su acta de entrega es la del primer
// contrato de la cadena.
const findDelivery = async (contractId, select) => {
  const visited = new Set();
  let id = contractId;
  while (id && !visited.has(id)) {
    visited.add(id);
    const contract = await prisma.contract.findUnique({
      where: { id },
      select: { previousContractId: true, handovers: { where: { type: 'ENTREGA' }, select } },
    });
    if (contract?.handovers[0]) return contract.handovers[0];
    id = contract?.previousContractId;
  }
  return null;
};

/** Expediente del contrato: copia firmada y actas. */
export const getContractRecords = async (contractId) => {
  const contract = await prisma.contract.findUnique({
    where: { id: contractId },
    select: {
      signedCopy: { select: { id: true, createdAt: true } },
      handovers: { where: { type: 'DEVOLUCION' }, select: summary },
    },
  });
  if (!contract) throw { status: 404, message: 'Ese contrato ya no existe' };
  return {
    signedCopy: contract.signedCopy,
    delivery: await findDelivery(contractId, summary),
    return: contract.handovers[0] ?? null,
  };
};

const initialItems = (contract, delivery) => {
  if (delivery) return delivery.items.map(({ name }) => ({ name, condition: null, notes: '' }));
  const inventory = Array.isArray(contract.inventory) ? contract.inventory : [];
  return inventory
    .filter((item) => item?.name)
    .map((item) => ({ name: item.name, condition: null, notes: [item.condition, item.notes].filter(Boolean).join('. ') }));
};

export const createHandover = async (contractId, type) => {
  const contract = await prisma.contract.findUnique({
    where: { id: contractId },
    select: {
      signedAt: true,
      status: true,
      inventory: true,
      renewedContracts: { where: { signedAt: { not: null }, status: { not: 'CANCELLED' } }, select: { id: true } },
    },
  });
  if (!contract) throw { status: 404, message: 'Ese contrato ya no existe' };
  if (!contract.signedAt) throw { status: 400, message: 'El contrato debe estar firmado para levantar un acta' };

  const delivery = await findDelivery(contractId, { items: true, closedAt: true });
  if (type === 'ENTREGA') {
    if (contract.status === 'CANCELLED') throw { status: 400, message: 'Este contrato está cancelado' };
    if (delivery) throw { status: 400, message: 'Este inmueble ya tiene acta de entrega' };
  } else {
    if (contract.renewedContracts.length) {
      throw { status: 400, message: 'Este contrato se renovó: registra la devolución en el contrato vigente' };
    }
    if (delivery && !delivery.closedAt) throw { status: 400, message: 'Cierra primero el acta de entrega' };
  }

  // Si dos toques llegan juntos, la llave única rechaza el segundo.
  return prisma.handover.create({
    data: { contractId, type, date: mexicoToday(), items: initialItems(contract, type === 'DEVOLUCION' ? delivery : null) },
    select: summary,
  });
};

export const getHandover = async (id) => {
  const handover = await prisma.handover.findUnique({
    where: { id },
    include: {
      photos: photoSelect,
      contract: {
        select: { id: true, depositAmount: true, tenant: { select: { fullName: true } }, property: { select: { name: true, propertyType: true } } },
      },
    },
  });
  if (!handover) throw notFound;
  const delivery =
    handover.type === 'DEVOLUCION' ? await findDelivery(handover.contractId, { items: true, date: true, photos: photoSelect }) : null;
  return { ...handover, delivery };
};

// Bloquea la fila para que cerrar el acta y editarla no se crucen.
const lockOpen = async (tx, id) => {
  const [handover] = await tx.$queryRaw`SELECT "id", "type", "closedAt" FROM "Handover" WHERE "id" = ${id} FOR UPDATE`;
  if (!handover) throw notFound;
  if (handover.closedAt) throw { status: 400, message: 'El acta ya está cerrada y no se puede modificar' };
  return handover;
};

export const updateHandover = async (id, data) => {
  await prisma.$transaction(async (tx) => {
    const { type } = await lockOpen(tx, id);
    const isReturn = type === 'DEVOLUCION';
    const date = new Date(`${data.date.slice(0, 10)}T00:00:00.000Z`);
    if (date > mexicoToday()) throw { status: 400, message: 'La fecha no puede ser futura', field: 'date' };
    await tx.handover.update({
      where: { id },
      data: {
        date,
        keysCount: data.keysCount ?? null,
        waterReading: data.waterReading || null,
        powerReading: data.powerReading || null,
        notes: data.notes || null,
        items: data.items.map(({ name, condition, notes }) => ({ name, condition: condition ?? null, notes: notes ?? '' })),
        depositDeduction: isReturn ? data.depositDeduction ?? null : null,
        deductionReason: isReturn ? data.deductionReason || null : null,
      },
    });
  });
  return getHandover(id);
};

export const addPhoto = async (id, area, buffer) => {
  const image = await normalizePhoto(buffer, { maxEdge: 1600, quality: 78 });
  const thumb = await normalizePhoto(image, { maxEdge: 320, quality: 70 });
  const fileName = await saveUpload(FOLDER, image, 'jpg');
  try {
    await saveUpload(FOLDER, thumb, 'jpg', thumbName(fileName));
    return await prisma.$transaction(async (tx) => {
      await lockOpen(tx, id);
      if ((await tx.handoverPhoto.count({ where: { handoverId: id } })) >= MAX_PHOTOS) {
        throw { status: 400, message: `El acta admite hasta ${MAX_PHOTOS} fotos` };
      }
      return tx.handoverPhoto.create({ data: { handoverId: id, area, fileName }, select: photoSelect.select });
    });
  } catch (error) {
    await removePhotoFiles(fileName);
    throw error;
  }
};

export const removePhoto = async (photoId) => {
  const photo = await prisma.handoverPhoto.findUnique({ where: { id: photoId } });
  if (!photo) throw { status: 404, message: 'Esa foto ya no existe' };
  await prisma.$transaction(async (tx) => {
    await lockOpen(tx, photo.handoverId);
    await tx.handoverPhoto.delete({ where: { id: photoId } });
  });
  await removePhotoFiles(photo.fileName);
};

export const getPhotoPath = async (photoId, isThumb) => {
  const photo = await prisma.handoverPhoto.findUnique({ where: { id: photoId } });
  if (!photo) throw { status: 404, message: 'Esa foto ya no existe' };
  return uploadPath(FOLDER, isThumb ? thumbName(photo.fileName) : photo.fileName);
};

export const closeHandover = async (id) => {
  await prisma.$transaction(async (tx) => {
    await lockOpen(tx, id);
    const handover = await tx.handover.findUnique({ where: { id }, include: { _count: { select: { photos: true } } } });
    if (handover._count.photos === 0) throw { status: 400, message: 'Agrega al menos una foto antes de cerrar el acta' };
    if (handover.items.some((item) => !item.condition)) {
      throw { status: 400, message: 'Falta revisar el estado de algunos conceptos del inventario' };
    }
    if (Number(handover.depositDeduction) > 0 && !handover.deductionReason) {
      throw { status: 400, message: 'Explica el motivo del descuento al depósito', field: 'deductionReason' };
    }
    await tx.handover.update({ where: { id }, data: { closedAt: new Date() } });
  });
  return getHandover(id);
};

export const deleteHandover = async (id) => {
  const photos = await prisma.$transaction(async (tx) => {
    await lockOpen(tx, id);
    const found = await tx.handoverPhoto.findMany({ where: { handoverId: id }, select: { fileName: true } });
    await tx.handover.delete({ where: { id } });
    return found;
  });
  await Promise.all(photos.map(({ fileName }) => removePhotoFiles(fileName)));
};

export const getHandoverPdf = async (id) => {
  const handover = await prisma.handover.findUnique({
    where: { id },
    include: {
      photos: { orderBy: { createdAt: 'asc' } },
      contract: {
        select: {
          depositAmount: true,
          tenant: { select: { fullName: true } },
          property: { select: { name: true, address: true, city: true } },
          representative: { select: { fullName: true } },
        },
      },
    },
  });
  if (!handover) throw notFound;

  const photos = [];
  // Una por una: 40 fotos decodificadas a la vez agotarían la memoria del VPS.
  for (const { area, fileName } of handover.photos) {
    const image = await normalizePhoto(await fs.readFile(uploadPath(FOLDER, fileName)), { maxEdge: 700, quality: 70 });
    photos.push({ area, src: `data:image/jpeg;base64,${image.toString('base64')}` });
  }
  const delivery = handover.type === 'DEVOLUCION' ? await findDelivery(handover.contractId, { items: true }) : null;
  return generatePdfBuffer(
    buildHandoverHtml({ handover, contract: handover.contract, referenceItems: delivery?.items ?? null, photos })
  );
};

/** El inquilino sólo ve actas cerradas de sus propios contratos. */
export const getMyHandoverPdf = async (userId, id) => {
  const tenant = await getMyTenant(userId);
  const handover = await prisma.handover.findFirst({
    where: { id, closedAt: { not: null }, contract: { tenantId: tenant.id } },
    select: { id: true },
  });
  if (!handover) throw notFound;
  return getHandoverPdf(id);
};
