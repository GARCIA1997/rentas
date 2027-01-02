import { prisma } from '../db/prisma.js';
import { contractSignedMessage, isBackfilled } from '../whatsapp/messages.js';
import { enqueue } from '../whatsapp/outbox.js';
import { recordAudit } from './auditService.js';
import { getMyTenant } from './meService.js';
import { generatePdfBuffer } from './pdfService.js';
import { discardPendingSignature, removeSignatureFile } from './pendingSignature.js';
import { isPdf, normalizePhoto, removeUpload, saveUpload, uploadPath } from './uploadStorage.js';

const FOLDER = 'signed-contracts';

export const removeSignedCopyFile = (fileName) => removeUpload(FOLDER, fileName);
export const signedCopyFilePath = (fileName) => uploadPath(FOLDER, fileName);
export const saveSignedCopyFile = (pdf) => saveUpload(FOLDER, pdf, 'pdf');

// Las hojas fotografiadas se guardan como un solo PDF: es lo que se comparte e imprime.
const pagesToPdf = async (buffers) => {
  const pages = [];
  for (const buffer of buffers) {
    const image = await normalizePhoto(buffer, { maxEdge: 2000, quality: 78, message: 'Cada hoja debe ser una foto válida' });
    pages.push(`<div class="page"><img src="data:image/jpeg;base64,${image.toString('base64')}"></div>`);
  }
  return generatePdfBuffer(`<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><style>
    body { margin: 0; }
    .page { height: 236mm; display: flex; align-items: center; justify-content: center; break-inside: avoid; }
    .page + .page { break-before: page; }
    img { max-width: 100%; max-height: 100%; }
  </style></head><body>${pages.join('')}</body></html>`);
};

export const saveSignedCopy = async (contractId, files, adminId) => {
  const contract = await prisma.contract.findUnique({
    where: { id: contractId },
    select: { signedAt: true, signature: { select: { signedAt: true } }, tenant: { select: { fullName: true } }, property: { select: { name: true } } },
  });
  if (!contract) throw { status: 404, message: 'Ese contrato ya no existe' };
  if (!contract.signedAt) {
    throw { status: 400, message: 'Marca el contrato como firmado antes de guardar la copia con firmas' };
  }

  // Reemplazarla borraría la hoja de firmas, que es la prueba de quién firmó.
  if (contract.signature?.signedAt) {
    throw { status: 409, message: 'Este contrato se firmó electrónicamente: su copia con firmas no se puede reemplazar' };
  }

  const buffers = files.map((file) => file.buffer);
  const hasPdf = buffers.some(isPdf);
  if (hasPdf && buffers.length > 1) {
    throw { status: 400, message: 'Envía un solo PDF, o sólo fotos de las hojas' };
  }
  const fileName = await saveSignedCopyFile(hasPdf ? buffers[0] : await pagesToPdf(buffers));

  let previous;
  let saved;
  let discardedFile;
  try {
    [previous, saved, discardedFile] = await prisma.$transaction(async (tx) => {
      // El candado evita que dos reemplazos simultáneos dejen un archivo huérfano.
      await tx.$queryRaw`SELECT "id" FROM "Contract" WHERE "id" = ${contractId} FOR UPDATE`;
      // Con la copia en papel, un envío a firma a medias queda sin efecto.
      const discarded = await discardPendingSignature(tx, contractId);
      if (await tx.contractSignature.count({ where: { contractId } })) {
        throw { status: 409, message: 'El inquilino acaba de firmar este contrato electrónicamente' };
      }
      const current = await tx.signedCopy.findUnique({ where: { contractId } });
      const data = { fileName, uploadedBy: adminId, createdAt: new Date() };
      const copy = await tx.signedCopy.upsert({
        where: { contractId },
        update: data,
        create: { contractId, ...data },
        select: { id: true, createdAt: true },
      });
      if (!current) {
        const signed = await tx.contract.findUnique({
          where: { id: contractId },
          include: { tenant: { select: { fullName: true } }, property: { select: { name: true } } },
        });
        // Guardar la copia de un contrato que ya venía corriendo es poner al día el expediente.
        if (signed.status === 'ACTIVE' && !isBackfilled(signed.startDate, data.createdAt)) {
          await enqueue([contractSignedMessage(signed)], tx);
        }
      }
      // Reemplazarla borra la evidencia anterior.
      if (current) {
        await recordAudit(tx, {
          action: 'SIGNED_COPY_REPLACED',
          entityType: 'Contract',
          entityId: contractId,
          summary: `Reemplazó la copia firmada del contrato de ${contract.tenant.fullName} en ${contract.property.name}`,
        });
      }
      return [current, copy, discarded];
    });
  } catch (error) {
    await removeUpload(FOLDER, fileName);
    throw error;
  }
  if (previous) await removeUpload(FOLDER, previous.fileName);
  await removeSignatureFile(discardedFile);
  return saved;
};

export const getSignedCopyPath = async (contractId) => {
  const copy = await prisma.signedCopy.findUnique({ where: { contractId } });
  if (!copy) throw { status: 404, message: 'Aún no hay copia firmada de este contrato' };
  return signedCopyFilePath(copy.fileName);
};

export const getMySignedCopyPath = async (userId, contractId) => {
  const tenant = await getMyTenant(userId);
  const contract = await prisma.contract.findFirst({ where: { id: contractId, tenantId: tenant.id }, select: { id: true } });
  if (!contract) throw { status: 404, message: 'Ese contrato ya no existe' };
  return getSignedCopyPath(contractId);
};
