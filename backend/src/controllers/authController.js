import { body, validationResult } from 'express-validator';
import * as authService from '../services/authService.js';

const REFRESH_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export const setRefreshCookie = (res, refreshToken) =>
  res.cookie('refreshToken', refreshToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: REFRESH_MAX_AGE_MS,
  });

export const login = async (req, res, next) => {
  try {
    // Validation
    await body('phone').matches(/^\d{10}$/).withMessage('El teléfono debe tener 10 dígitos').run(req);
    await body('password').isLength({ min: 6 }).withMessage('La contraseña debe tener al menos 6 caracteres').run(req);

    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }

    const { phone, password } = req.body;
    const result = await authService.loginUser(phone, password);

    setRefreshCookie(res, result.refreshToken);

    res.json({
      accessToken: result.accessToken,
      user: result.user,
    });
  } catch (error) {
    next(error);
  }
};

// No hay registro público: las cuentas se crean únicamente aceptando una invitación
// (ver inviteController.js / POST /api/invites/:token/accept).

export const refresh = async (req, res, next) => {
  try {
    const { refreshToken } = req.cookies;

    if (!refreshToken) {
      return res.status(401).json({ error: 'No refresh token provided' });
    }

    const result = await authService.refreshAccessToken(refreshToken);
    res.json({ accessToken: result.accessToken });
  } catch (error) {
    next(error);
  }
};

export const logout = (req, res) => {
  res.clearCookie('refreshToken');
  res.json({ message: 'Logged out successfully' });
};
