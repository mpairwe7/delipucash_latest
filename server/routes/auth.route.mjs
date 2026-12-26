import express from 'express';
import {
  signOut,
  signin,
  signup,
  refreshAccessToken,
  updateSubscriptionStatus,
  checkSubscriptionStatus,
  updateUserPoints,
  getUserPoints,
  updateSurveySubscriptionStatus,
  checkSurveySubscriptionStatus,
  changePassword,
  toggleTwoFactor,
  verify2FACode,
  resend2FACode,
  send2FALoginCode,
  verify2FALoginCode,
  verifyMagicLink,
  forgotPassword,
  resetPassword,
  validateResetToken,
  requestAccountDeletion,
  registerPushToken,
  getReferralStats,
} from '../controllers/auth.controller.mjs';
import { verifyToken, requireAdmin } from '../utils/verifyUser.mjs';
import { authLimiter, refreshLimiter, otpSendLimiter, otpVerifyLimiter } from '../lib/rateLimit.ts';

const router = express.Router();

router.post('/signup', authLimiter, signup);
router.post('/signin', authLimiter, signin);
router.post('/signout', verifyToken, signOut);
router.post('/refresh-token', refreshLimiter, refreshAccessToken);

router.post('/forgot-password', authLimiter, forgotPassword);
router.post('/reset-password', authLimiter, resetPassword);
router.post('/validate-reset-token', authLimiter, validateResetToken);

router.put('/:userId/subscription-status', verifyToken, updateSubscriptionStatus);
router.get('/:userId/subscription-status', verifyToken, checkSubscriptionStatus);
router.put('/:userId/surveysubscription-status', verifyToken, updateSurveySubscriptionStatus);
router.get('/:userId/surveysubscription-status', verifyToken, checkSurveySubscriptionStatus);

router.put('/:userId/points', verifyToken, requireAdmin, updateUserPoints);
router.get('/:userId/points', verifyToken, getUserPoints);

router.put('/change-password', verifyToken, authLimiter, changePassword);

router.put('/two-factor', verifyToken, authLimiter, toggleTwoFactor);
router.post('/two-factor/verify', verifyToken, otpVerifyLimiter, verify2FACode);
router.post('/two-factor/resend', verifyToken, otpSendLimiter, resend2FACode);

router.post('/two-factor/send', authLimiter, send2FALoginCode);
router.post('/two-factor/verify-login', authLimiter, verify2FALoginCode);
router.post('/two-factor/verify-magic-link', authLimiter, verifyMagicLink);

router.post('/delete-account', verifyToken, authLimiter, requestAccountDeletion);
router.post('/push-token', verifyToken, registerPushToken);
router.get('/referral', verifyToken, getReferralStats);

export default router;
