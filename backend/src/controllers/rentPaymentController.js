import { body, validationResult } from 'express-validator';
import * as deletionService from '../services/deletionService.js';
import * as rentPaymentService from '../services/rentPaymentService.js';

const PAYMENT_METHODS = ['MANUAL', 'TRANSFERENCIA', 'EFECTIVO', 'CHEQUE'];

// Lo cobrado se deriva de los abonos. Aceptar estos campos en silencio haría creer a un
// cliente viejo que registró un pago.
const rejectPaidFields = body(['amountPaid', 'paidDate'])
  .not()
  .exists()
  .withMessage('Registra el dinero recibido como abono. Actualiza la app si ves este mensaje.');

const transactionValidators = [
  body('amount').isFloat({ min: 0.01 }).withMessage('El monto debe ser mayor a cero'),
  body('method').isIn(PAYMENT_METHODS).withMessage('Método de pago inválido'),
  body('paidAt').optional({ values: 'falsy' }).isISO8601().withMessage('Fecha de pago inválida'),
  body('notes').optional({ values: 'null' }).trim().isLength({ max: 500 }).withMessage('La nota es muy larga'),
];

// Full validation for creation — every payment needs a contract, due date and amount.
const createValidators = [
  body('contractId').notEmpty().withMessage('Falta el contrato'),
  body('dueDate').isISO8601().withMessage('Fecha de vencimiento inválida'),
  body('amountDue')
    .isFloat({ min: 0.01 })
    .withMessage('El monto debe ser mayor a cero'),
  rejectPaidFields,
  body('paymentMethod')
    .optional()
    .isIn(PAYMENT_METHODS)
    .withMessage('Método de pago inválido'),
  body('notes').optional().trim(),
];

// Updates are partial, so nothing here is required.
const updateValidators = [
  body('contractId').optional().notEmpty().withMessage('Falta el contrato'),
  body('dueDate').optional().isISO8601().withMessage('Fecha de vencimiento inválida'),
  body('amountDue')
    .optional()
    .isFloat({ min: 0.01 })
    .withMessage('El monto debe ser mayor a cero'),
  rejectPaidFields,
  body('paymentMethod')
    .optional()
    .isIn(PAYMENT_METHODS)
    .withMessage('Método de pago inválido'),
  body('notes').optional().trim(),
];

const runValidators = async (req, validators) => {
  await Promise.all(validators.map((v) => v.run(req)));
  return validationResult(req);
};

export const list = async (req, res, next) => {
  try {
    res.json(await rentPaymentService.listPayments());
  } catch (error) {
    next(error);
  }
};

export const getOne = async (req, res, next) => {
  try {
    res.json(await rentPaymentService.getPayment(req.params.id));
  } catch (error) {
    next(error);
  }
};

export const create = async (req, res, next) => {
  try {
    const errors = await runValidators(req, createValidators);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }

    const payment = await rentPaymentService.createPayment(req.body);
    res.status(201).json(payment);
  } catch (error) {
    next(error);
  }
};

export const update = async (req, res, next) => {
  try {
    const errors = await runValidators(req, updateValidators);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }

    const payment = await rentPaymentService.updatePayment(req.params.id, req.body);
    res.json(payment);
  } catch (error) {
    next(error);
  }
};

/** Qué se borraría, para mostrarlo antes de confirmar. */
export const previewRemoval = async (req, res, next) => {
  try {
    res.json(await deletionService.previewPaymentDeletion(req.params.id));
  } catch (error) {
    next(error);
  }
};

export const remove = async (req, res, next) => {
  try {
    await deletionService.deletePayment(req.params.id, req.body?.confirmation);
    res.status(204).send();
  } catch (error) {
    next(error);
  }
};

export const markPaid = async (req, res, next) => {
  try {
    const payment = await rentPaymentService.markAsPaid(req.params.id, req.body.paymentMethod, req.user.id);
    res.json(payment);
  } catch (error) {
    next(error);
  }
};

export const addTransaction = async (req, res, next) => {
  try {
    const errors = await runValidators(req, transactionValidators);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }
    const { amount, method, paidAt, notes } = req.body;
    res.status(201).json(
      await rentPaymentService.addTransaction(req.params.id, { amount, method, paidAt, notes }, req.user.id)
    );
  } catch (error) {
    next(error);
  }
};

export const removeTransactions = async (req, res, next) => {
  try {
    res.json(await rentPaymentService.removeTransactions(req.params.id, req.params.transactionId));
  } catch (error) {
    next(error);
  }
};

export const chargeLateFee = async (req, res, next) => {
  try {
    const errors = await runValidators(req, [
      body('amount').optional().isFloat({ min: 0.01 }).withMessage('El recargo debe ser mayor a cero'),
    ]);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }
    res.status(201).json(await rentPaymentService.chargeLateFee(req.params.id, req.body.amount));
  } catch (error) {
    next(error);
  }
};

export const getOverdue = async (req, res, next) => {
  try {
    const payments = await rentPaymentService.getOverduePayments();
    res.json(payments);
  } catch (error) {
    next(error);
  }
};

export const getUpcoming = async (req, res, next) => {
  try {
    const daysAhead = req.query.days ? parseInt(req.query.days, 10) : 7;
    const payments = await rentPaymentService.getUpcomingPayments(daysAhead);
    res.json(payments);
  } catch (error) {
    next(error);
  }
};

export const downloadReceipt = async (req, res, next) => {
  try {
    const pdfBuffer = await rentPaymentService.generateReceiptPdf(req.params.id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="recibo-${req.params.id}.pdf"`);
    res.send(pdfBuffer);
  } catch (error) {
    next(error);
  }
};

export const exportCSV = async (req, res, next) => {
  try {
    const csv = await rentPaymentService.generatePaymentsCSV();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="pagos.csv"');
    res.send(csv);
  } catch (error) {
    next(error);
  }
};
