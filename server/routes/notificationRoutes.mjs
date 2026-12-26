import express from 'express';
import { verifyToken, requireAdmin } from '../utils/verifyUser.mjs';
import {
  getUserNotifications,
  getNotifications,
  createNotification,
  createNotificationFromTemplate,
  markNotificationAsRead,
  markMultipleNotificationsAsRead,
  markAllNotificationsAsRead,
  archiveNotification,
  deleteNotification,
  getNotificationStats,
  getUnreadCount,
  cleanupExpiredNotifications,
} from '../controllers/notificationController.mjs';

const router = express.Router();

router.get('/', verifyToken, getNotifications);
router.get('/users/:userId', verifyToken, getUserNotifications);
router.get('/users/:userId/stats', verifyToken, getNotificationStats);
router.get('/stats', verifyToken, getNotificationStats);
router.get('/unread-count', verifyToken, getUnreadCount);

router.post('/', verifyToken, requireAdmin, createNotification);
router.post('/template', verifyToken, requireAdmin, createNotificationFromTemplate);

// Static route BEFORE /:notificationId so Express matches /cleanup cleanly.
router.delete('/cleanup', verifyToken, requireAdmin, cleanupExpiredNotifications);

router.put('/users/:userId/read', verifyToken, markMultipleNotificationsAsRead);
router.post('/read-all', verifyToken, markAllNotificationsAsRead);

router.put('/:notificationId/read', verifyToken, markNotificationAsRead);
router.post('/:notificationId/read', verifyToken, markNotificationAsRead);
router.put('/:notificationId/archive', verifyToken, archiveNotification);
router.delete('/:notificationId', verifyToken, deleteNotification);

export default router;
