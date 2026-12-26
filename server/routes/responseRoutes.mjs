import express from 'express';
import {
  likeResponse,
  dislikeResponse,
  submitReply,
  getRepliesForResponse,
  getResponseWithCounts,
} from '../controllers/responseController.mjs';
import { verifyToken, softAuth } from '../utils/verifyUser.mjs';

const router = express.Router();

router.post('/:responseId/like', verifyToken, likeResponse);
router.post('/:responseId/dislike', verifyToken, dislikeResponse);
router.post('/:responseId/replies', verifyToken, submitReply);
router.get('/:responseId/replies', softAuth, getRepliesForResponse);
router.get('/:responseId', softAuth, getResponseWithCounts);

export default router;
