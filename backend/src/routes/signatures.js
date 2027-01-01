import express from 'express';
import * as signatureController from '../controllers/contractSignatureController.js';

const router = express.Router();

// Públicas: el inquilino puede no tener cuenta. El token del enlace es la credencial para leer el
// contrato; para firmarlo hace falta además el código que llega a su WhatsApp.
router.get('/:token', signatureController.getPublic);
router.get('/:token/document', signatureController.openPublicDocument);
router.post('/:token/code', signatureController.sendCode);
router.post('/:token', signatureController.sign);

export default router;
