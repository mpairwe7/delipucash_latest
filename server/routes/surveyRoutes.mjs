import express from 'express';
import { createSurvey, getSurveysByStatus, uploadSurvey, submitSurveyResponse, getSurveyById, getSurveyResponses, checkSurveyAttempt, getAllSurveys, updateSurvey, deleteSurvey, getSurveyAnalytics, getSurveyPayoutSummary } from '../controllers/surveyController.mjs';
import { verifyToken, softAuth as optionalAuth } from '../utils/verifyUser.mjs';
import { requireSurveyCreatorAccess } from '../utils/surveyAccess.mjs';
import { surveySubmitRateLimit, surveyCreateRateLimit } from '../utils/surveyRateLimit.mjs';

const router = express.Router();

// Public routes (read-only, optionalAuth for personalization)
router.get('/all', optionalAuth, getAllSurveys);
router.get('/status/:status', optionalAuth, getSurveysByStatus);
router.get('/:surveyId', optionalAuth, getSurveyById);

// Protected routes (require authentication)
router.get('/:surveyId/attempt', verifyToken, checkSurveyAttempt);
router.get('/:surveyId/responses', verifyToken, getSurveyResponses);
router.get('/:surveyId/analytics', verifyToken, getSurveyAnalytics);
router.get('/:surveyId/payout-summary', verifyToken, getSurveyPayoutSummary);
router.post('/create', verifyToken, surveyCreateRateLimit, requireSurveyCreatorAccess, createSurvey);
router.post('/upload', verifyToken, surveyCreateRateLimit, requireSurveyCreatorAccess, uploadSurvey);
router.post('/:surveyId/responses', verifyToken, surveySubmitRateLimit, submitSurveyResponse);
router.put('/:surveyId', verifyToken, updateSurvey);
router.delete('/:surveyId', verifyToken, deleteSurvey);

export default router;
