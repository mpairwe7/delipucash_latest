import express from 'express';
import { verifyToken, requireModerator, softAuth } from '../utils/verifyUser.mjs';
import { adTrackingRateLimit } from '../utils/adRateLimit.mjs';
import {
  getAllAds,
  getAdsByUser,
  createAd,
  updateAd,
  deleteAd,
  trackAdView,
  trackAdClick,
  trackAdImpression,
  trackAdConversion,
  approveAd,
  rejectAd,
  pauseAd,
  resumeAd,
  getPendingAds,
  getAdAnalytics,
} from '../controllers/AdController.mjs';

const router = express.Router();

router.get('/all', getAllAds);
router.get('/user/:userId', verifyToken, getAdsByUser);
router.post('/create', verifyToken, requireModerator, createAd);

router.put('/:adId/update', verifyToken, updateAd);
router.delete('/:adId/delete', verifyToken, deleteAd);
router.get('/:adId/analytics', verifyToken, getAdAnalytics);
router.put('/:adId/pause', verifyToken, pauseAd);
router.put('/:adId/resume', verifyToken, resumeAd);

router.get('/admin/pending', verifyToken, requireModerator, getPendingAds);
router.put('/:adId/approve', verifyToken, requireModerator, approveAd);
router.put('/:adId/reject', verifyToken, requireModerator, rejectAd);

router.post('/:adId/view', adTrackingRateLimit, softAuth, trackAdView);
router.post('/:adId/impression', adTrackingRateLimit, softAuth, trackAdImpression);
router.post('/:adId/click', adTrackingRateLimit, softAuth, trackAdClick);
router.post('/:adId/conversion', adTrackingRateLimit, softAuth, trackAdConversion);

export default router;
