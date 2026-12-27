import express from 'express';
import * as passwordController from '../controllers/passwordController.js';

const router = express.Router();

// Públicas: quien llega aquí no puede iniciar sesión. El token del enlace es la credencial.
router.get('/:token', passwordController.getReset);
router.post('/:token', passwordController.validateConsume, passwordController.consumeReset);

export default router;
