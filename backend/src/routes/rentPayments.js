import express from 'express';
import * as rentPaymentController from '../controllers/rentPaymentController.js';
import { authenticateJWT, requireAdmin } from '../middleware/auth.js';

const router = express.Router();

router.use(authenticateJWT, requireAdmin);

router.get('/', rentPaymentController.list);
router.get('/filter/overdue', rentPaymentController.getOverdue);
router.get('/filter/upcoming', rentPaymentController.getUpcoming);
router.get('/export/csv', rentPaymentController.exportCSV);
router.get('/:id', rentPaymentController.getOne);
router.post('/', rentPaymentController.create);
router.put('/:id', rentPaymentController.update);
router.get('/:id/deletion', rentPaymentController.previewRemoval);
router.delete('/:id', rentPaymentController.remove);
router.post('/:id/mark-paid', rentPaymentController.markPaid);
router.post('/:id/transactions', rentPaymentController.addTransaction);
router.delete('/:id/transactions', rentPaymentController.removeTransactions);
router.delete('/:id/transactions/:transactionId', rentPaymentController.removeTransactions);
router.post('/:id/late-fee', rentPaymentController.chargeLateFee);
router.get('/:id/receipt', rentPaymentController.downloadReceipt);

export default router;
