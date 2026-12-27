import * as whatsappService from '../services/whatsappService.js';

const respond = (action, status = 200) => async (req, res, next) => {
  try {
    res.status(status).json(await action(req));
  } catch (error) {
    next(error);
  }
};

// El QR y el código dan acceso al número: que ningún proxy ni navegador los guarde.
export const getStatus = [
  (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  },
  respond(() => whatsappService.getStatus()),
];

export const link = respond((req) => {
  const { phone } = req.body;
  if (phone && !/^\d{10}$/.test(phone)) throw { status: 400, message: 'El teléfono debe tener 10 dígitos' };
  return whatsappService.requestLink(phone);
}, 202);

export const unlink = respond(() => whatsappService.requestUnlink(), 202);

export const updateSettings = respond((req) => {
  if (typeof req.body.enabled !== 'boolean') throw { status: 400, message: 'enabled must be a boolean' };
  return whatsappService.setEnabled(req.body.enabled);
});

export const sendTest = respond((req) => whatsappService.sendTest(req.user.id), 202);

export const listMessages = respond(() => whatsappService.listMessages());

export const retryMessage = respond((req) => whatsappService.retryMessage(req.params.id), 202);
