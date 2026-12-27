import { body, validationResult } from 'express-validator';
import * as settlementService from '../services/depositSettlementService.js';

const MAX_AMOUNT = 9999999999;

const createValidators = [
  body('depositHeld').optional({ values: 'null' }).isFloat({ min: 0, max: MAX_AMOUNT }).withMessage('El depósito no puede ser negativo').toFloat(),
  body('expectedRefund').isFloat({ min: 0 }).withMessage('Falta el importe por devolver').toFloat(),
  body('waivesDepositBalance').optional().isBoolean({ strict: true }).withMessage('Valor inválido'),
  body('transfersDeposit').optional().isBoolean({ strict: true }).withMessage('Valor inválido'),
  body('deductions').isArray({ max: 30 }).withMessage('Se admiten hasta 30 descuentos'),
  body('deductions.*.concept').isString().trim().isLength({ min: 1, max: 1000 }).withMessage('Cada descuento necesita un concepto'),
  body('deductions.*.amount').isFloat({ min: 0.01, max: MAX_AMOUNT }).withMessage('El monto debe ser mayor a cero').toFloat(),
];

const refundValidators = [
  body('refundedAt').isISO8601().withMessage('Fecha inválida'),
  body('method').isIn(['TRANSFERENCIA', 'EFECTIVO', 'CHEQUE', 'MANUAL']).withMessage('Forma de entrega inválida'),
  body('notes').optional({ values: 'null' }).isString().trim().isLength({ max: 200 }).withMessage('Usa como máximo 200 caracteres'),
];

const hasErrors = async (req, res, validators) => {
  await Promise.all(validators.map((validator) => validator.run(req)));
  const errors = validationResult(req);
  if (errors.isEmpty()) return false;
  res.status(422).json({ errors: errors.array() });
  return true;
};

export const getOne = async (req, res, next) => {
  try {
    res.json(await settlementService.getSettlement(req.params.id));
  } catch (error) {
    next(error);
  }
};

export const create = async (req, res, next) => {
  try {
    if (await hasErrors(req, res, createValidators)) return;
    const { depositHeld, expectedRefund, waivesDepositBalance, transfersDeposit } = req.body;
    const deductions = req.body.deductions.map(({ concept, amount }) => ({ concept, amount }));
    const data = { depositHeld: depositHeld ?? undefined, expectedRefund, waivesDepositBalance, transfersDeposit, deductions };
    res.status(201).json(await settlementService.createSettlement(req.params.id, data, req.user.id));
  } catch (error) {
    next(error);
  }
};

export const remove = async (req, res, next) => {
  try {
    await settlementService.deleteSettlement(req.params.id);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
};

export const addRefund = async (req, res, next) => {
  try {
    if (await hasErrors(req, res, refundValidators)) return;
    res.status(201).json(await settlementService.addRefund(req.params.id, req.body));
  } catch (error) {
    next(error);
  }
};

export const removeRefund = async (req, res, next) => {
  try {
    res.json(await settlementService.removeRefund(req.params.id));
  } catch (error) {
    next(error);
  }
};

const sendPdf = (res, pdf) => {
  res.setHeader('Cache-Control', 'private, no-store');
  res.type('application/pdf');
  res.send(Buffer.from(pdf));
};

export const getPdf = async (req, res, next) => {
  try {
    sendPdf(res, await settlementService.getSettlementPdf(req.params.id));
  } catch (error) {
    next(error);
  }
};

export const getMyPdf = async (req, res, next) => {
  try {
    sendPdf(res, await settlementService.getMySettlementPdf(req.user.id, req.params.id));
  } catch (error) {
    next(error);
  }
};
