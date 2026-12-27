import { body, validationResult } from 'express-validator';
import { sendPrivateFile, uploadFiles } from '../middleware/upload.js';
import * as handoverService from '../services/handoverService.js';

export const uploadPhoto = uploadFiles('file');

const CONDITIONS = ['GOOD', 'FAIR', 'DAMAGED', 'MISSING'];
const text = (field, max) =>
  body(field).optional({ values: 'null' }).isString().trim().isLength({ max }).withMessage(`Usa como máximo ${max} caracteres`);

const updateValidators = [
  body('date').isISO8601().withMessage('Fecha inválida'),
  body('keysCount').optional({ values: 'null' }).isInt({ min: 0, max: 99 }).withMessage('Escribe un número de 0 a 99').toInt(),
  text('waterReading', 40),
  text('powerReading', 40),
  text('notes', 2000),
  text('deductionReason', 1000),
  body('depositDeduction')
    .optional({ values: 'null' })
    .isFloat({ min: 0, max: 9999999999 })
    .withMessage('El descuento no puede ser negativo'),
  body('items').isArray({ max: 80 }).withMessage('El inventario admite hasta 80 conceptos'),
  body('items.*.name').isString().trim().isLength({ min: 1, max: 120 }).withMessage('Cada concepto necesita un nombre'),
  body('items.*.condition').optional({ values: 'null' }).isIn(CONDITIONS).withMessage('Estado inválido'),
  text('items.*.notes', 300),
];

export const create = async (req, res, next) => {
  try {
    if (!['ENTREGA', 'DEVOLUCION'].includes(req.body.type)) {
      return res.status(400).json({ error: 'Tipo de acta inválido' });
    }
    res.status(201).json(await handoverService.createHandover(req.params.id, req.body.type));
  } catch (error) {
    next(error);
  }
};

export const getRecords = async (req, res, next) => {
  try {
    res.json(await handoverService.getContractRecords(req.params.id));
  } catch (error) {
    next(error);
  }
};

export const getOne = async (req, res, next) => {
  try {
    res.json(await handoverService.getHandover(req.params.id));
  } catch (error) {
    next(error);
  }
};

export const update = async (req, res, next) => {
  try {
    await Promise.all(updateValidators.map((validator) => validator.run(req)));
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }
    res.json(await handoverService.updateHandover(req.params.id, req.body));
  } catch (error) {
    next(error);
  }
};

export const addPhoto = async (req, res, next) => {
  try {
    const [file] = req.files ?? [];
    const area = String(req.body.area ?? '').trim();
    if (!file) return res.status(400).json({ error: 'Adjunta la foto' });
    if (!area || area.length > 60) return res.status(400).json({ error: 'Indica a qué área corresponde la foto' });
    res.status(201).json(await handoverService.addPhoto(req.params.id, area, file.buffer));
  } catch (error) {
    next(error);
  }
};

export const getPhoto = async (req, res, next) => {
  try {
    sendPrivateFile(res, await handoverService.getPhotoPath(req.params.photoId, 'thumb' in req.query), 'image/jpeg');
  } catch (error) {
    next(error);
  }
};

export const removePhoto = async (req, res, next) => {
  try {
    await handoverService.removePhoto(req.params.photoId);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
};

export const close = async (req, res, next) => {
  try {
    res.json(await handoverService.closeHandover(req.params.id));
  } catch (error) {
    next(error);
  }
};

export const remove = async (req, res, next) => {
  try {
    await handoverService.deleteHandover(req.params.id);
    res.status(204).end();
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
    sendPdf(res, await handoverService.getHandoverPdf(req.params.id));
  } catch (error) {
    next(error);
  }
};

export const getMyPdf = async (req, res, next) => {
  try {
    sendPdf(res, await handoverService.getMyHandoverPdf(req.user.id, req.params.id));
  } catch (error) {
    next(error);
  }
};
