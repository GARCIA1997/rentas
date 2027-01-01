import express from 'express';
import * as contractController from '../controllers/contractController.js';
import * as settlementController from '../controllers/depositSettlementController.js';
import * as handoverController from '../controllers/handoverController.js';
import * as signatureController from '../controllers/contractSignatureController.js';
import * as signedCopyController from '../controllers/signedCopyController.js';
import { authenticateJWT, requireAdmin } from '../middleware/auth.js';

const router = express.Router();

router.use(authenticateJWT, requireAdmin);

router.get('/renewal-alerts', contractController.getRenewalAlerts);
router.get('/', contractController.list);
router.get('/:id', contractController.getOne);
router.post('/', contractController.create);
router.post('/legal-check', contractController.legalCheck);
router.put('/:id', contractController.update);
router.get('/:id/deletion', contractController.previewRemoval);
router.delete('/:id', contractController.remove);
router.post('/:id/generate-pdf', contractController.generatePdf);
router.get('/:id/pdf', contractController.downloadPdf);
router.post('/:id/mark-signed', contractController.markSigned);
router.get('/:id/signature', signatureController.getOne);
router.post('/:id/signature', signatureController.create);
router.delete('/:id/signature', signatureController.cancel);
router.post('/:id/signature/resend', signatureController.resend);
router.get('/:id/signature/document', signatureController.getDocument);
router.get('/:id/transfer', contractController.getTransfer);
router.post('/:id/cancel', contractController.cancel);
router.post('/:id/stop-renewal', contractController.stopRenewal);
router.post('/:id/renew', contractController.initiateRenewal);
router.get('/:id/records', handoverController.getRecords);
router.post('/:id/handovers', handoverController.create);
router.get('/:id/deposit-settlement', settlementController.getOne);
router.post('/:id/deposit-settlement', settlementController.create);
router.delete('/:id/deposit-settlement', settlementController.remove);
router.post('/:id/deposit-settlement/refund', settlementController.addRefund);
router.delete('/:id/deposit-settlement/refund', settlementController.removeRefund);
router.get('/:id/deposit-settlement/pdf', settlementController.getPdf);
router.get('/:id/signed-copy', signedCopyController.getFile);
router.post('/:id/signed-copy', signedCopyController.uploadPages, signedCopyController.save);

export default router;
