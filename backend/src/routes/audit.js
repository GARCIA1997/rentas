import express from 'express';
import { listAudit } from '../services/auditService.js';
import { authenticateJWT, requireAdmin } from '../middleware/auth.js';

const router = express.Router();

router.use(authenticateJWT, requireAdmin);

router.get('/', async (req, res, next) => {
  try {
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;
    res.json(await listAudit(cursor));
  } catch (error) {
    next(error);
  }
});

export default router;
