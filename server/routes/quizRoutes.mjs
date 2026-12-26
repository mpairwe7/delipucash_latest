import express from 'express';
import { verifyToken, requireAdmin } from '../utils/verifyUser.mjs';
import { requireDeviceAttestation } from '../lib/deviceAttestation.ts';
import { withdrawLimiter } from '../lib/rateLimit.ts';
import {
  getUploadedQuestions,
  getUserPoints,
  updateUserPoints,
  saveQuizSession,
  initiateDisbursement,
} from '../controllers/quizSessionController.mjs';
import { redeemRewards } from '../controllers/rewardController.mjs';

const router = express.Router();

router.get('/questions', verifyToken, getUploadedQuestions);
router.get('/points/:userId', verifyToken, getUserPoints);
router.put('/points', verifyToken, requireAdmin, updateUserPoints);
router.post('/sessions', verifyToken, saveQuizSession);
router.post('/redeem', verifyToken, withdrawLimiter, requireDeviceAttestation(), redeemRewards);
router.post('/disburse', verifyToken, requireAdmin, initiateDisbursement);

export default router;
