import express from 'express';
import {
  createVideo,
  getVideosByUser,
  getAllVideos,
  getVideoById,
  getTrendingVideos,
  getFollowingVideos,
  updateVideo,
  deleteVideo,
  likeVideo,
  unlikeVideo,
  commentPost,
  getVideoComments,
  bookmarkVideo,
  getVideoStatus,
  incrementVideoViews,
  shareVideo,
  getVideoLimits,
  validateUpload,
  startLivestream,
  endLivestream,
  validateSessionDuration,
  getLiveStreams,
  joinLivestream,
  leaveLivestream,
  sendLivestreamChat,
  ingestVideoEvents,
  getPersonalizedVideos,
  searchVideos,
  submitVideoFeedback,
  recordVideoCompletion,
  getExploreVideos,
} from '../controllers/videoController.mjs';
import { verifyToken, optionalAuth } from '../utils/verifyUser.mjs';
import { videoTrackingRateLimit } from '../utils/videoRateLimit.mjs';

const router = express.Router();

router.get('/all', optionalAuth, getAllVideos);
router.get('/trending', optionalAuth, getTrendingVideos);
router.get('/following', verifyToken, getFollowingVideos);
router.get('/personalized', optionalAuth, getPersonalizedVideos);
router.get('/search', optionalAuth, searchVideos);
router.get('/explore', optionalAuth, getExploreVideos);
router.get('/live', getLiveStreams);
router.get('/user/:userId', getVideosByUser);
router.get('/limits/:userId', verifyToken, getVideoLimits);
router.get('/:id/comments', getVideoComments);
router.get('/:id', optionalAuth, getVideoById);

router.post('/events', videoTrackingRateLimit, optionalAuth, ingestVideoEvents);
router.post('/feedback', verifyToken, submitVideoFeedback);
router.post('/create', verifyToken, createVideo);
router.post('/:id/like', verifyToken, likeVideo);
router.post('/:id/unlike', verifyToken, unlikeVideo);
router.post('/:id/comments', verifyToken, commentPost);
router.post('/:id/share', optionalAuth, shareVideo);
router.post('/:id/bookmark', verifyToken, bookmarkVideo);
router.get('/:id/status', verifyToken, getVideoStatus);
router.post('/:id/views', videoTrackingRateLimit, optionalAuth, incrementVideoViews);
router.post('/:id/completion', videoTrackingRateLimit, optionalAuth, recordVideoCompletion);
router.put('/update/:id', verifyToken, updateVideo);
router.delete('/delete/:id', verifyToken, deleteVideo);

router.post('/validate-upload', verifyToken, validateUpload);
router.post('/livestream/start', verifyToken, startLivestream);
router.post('/livestream/end', verifyToken, endLivestream);
router.post('/livestream/:sessionId/join', verifyToken, joinLivestream);
router.post('/livestream/:sessionId/leave', verifyToken, leaveLivestream);
router.post('/livestream/:sessionId/chat', verifyToken, sendLivestreamChat);
router.post('/validate-session', verifyToken, validateSessionDuration);

export default router;
