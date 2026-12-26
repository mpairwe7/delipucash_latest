import express from 'express';
import {
  initiatePayment,
  checkPaymentStatus,
  getPaymentHistory,
  getUnifiedSubscriptionStatus,
  cleanupStalePayments,
} from '../controllers/surveyPaymentController.mjs';
import { verifyToken, requireAdmin } from '../utils/verifyUser.mjs';
import { paymentLimiter, statusLimiter } from '../lib/rateLimit.ts';

const router = express.Router();

router.post('/initiate', verifyToken, paymentLimiter, initiatePayment);
router.get('/history', verifyToken, getPaymentHistory);
router.get('/unified-status', verifyToken, getUnifiedSubscriptionStatus);
router.post('/cleanup-stale', verifyToken, requireAdmin, cleanupStalePayments);
router.get('/:paymentId/status', verifyToken, statusLimiter, checkPaymentStatus);

export default router;
