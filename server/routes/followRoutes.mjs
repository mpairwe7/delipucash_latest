import express from 'express';
import {
  followCreator,
  unfollowCreator,
  getFollowStatus,
  getFollowCounts,
  getFollowers,
  getFollowing,
  blockUser,
  unblockUser,
  getBlockedUsers,
} from '../controllers/followController.mjs';
import { verifyToken, softAuth as optionalAuth } from '../utils/verifyUser.mjs';

const router = express.Router();

// ============================================================================
// FOLLOW ROUTES — Named routes BEFORE parameterized routes
// ============================================================================

// Block management (named route first to avoid /:userId collision)
router.get('/blocked', verifyToken, getBlockedUsers);

// Follow/unfollow actions
router.post('/:creatorId/follow', verifyToken, followCreator);
router.delete('/:creatorId/unfollow', verifyToken, unfollowCreator);
router.get('/:creatorId/status', verifyToken, getFollowStatus);

// Block/unblock actions
router.post('/:userId/block', verifyToken, blockUser);
router.delete('/:userId/unblock', verifyToken, unblockUser);

// Public profile data
router.get('/:userId/counts', getFollowCounts);
router.get('/:userId/followers', optionalAuth, getFollowers);
router.get('/:userId/following', optionalAuth, getFollowing);

export default router;
