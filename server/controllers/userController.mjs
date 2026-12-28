import { z } from 'zod';
import prisma from '../lib/prisma.mjs';
import { checkAndUnlockAchievements } from '../lib/achievementChecker.mjs';
import { exportUserData } from '../lib/dataExport.mjs';
import { isSafeHttpUrl, isValidUuid, privacySettingsSchema } from '../lib/validation.ts';
import { logger } from '../lib/logger.ts';

const profileUpdateSchema = z
  .object({
    firstName: z.string().trim().min(1).max(100).optional(),
    lastName: z.string().trim().min(1).max(100).optional(),
    phone: z.string().trim().max(25).optional(),
    avatar: z
      .string()
      .trim()
      .max(2048)
      .refine((v) => v === '' || isSafeHttpUrl(v), 'Avatar must be a valid http(s) URL')
      .nullable()
      .optional(),
    privacySettings: privacySettingsSchema.optional(),
  })
  .strict();

const DEFAULT_PRIVACY_SETTINGS = {
  profileVisibility: 'public',
  showActivity: true,
  allowMessages: true,
  showEmail: false,
  showPhone: false,
};

const PROFILE_SELECT = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  phone: true,
  points: true,
  avatar: true,
  role: true,
  twoFactorEnabled: true,
  emailVerified: true,
  subscriptionStatus: true,
  surveysubscriptionStatus: true,
  videoSubscriptionStatus: true,
  privacySettings: true,
  referralCode: true,
  createdAt: true,
  updatedAt: true,
};

export const getUserProfile = async (req, res) => {
  const userId = req.user.id;
  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: PROFILE_SELECT,
  });

  if (!user) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }

  return res.json({ success: true, data: user });
};

export const updateUserProfile = async (req, res) => {
  const userId = req.user.id;
  const parsed = profileUpdateSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message || 'Invalid profile update payload',
    });
  }

  const data = { ...parsed.data, updatedAt: new Date() };
  if (data.avatar === '') data.avatar = null;

  const updatedUser = await prisma.appUser.update({
    where: { id: userId },
    data,
    select: PROFILE_SELECT,
  });

  return res.json({
    success: true,
    data: updatedUser,
    message: 'Profile updated successfully',
  });
};

async function calculateCurrentStreak(userEmail) {
  if (!userEmail) return 0;
  const since = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000);
  const rewards = await prisma.reward.findMany({
    where: { userEmail, description: 'daily_reward', createdAt: { gte: since } },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
    take: 400,
  });
  if (rewards.length === 0) return 0;

  const claimedDates = new Set(
    rewards.map((r) => new Date(r.createdAt).toISOString().slice(0, 10)),
  );

  let streak = 0;
  const cursor = new Date();
  const todayKey = cursor.toISOString().slice(0, 10);
  if (!claimedDates.has(todayKey)) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }

  while (claimedDates.has(cursor.toISOString().slice(0, 10))) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }

  return streak;
}

export const getUserStats = async (req, res) => {
  const userId = req.user.id;
  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: { email: true, points: true },
  });

  if (!user) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }

  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const [
    surveysCompleted,
    questionsAnswered,
    rewardsEarned,
    totalEarnings,
    rewardsThisWeekAgg,
    videosWatched,
    currentStreak,
  ] = await Promise.all([
    prisma.surveyResponse.count({ where: { userId } }),
    prisma.questionAttempt.count({ where: { userEmail: user.email } }),
    prisma.reward.count({ where: { userEmail: user.email } }),
    prisma.reward.aggregate({ where: { userEmail: user.email }, _sum: { points: true } }),
    prisma.reward.aggregate({
      where: { userEmail: user.email, createdAt: { gte: weekAgo } },
      _sum: { points: true },
    }),
    prisma.videoEvent.count({ where: { userId, eventType: 'play_3s' } }),
    calculateCurrentStreak(user.email),
  ]);

  const stats = {
    surveysCompleted: surveysCompleted || 0,
    questionsAnswered: questionsAnswered || 0,
    rewardsEarned: rewardsEarned || 0,
    totalEarnings: totalEarnings._sum.points || 0,
    rewardsThisWeek: rewardsThisWeekAgg._sum.points || 0,
    totalRewards: user.points || 0,
    totalPoints: user.points || 0,
    totalAnswers: questionsAnswered || 0,
    totalSurveysCompleted: surveysCompleted || 0,
    totalVideosWatched: videosWatched || 0,
    currentStreak,
  };

  res.json({ success: true, data: stats });
  checkAndUnlockAchievements(userId, { currentStreak }).catch(() => {});
};

export const revokeSession = async (req, res) => {
  const userId = req.user.id;
  const { sessionId } = req.params;

  if (!isValidUuid(sessionId)) {
    return res.status(400).json({ success: false, data: { revoked: false }, error: 'Invalid session ID' });
  }

  const result = await prisma.loginSession.updateMany({
    where: { id: sessionId, userId },
    data: {
      isActive: false,
      logoutTime: new Date(),
      refreshTokenHash: null,
      refreshTokenExpiresAt: null,
    },
  });

  if (result.count === 0) {
    return res.status(404).json({
      success: false,
      data: { revoked: false },
      error: 'Session not found',
    });
  }

  return res.json({
    success: true,
    data: { revoked: true },
    message: 'Session revoked successfully',
  });
};

export const getPrivacySettings = async (req, res) => {
  const user = await prisma.appUser.findUnique({
    where: { id: req.user.id },
    select: { privacySettings: true },
  });

  if (!user) {
    return res.status(404).json({ message: 'User not found' });
  }

  return res.json(user.privacySettings || DEFAULT_PRIVACY_SETTINGS);
};

export const updatePrivacySettings = async (req, res) => {
  const parsed = privacySettingsSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message || 'Invalid privacy settings',
    });
  }

  const updatedUser = await prisma.appUser.update({
    where: { id: req.user.id },
    data: { privacySettings: parsed.data },
    select: { privacySettings: true },
  });

  return res.json({
    message: 'Privacy settings updated successfully',
    privacySettings: updatedUser.privacySettings,
  });
};

export const getLoginActivity = async (req, res) => {
  const sessions = await prisma.loginSession.findMany({
    where: { userId: req.user.id },
    orderBy: { loginTime: 'desc' },
    take: 10,
    select: {
      id: true,
      deviceInfo: true,
      ipAddress: true,
      userAgent: true,
      location: true,
      isActive: true,
      lastActivity: true,
      loginTime: true,
      logoutTime: true,
      createdAt: true,
    },
  });

  return res.json(sessions);
};

export const signOutAllDevices = async (req, res) => {
  await prisma.loginSession.updateMany({
    where: { userId: req.user.id, isActive: true },
    data: {
      isActive: false,
      logoutTime: new Date(),
      refreshTokenHash: null,
      refreshTokenExpiresAt: null,
    },
  });

  return res.json({
    message: 'All devices have been signed out successfully',
  });
};

export const createLoginSession = async (_req, res) => {
  return res.status(410).json({
    success: false,
    code: 'ENDPOINT_DISABLED',
    message: 'Login sessions are managed automatically by authentication endpoints.',
  });
};

export const getReferralStats = async (req, res) => {
  const userId = req.user.id;
  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: { email: true },
  });

  if (!user) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }

  const [referralCount, totalBonus] = await Promise.all([
    prisma.appUser.count({ where: { referredBy: userId } }),
    prisma.reward.aggregate({
      where: {
        userEmail: user.email,
        description: { in: ['referral_bonus', 'referral_qualified'] },
      },
      _sum: { points: true },
    }),
  ]);

  return res.json({
    referralCount,
    totalBonusEarned: totalBonus._sum.points || 0,
  });
};

export const requestUserDataExport = async (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }

  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: { email: true, deletedAt: true },
  });
  if (!user) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }
  if (user.deletedAt) {
    return res.status(409).json({
      success: false,
      message: 'Account scheduled for deletion — export unavailable',
    });
  }

  try {
    await exportUserData(userId, { email: user.email });
    return res.status(200).json({
      success: true,
      message: 'Your data export has been sent to your email address.',
      email: user.email,
    });
  } catch (err) {
    logger.error({ userId, err: err.message }, 'user_data_export_failed');
    return res.status(502).json({
      success: false,
      message: 'Failed to prepare your data export. Please try again later.',
    });
  }
};
