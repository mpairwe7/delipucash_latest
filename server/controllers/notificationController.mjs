import prisma from '../lib/prisma.mjs';
import { publishEvent } from '../lib/eventBus.mjs';
import pushService from '../lib/push.mjs';
import { isValidUuid } from '../lib/validation.ts';
import { logger } from '../lib/logger.ts';

const ALLOWED_SORT_FIELDS = new Set(['createdAt', 'updatedAt', 'priority', 'read']);
const ALLOWED_SORT_ORDERS = new Set(['asc', 'desc']);

const NOTIFICATION_TEMPLATES = {
  PAYMENT_SUCCESS: {
    title: 'Payment Successful! 💰',
    body: 'Your payment of {amount} UGX has been processed successfully.',
    icon: 'checkmark-circle',
    priority: 'HIGH',
    category: 'payments',
  },
  PAYMENT_FAILED: {
    title: 'Payment Failed ❌',
    body: 'Your payment of {amount} UGX could not be processed. Please try again.',
    icon: 'close-circle',
    priority: 'URGENT',
    category: 'payments',
  },
  PAYMENT_PENDING: {
    title: 'Payment Processing ⏳',
    body: "Your payment of {amount} UGX is being processed. We'll notify you once it's complete.",
    icon: 'time',
    priority: 'MEDIUM',
    category: 'payments',
  },
  REWARD_EARNED: {
    title: 'Reward Earned! 🎉',
    body: "Congratulations! You've earned {points} points.",
    icon: 'star',
    priority: 'HIGH',
    category: 'rewards',
  },
  REWARD_REDEEMED: {
    title: 'Reward Redeemed! 🎁',
    body: 'Your reward of {amount} UGX has been sent to {phoneNumber}.',
    icon: 'gift',
    priority: 'HIGH',
    category: 'rewards',
  },
  SURVEY_COMPLETED: {
    title: 'Survey Completed! 📊',
    body: "Great job! You've completed '{surveyTitle}' and earned {points} points.",
    icon: 'document-text',
    priority: 'MEDIUM',
    category: 'surveys',
  },
  SURVEY_EXPIRING: {
    title: 'Survey Expiring Soon! ⏰',
    body: "Your survey '{surveyTitle}' expires in {timeLeft}. Complete it to earn rewards!",
    icon: 'warning',
    priority: 'HIGH',
    category: 'surveys',
  },
  SUBSCRIPTION_ACTIVE: {
    title: 'Subscription Active! ✅',
    body: 'Your {subscriptionType} subscription is now active. Enjoy premium features!',
    icon: 'shield-checkmark',
    priority: 'HIGH',
    category: 'subscription',
  },
  SUBSCRIPTION_EXPIRED: {
    title: 'Subscription Expired ⚠️',
    body: 'Your {subscriptionType} subscription has expired. Renew to continue enjoying premium features.',
    icon: 'shield-close',
    priority: 'URGENT',
    category: 'subscription',
  },
  SECURITY_ALERT: {
    title: 'Security Alert 🔒',
    body: '{securityAction}',
    icon: 'lock-closed',
    priority: 'URGENT',
    category: 'security',
  },
  ACHIEVEMENT: {
    title: 'Achievement Unlocked! 🏆',
    body: "You've reached a new milestone: {achievement}. Keep up the great work!",
    icon: 'trophy',
    priority: 'HIGH',
    category: 'achievements',
  },
  REFERRAL_BONUS: {
    title: 'Referral Bonus! 👥',
    body: 'Your friend joined DelipuCash! You both earned {bonus} points.',
    icon: 'people',
    priority: 'HIGH',
    category: 'referrals',
  },
  WELCOME: {
    title: 'Welcome to DelipuCash! 🎊',
    body: 'Start earning rewards by completing surveys and answering questions!',
    icon: 'home',
    priority: 'MEDIUM',
    category: 'welcome',
  },
};

function resolveAuthorizedUserId(req, res) {
  const authUserId = req.user?.id || req.userRef;
  if (!authUserId) {
    res.status(401).json({ success: false, error: 'Authentication required' });
    return null;
  }
  const paramUserId = req.params?.userId;
  if (paramUserId && paramUserId !== authUserId) {
    if (!['ADMIN', 'MODERATOR'].includes(req.user?.role)) {
      res.status(403).json({ success: false, error: 'Forbidden' });
      return null;
    }
    if (!isValidUuid(paramUserId)) {
      res.status(400).json({ success: false, error: 'Invalid user ID' });
      return null;
    }
    return paramUserId;
  }
  return authUserId;
}

export const createNotificationFromTemplateHelper = async (userId, templateKey, data = {}) => {
  const template = NOTIFICATION_TEMPLATES[templateKey];
  if (!template) {
    throw new Error(`Unknown notification template: ${templateKey}`);
  }

  let title = template.title;
  let body = template.body;
  for (const key of Object.keys(data)) {
    const placeholder = `{${key}}`;
    title = title.replace(placeholder, String(data[key] ?? ''));
    body = body.replace(placeholder, String(data[key] ?? ''));
  }

  const notification = await prisma.notification.create({
    data: {
      userId,
      title,
      body,
      type: templateKey,
      priority: template.priority,
      icon: template.icon,
      category: template.category,
      metadata: data,
      actionUrl: data.actionUrl,
      actionText: data.actionText,
      expiresAt: data.expiresAt,
    },
  });

  publishEvent(userId, 'notification.new', {
    notificationId: notification.id,
    title,
    type: templateKey,
    priority: template.priority,
    category: template.category,
  }).catch(() => {});

  pushService
    .send(userId, {
      title,
      body,
      type: templateKey,
      priority: template.priority,
      actionUrl: data.actionUrl,
      data: { notificationId: notification.id, category: template.category },
    })
    .catch((err) => logger.warn({ err: err.message }, 'notification_push_failed'));

  return notification;
};

export const getUserNotifications = async (req, res) => {
  const userId = resolveAuthorizedUserId(req, res);
  if (!userId) return;

  const {
    type,
    category,
    read,
    unreadOnly,
    priority,
    sortBy: rawSortBy = 'createdAt',
    sortOrder: rawSortOrder = 'desc',
  } = req.query;

  const page = Math.max(1, Math.trunc(Number(req.query.page) || 1));
  const limit = Math.min(100, Math.max(1, Math.trunc(Number(req.query.limit) || 20)));
  const sortBy = ALLOWED_SORT_FIELDS.has(rawSortBy) ? rawSortBy : 'createdAt';
  const sortOrder = ALLOWED_SORT_ORDERS.has(rawSortOrder) ? rawSortOrder : 'desc';

  const where = { userId, archived: false };
  if (type) where.type = type;
  if (category) where.category = category;
  if (unreadOnly === 'true') where.read = false;
  else if (read !== undefined) where.read = read === 'true';
  if (priority) where.priority = priority;
  where.AND = [{ OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }];

  try {
    const [notifications, total, unreadCount, categoryCounts] = await Promise.all([
      prisma.notification.findMany({
        where,
        orderBy: { [sortBy]: sortOrder },
        skip: (page - 1) * limit,
        take: limit,
        include: { user: { select: { firstName: true, lastName: true } } },
      }),
      prisma.notification.count({ where }),
      prisma.notification.count({ where: { ...where, read: false } }),
      prisma.notification.groupBy({
        by: ['category'],
        where: { ...where, read: false },
        _count: { category: true },
      }),
    ]);

    const totalPages = Math.ceil(total / limit);
    const result = {
      success: true,
      data: notifications,
      pagination: { page, limit, total, totalPages, hasMore: page < totalPages },
    };
    if (page === 1) {
      result.summary = {
        unreadCount,
        categoryCounts: categoryCounts.reduce((acc, item) => {
          acc[item.category] = item._count.category;
          return acc;
        }, {}),
      };
    }
    return res.json(result);
  } catch (error) {
    logger.error({ userId, err: error.message }, 'get_notifications_failed');
    return res.status(500).json({ success: false, error: 'Failed to fetch notifications' });
  }
};

export const getNotifications = (req, res) => getUserNotifications(req, res);

export const createNotification = async (req, res) => {
  const {
    userId,
    title,
    body,
    type = 'SYSTEM_UPDATE',
    priority = 'MEDIUM',
    icon,
    imageUrl,
    actionUrl,
    actionText,
    metadata,
    category,
    expiresAt,
  } = req.body || {};

  if (!isValidUuid(userId) || !title || !body) {
    return res.status(400).json({ success: false, error: 'Valid userId, title, and body are required' });
  }

  try {
    const user = await prisma.appUser.findUnique({ where: { id: userId }, select: { id: true } });
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    const notification = await prisma.notification.create({
      data: {
        userId,
        title: String(title).slice(0, 200),
        body: String(body).slice(0, 1000),
        type,
        priority,
        icon,
        imageUrl,
        actionUrl,
        actionText,
        metadata,
        category,
        expiresAt: expiresAt ? new Date(expiresAt) : null,
      },
    });

    publishEvent(userId, 'notification.new', {
      notificationId: notification.id,
      title: notification.title,
      type,
      priority,
      category,
    }).catch(() => {});

    pushService
      .send(userId, {
        title: notification.title,
        body: notification.body,
        type,
        priority,
        actionUrl,
        data: { notificationId: notification.id, category },
      })
      .catch((err) => logger.warn({ err: err.message }, 'notification_push_failed'));

    return res.status(201).json({
      success: true,
      message: 'Notification created successfully',
      data: notification,
    });
  } catch (error) {
    logger.error({ userId, err: error.message }, 'create_notification_failed');
    return res.status(500).json({ success: false, error: 'Failed to create notification' });
  }
};

export const createNotificationFromTemplate = async (req, res) => {
  const { userId, templateKey, data } = req.body || {};
  if (!isValidUuid(userId) || !templateKey) {
    return res.status(400).json({ success: false, error: 'Valid userId and templateKey are required' });
  }
  try {
    const notification = await createNotificationFromTemplateHelper(userId, templateKey, data);
    return res.status(201).json({
      success: true,
      message: 'Notification created successfully from template',
      data: notification,
    });
  } catch (error) {
    logger.error({ userId, templateKey, err: error.message }, 'create_template_notification_failed');
    return res.status(400).json({ success: false, error: error.message });
  }
};

export const markNotificationAsRead = async (req, res) => {
  const { notificationId } = req.params;
  const userId = req.user?.id || req.userRef;
  if (!isValidUuid(notificationId)) {
    return res.status(400).json({ success: false, error: 'Invalid notification ID' });
  }

  try {
    const existing = await prisma.notification.findUnique({ where: { id: notificationId }, select: { userId: true } });
    if (!existing) return res.status(404).json({ success: false, error: 'Notification not found' });
    if (existing.userId !== userId) return res.status(403).json({ success: false, error: 'Forbidden' });

    const notification = await prisma.notification.update({
      where: { id: notificationId },
      data: { read: true, readAt: new Date() },
    });
    publishEvent(userId, 'notification.read', { notificationId }).catch(() => {});
    return res.json({ success: true, message: 'Notification marked as read', data: notification });
  } catch (error) {
    logger.error({ notificationId, err: error.message }, 'mark_read_failed');
    return res.status(500).json({ success: false, error: 'Failed to mark notification as read' });
  }
};

export const markMultipleNotificationsAsRead = async (req, res) => {
  const userId = resolveAuthorizedUserId(req, res);
  if (!userId) return;

  const { notificationIds, markAll = false, category } = req.body || {};
  const where = { userId, read: false };

  if (!markAll) {
    if (!Array.isArray(notificationIds) || notificationIds.length === 0 || notificationIds.length > 200) {
      return res.status(400).json({ success: false, error: 'notificationIds must be a non-empty array of up to 200 UUIDs' });
    }
    const validIds = notificationIds.filter((id) => isValidUuid(id));
    if (validIds.length === 0) {
      return res.status(400).json({ success: false, error: 'No valid notification IDs provided' });
    }
    where.id = { in: validIds };
  }
  if (category) where.category = category;

  try {
    const result = await prisma.notification.updateMany({
      where,
      data: { read: true, readAt: new Date() },
    });
    publishEvent(userId, 'notification.readAll', { updated: result.count }).catch(() => {});
    return res.json({
      success: true,
      message: `${result.count} notifications marked as read`,
      data: { count: result.count },
    });
  } catch (error) {
    logger.error({ userId, err: error.message }, 'mark_multiple_read_failed');
    return res.status(500).json({ success: false, error: 'Failed to mark notifications as read' });
  }
};

export const markAllNotificationsAsRead = async (req, res) => {
  const userId = req.user?.id || req.userRef;
  try {
    const result = await prisma.notification.updateMany({
      where: { userId, read: false },
      data: { read: true, readAt: new Date() },
    });
    publishEvent(userId, 'notification.readAll', { updated: result.count }).catch(() => {});
    return res.json({ success: true, data: { updated: result.count } });
  } catch (error) {
    logger.error({ userId, err: error.message }, 'mark_all_read_failed');
    return res.status(500).json({ success: false, error: 'Failed to mark notifications as read' });
  }
};

export const archiveNotification = async (req, res) => {
  const { notificationId } = req.params;
  const userId = req.user?.id || req.userRef;
  if (!isValidUuid(notificationId)) {
    return res.status(400).json({ success: false, error: 'Invalid notification ID' });
  }

  try {
    const existing = await prisma.notification.findUnique({ where: { id: notificationId }, select: { userId: true } });
    if (!existing) return res.status(404).json({ success: false, error: 'Notification not found' });
    if (existing.userId !== userId) return res.status(403).json({ success: false, error: 'Forbidden' });

    const notification = await prisma.notification.update({
      where: { id: notificationId },
      data: { archived: true, archivedAt: new Date() },
    });
    publishEvent(userId, 'notification.archive', { notificationId }).catch(() => {});
    return res.json({ success: true, message: 'Notification archived', data: notification });
  } catch (error) {
    logger.error({ notificationId, err: error.message }, 'archive_notification_failed');
    return res.status(500).json({ success: false, error: 'Failed to archive notification' });
  }
};

export const deleteNotification = async (req, res) => {
  const { notificationId } = req.params;
  const userId = req.user?.id || req.userRef;
  if (!isValidUuid(notificationId)) {
    return res.status(400).json({ success: false, error: 'Invalid notification ID' });
  }

  try {
    const existing = await prisma.notification.findUnique({ where: { id: notificationId }, select: { userId: true } });
    if (!existing) return res.status(404).json({ success: false, error: 'Notification not found' });
    if (existing.userId !== userId) return res.status(403).json({ success: false, error: 'Forbidden' });

    await prisma.notification.delete({ where: { id: notificationId } });
    publishEvent(userId, 'notification.delete', { notificationId }).catch(() => {});
    return res.json({ success: true, data: { deleted: true, id: notificationId } });
  } catch (error) {
    logger.error({ notificationId, err: error.message }, 'delete_notification_failed');
    return res.status(500).json({ success: false, error: 'Failed to delete notification' });
  }
};

export const getNotificationStats = async (req, res) => {
  const userId = resolveAuthorizedUserId(req, res);
  if (!userId) return;

  const activeWhere = {
    userId,
    archived: false,
    AND: [{ OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }],
  };

  try {
    const [
      totalNotifications,
      unreadCount,
      readCount,
      archivedCount,
      categoryStats,
      typeStats,
      priorityStats,
    ] = await Promise.all([
      prisma.notification.count({ where: activeWhere }),
      prisma.notification.count({ where: { ...activeWhere, read: false } }),
      prisma.notification.count({ where: { ...activeWhere, read: true } }),
      prisma.notification.count({ where: { userId, archived: true } }),
      prisma.notification.groupBy({ by: ['category'], where: activeWhere, _count: { category: true } }),
      prisma.notification.groupBy({ by: ['type'], where: activeWhere, _count: { type: true } }),
      prisma.notification.groupBy({ by: ['priority'], where: activeWhere, _count: { priority: true } }),
    ]);

    return res.json({
      success: true,
      data: {
        total: totalNotifications,
        unread: unreadCount,
        read: readCount,
        archived: archivedCount,
        categories: categoryStats.reduce((acc, i) => ({ ...acc, [i.category]: i._count.category }), {}),
        types: typeStats.reduce((acc, i) => ({ ...acc, [i.type]: i._count.type }), {}),
        priorities: priorityStats.reduce((acc, i) => ({ ...acc, [i.priority]: i._count.priority }), {}),
      },
    });
  } catch (error) {
    logger.error({ userId, err: error.message }, 'notification_stats_failed');
    return res.status(500).json({ success: false, error: 'Failed to fetch notification stats' });
  }
};

export const getUnreadCount = async (req, res) => {
  const userId = req.user?.id || req.userRef;
  try {
    const count = await prisma.notification.count({
      where: {
        userId,
        read: false,
        archived: false,
        AND: [{ OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }],
      },
    });
    return res.json({ success: true, data: { count } });
  } catch (error) {
    logger.error({ userId, err: error.message }, 'unread_count_failed');
    return res.status(500).json({ success: false, error: 'Failed to fetch unread count' });
  }
};

export const cleanupExpiredNotifications = async (_req, res) => {
  try {
    const result = await prisma.notification.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
    return res.json({
      message: `${result.count} expired notifications deleted`,
      count: result.count,
    });
  } catch (error) {
    logger.error({ err: error.message }, 'cleanup_notifications_failed');
    return res.status(500).json({ success: false, error: 'Failed to clean up expired notifications' });
  }
};
