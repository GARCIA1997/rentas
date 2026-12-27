import { body, validationResult } from 'express-validator';
import * as propertyService from '../services/propertyService.js';

// Service area is currently limited to these two municipalities.
export const VALID_CITIES = ['Coahuayana de Hidalgo', 'Villa de Álvarez, Colima'];

const validators = [
  body('name').trim().notEmpty().withMessage('Falta el nombre'),
  body('address').trim().notEmpty().withMessage('Falta la dirección'),
  body('city').isIn(VALID_CITIES).withMessage('Ciudad inválida'),
  body('postalCode').trim().notEmpty().withMessage('Falta el código postal'),
  body('propertyType').isIn(['HOUSE', 'LOCAL']).withMessage('Tipo de propiedad inválido'),
  body('rentalPrice').isFloat({ min: 0.01 }).withMessage('El precio debe ser mayor a cero'),
  body('status').optional().isIn(['OCUPADA', 'LIBRE', 'MANTENIMIENTO']).withMessage('Estado inválido'),
  body('waterIncluded').optional().isBoolean().withMessage('waterIncluded must be a boolean'),
  body('bedrooms').optional({ values: 'null' }).isInt({ min: 0, max: 20 }).withMessage('Los cuartos van de 0 a 20'),
  body('bathrooms').optional({ values: 'null' }).isInt({ min: 0, max: 20 }).withMessage('Los baños van de 0 a 20'),
  body('maintenanceNotes').optional().trim(),
];

const runValidators = async (req) => {
  await Promise.all(validators.map((v) => v.run(req)));
  return validationResult(req);
};

export const list = async (req, res, next) => {
  try {
    const properties = await propertyService.listProperties({ isArchived: req.query.archived === 'true' });
    res.json(properties);
  } catch (error) {
    next(error);
  }
};

export const getOne = async (req, res, next) => {
  try {
    const property = await propertyService.getProperty(req.params.id);
    res.json(property);
  } catch (error) {
    next(error);
  }
};

export const getDetail = async (req, res, next) => {
  try {
    const property = await propertyService.getPropertyDetail(req.params.id);
    res.json(property);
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

    const property = await propertyService.createProperty(req.body, req.user.id);
    res.status(201).json(property);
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

    const property = await propertyService.updateProperty(req.params.id, req.body);
    res.json(property);
  } catch (error) {
    next(error);
  }
};

export const archive = async (req, res, next) => {
  try {
    res.json(await propertyService.setPropertyArchived(req.params.id, true));
  } catch (error) {
    next(error);
  }
};

export const unarchive = async (req, res, next) => {
  try {
    res.json(await propertyService.setPropertyArchived(req.params.id, false));
  } catch (error) {
    next(error);
  }
};

export const remove = async (req, res, next) => {
  try {
    await propertyService.deleteProperty(req.params.id);
    res.status(204).send();
  } catch (error) {
    next(error);
  }
};
