import { body, validationResult } from 'express-validator';
import * as deletionService from '../services/deletionService.js';
import * as contractService from '../services/contractService.js';
import { previewTransfer } from '../services/contractTransferService.js';
import { stopAutoRenewal } from '../services/contractLifecycleService.js';

// Shared between create/update: the terms that can be set/edited.
const termValidators = [
  // Se permite el pasado a propósito: un uso real es dar de alta contratos que ya
  // están vigentes en el mundo físico (renta cobrada desde antes de usar el sistema).
  // buildPaymentSchedule() ya marca OVERDUE los pagos cuya dueDate cae en el pasado,
  // así que no hay inconsistencia en generar el calendario de un contrato retroactivo.
  body('startDate').isISO8601().withMessage('Elige una fecha de inicio válida'),
  body('durationMonths').isInt({ min: 1, max: 180 }).withMessage('La duración debe ser de 1 a 180 meses'),
  body('paymentDay').isInt({ min: 1, max: 31 }).withMessage('El día de pago debe ser del 1 al 31'),
  body('monthlyRent').isFloat({ min: 0.01 }).withMessage('La renta debe ser mayor a 0'),
  body('depositAmount').isFloat({ min: 0 }).withMessage('El depósito no puede ser negativo'),
  body('waterIncluded').optional().isBoolean(),
  body('hasParking').optional().isBoolean(),
  body('autoRenewal').optional().isBoolean(),
  body('isFurnished').optional().isBoolean().toBoolean(),
  body('furnitureRent')
    .optional({ values: 'null' })
    .isFloat({ min: 0 })
    .withMessage('La renta de los muebles no puede ser negativa'),
  body('inventory').optional({ values: 'null' }).isArray({ max: 200 }).withMessage('El inventario admite hasta 200 artículos'),
  body('inventory.*.name').trim().notEmpty().withMessage('Escribe el nombre del artículo').isLength({ max: 120 }),
  body('inventory.*.quantity').optional().isInt({ min: 1, max: 999 }).withMessage('La cantidad debe ser de 1 a 999').toInt(),
  body('inventory.*.condition').optional().isIn(['Nuevo', 'Bueno', 'Regular']).withMessage('Elige el estado del artículo'),
  body('inventory.*.value').optional({ values: 'null' }).isFloat({ min: 0 }).withMessage('El valor no puede ser negativo'),
  body('inventory.*.notes').optional().isString().trim().isLength({ max: 200 }).withMessage('Las observaciones no pueden pasar de 200 caracteres'),
  body('convivanceRules').optional().isString().isLength({ max: 4000 }).withMessage('Las reglas no pueden pasar de 4000 caracteres'),
  body('witnessInfo.name').optional().isString().isLength({ max: 120 }).withMessage('El nombre no puede pasar de 120 caracteres'),
];

// tenantId/propertyId are only set at creation — the auto-generated payment
// schedule is tied to them, so they aren't editable afterwards.
const createValidators = [
  body('tenantId').notEmpty().withMessage('Elige un inquilino'),
  body('propertyId').notEmpty().withMessage('Elige una propiedad'),
  body('transferredFromId').optional().isString(),
  ...termValidators,
];

const cancelValidators = [
  body('reason').trim().notEmpty().withMessage('Escribe el motivo de la cancelación').isLength({ max: 1000 }).withMessage('El motivo no puede pasar de 1000 caracteres'),
];

const signValidators = [
  body('includeDeposit').optional().isBoolean({ strict: true }).withMessage('Valor inválido'),
  body('rentCredit').optional().isFloat({ min: 0, max: 9999999999 }).withMessage('El descuento no puede ser negativo').toFloat(),
  body('authorizesWhatsApp').optional().isBoolean({ strict: true }).withMessage('Valor inválido'),
];

const runValidators = async (req, validators) => {
  await Promise.all(validators.map((v) => v.run(req)));
  return validationResult(req);
};

export const list = async (req, res, next) => {
  try {
    res.json(await contractService.listContracts());
  } catch (error) {
    next(error);
  }
};

export const getOne = async (req, res, next) => {
  try {
    res.json(await contractService.getContractWithTemplate(req.params.id));
  } catch (error) {
    next(error);
  }
};

const legalCheckValidators = [
  body('propertyId').notEmpty().withMessage('Elige una propiedad'),
  body('durationMonths').isInt({ min: 1 }).withMessage('Indica la duración'),
  body('monthlyRent').isFloat({ min: 0.01 }).withMessage('La renta debe ser mayor a 0'),
  body('depositAmount').isFloat({ min: 0 }).withMessage('El depósito no puede ser negativo'),
];

export const legalCheck = async (req, res, next) => {
  try {
    const errors = await runValidators(req, legalCheckValidators);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }
    const { propertyId, durationMonths, monthlyRent, depositAmount, isFurnished, furnitureRent } = req.body;
    const legalWarnings = await contractService.previewLegalWarnings({
      propertyId,
      durationMonths: Number(durationMonths),
      monthlyRent,
      depositAmount,
      isFurnished,
      furnitureRent,
    });
    res.json({ legalWarnings });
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

    const contract = await contractService.createContract(req.body);
    res.status(201).json(contract);
  } catch (error) {
    next(error);
  }
};

export const update = async (req, res, next) => {
  try {
    const errors = await runValidators(req, termValidators);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }

    const contract = await contractService.updateContract(req.params.id, req.body);
    res.json(contract);
  } catch (error) {
    next(error);
  }
};

/** Qué se borraría, para mostrarlo antes de confirmar. */
export const previewRemoval = async (req, res, next) => {
  try {
    res.json(await deletionService.previewContractDeletion(req.params.id));
  } catch (error) {
    next(error);
  }
};

export const remove = async (req, res, next) => {
  try {
    await deletionService.deleteContract(req.params.id, req.body?.confirmation);
    res.status(204).send();
  } catch (error) {
    next(error);
  }
};

export const generatePdf = async (req, res, next) => {
  try {
    res.json(await contractService.generateContractPdf(req.params.id));
  } catch (error) {
    next(error);
  }
};

export const downloadPdf = async (req, res, next) => {
  try {
    const filePath = await contractService.getContractPdfPath(req.params.id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="contrato-${req.params.id}.pdf"`);
    res.sendFile(filePath);
  } catch (error) {
    next(error);
  }
};

export const markSigned = async (req, res, next) => {
  try {
    const errors = await runValidators(req, signValidators);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }
    const { signedDigitallyPhone, includeDeposit, rentCredit, authorizesWhatsApp } = req.body;
    const contract = await contractService.markAsSigned(req.params.id, { signedDigitallyPhone, includeDeposit, rentCredit, authorizesWhatsApp });
    res.json(contract);
  } catch (error) {
    next(error);
  }
};

export const cancel = async (req, res, next) => {
  try {
    const errors = await runValidators(req, cancelValidators);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }

    const contract = await contractService.cancelContract(req.params.id, req.body.reason);
    res.json(contract);
  } catch (error) {
    next(error);
  }
};

// Lo que pasará con el contrato anterior al firmar un cambio de propiedad
export const getTransfer = async (req, res, next) => {
  try {
    res.json(await previewTransfer(req.params.id));
  } catch (error) {
    next(error);
  }
};

// Detiene la renovación automática de un contrato vigente
export const stopRenewal = async (req, res, next) => {
  try {
    await stopAutoRenewal(req.params.id);
    res.json(await contractService.getContract(req.params.id));
  } catch (error) {
    next(error);
  }
};

// Get all contracts eligible for renewal (within 2 months of end date)
export const getRenewalAlerts = async (req, res, next) => {
  try {
    const contracts = await contractService.getContractsNeedingRenewal();
    res.json(contracts);
  } catch (error) {
    next(error);
  }
};

// Initiate a contract renewal: create new DRAFT contract from previous one
// POST /api/contracts/:id/renew
// Body: { monthlyRent, durationMonths, representativeId? }
export const initiateRenewal = async (req, res, next) => {
  try {
    const renewalValidators = [
      body('monthlyRent').isFloat({ min: 0.01 }).withMessage('La renta debe ser mayor a 0'),
      body('durationMonths').isInt({ min: 1, max: 180 }).withMessage('La duración debe ser de 1 a 180 meses'),
      body('representativeId').optional().isString(),
    ];

    const errors = await runValidators(req, renewalValidators);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }

    // Convert to correct types
    const renewalData = {
      monthlyRent: Number(req.body.monthlyRent),
      durationMonths: Number(req.body.durationMonths),
      representativeId: req.body.representativeId,
    };

    const newContract = await contractService.renewContract(req.params.id, renewalData);
    res.status(201).json(newContract);
  } catch (error) {
    next(error);
  }
};
