import express from 'express';
import * as whatsappController from '../controllers/whatsappController.js';
import { authenticateJWT, requireAdmin } from '../middleware/auth.js';

const router = express.Router();

router.use(authenticateJWT, requireAdmin);

router.get('/status', whatsappController.getStatus);
router.post('/link', whatsappController.link);
router.post('/unlink', whatsappController.unlink);
router.put('/settings', whatsappController.updateSettings);
router.post('/test', whatsappController.sendTest);
router.get('/messages', whatsappController.listMessages);
router.post('/messages/:id/retry', whatsappController.retryMessage);

export default router;
