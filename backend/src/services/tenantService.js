import fs from 'fs';
import path from 'path';
import { prisma } from '../db/prisma.js';
import { normalizeIneImageForStorage } from './imagePreprocessor.js';
import { recordAudit } from './auditService.js';
import { currentContract } from '../utils/currentContract.js';
import { optOut } from '../whatsapp/outbox.js';

const UPLOADS_DIR = path.join(process.cwd(), 'uploads', 'tenants');

// Tenants no longer carry a direct property FK — their current property (if
// any) is derived from their active contract, if they have one.
const activeContractInclude = {
  contracts: {
    where: { status: 'ACTIVE' },
    include: { property: { select: { id: true, name: true, city: true } } },
  },
};

// El frontend toma contracts[0] como el contrato vigente.
const withCurrentContract = (tenant) => ({ ...tenant, contracts: [currentContract(tenant.contracts)].filter(Boolean) });

export const listTenants = async ({ isArchived = false } = {}) => {
  const tenants = await prisma.tenant.findMany({
    where: { archivedAt: isArchived ? { not: null } : null },
    include: activeContractInclude,
    orderBy: { createdAt: 'desc' },
  });
  return tenants.map(withCurrentContract);
};

export const getTenant = async (id) => {
  const tenant = await prisma.tenant.findUnique({
    where: { id },
    include: { ...activeContractInclude, user: { select: { status: true } } },
  });

  if (!tenant) {
    throw { status: 404, message: 'Inquilino no encontrado' };
  }

  return withCurrentContract(tenant);
};

// Links a tenant record to a self-registered user account when their phone
// numbers match, so the tenant portal can find "their" data regardless of
// whether they registered before or after the admin created the tenant record.
const findMatchingUserId = async (phone) => {
  if (!phone) return null;
  const user = await prisma.user.findFirst({ where: { phone, role: 'INQUILINO' } });
  return user?.id ?? null;
};

export const createTenant = async (data) => {
  const userId = await findMatchingUserId(data.phone);

  return prisma.tenant.create({
    data: {
      userId,
      fullName: data.fullName,
      email: data.email,
      phone: data.phone,
      idDocument: data.idDocument,
      status: data.status ?? 'ACTIVE',
      notes: data.notes,
      address: data.address,
      curp: data.curp,
      birthDate: data.birthDate ? new Date(data.birthDate) : undefined,
      ineExpiryDate: data.ineExpiryDate ? new Date(data.ineExpiryDate) : undefined,
      ineCic: data.ineCic,
    },
  });
};

// Registra que el inquilino autorizó (o retiró) los avisos por WhatsApp.
export const setWhatsAppConsent = async (id, optIn) => {
  const tenant = await getTenant(id);
  if (optIn && !tenant.phone) {
    throw { status: 400, message: 'Registra primero el teléfono del inquilino' };
  }
  if (optIn) await prisma.tenant.update({ where: { id }, data: { whatsappOptInAt: tenant.whatsappOptInAt ?? new Date() } });
  else await optOut([id]);
  return getTenant(id);
};

export const updateTenant = async (id, data) => {
  const existing = await getTenant(id);

  const hasNewPhone = data.phone && data.phone !== existing.phone;

  // Con cuenta, el teléfono es su usuario: cambia en los dos lados. Sin cuenta, se busca una.
  const userId = hasNewPhone && !existing.userId ? await findMatchingUserId(data.phone) : undefined;
  if (hasNewPhone && existing.userId) {
    const taken = await prisma.user.findUnique({ where: { phone: data.phone } });
    if (taken && taken.id !== existing.userId) {
      throw { status: 400, message: 'Ese teléfono ya lo usa otra cuenta', field: 'phone' };
    }
  }

  return prisma.tenant.update({
    where: { id },
    data: {
      ...(hasNewPhone && existing.userId && { user: { update: { phone: data.phone } } }),
      ...(userId && { user: { connect: { id: userId } } }),
      fullName: data.fullName,
      email: data.email,
      phone: data.phone,
      idDocument: data.idDocument,
      status: data.status,
      notes: data.notes,
      address: data.address,
      curp: data.curp,
      birthDate: data.birthDate ? new Date(data.birthDate) : undefined,
      ineExpiryDate: data.ineExpiryDate ? new Date(data.ineExpiryDate) : undefined,
      ineCic: data.ineCic,
    },
  });
};

export const removeIneFiles = (tenantId) => fs.rmSync(path.join(UPLOADS_DIR, tenantId), { recursive: true, force: true });

export const deleteTenant = async (id) => {
  const { fullName, userId } = await getTenant(id);

  const contracts = await prisma.contract.count({ where: { tenantId: id } });
  if (contracts > 0) {
    throw {
      status: 409,
      message: 'Este inquilino tiene contratos y no se puede eliminar. Puedes archivarlo.',
    };
  }

  await prisma.$transaction(async (tx) => {
    await tx.tenant.delete({ where: { id } });
    // Su cuenta se va con él: si quedara, seguiría entrando y su teléfono estaría ocupado.
    if (userId) {
      await tx.user.deleteMany({ where: { id: userId, role: 'INQUILINO', tenants: { none: {} } } });
    }
    await recordAudit(tx, {
      action: 'DELETED',
      entityType: 'Tenant',
      entityId: id,
      summary: `Eliminó al inquilino ${fullName}`,
    });
  });
  removeIneFiles(id);
};

// Archivar es la salida para lo que ya tiene historial: deja de estorbar en listas y
// selectores, pero sus contratos y cobros siguen ahí.
export const setTenantArchived = async (id, isArchived) => {
  const { fullName } = await getTenant(id);

  if (isArchived) {
    const openContracts = await prisma.contract.count({
      where: { tenantId: id, status: { in: ['ACTIVE', 'DRAFT'] } },
    });
    if (openContracts > 0) {
      throw { status: 409, message: 'Tiene un contrato activo o en borrador. Ciérralo antes de archivar.' };
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.tenant.update({ where: { id }, data: { archivedAt: isArchived ? new Date() : null } });
    await recordAudit(tx, {
      action: isArchived ? 'ARCHIVED' : 'UNARCHIVED',
      entityType: 'Tenant',
      entityId: id,
      summary: `${isArchived ? 'Archivó' : 'Restauró'} al inquilino ${fullName}`,
    });
  });
  return getTenant(id);
};

// Guarda las fotos del INE tras crear el tenant (necesita el id para el nombre de carpeta).
// Se conservan como respaldo — decisión explícita, no sólo procesar-y-descartar — así que
// viven fuera del control de versiones y se sirven únicamente por rutas autenticadas de
// admin (ver tenantController.getIneFront/getIneBack), nunca de forma pública.
// Las imágenes se normalizan (orientación EXIF + resolución acotada) antes de
// escribirlas, pero NO se alteran sus tonos: son el respaldo de la identificación.
export const saveIneImages = async (tenantId, { front, back }) => {
  if (!front && !back) return getTenant(tenantId);

  const dir = path.join(UPLOADS_DIR, tenantId);
  fs.mkdirSync(dir, { recursive: true });

  const writeSide = async (file, side) => {
    // La normalización siempre devuelve un buffer usable (cae al original si falla),
    // así que se escribe siempre con extensión .jpg, que es lo que produce.
    const buffer = await normalizeIneImageForStorage(file.buffer);
    const fileName = `${side}.jpg`;
    fs.writeFileSync(path.join(dir, fileName), buffer);
    return `/uploads/tenants/${tenantId}/${fileName}`;
  };

  const data = {};
  if (front) data.ineFrontUrl = await writeSide(front, 'front');
  if (back) data.ineBackUrl = await writeSide(back, 'back');

  return prisma.tenant.update({ where: { id: tenantId }, data });
};

// Devuelve la ruta absoluta en disco de la foto pedida, o null si no existe — el
// controller decide qué responder (404 vs. sendFile) según lo que reciba.
export const getIneImagePath = async (tenantId, side) => {
  const tenant = await getTenant(tenantId);
  const url = side === 'front' ? tenant.ineFrontUrl : tenant.ineBackUrl;
  if (!url) return null;
  return path.join(process.cwd(), url.replace(/^\//, ''));
};
