import bcryptjs from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../db/prisma.js';

export const loginUser = async (phone, password) => {
  const user = await prisma.user.findUnique({ where: { phone } });

  if (!user) {
    throw { status: 401, message: 'Teléfono o contraseña incorrectos' };
  }

  const isPasswordValid = await bcryptjs.compare(password, user.passwordHash);

  if (!isPasswordValid) {
    throw { status: 401, message: 'Teléfono o contraseña incorrectos' };
  }

  if (user.status !== 'ACTIVE') {
    throw { status: 403, message: 'Tu cuenta está desactivada' };
  }

  return issueTokens(user);
};

// Compartido con inviteService: arma la misma respuesta { accessToken, refreshToken, user }
// que login, para que aceptar una invitación deje al usuario logueado igual que un login.
export const issueTokens = (user) => ({
  accessToken: generateAccessToken(user),
  refreshToken: generateRefreshToken(user),
  user: {
    id: user.id,
    phone: user.phone,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    role: user.role,
  },
});

/** El usuario de un token vigente, o null si la cuenta se desactivó o la sesión se cerró. */
export const findSessionUser = async ({ id, sessionVersion = 0 }) => {
  const user = await prisma.user.findUnique({
    where: { id },
    select: { id: true, phone: true, firstName: true, lastName: true, role: true, status: true, sessionVersion: true },
  });
  return user?.status === 'ACTIVE' && user.sessionVersion === sessionVersion ? user : null;
};

export const refreshAccessToken = async (refreshToken) => {
  try {
    const decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);
    const user = await findSessionUser(decoded);

    if (!user) {
      throw { status: 403, message: 'Tu cuenta ya no está activa' };
    }

    const newAccessToken = generateAccessToken(user);
    return { accessToken: newAccessToken };
  } catch (error) {
    throw { status: 403, message: 'Invalid refresh token' };
  }
};

const generateAccessToken = (user) => {
  return jwt.sign(
    {
      id: user.id,
      phone: user.phone,
      role: user.role,
      sessionVersion: user.sessionVersion,
      type: 'access',
    },
    process.env.JWT_SECRET,
    { expiresIn: '30d' }
  );
};

const generateRefreshToken = (user) => {
  return jwt.sign(
    {
      id: user.id,
      sessionVersion: user.sessionVersion,
      type: 'refresh',
    },
    process.env.JWT_REFRESH_SECRET,
    { expiresIn: '7d' }
  );
};
