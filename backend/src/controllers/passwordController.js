import { body, validationResult } from 'express-validator';
import { setRefreshCookie } from './authController.js';
import * as passwordService from '../services/passwordService.js';

const newPassword = (field) =>
  body(field).isString().isLength({ min: 6, max: 72 }).withMessage('Usa entre 6 y 72 caracteres');

const validate = (validators) => async (req, res, next) => {
  await Promise.all(validators.map((validator) => validator.run(req)));
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(422).json({ errors: errors.array() });
  }
  next();
};

export const validateChange = validate([
  body('currentPassword').isString().notEmpty().withMessage('Escribe tu contraseña actual'),
  newPassword('newPassword'),
]);
export const validateConsume = validate([newPassword('password')]);

const sendSession = (res, { accessToken, refreshToken, user }) => {
  setRefreshCookie(res, refreshToken);
  res.json({ accessToken, user });
};

export const change = async (req, res, next) => {
  try {
    sendSession(res, await passwordService.changePassword(req.user.id, req.body));
  } catch (error) {
    next(error);
  }
};

export const getReset = async (req, res, next) => {
  try {
    res.json(await passwordService.getPasswordReset(req.params.token));
  } catch (error) {
    next(error);
  }
};

export const consumeReset = async (req, res, next) => {
  try {
    sendSession(res, await passwordService.consumePasswordReset(req.params.token, req.body.password));
  } catch (error) {
    next(error);
  }
};
