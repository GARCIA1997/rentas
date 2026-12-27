import express from 'express';
import * as authController from '../controllers/authController.js';
import { createLoginLimiter } from '../middleware/loginLimiter.js';

const router = express.Router();

router.post('/login', createLoginLimiter(), authController.login);
router.post('/refresh', authController.refresh);
router.post('/logout', authController.logout);

export default router;
