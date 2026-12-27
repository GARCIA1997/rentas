import express from 'express';
import * as expenseController from '../controllers/expenseController.js';
import { authenticateJWT, requireAdmin } from '../middleware/auth.js';

const router = express.Router();

router.use(authenticateJWT, requireAdmin);

router.get('/', expenseController.validateList, expenseController.list);
router.post('/', expenseController.validateCreate, expenseController.create);
router.put('/:id', expenseController.validateUpdate, expenseController.update);
router.delete('/:id', expenseController.remove);

export default router;
