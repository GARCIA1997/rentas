import { body, validationResult } from 'express-validator';
import multer from 'multer';
import * as deletionService from '../services/deletionService.js';
import * as tenantService from '../services/tenantService.js';
import * as tenantAccessService from '../services/tenantAccessService.js';
import * as reportService from '../services/reportService.js';

// Las fotos del INE llegan como multipart junto con los demás campos, no como JSON —
// se guardan en memoria brevemente y tenantService las escribe a disco tras crear el
// tenant (necesita su id para el nombre de carpeta).
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 }, // 8MB por foto, de sobra para una foto de celular
  fileFilter: (req, file, cb) => cb(null, file.mimetype.startsWith('image/')),
});
export const uploadIneImages = upload.fields([
  { name: 'ineFront', maxCount: 1 },
  { name: 'ineBack', maxCount: 1 },
]);

// CURP: 4 letras, 6 dígitos (fecha AAMMDD), H/M, 5 letras, 1 alfanumérico, 1 dígito.
const CURP_REGEX = /^[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d$/;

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
  body('idDocument')
    .optional({ values: 'falsy' })
    .trim()
    .customSanitizer((value) => value.toUpperCase())
    .matches(/^[A-Z0-9]{6,18}$/)
    .withMessage('Usa de 6 a 18 letras y números, sin espacios'),
  body('status').optional().isIn(['ACTIVE', 'EVICTED', 'MOVED_OUT']).withMessage('Estado inválido'),
  body('notes').optional({ values: 'null' }).trim().isLength({ max: 2000 }).withMessage('Las notas admiten hasta 2000 caracteres'),
  body('address').optional({ values: 'falsy' }).trim().isLength({ max: 500 }).withMessage('El domicilio admite hasta 500 caracteres'),
  body('curp')
    .optional({ values: 'falsy' })
    .trim()
    .customSanitizer((value) => value.toUpperCase())
    .matches(CURP_REGEX)
    .withMessage('La CURP no tiene un formato válido'),
  body('birthDate').optional({ values: 'falsy' }).isISO8601().withMessage('Fecha de nacimiento inválida'),
  body('ineExpiryDate').optional({ values: 'falsy' }).isISO8601().withMessage('Vigencia del INE inválida'),
  body('ineCic').optional({ values: 'falsy' }).matches(/^\d{9}$/).withMessage('El CIC debe tener 9 dígitos'),
];

const runValidators = async (req) => {
  await Promise.all(validators.map((v) => v.run(req)));
  return validationResult(req);
};

export const list = async (req, res, next) => {
  try {
    const tenants = await tenantService.listTenants({ isArchived: req.query.archived === 'true' });
    res.json(tenants);
  } catch (error) {
    next(error);
  }
};

export const getOne = async (req, res, next) => {
  try {
    const tenant = await tenantService.getTenant(req.params.id);
    res.json(tenant);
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

    let tenant = await tenantService.createTenant(req.body);

    // req.files sólo existe cuando la petición fue multipart (el wizard de escaneo de
    // INE); el alta manual normal sigue llegando como JSON y esto se salta sin más.
    const front = req.files?.ineFront?.[0];
    const back = req.files?.ineBack?.[0];
    if (front || back) {
      tenant = await tenantService.saveIneImages(tenant.id, { front, back });
    }

    res.status(201).json(tenant);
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

    const tenant = await tenantService.updateTenant(req.params.id, req.body);
    res.json(tenant);
  } catch (error) {
    next(error);
  }
};

export const updateWhatsAppConsent = async (req, res, next) => {
  try {
    if (typeof req.body.optIn !== 'boolean') {
      return res.status(422).json({ errors: [{ msg: 'optIn must be a boolean' }] });
    }
    res.json(await tenantService.setWhatsAppConsent(req.params.id, req.body.optIn));
  } catch (error) {
    next(error);
  }
};

export const setAccess = async (req, res, next) => {
  try {
    if (typeof req.body.enabled !== 'boolean') {
      return res.status(422).json({ errors: [{ msg: 'enabled debe ser verdadero o falso' }] });
    }
    res.json(await tenantAccessService.setTenantAccess(req.params.id, req.body.enabled));
  } catch (error) {
    next(error);
  }
};

export const createPasswordReset = async (req, res, next) => {
  try {
    const { token, expiresAt } = await tenantAccessService.createTenantPasswordReset(req.params.id);
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    res.status(201).json({ link: `${frontendUrl}/reset-password?token=${token}`, expiresAt });
  } catch (error) {
    next(error);
  }
};

export const archive = async (req, res, next) => {
  try {
    res.json(await tenantService.setTenantArchived(req.params.id, true));
  } catch (error) {
    next(error);
  }
};

export const unarchive = async (req, res, next) => {
  try {
    res.json(await tenantService.setTenantArchived(req.params.id, false));
  } catch (error) {
    next(error);
  }
};

/** Qué se borraría, para mostrarlo antes de confirmar. */
export const previewRemoval = async (req, res, next) => {
  try {
    res.json(await deletionService.previewTenantDeletion(req.params.id));
  } catch (error) {
    next(error);
  }
};

export const remove = async (req, res, next) => {
  try {
    await deletionService.deleteTenant(req.params.id, req.body?.confirmation);
    res.status(204).send();
  } catch (error) {
    next(error);
  }
};

const sendIneImage = async (req, res, next, side) => {
  try {
    const filePath = await tenantService.getIneImagePath(req.params.id, side);
    if (!filePath) {
      return res.status(404).json({ error: 'No hay foto guardada' });
    }
    res.sendFile(filePath);
  } catch (error) {
    next(error);
  }
};

// Autenticadas por el mismo router.use(authenticateJWT, requireAdmin) que todo lo
// demás en routes/tenants.js — nunca públicas, son fotos de identificación oficial.
export const getIneFront = (req, res, next) => sendIneImage(req, res, next, 'front');
export const getIneBack = (req, res, next) => sendIneImage(req, res, next, 'back');

// Reportes de ESTE tenant — la vía principal del admin hacia sus conversaciones
// (perfil del inquilino → sus reportes), aparte del listado global de /reports.
export const getReports = async (req, res, next) => {
  try {
    res.json(await reportService.getTenantReports(req.params.id));
  } catch (error) {
    next(error);
  }
};
