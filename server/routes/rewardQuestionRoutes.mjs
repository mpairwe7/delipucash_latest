import express from 'express';
import {
  createRewardQuestion,
  bulkCreateRewardQuestions,
  getAllRewardQuestions,
  getRegularRewardQuestions,
  getInstantRewardQuestions,
  getRewardQuestionById,
  getRewardQuestionsByUser,
  updateRewardQuestion,
  deleteRewardQuestion,
  submitRewardQuestionAnswer,
  retryFailedDisbursements,
  reconcileStaleDisbursements,
} from '../controllers/rewardQuestionController.mjs';
import { verifyToken, requireModerator, requireAdmin } from '../utils/verifyUser.mjs';
import { answerLimiter } from '../lib/rateLimit.ts';

const router = express.Router();

router.get('/all', verifyToken, getAllRewardQuestions);
router.get('/regular', verifyToken, getRegularRewardQuestions);
router.get('/instant', verifyToken, getInstantRewardQuestions);
router.get('/user/:userId', verifyToken, getRewardQuestionsByUser);
router.get('/:id', verifyToken, getRewardQuestionById);

router.post('/create', verifyToken, requireModerator, createRewardQuestion);
router.post(
  '/bulk',
  verifyToken,
  requireModerator,
  express.json({ limit: '512kb' }),
  bulkCreateRewardQuestions,
);
router.put('/:id/update', verifyToken, requireModerator, updateRewardQuestion);
router.delete('/:id/delete', verifyToken, requireModerator, deleteRewardQuestion);
router.post('/:id/answer', verifyToken, answerLimiter, submitRewardQuestionAnswer);
router.post('/submit-answer', verifyToken, answerLimiter, submitRewardQuestionAnswer);

router.post('/admin/retry-failed-disbursements', verifyToken, requireAdmin, retryFailedDisbursements);
router.post('/admin/reconcile-disbursements', verifyToken, requireAdmin, reconcileStaleDisbursements);

export default router;
