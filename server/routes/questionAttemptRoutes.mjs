import express from 'express';
import { recordAttempt, getAttemptsByUser } from '../controllers/questionAttemptController.mjs';
import { verifyToken } from '../utils/verifyUser.mjs';
import { answerLimiter } from '../lib/rateLimit.ts';

const router = express.Router();

router.post('/record', verifyToken, answerLimiter, recordAttempt);
router.get('/:phoneNumber', verifyToken, getAttemptsByUser);

export default router;
