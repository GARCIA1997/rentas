import { body, validationResult } from 'express-validator';
import multer from 'multer';
import * as paymentProofService from '../services/paymentProofService.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
}).single('file');

// Multer reporta sus límites como error genérico; sin traducirlo el inquilino vería un 500.
export const uploadProof = (req, res, next) =>
  upload(req, res, (error) => {
    if (error instanceof multer.MulterError) {
      return res.status(400).json({ error: 'El archivo no se pudo recibir. El máximo es de 8 MB.' });
    }
    next(error);
  });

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
    if (!req.file) {
      return res.status(400).json({ error: 'Adjunta el comprobante' });
    }
    const { amount, paidAt } = req.body;
    res.status(201).json(
      await paymentProofService.submitProof(req.user.id, req.params.id, { file: req.file, amount, paidAt })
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
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.type(mimeType);
    res.sendFile(filePath);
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
