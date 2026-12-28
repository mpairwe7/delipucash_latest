import express from 'express';
import {
  createQuestion,
  getQuestions,
  uploadQuestions,
  createResponse,
  getResponsesForQuestion,
  getUploadedQuestions,
  voteQuestion,
  getQuestionById,
  getLeaderboard,
  getUserQuestionStats,
} from '../controllers/questionController.mjs';
import { verifyToken, requireModerator, softAuth } from '../utils/verifyUser.mjs';

const router = express.Router();

router.get('/leaderboard', getLeaderboard);
router.get('/user-stats', verifyToken, getUserQuestionStats);
router.get('/all', softAuth, getQuestions);
router.get('/uploaded', verifyToken, getUploadedQuestions);
router.get('/:questionId/responses', softAuth, getResponsesForQuestion);
router.get('/:questionId', softAuth, getQuestionById);

router.post('/create', verifyToken, createQuestion);
router.post('/loadquestions', verifyToken, requireModerator, uploadQuestions);
router.post('/:questionId/vote', verifyToken, voteQuestion);
router.post('/:questionId/responses', verifyToken, createResponse);

export default router;
