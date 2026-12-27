import express from 'express';
import * as handoverController from '../controllers/handoverController.js';
import { authenticateJWT, requireAdmin } from '../middleware/auth.js';

const router = express.Router();

router.use(authenticateJWT, requireAdmin);

router.get('/photos/:photoId/file', handoverController.getPhoto);
router.delete('/photos/:photoId', handoverController.removePhoto);
router.get('/:id', handoverController.getOne);
router.put('/:id', handoverController.update);
router.delete('/:id', handoverController.remove);
router.post('/:id/photos', handoverController.uploadPhoto, handoverController.addPhoto);
router.post('/:id/close', handoverController.close);
router.get('/:id/pdf', handoverController.getPdf);

export default router;
