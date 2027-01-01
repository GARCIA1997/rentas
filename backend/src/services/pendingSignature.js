import { removeUpload, uploadPath } from './uploadStorage.js';

// Lo mínimo de la firma electrónica que necesitan el contrato y el borrado. Aparte de
// contractSignatureService.js, que depende de ellos.

const FOLDER = 'contract-signatures';

export const signatureFolder = FOLDER;
export const signatureFilePath = (fileName) => uploadPath(FOLDER, fileName);
export const removeSignatureFile = async (fileName) => {
  if (fileName) await removeUpload(FOLDER, fileName);
};

/** Con el contrato ya bloqueado. El inquilino tiene enfrente un PDF con los términos actuales. */
export const assertNoPendingSignature = async (tx, contractId) => {
  const pending = await tx.contractSignature.count({ where: { contractId, signedAt: null, expiresAt: { gt: new Date() } } });
  if (pending > 0) {
    throw { status: 409, message: 'Este contrato está esperando la firma del inquilino. Cancela la solicitud antes de cambiarlo.' };
  }
};

/** Quita una solicitud sin firmar. Devuelve el archivo por borrar cuando la transacción termine. */
export const discardPendingSignature = async (tx, contractId) => {
  const pending = await tx.contractSignature.findFirst({ where: { contractId, signedAt: null } });
  if (!pending) return null;
  await tx.contractSignature.delete({ where: { id: pending.id } });
  return pending.fileName;
};
