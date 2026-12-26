import express from 'express';
import {
  addReward,
  getRewardsByUser,
  getRewardsByUserId,
  redeemRewards,
  getDailyRewardStatus,
  claimDailyReward,
  sendPhoneVerificationCode,
  verifyPhone,
} from '../controllers/rewardController.mjs';
import { verifyToken, requireAdmin } from '../utils/verifyUser.mjs';
import { generateIntegrityNonce } from '../lib/playIntegrity.mjs';
import { requireDeviceAttestation } from '../lib/deviceAttestation.ts';
import {
  withdrawLimiter,
  otpSendLimiter,
  otpVerifyLimiter,
  statusLimiter,
} from '../lib/rateLimit.ts';

const router = express.Router();

router.get('/daily', verifyToken, getDailyRewardStatus);
router.post('/daily', verifyToken, claimDailyReward);
router.get('/user/:userId', verifyToken, getRewardsByUserId);
router.post('/add', verifyToken, requireAdmin, addReward);
router.get('/integrity-nonce', verifyToken, statusLimiter, async (_req, res) => {
  res.json({ nonce: await generateIntegrityNonce() });
});
router.post('/verify-phone-send', verifyToken, otpSendLimiter, sendPhoneVerificationCode);
router.post('/verify-phone', verifyToken, otpVerifyLimiter, verifyPhone);
router.post('/redeem', verifyToken, withdrawLimiter, requireDeviceAttestation(), redeemRewards);
router.get('/:phoneNumber', verifyToken, getRewardsByUser);

export default router;
