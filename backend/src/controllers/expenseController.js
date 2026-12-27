import { body, query, validationResult } from 'express-validator';
import * as expenseService from '../services/expenseService.js';

const CATEGORIES = ['MANTENIMIENTO', 'SERVICIOS', 'PREDIAL', 'SEGURO', 'COMISION', 'OTRO'];

const validate = (validators) => async (req, res, next) => {
  await Promise.all(validators.map((validator) => validator.run(req)));
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(422).json({ errors: errors.array() });
  }
  next();
};

const expenseFields = [
  body('category').isIn(CATEGORIES).withMessage('Categoría inválida'),
  body('amount').isFloat({ min: 0.01 }).withMessage('El monto debe ser mayor a cero'),
  body('date').isISO8601().withMessage('Fecha inválida'),
  body('description').optional({ values: 'null' }).trim().isLength({ max: 500 }).withMessage('La descripción es muy larga'),
];

export const validateList = validate([
  query('propertyId').optional().isString().withMessage('Propiedad inválida'),
  query('from').optional().isISO8601().withMessage('Fecha inválida'),
]);
export const validateCreate = validate([
  body('propertyId').isString().notEmpty().withMessage('Elige una propiedad'),
  ...expenseFields,
]);
export const validateUpdate = validate(expenseFields);

export const list = async (req, res, next) => {
  try {
    res.json(await expenseService.listExpenses(req.query));
  } catch (error) {
    next(error);
  }
};

export const create = async (req, res, next) => {
  try {
    res.status(201).json(await expenseService.createExpense(req.body, req.user.id));
  } catch (error) {
    next(error);
  }
};

export const update = async (req, res, next) => {
  try {
    res.json(await expenseService.updateExpense(req.params.id, req.body));
  } catch (error) {
    next(error);
  }
};

export const remove = async (req, res, next) => {
  try {
    await expenseService.deleteExpense(req.params.id);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
};
