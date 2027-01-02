import { body, validationResult } from 'express-validator';
import { sendPrivateFile } from '../middleware/upload.js';
import * as signatureService from '../services/contractSignatureService.js';
import { isValidSignature } from '../utils/signatureStrokes.js';

const strokes = body('strokes').custom(isValidSignature).withMessage('Traza tu firma completa');

const requestValidators = [
  // Sin trazo se usa la firma guardada del representante.
  body('strokes').optional().custom(isValidSignature).withMessage('Traza tu firma completa'),
  body('includeDeposit').optional().isBoolean({ strict: true }).withMessage('Valor inválido'),
  body('rentCredit').optional().isFloat({ min: 0, max: 9999999999 }).withMessage('El descuento no puede ser negativo').toFloat(),
];

const signValidators = [
  strokes,
  body('code').isString().matches(/^\d{6}$/).withMessage('El código tiene 6 dígitos'),
  body('accepted').custom((value) => value === true).withMessage('Acepta el contrato para firmarlo'),
  body('authorizesWhatsApp').optional().isBoolean({ strict: true }).withMessage('Valor inválido'),
];

const origin = (req) => ({ ip: req.ip, device: String(req.get('user-agent') ?? 'No identificado').slice(0, 300) });

/** Valida y responde; lo que lance el servicio llega al errorHandler. */
const handle = (action, { validators = [], status = 200 } = {}) => async (req, res, next) => {
  try {
    await Promise.all(validators.map((validator) => validator.run(req)));
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(422).json({ errors: errors.array({ onlyFirstError: true }).map(({ path, msg }) => ({ path, msg })) });
    res.setHeader('Cache-Control', 'no-store');
    const result = await action(req);
    if (result === undefined) return res.status(204).send();
    res.status(status).json(result);
  } catch (error) {
    next(error);
  }
};

export const getOne = handle((req) => signatureService.getSignature(req.params.id));
export const create = handle((req) => signatureService.requestSignature(req.params.id, req.body, { user: req.user, ...origin(req) }), {
  validators: requestValidators,
  status: 201,
});
export const resend = handle((req) => signatureService.resendRequest(req.params.id));
export const cancel = handle((req) => signatureService.cancelRequest(req.params.id));

export const getDocument = async (req, res, next) => {
  try {
    sendPrivateFile(res, await signatureService.getRequestedDocumentPath(req.params.id), 'application/pdf');
  } catch (error) {
    next(error);
  }
};

export const getPublic = handle((req) => signatureService.getPublicSignature(req.params.token));
export const sendCode = handle((req) => signatureService.sendCode(req.params.token), { status: 202 });
export const sign = handle((req) => signatureService.signContract(req.params.token, req.body, origin(req)), { validators: signValidators });

export const openPublicDocument = async (req, res, next) => {
  try {
    const { filePath, isSigned } = await signatureService.openDocument(req.params.token);
    res.setHeader('Content-Disposition', `inline; filename="${isSigned ? 'contrato-firmado' : 'contrato'}.pdf"`);
    sendPrivateFile(res, filePath, 'application/pdf');
  } catch (error) {
    next(error);
  }
};
