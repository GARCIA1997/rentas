import crypto from 'crypto';
import bcryptjs from 'bcryptjs';
import { prisma } from '../db/prisma.js';
import { issueTokens } from './authService.js';

const INVITE_TTL_DAYS = 7;

// Único mecanismo de alta de cuentas: no hay registro público abierto. Un admin genera
// la invitación; el token viaja en la URL, así que debe ser largo e impredecible.
const generateToken = () => crypto.randomBytes(32).toString('hex');

// Separa "Juan Carlos Pérez López" en { firstName: 'Juan', lastName: 'Carlos Pérez López' }.
// Tenant.fullName es un solo campo; User necesita firstName/lastName por separado, y el
// split exacto no importa para nada funcional (login es por teléfono, no por nombre).
const splitFullName = (fullName) => {
  const parts = fullName.trim().split(/\s+/);
  const [firstName, ...rest] = parts;
  return { firstName, lastName: rest.join(' ') || firstName };
};

export const createInvite = async ({ role, tenantId, createdByUserId }) => {
  if (role === 'INQUILINO') {
    if (!tenantId) {
      throw { status: 400, message: 'tenantId is required for tenant invites' };
    }
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) {
      throw { status: 404, message: 'Inquilino no encontrado' };
    }
    if (tenant.userId) {
      throw { status: 400, message: 'Este inquilino ya tiene una cuenta' };
    }
    if (!tenant.phone) {
      throw { status: 400, message: 'Registra primero el teléfono del inquilino: con él inicia sesión' };
    }
  }

  const invite = await prisma.registrationInvite.create({
    data: {
      token: generateToken(),
      role,
      tenantId: role === 'INQUILINO' ? tenantId : null,
      createdBy: createdByUserId,
      expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000),
    },
  });

  return invite;
};

// Valida el token y devuelve sólo lo que la pantalla de registro necesita mostrar —
// nunca datos sensibles del tenant más allá de nombre/teléfono para confirmarle a quien
// abre el link que el enlace es el suyo.
export const getInviteDetails = async (token) => {
  const invite = await prisma.registrationInvite.findUnique({
    where: { token },
    include: { tenant: { select: { fullName: true, phone: true } } },
  });

  if (!invite) {
    throw { status: 404, message: 'Pide al administrador que te comparta un nuevo enlace de registro.' };
  }
  if (invite.usedAt) {
    throw { status: 410, message: 'Ya fue utilizado: cada invitación sirve para crear una sola cuenta.' };
  }
  if (invite.expiresAt < new Date()) {
    throw { status: 410, message: 'Ya venció. Pide al administrador que genere uno nuevo.' };
  }

  return {
    role: invite.role,
    tenant: invite.tenant ? { fullName: invite.tenant.fullName, phone: invite.tenant.phone } : null,
  };
};

const acceptAdminInvite = async (tx, invite, { phone, password, firstName, lastName, email }) => {
  if (!phone || !password || !firstName || !lastName) {
    throw { status: 400, message: 'Faltan datos: nombre, apellido, teléfono y contraseña' };
  }
  if (!/^\d{10}$/.test(phone)) {
    throw { status: 400, message: 'El teléfono debe tener 10 dígitos' };
  }
  const existing = await tx.user.findUnique({ where: { phone } });
  if (existing) {
    throw { status: 400, message: 'Ese teléfono ya tiene una cuenta', field: 'phone' };
  }

  const passwordHash = await bcryptjs.hash(password, 10);
  return tx.user.create({
    data: { phone, passwordHash, firstName, lastName, email, role: 'ADMIN', status: 'ACTIVE' },
  });
};

const acceptTenantInvite = async (tx, invite, { password }) => {
  if (!password || password.length < 6) {
    throw { status: 400, message: 'La contraseña debe tener al menos 6 caracteres' };
  }

  const tenant = await tx.tenant.findUnique({ where: { id: invite.tenantId } });
  if (!tenant) {
    throw { status: 404, message: 'Inquilino no encontrado' };
  }
  if (tenant.userId) {
    throw { status: 400, message: 'Este inquilino ya tiene una cuenta' };
  }

  const existing = await tx.user.findUnique({ where: { phone: tenant.phone } });
  if (existing) {
    throw { status: 400, message: 'Ese teléfono ya tiene una cuenta', field: 'phone' };
  }

  const { firstName, lastName } = splitFullName(tenant.fullName);
  const passwordHash = await bcryptjs.hash(password, 10);
  const user = await tx.user.create({
    data: {
      phone: tenant.phone,
      passwordHash,
      firstName,
      lastName,
      email: tenant.email,
      role: 'INQUILINO',
      status: 'ACTIVE',
    },
  });

  // Enlace directo por id, no por coincidencia de teléfono: el link ya identifica al
  // tenant exacto, así que no hace falta el heurístico de "match por teléfono" de antes.
  await tx.tenant.update({ where: { id: tenant.id }, data: { userId: user.id } });

  return user;
};

export const acceptInvite = async (token, payload) => {
  const invite = await prisma.registrationInvite.findUnique({ where: { token } });

  if (!invite) throw { status: 404, message: 'Pide al administrador que te comparta un nuevo enlace de registro.' };
  if (invite.usedAt) throw { status: 410, message: 'Ya fue utilizado: cada invitación sirve para crear una sola cuenta.' };
  if (invite.expiresAt < new Date()) throw { status: 410, message: 'Ya venció. Pide al administrador que genere uno nuevo.' };

  const user = await prisma.$transaction(async (tx) => {
    const newUser =
      invite.role === 'ADMIN' ? await acceptAdminInvite(tx, invite, payload) : await acceptTenantInvite(tx, invite, payload);

    await tx.registrationInvite.update({
      where: { id: invite.id },
      data: { usedAt: new Date(), usedByUserId: newUser.id },
    });

    return newUser;
  });

  return issueTokens(user);
};
