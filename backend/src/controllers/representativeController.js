import { body, validationResult } from 'express-validator';
import * as representativeService from '../services/representativeService.js';
import { isValidSignature } from '../utils/signatureStrokes.js';

const validators = [
  body('fullName')
    .trim()
    .notEmpty()
    .withMessage('Falta el nombre completo')
    .isLength({ min: 3 })
    .withMessage('El nombre debe tener al menos 3 letras'),
  body('email')
    .optional({ values: 'falsy' })
    .trim()
    .toLowerCase()
    .isEmail()
    .withMessage('Escribe un correo válido'),
  body('phone')
    .optional({ values: 'falsy' })
    .matches(/^\d{10}$/)
    .withMessage('El teléfono debe tener 10 dígitos'),
  body('position')
    .optional()
    .trim(),
  body('idDocument')
    .optional({ values: 'falsy' })
    .trim()
    .customSanitizer((value) => value.toUpperCase())
    .matches(/^[A-Z0-9]{6,18}$/)
    .withMessage('Usa de 6 a 18 letras y números, sin espacios'),
  body('signature').optional({ values: 'null' }).custom(isValidSignature).withMessage('Traza la firma completa'),
  body('isActive').optional().isBoolean().withMessage('isActive must be a boolean'),
];

const runValidators = async (req) => {
  await Promise.all(validators.map((v) => v.run(req)));
  return validationResult(req);
};

export const list = async (req, res, next) => {
  try {
    const representatives = await representativeService.listRepresentatives();
    res.json(representatives);
  } catch (error) {
    next(error);
  }
};

export const getOne = async (req, res, next) => {
  try {
    const representative = await representativeService.getRepresentative(req.params.id);
    res.json(representative);
  } catch (error) {
    next(error);
  }
};

export const create = async (req, res, next) => {
  try {
    const errors = await runValidators(req);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }

    const representative = await representativeService.createRepresentative(req.body, req.user.id);
    res.status(201).json(representative);
  } catch (error) {
    next(error);
  }
};

export const update = async (req, res, next) => {
  try {
    const errors = await runValidators(req);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }

    const representative = await representativeService.updateRepresentative(req.params.id, req.body);
    res.json(representative);
  } catch (error) {
    next(error);
  }
};

export const remove = async (req, res, next) => {
  try {
    await representativeService.deleteRepresentative(req.params.id);
    res.status(204).send();
  } catch (error) {
    next(error);
  }
};
