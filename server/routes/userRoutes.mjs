import express from 'express';
import {
  getPrivacySettings,
  updatePrivacySettings,
  getLoginActivity,
  signOutAllDevices,
  createLoginSession,
  getUserProfile,
  updateUserProfile,
  getUserStats,
  getReferralStats,
  revokeSession,
  requestUserDataExport,
} from '../controllers/userController.mjs';
import { verifyToken } from '../utils/verifyUser.mjs';
import { exportDataLimiter } from '../lib/rateLimit.ts';

const router = express.Router();

router.get('/profile', verifyToken, getUserProfile);
router.put('/profile', verifyToken, updateUserProfile);
router.get('/stats', verifyToken, getUserStats);
router.get('/referral-stats', verifyToken, getReferralStats);
router.get('/privacy', verifyToken, getPrivacySettings);
router.put('/privacy', verifyToken, updatePrivacySettings);
router.get('/login-activity', verifyToken, getLoginActivity);
router.post('/signout-all-devices', verifyToken, signOutAllDevices);
router.post('/login-session', verifyToken, createLoginSession);
router.post('/sessions/:sessionId/revoke', verifyToken, revokeSession);
router.post('/export-data', verifyToken, exportDataLimiter, requestUserDataExport);

export default router;
