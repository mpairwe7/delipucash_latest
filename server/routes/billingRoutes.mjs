import express from 'express';
import {
  getBillingStatus,
  syncBilling,
  verifyGooglePlayPurchase,
  handleRevenueCatWebhook,
  handleGooglePlayRtdnWebhook,
  getAdminRevenueCollections,
} from '../controllers/billingController.mjs';
import { verifyToken, requireAdmin } from '../utils/verifyUser.mjs';
import { callbackLimiter, paymentLimiter } from '../lib/rateLimit.ts';

const router = express.Router();

router.get('/status', verifyToken, getBillingStatus);
router.post('/sync', verifyToken, paymentLimiter, syncBilling);
router.post('/google-play/verify', verifyToken, paymentLimiter, verifyGooglePlayPurchase);
router.post('/webhooks/revenuecat', callbackLimiter, handleRevenueCatWebhook);
router.post('/webhooks/google-play', callbackLimiter, handleGooglePlayRtdnWebhook);
router.get('/admin/revenue', verifyToken, requireAdmin, getAdminRevenueCollections);

export default router;
