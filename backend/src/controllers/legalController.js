import { body, validationResult } from 'express-validator';
import * as legalProfileService from '../services/legalProfileService.js';

const validators = [
  body('responsibleName').trim().notEmpty().withMessage('Escribe el nombre del responsable').isLength({ max: 160 }),
  body('address').trim().notEmpty().withMessage('Escribe el domicilio').isLength({ max: 300 }),
  body('email').trim().isEmail().withMessage('Escribe un correo válido'),
  body('phone').optional({ values: 'falsy' }).trim().isLength({ max: 20 }).withMessage('El teléfono es demasiado largo'),
];

export const getProfile = async (req, res, next) => {
  try {
    res.json({ profile: await legalProfileService.getLegalProfile() });
  } catch (error) {
    next(error);
  }
};

export const saveProfile = async (req, res, next) => {
  try {
    await Promise.all(validators.map((validator) => validator.run(req)));
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }
    res.json({ profile: await legalProfileService.saveLegalProfile(req.body) });
  } catch (error) {
    next(error);
  }
};
