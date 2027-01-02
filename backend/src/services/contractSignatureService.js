import crypto from 'crypto';
import fs from 'fs/promises';
import { prisma } from '../db/prisma.js';
import { electronicSignatureBasis, resolveJurisdiction } from '../db/legalFramework.js';
import { enqueue, optIn, optOut } from '../whatsapp/outbox.js';
import { signatureCodeMessage, signatureRequestMessage } from '../whatsapp/messages.js';
import { getSession, isWorkerOnline } from '../whatsapp/session.js';
import { recordAudit, runAsActor } from './auditService.js';
import {
  activateContract,
  assertPropertyAvailable,
  attachSignature,
  getContract,
  lockContract,
  renderContractPdf,
  saveContractPdf,
} from './contractService.js';
import { previewTransfer } from './contractTransferService.js';
import { notifyAdmins } from './notificationService.js';
import { discardPendingSignature, removeSignatureFile, signatureFilePath, signatureFolder } from './pendingSignature.js';
import { buildSignedPdf } from './signatureSheetPdf.js';
import { removeSignedCopyFile, saveSignedCopyFile, signedCopyFilePath } from './signedCopyService.js';
import { saveUpload } from './uploadStorage.js';

// Firma electrónica simple: el administrador firma y envía; el inquilino lee el PDF congelado, traza
// su firma y la confirma con un código que llega a su WhatsApp. Ver "Firma electrónica" en CLAUDE.md.

const LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CODE_TTL_MS = 10 * 60 * 1000;
const CODE_COOLDOWN_MS = 60 * 1000;
const MAX_CODES = 8;
const MAX_ATTEMPTS = 5;

export const CONSENT_TEXT =
  'Leí el contrato completo, con sus anexos, y acepto sus términos. Estoy de acuerdo en firmarlo por medios electrónicos y reconozco como mía la firma que tracé y confirmé con el código enviado a mi WhatsApp.';

const sha256 = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');
const signingUrl = (token) => `${(process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '')}/firmar?token=${token}`;
const isPending = (signature) => Boolean(signature) && !signature.signedAt && signature.expiresAt > new Date();

const withContract = {
  contract: {
    include: {
      tenant: { select: { fullName: true, whatsappOptOutAt: true } },
      property: { select: { name: true, address: true, city: true } },
    },
  },
};

// ---- Administrador ----

const isWhatsAppReady = (session) => session.enabled && session.status === 'CONNECTED' && isWorkerOnline(session);

/**
 * Se firma un borrador o un contrato que se marcó como firmado y sigue activo sin copia con firmas.
 * En el segundo caso la firma se agrega después, sin volver a activarlo.
 */
const assertSignable = async (db, contract) => {
  if (contract.signature?.signedAt) throw { status: 409, message: 'Este contrato ya está firmado' };
  if (!contract.signedAt) return;
  if (contract.status !== 'ACTIVE') throw { status: 409, message: 'Este contrato ya terminó: no se puede enviar a firma' };
  if ((await db.signedCopy.count({ where: { contractId: contract.id } })) > 0) {
    throw { status: 409, message: 'Este contrato ya tiene su copia con firmas' };
  }
};

/** Lo que impide enviarlo a firma. Se revisa todo antes, para no fallar cuando el inquilino ya firmó. */
const findBlockers = async (contract) => {
  const blockers = [];
  if (!isWhatsAppReady(await getSession())) {
    blockers.push('WhatsApp no está conectado o sus envíos están apagados. Revísalo en Ajustes: por ahí llega el código de firma.');
  }
  if (!contract.representative) {
    blockers.push(
      contract.signedAt
        ? 'El contrato se activó sin representante, que es quien firma como arrendador, y ya no se puede editar. Sube la copia firmada en papel.'
        : 'Elige un representante: es quien firma como arrendador.'
    );
  }
  if (!/^\d{10}$/.test(contract.tenant.phone ?? '')) blockers.push('El inquilino no tiene un teléfono de 10 dígitos en su perfil.');
  if (contract.witnessInfo?.name) blockers.push('Este contrato lleva la firma de un testigo. Fírmenlo en papel.');
  const addReason = (error) => {
    if (!error.status) throw error;
    blockers.push(error.message);
  };
  await assertSignable(prisma, contract).catch(addReason);
  // Ya activo, su propiedad y su cambio se resolvieron al activarlo.
  if (contract.signedAt) return blockers;
  if (contract.transferredFromId) {
    await previewTransfer(contract.id).then((preview) => blockers.push(...preview.blockers), addReason);
  }
  await assertPropertyAvailable(prisma, contract).catch(addReason);
  return blockers;
};

const describeRequest = (signature) => ({
  link: signature.signedAt ? null : signingUrl(signature.token),
  createdAt: signature.createdAt,
  expiresAt: signature.expiresAt,
  isExpired: !signature.signedAt && !isPending(signature),
  documentOpenedAt: signature.documentOpenedAt,
  signedAt: signature.signedAt,
  tenantPhone: signature.tenantPhone,
  documentHash: signature.documentHash,
  signedHash: signature.signedHash,
});

export const getSignature = async (contractId) => {
  const contract = await getContract(contractId);
  const signature = await prisma.contractSignature.findUnique({ where: { contractId } });
  const jurisdiction = resolveJurisdiction(contract.property.city);
  const message =
    signature &&
    (await prisma.whatsAppMessage.findFirst({
      where: { referenceId: signature.id, kind: 'SIGNATURE_REQUEST' },
      orderBy: { createdAt: 'desc' },
      select: { status: true, lastError: true },
    }));
  return {
    blockers: contract.signature?.signedAt ? [] : await findBlockers(contract),
    isWhatsAppReady: isWhatsAppReady(await getSession()),
    legalNotice: electronicSignatureBasis(jurisdiction)
      ? null
      : `No hemos confirmado que el ${jurisdiction.civilCode} equipare esta firma con la autógrafa. Hasta que lo revise un abogado, la firma en papel es la opción segura.`,
    request: signature && { ...describeRequest(signature), message },
  };
};

export const requestSignature = async (contractId, { strokes, includeDeposit, rentCredit }, { user, ip, device }) => {
  const contract = await getContract(contractId);
  await assertSignable(prisma, contract);
  const [blocker] = await findBlockers(contract);
  if (blocker) throw { status: 409, message: blocker };

  const saved =
    !strokes && (await prisma.representative.findUnique({ where: { id: contract.representative.id }, select: { signature: true } }))?.signature;
  if (!strokes && !saved) throw { status: 422, field: 'strokes', message: 'Traza la firma del arrendador' };

  const original = await renderContractPdf(contract, { isElectronic: true });
  const fileName = await saveUpload(signatureFolder, original, 'pdf');

  let result;
  try {
    result = await prisma.$transaction(async (tx) => {
      const current = await lockContract(tx, contractId);
      await assertSignable(tx, current);
      // El PDF se generó antes del candado: si alguien editó entretanto, describe otros términos.
      if (+current.updatedAt !== +contract.updatedAt) {
        throw { status: 409, message: 'El contrato cambió mientras se preparaba. Revísalo y vuelve a enviarlo.' };
      }
      if (isPending(await tx.contractSignature.findUnique({ where: { contractId } }))) {
        throw { status: 409, message: 'Este contrato ya está esperando la firma del inquilino' };
      }
      const discardedFile = await discardPendingSignature(tx, contractId);
      const now = new Date();
      const signature = await tx.contractSignature.create({
        data: {
          contractId,
          token: crypto.randomBytes(32).toString('hex'),
          createdAt: now,
          expiresAt: new Date(now.getTime() + LINK_TTL_MS),
          fileName,
          documentHash: sha256(original),
          landlordName: contract.representative.fullName,
          landlordSignature: strokes ?? saved,
          isLandlordSignatureSaved: !strokes,
          landlordUserId: user.id,
          landlordAccount: `${user.firstName} ${user.lastName}`.trim(),
          landlordIp: ip,
          landlordDevice: device,
          includeDeposit: includeDeposit ?? !contract.transferredFromId,
          rentCredit,
          tenantName: contract.tenant.fullName,
          tenantPhone: contract.tenant.phone,
        },
      });
      const queued = await enqueue([signatureRequestMessage(signature, contract, signingUrl(signature.token))], tx);
      await recordAudit(tx, {
        action: 'SIGNATURE_REQUESTED',
        entityType: 'Contract',
        entityId: contractId,
        summary: `Firmó como ${signature.landlordName} y envió a firma electrónica el contrato de ${contract.tenant.fullName} en ${contract.property.name}`,
      });
      return { discardedFile, whatsappQueued: queued > 0 };
    });
  } catch (error) {
    await removeSignatureFile(fileName);
    throw error;
  }
  await removeSignatureFile(result.discardedFile);
  return { ...(await getSignature(contractId)), whatsappQueued: result.whatsappQueued };
};

/** Vuelve a mandar el mismo enlace. */
export const resendRequest = async (contractId) => {
  const signature = await prisma.contractSignature.findUnique({ where: { contractId }, include: withContract });
  if (!isPending(signature)) throw { status: 409, message: 'Esa solicitud ya no está vigente. Envía el contrato otra vez.' };
  const isWaiting = await prisma.whatsAppMessage.count({
    where: { referenceId: signature.id, kind: 'SIGNATURE_REQUEST', status: { in: ['QUEUED', 'SENDING'] } },
  });
  if (isWaiting > 0) throw { status: 409, message: 'El enlace ya está en la cola de envío' };
  const queued = await enqueue([signatureRequestMessage(signature, signature.contract, signingUrl(signature.token))]);
  if (queued === 0) throw { status: 409, message: 'El inquilino no ha autorizado avisos por WhatsApp. Compártele tú el enlace.' };
};

export const cancelRequest = async (contractId) => {
  const fileName = await prisma.$transaction(async (tx) => {
    const contract = await lockContract(tx, contractId);
    if (contract.signature?.signedAt) throw { status: 409, message: 'Este contrato ya está firmado' };
    const discarded = await discardPendingSignature(tx, contractId);
    if (!discarded) throw { status: 404, message: 'Este contrato no tiene una firma pendiente' };
    await recordAudit(tx, {
      action: 'SIGNATURE_CANCELLED',
      entityType: 'Contract',
      entityId: contractId,
      summary: `Canceló la firma electrónica del contrato de ${contract.tenant.fullName} en ${contract.property.name}`,
    });
    return discarded;
  });
  await removeSignatureFile(fileName);
};

/** El PDF enviado a firma. El administrador no usa el enlace del inquilino: marcaría que éste lo abrió. */
export const getRequestedDocumentPath = async (contractId) => {
  const signature = await prisma.contractSignature.findUnique({ where: { contractId }, select: { fileName: true } });
  if (!signature) throw { status: 404, message: 'Este contrato no se ha enviado a firma' };
  return signatureFilePath(signature.fileName);
};

// ---- Inquilino, con el token del enlace ----

const findByToken = async (token) => {
  const signature = await prisma.contractSignature.findUnique({ where: { token }, include: withContract });
  // También al ya firmado: el enlace sigue abriendo la copia hasta su vencimiento, y no más.
  // Si el contrato terminó o se canceló mientras esperaba la firma, tampoco.
  const isOver = signature && !signature.signedAt && ['CANCELLED', 'EXPIRED'].includes(signature.contract.status);
  if (!signature || isOver || signature.expiresAt < new Date()) {
    throw { status: 410, message: 'Este enlace ya no sirve. Pide uno nuevo al administrador.' };
  }
  return signature;
};

const findUnsigned = async (token) => {
  const signature = await findByToken(token);
  if (signature.signedAt) throw { status: 409, message: 'Este contrato ya está firmado' };
  if (!signature.documentOpenedAt) throw { status: 409, message: 'Abre y lee el contrato antes de firmar' };
  return signature;
};

export const getPublicSignature = async (token) => {
  const signature = await findByToken(token);
  const { contract } = signature;
  return {
    tenantName: signature.tenantName,
    landlordName: signature.landlordName,
    phoneHint: signature.tenantPhone.slice(-4),
    expiresAt: signature.expiresAt,
    documentOpenedAt: signature.documentOpenedAt,
    signedAt: signature.signedAt,
    consentText: CONSENT_TEXT,
    // Así aparece el interruptor de avisos: encendido, salvo que ya se haya dado de baja.
    suggestsWhatsApp: !contract.tenant.whatsappOptOutAt,
    property: contract.property,
    startDate: contract.startDate,
    endDate: contract.endDate,
    monthlyRent: contract.monthlyRent,
    depositAmount: contract.depositAmount,
    paymentDay: contract.paymentDay,
  };
};

/** El contrato por firmar o, ya firmado, la copia con las firmas. */
export const openDocument = async (token) => {
  const signature = await findByToken(token);
  if (signature.signedAt) {
    const copy = await prisma.signedCopy.findUniqueOrThrow({ where: { contractId: signature.contractId } });
    return { filePath: signedCopyFilePath(copy.fileName), isSigned: true };
  }
  await prisma.contractSignature.updateMany({
    where: { id: signature.id, documentOpenedAt: null },
    data: { documentOpenedAt: new Date() },
  });
  return { filePath: signatureFilePath(signature.fileName), isSigned: false };
};

export const sendCode = async (token) => {
  const signature = await findUnsigned(token);
  if (!isWhatsAppReady(await getSession())) {
    throw { status: 503, message: 'Ahora no podemos enviar el código. Intenta más tarde o avisa al administrador.' };
  }

  await prisma.$transaction(async (tx) => {
    const now = new Date();
    // La condición es el límite: dos toques seguidos mandan un solo código.
    const { count } = await tx.contractSignature.updateMany({
      where: {
        id: signature.id,
        signedAt: null,
        codesSent: { lt: MAX_CODES },
        OR: [{ codeSentAt: null }, { codeSentAt: { lte: new Date(now.getTime() - CODE_COOLDOWN_MS) } }],
      },
      data: {
        code: String(crypto.randomInt(1_000_000)).padStart(6, '0'),
        codeSentAt: now,
        codeExpiresAt: new Date(now.getTime() + CODE_TTL_MS),
        codeAttempts: 0,
        codesSent: { increment: 1 },
      },
    });
    const current = await tx.contractSignature.findUnique({ where: { id: signature.id } });
    if (count === 0) {
      throw {
        status: 429,
        message:
          current?.codesSent >= MAX_CODES
            ? 'Ya pediste demasiados códigos. Solicita un enlace nuevo al administrador.'
            : 'Espera un minuto antes de pedir otro código.',
      };
    }
    // Directo a la cola y no con enqueue(): lo pide el propio inquilino, aunque no reciba otros avisos.
    await tx.whatsAppMessage.create({ data: signatureCodeMessage(signature, current.codesSent) });
  });
  return { resendInSeconds: CODE_COOLDOWN_MS / 1000 };
};

// Cada intento se cuenta antes de comparar: probar códigos en paralelo no da intentos de más.
const verifyCode = async (id, code) => {
  const { count } = await prisma.contractSignature.updateMany({
    where: { id, signedAt: null, code: { not: null }, codeExpiresAt: { gt: new Date() }, codeAttempts: { lt: MAX_ATTEMPTS } },
    data: { codeAttempts: { increment: 1 } },
  });
  if (count === 0) throw { status: 400, field: 'code', message: 'Ese código ya no sirve. Pide otro.' };
  const signature = await prisma.contractSignature.findUnique({ where: { id }, include: withContract });
  if (!crypto.timingSafeEqual(Buffer.from(signature.code), Buffer.from(code))) {
    throw { status: 400, field: 'code', message: 'El código no coincide. Revisa el mensaje más reciente.' };
  }
  return signature;
};

const readOriginal = async ({ fileName, documentHash }) => {
  const original = await fs.readFile(signatureFilePath(fileName));
  if (sha256(original) !== documentHash) throw new Error(`El PDF enviado a firma cambió: ${fileName}`);
  return original;
};

export const signContract = async (token, { strokes, code, authorizesWhatsApp }, { ip, device }) => {
  const pending = await verifyCode((await findUnsigned(token)).id, code);
  const { contract } = pending;
  const evidence = {
    signedAt: new Date(),
    tenantSignature: strokes,
    tenantIp: ip,
    tenantDevice: device,
    consentText: CONSENT_TEXT,
  };
  // Chromium tarda: se genera antes de la transacción, que así sólo bloquea un instante.
  const signedPdf = await buildSignedPdf({ original: await readOriginal(pending), signature: { ...pending, ...evidence }, contract });
  const copyName = await saveSignedCopyFile(signedPdf);

  try {
    await runAsActor({ id: null, firstName: pending.tenantName, lastName: '' }, () =>
      prisma.$transaction(async (tx) => {
        const locked = await lockContract(tx, contract.id);
        await assertSignable(tx, locked);
        // El código es la condición: si entretanto se canceló, se pidió otro o ya se firmó, no aplica.
        const { count } = await tx.contractSignature.updateMany({
          where: { id: pending.id, signedAt: null, code },
          data: { ...evidence, code: null, signedHash: sha256(signedPdf) },
        });
        if (count === 0) throw { status: 409, message: 'Esta solicitud cambió. Abre el enlace de nuevo.' };
        // Antes de activar: de esto depende que reciba su copia. Una página abierta antes de existir
        // el interruptor no lo manda, y entonces no cambia nada.
        if (authorizesWhatsApp) await optIn(contract.tenantId, { isExplicit: true }, tx);
        else if (authorizesWhatsApp === false) await optOut([contract.tenantId], tx);
        const admin = await tx.user.findUnique({ where: { id: pending.landlordUserId }, select: { phone: true } });
        await tx.signedCopy.create({ data: { contractId: contract.id, fileName: copyName } });
        const signature = { signedAt: evidence.signedAt, adminPhone: admin?.phone ?? null };
        if (locked.signedAt) {
          await attachSignature(tx, locked, signature);
        } else {
          await activateContract(tx, locked, {
            signedDigitallyPhone: true,
            includeDeposit: pending.includeDeposit,
            rentCredit: pending.rentCredit === null ? undefined : Number(pending.rentCredit),
            signature,
          }).catch((error) => {
            // El motivo es para el administrador: puede nombrar a otro inquilino.
            throw error.status ? { isActivation: true, reason: error.message } : error;
          });
        }
        // Al final: si algo de lo anterior falla, no se pisa el PDF del borrador.
        saveContractPdf(contract.id, signedPdf);
      })
    );
  } catch (error) {
    await removeSignedCopyFile(copyName);
    if (!error.isActivation) throw error;
    await notifyAdmins(
      'CONTRACT_SIGNED',
      `${pending.tenantName} no pudo firmar el contrato de ${contract.property.name}: ${error.reason}`,
      `/contracts/${contract.id}`
    );
    throw { status: 409, message: 'No se pudo completar la firma. Ya avisamos al administrador.' };
  }

  // La firma ya quedó: si el aviso falla, no se le dice al inquilino que no firmó.
  await notifyAdmins('CONTRACT_SIGNED', `${pending.tenantName} firmó el contrato de ${contract.property.name}.`, `/contracts/${contract.id}`).catch(
    (error) => console.error('No se pudo avisar de una firma:', error)
  );
  return getPublicSignature(token);
};
