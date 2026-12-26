import express from 'express';
import { verifyToken } from '../utils/verifyUser.mjs';
import { requireSurveyCreatorAccess } from '../utils/surveyAccess.mjs';
import { aiGenerateLimiter } from '../lib/rateLimit.ts';
import { generateAiSurvey } from '../controllers/surveyAiController.mjs';

const router = express.Router();

router.post(
  '/ai/generate',
  verifyToken,
  aiGenerateLimiter,
  requireSurveyCreatorAccess,
  generateAiSurvey,
);

export default router;
