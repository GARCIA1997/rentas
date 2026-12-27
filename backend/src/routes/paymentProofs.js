import express from 'express';
import * as paymentProofController from '../controllers/paymentProofController.js';
import { authenticateJWT, requireAdmin } from '../middleware/auth.js';

const router = express.Router();

router.use(authenticateJWT, requireAdmin);

router.get('/', paymentProofController.listPending);
router.get('/:id/file', paymentProofController.getFile);
router.post('/:id/approve', paymentProofController.approve);
router.post('/:id/reject', paymentProofController.reject);

export default router;
