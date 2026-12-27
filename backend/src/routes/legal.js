import express from 'express';
import * as legalController from '../controllers/legalController.js';
import { authenticateJWT, requireAdmin } from '../middleware/auth.js';

const router = express.Router();

// Pública a propósito: la ley pide que el aviso de privacidad identifique al responsable.
router.get('/profile', legalController.getProfile);
router.put('/profile', authenticateJWT, requireAdmin, legalController.saveProfile);

export default router;
