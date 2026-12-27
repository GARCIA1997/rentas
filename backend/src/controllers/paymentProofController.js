import { body, validationResult } from 'express-validator';
import { sendPrivateFile, uploadFiles } from '../middleware/upload.js';
import * as paymentProofService from '../services/paymentProofService.js';

export const uploadProof = uploadFiles('file');

const submitValidators = [
  body('amount').isFloat({ min: 0.01 }).withMessage('El monto debe ser mayor a cero'),
  body('paidAt').isISO8601().withMessage('Fecha de pago inválida'),
];

export const submit = async (req, res, next) => {
  try {
    await Promise.all(submitValidators.map((validator) => validator.run(req)));
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }
    const [file] = req.files ?? [];
    if (!file) {
      return res.status(400).json({ error: 'Adjunta el comprobante' });
    }
    const { amount, paidAt } = req.body;
    res.status(201).json(
      await paymentProofService.submitProof(req.user.id, req.params.id, { file, amount, paidAt })
    );
  } catch (error) {
    next(error);
  }
};

export const listPending = async (req, res, next) => {
  try {
    res.json(await paymentProofService.listPendingProofs());
  } catch (error) {
    next(error);
  }
};

export const getFile = async (req, res, next) => {
  try {
    const { filePath, mimeType } = await paymentProofService.getProofFile(req.params.id);
    sendPrivateFile(res, filePath, mimeType);
  } catch (error) {
    next(error);
  }
};

export const approve = async (req, res, next) => {
  try {
    res.json(await paymentProofService.approveProof(req.params.id, req.user.id));
  } catch (error) {
    next(error);
  }
};

export const reject = async (req, res, next) => {
  try {
    const reason = String(req.body.reason ?? '').trim();
    if (!reason || reason.length > 300) {
      return res.status(400).json({ error: 'Escribe un motivo de hasta 300 caracteres' });
    }
    await paymentProofService.rejectProof(req.params.id, req.user.id, reason);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
};
