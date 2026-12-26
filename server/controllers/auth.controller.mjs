import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import prisma from '../lib/prisma.mjs';
import { errorHandler } from '../utils/error.ts';
import { send2FACode, sendPasswordResetEmail, isEmailConfigured } from '../lib/emailService.mjs';
import {
  issueTokenPair,
  hashToken,
  signPreAuthToken,
  verifyPreAuthToken,
} from '../utils/tokenUtils.mjs';
import { createNotificationFromTemplateHelper } from './notificationController.mjs';
import { getRewardConfig as fetchRewardConfig } from '../lib/rewardConfig.mjs';
import { getServerBaseUrl, isProduction } from '../lib/env.ts';
import { isValidUuid } from '../lib/validation.ts';
import { logger } from '../lib/logger.ts';
import { recordPointsCredit, recordPointsAdjustment } from '../lib/ledger.ts';

const BCRYPT_ROUNDS = 12;
const DUMMY_PASSWORD_HASH = '$2a$12$C6UzMDM.H6dfI/f/IKcEe.1Y6g0z7iN/8g1i6c7m4fZ6h7f4wX9kW';
const MAX_2FA_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;
const PASSWORD_POLICY_RE = /(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/;
const SAFE_USER_SELECT = {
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
  currentSubscriptionId: true,
  privacySettings: true,
  referralCode: true,
  createdAt: true,
  updatedAt: true,
};

const generateOTPCode = () => crypto.randomInt(100000, 1_000_000).toString();
const hashCode = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

const verifyHashedCode = (input, storedHex) => {
  if (typeof input !== 'string' || typeof storedHex !== 'string') return false;
  const inputBuf = Buffer.from(hashCode(input), 'hex');
  const storedBuf = Buffer.from(storedHex, 'hex');
  if (inputBuf.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(inputBuf, storedBuf);
};

const maskEmail = (email) => String(email || '').replace(/(.{2})(.*)(@.*)/, '$1***$3');

const check2FALockout = (user) => {
  if (user.twoFactorLockedUntil && new Date() < user.twoFactorLockedUntil) {
    const waitSeconds = Math.ceil((user.twoFactorLockedUntil.getTime() - Date.now()) / 1000);
    return { locked: true, waitSeconds };
  }
  return { locked: false };
};

const record2FAFailure = async (userId) => {
  const current = await prisma.appUser.findUnique({
    where: { id: userId },
    select: { twoFactorAttempts: true, twoFactorLockedUntil: true },
  });
  const priorLockExpired = Boolean(current?.twoFactorLockedUntil && current.twoFactorLockedUntil <= new Date());
  const nextAttempts = priorLockExpired ? 1 : (current?.twoFactorAttempts || 0) + 1;

  if (nextAttempts >= MAX_2FA_ATTEMPTS) {
    await prisma.appUser.update({
      where: { id: userId },
      data: {
        twoFactorAttempts: nextAttempts,
        twoFactorLockedUntil: new Date(Date.now() + LOCKOUT_DURATION_MS),
        twoFactorCode: null,
        twoFactorCodeExpiry: null,
        magicLinkToken: null,
        magicLinkExpiry: null,
      },
    });
    return;
  }

  await prisma.appUser.update({
    where: { id: userId },
    data: {
      twoFactorAttempts: nextAttempts,
      ...(priorLockExpired ? { twoFactorLockedUntil: null } : {}),
    },
  });
};

function validatePasswordStrength(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return 'Password must be between 8 and 128 characters long';
  }
  if (!PASSWORD_POLICY_RE.test(password)) {
    return 'Password must contain uppercase, lowercase, and a number';
  }
  return null;
}

function isSelfOrAdmin(req, targetUserId) {
  return req.user?.id === targetUserId || ['ADMIN', 'MODERATOR'].includes(req.user?.role);
}

export const signup = async (req, res) => {
  const {
    email: rawEmail,
    password,
    firstName,
    lastName,
    phone,
    referralCode: incomingReferralCode,
  } = req.body || {};

  const email = typeof rawEmail === 'string' ? rawEmail.toLowerCase().trim() : '';
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ success: false, message: 'A valid email is required' });
  }

  const passwordError = validatePasswordStrength(password);
  if (passwordError) {
    return res.status(400).json({ success: false, message: passwordError });
  }

  if (typeof firstName !== 'string' || !firstName.trim() || typeof lastName !== 'string' || !lastName.trim()) {
    return res.status(400).json({ success: false, message: 'First name and last name are required' });
  }

  const existing = await prisma.appUser.findUnique({ where: { email }, select: { id: true } });
  if (existing) {
    return res.status(409).json({ success: false, message: 'User already registered' });
  }

  const hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);

  let referrer = null;
  if (incomingReferralCode && typeof incomingReferralCode === 'string') {
    referrer = await prisma.appUser.findFirst({
      where: { referralCode: incomingReferralCode.trim().toUpperCase(), deletedAt: null },
      select: { id: true, email: true },
    });
  }

  let newReferralCode = null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = crypto.randomBytes(4).toString('hex').toUpperCase();
    const collision = await prisma.appUser.findFirst({
      where: { referralCode: candidate },
      select: { id: true },
    });
    if (!collision) {
      newReferralCode = candidate;
      break;
    }
  }
  if (!newReferralCode) {
    newReferralCode = crypto.randomBytes(6).toString('hex').toUpperCase();
  }

  let referralBonusPoints = 0;
  if (referrer) {
    try {
      const rewardConfig = await fetchRewardConfig();
      referralBonusPoints = rewardConfig.referralBonusPoints;
    } catch {
      referralBonusPoints = 60;
    }
  }

  const newUser = await prisma.$transaction(async (tx) => {
    const created = await tx.appUser.create({
      data: {
        email,
        password: hashedPassword,
        firstName: firstName.trim().slice(0, 100),
        lastName: lastName.trim().slice(0, 100),
        phone: typeof phone === 'string' ? phone.trim().slice(0, 25) : '',
        referralCode: newReferralCode,
        referredBy: referrer?.id || null,
      },
      select: SAFE_USER_SELECT,
    });

    if (referrer && referralBonusPoints > 0) {
      const referral = await tx.referral.create({
        data: {
          inviterId: referrer.id,
          inviteeId: created.id,
          status: 'PENDING',
          rewardPoints: 500,
        },
      });
      const inviterCredit = await recordPointsCredit(tx, {
        userId: referrer.id,
        points: referralBonusPoints,
        entryType: 'CREDIT_REFERRAL',
        referenceType: 'Referral',
        referenceId: referral.id,
        idempotencyKey: `referral:signup:inviter:${referral.id}`,
        description: 'Referral signup bonus (inviter)',
      });
      const inviteeCredit = await recordPointsCredit(tx, {
        userId: created.id,
        points: referralBonusPoints,
        entryType: 'CREDIT_REFERRAL',
        referenceType: 'Referral',
        referenceId: referral.id,
        idempotencyKey: `referral:signup:invitee:${referral.id}`,
        description: 'Referral signup bonus (invitee)',
      });
      if (!inviterCredit.replayed) {
        await tx.appUser.update({
          where: { id: referrer.id },
          data: { points: { increment: referralBonusPoints } },
        });
      }
      if (!inviteeCredit.replayed) {
        await tx.appUser.update({
          where: { id: created.id },
          data: { points: { increment: referralBonusPoints } },
        });
      }
      await tx.reward.createMany({
        data: [
          ...(!inviterCredit.replayed ? [{ userEmail: referrer.email, points: referralBonusPoints, description: 'referral_bonus' }] : []),
          ...(!inviteeCredit.replayed ? [{ userEmail: created.email, points: referralBonusPoints, description: 'referral_bonus' }] : []),
        ],
      });
    }

    return created;
  });

  const { accessToken, refreshToken } = await issueTokenPair(newUser.id, req);

  createNotificationFromTemplateHelper(newUser.id, 'WELCOME').catch(() => {});
  if (referrer && referralBonusPoints > 0) {
    createNotificationFromTemplateHelper(referrer.id, 'REFERRAL_BONUS', { bonus: referralBonusPoints }).catch(() => {});
    createNotificationFromTemplateHelper(newUser.id, 'REFERRAL_BONUS', { bonus: referralBonusPoints }).catch(() => {});
  }

  return res.status(201).json({
    message: 'Registered successfully',
    success: true,
    user: {
      ...newUser,
      ...(referrer ? { points: newUser.points + referralBonusPoints } : {}),
    },
    token: accessToken,
    refreshToken,
    referralApplied: Boolean(referrer),
    ...(referrer ? { referralBonus: referralBonusPoints } : {}),
  });
};

export const requestAccountDeletion = async (req, res) => {
  const userId = req.user?.id;
  if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

  const { password, code, reason } = req.body || {};

  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      password: true,
      twoFactorEnabled: true,
      twoFactorCode: true,
      twoFactorCodeExpiry: true,
      twoFactorLockedUntil: true,
      twoFactorAttempts: true,
      deletedAt: true,
    },
  });
  if (!user) return res.status(404).json({ success: false, message: 'Account not found' });
  if (user.deletedAt) {
    return res.status(409).json({ success: false, message: 'Account already scheduled for deletion' });
  }

  if (!password || typeof password !== 'string') {
    return res.status(400).json({ success: false, message: 'Password is required to delete your account' });
  }
  const passwordMatch = await bcrypt.compare(password, user.password);
  if (!passwordMatch) {
    return res.status(401).json({ success: false, message: 'Incorrect password' });
  }

  if (user.twoFactorEnabled) {
    const lockout = check2FALockout(user);
    if (lockout.locked) {
      return res.status(429).json({
        success: false,
        message: `Too many attempts. Try again in ${lockout.waitSeconds} seconds.`,
      });
    }
    if (!code) {
      return res.status(400).json({
        success: false,
        message: 'Verification code required',
        code: 'OTP_REQUIRED',
      });
    }
    if (!user.twoFactorCode || !user.twoFactorCodeExpiry || user.twoFactorCodeExpiry < new Date()) {
      return res.status(400).json({ success: false, message: 'Verification code expired. Request a new one.' });
    }
    if (!verifyHashedCode(code, user.twoFactorCode)) {
      await record2FAFailure(userId);
      return res.status(401).json({ success: false, message: 'Invalid verification code' });
    }
  }

  const pendingCount = await prisma.rewardRedemption.count({
    where: { userId, status: 'PENDING' },
  });
  if (pendingCount > 0) {
    return res.status(409).json({
      success: false,
      code: 'PENDING_WITHDRAWAL',
      message: 'You have a pending withdrawal in progress. Please wait for it to settle before deleting your account.',
    });
  }

  await prisma.$transaction(async (tx) => {
    const activePending = await tx.rewardRedemption.count({
      where: { userId, status: 'PENDING' },
    });
    if (activePending > 0) {
      const err = new Error('You have a pending withdrawal in progress. Please wait for it to settle before deleting your account.');
      err.statusCode = 409;
      err.code = 'PENDING_WITHDRAWAL';
      throw err;
    }

    await tx.appUser.update({
      where: { id: userId },
      data: {
        deletedAt: new Date(),
        deletedReason: typeof reason === 'string' ? reason.slice(0, 500) : null,
        firstName: 'deleted',
        lastName: 'user',
        phone: '',
        avatar: null,
        twoFactorEnabled: false,
        twoFactorCode: null,
        twoFactorCodeExpiry: null,
        magicLinkToken: null,
        magicLinkExpiry: null,
        passwordResetToken: null,
        passwordResetExpiry: null,
        expoPushToken: null,
        verifiedMomoNumbers: null,
        privacySettings: null,
      },
    });

    await tx.loginSession.updateMany({
      where: { userId, isActive: true },
      data: {
        isActive: false,
        logoutTime: new Date(),
        refreshTokenHash: null,
        refreshTokenExpiresAt: null,
      },
    });
  }).catch((err) => {
    if (err?.statusCode === 409) {
      return res.status(409).json({
        success: false,
        code: err.code || 'PENDING_WITHDRAWAL',
        message: err.message,
      });
    }
    throw err;
  });

  if (res.headersSent) return;

  return res.status(200).json({
    success: true,
    message: 'Your account is scheduled for permanent deletion in 30 days. Contact support within 30 days to restore it.',
    refundedPoints: 0,
  });
};

export const registerPushToken = async (req, res) => {
  const userId = req.user?.id;
  if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });
  const { expoPushToken } = req.body || {};
  if (!expoPushToken || typeof expoPushToken !== 'string' || expoPushToken.length > 256) {
    return res.status(400).json({ success: false, message: 'expoPushToken required' });
  }
  if (!/^Expo(nent)?PushToken\[[A-Za-z0-9._-]+\]$/.test(expoPushToken)) {
    return res.status(400).json({ success: false, message: 'Invalid Expo push token format' });
  }
  await prisma.appUser.update({
    where: { id: userId },
    data: { expoPushToken, pushTokenUpdatedAt: new Date() },
  });
  return res.status(200).json({ success: true });
};

export const getReferralStats = async (req, res) => {
  const userId = req.user?.id;
  if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

  const [user, counts] = await Promise.all([
    prisma.appUser.findUnique({
      where: { id: userId },
      select: { referralCode: true, points: true },
    }),
    prisma.referral.groupBy({
      by: ['status'],
      where: { inviterId: userId },
      _count: { _all: true },
      _sum: { rewardPoints: true },
    }),
  ]);

  if (!user?.referralCode) {
    return res.status(404).json({ success: false, message: 'Referral code not yet generated' });
  }

  const byStatus = counts.reduce((acc, row) => {
    acc[row.status.toLowerCase()] = {
      count: row._count._all,
      points: row._sum.rewardPoints || 0,
    };
    return acc;
  }, {});

  const baseUrl = (process.env.PUBLIC_SHARE_BASE_URL || getServerBaseUrl()).replace(/\/+$/, '');
  return res.status(200).json({
    success: true,
    code: user.referralCode,
    shareUrl: `${baseUrl}/invite/${user.referralCode}`,
    pending: byStatus.pending || { count: 0, points: 0 },
    qualified: byStatus.qualified || { count: 0, points: 0 },
    paid: byStatus.paid || { count: 0, points: 0 },
  });
};

export const updateUserPoints = async (req, res, next) => {
  const { userId } = req.params;
  const parsedPoints = Number(req.body?.points);

  if (!isValidUuid(userId) || !Number.isSafeInteger(parsedPoints) || parsedPoints < 0 || parsedPoints > 2_147_483_647) {
    return next(errorHandler(400, 'Invalid user ID or points value'));
  }

  let updatedUser;
  try {
    updatedUser = await prisma.$transaction(
      async (tx) => {
        const existing = await tx.appUser.findUnique({
          where: { id: userId },
          select: { id: true, email: true, points: true },
        });
        if (!existing) return null;

        const delta = parsedPoints - existing.points;
        if (delta !== 0) {
          const adj = await recordPointsAdjustment(tx, {
            userId,
            deltaPoints: delta,
            adminId: req.user?.id || 'system',
            reason: typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 200) : 'Admin points adjustment',
            idempotencyKey: `admin:points:${userId}:${crypto.randomUUID()}`,
          });
          if (!adj.replayed) {
            const cas = await tx.appUser.updateMany({
              where: { id: userId, points: existing.points },
              data: { points: parsedPoints },
            });
            if (cas.count !== 1) {
              const conflict = new Error('Points balance changed concurrently. Please retry.');
              conflict.statusCode = 409;
              throw conflict;
            }
          }
        }
        return { id: existing.id, email: existing.email, points: parsedPoints };
      },
      { isolationLevel: 'Serializable' },
    );
  } catch (err) {
    if (err.code === 'P2034' || err.statusCode === 409) {
      return next(errorHandler(409, 'Points balance changed concurrently. Please retry.'));
    }
    throw err;
  }
  if (!updatedUser) {
    return next(errorHandler(404, 'User not found'));
  }

  return res.status(200).json({
    success: true,
    message: 'Points updated successfully!',
    user: updatedUser,
  });
};

export const changePassword = async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  const userId = req.user.id;

  if (!currentPassword || typeof currentPassword !== 'string') {
    return res.status(400).json({ success: false, error: 'Current password is required' });
  }
  const passwordError = validatePasswordStrength(newPassword);
  if (passwordError) {
    return res.status(400).json({ success: false, error: passwordError });
  }
  if (currentPassword === newPassword) {
    return res.status(400).json({ success: false, error: 'New password must be different from current password' });
  }

  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: { id: true, password: true },
  });

  if (!user) {
    return res.status(404).json({ success: false, error: 'User not found' });
  }

  const valid = await bcrypt.compare(currentPassword, user.password);
  if (!valid) {
    return res.status(400).json({ success: false, error: 'Current password is incorrect' });
  }

  const hashedNewPassword = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);

  await prisma.$transaction([
    prisma.appUser.update({
      where: { id: userId },
      data: { password: hashedNewPassword, updatedAt: new Date() },
    }),
    prisma.loginSession.updateMany({
      where: { userId, isActive: true },
      data: {
        isActive: false,
        logoutTime: new Date(),
        refreshTokenHash: null,
        refreshTokenExpiresAt: null,
      },
    }),
  ]);

  const { accessToken, refreshToken } = await issueTokenPair(userId, req);

  createNotificationFromTemplateHelper(userId, 'SECURITY_ALERT', {
    securityAction: "Your password was changed successfully. If this wasn't you, contact support immediately.",
  }).catch(() => {});

  return res.status(200).json({
    success: true,
    data: { token: accessToken, refreshToken },
    message: 'Password changed successfully',
  });
};

export const getUserPoints = async (req, res, next) => {
  const { userId } = req.params;
  if (!isValidUuid(userId)) {
    return next(errorHandler(400, 'Invalid user ID'));
  }
  if (!isSelfOrAdmin(req, userId)) {
    return next(errorHandler(403, 'Access denied'));
  }

  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: { points: true },
  });

  if (!user) {
    return next(errorHandler(404, 'User not found'));
  }

  return res.status(200).json(user);
};

export const signin = async (req, res, next) => {
  const { email: rawEmail, password } = req.body || {};
  const email = typeof rawEmail === 'string' ? rawEmail.toLowerCase().trim() : '';

  if (!email || typeof password !== 'string') {
    return res.status(400).json({ success: false, message: 'Email and password are required' });
  }

  const validUser = await prisma.appUser.findUnique({ where: { email } });
  const hashToCheck = typeof validUser?.password === 'string' ? validUser.password : DUMMY_PASSWORD_HASH;
  const validPassword = await bcrypt.compare(password, hashToCheck);

  if (!validUser || validUser.deletedAt || !validPassword) {
    return next(errorHandler(401, 'Invalid credentials'));
  }

  if (validUser.twoFactorEnabled) {
    const preAuthToken = signPreAuthToken(validUser.id);
    return res.status(200).json({
      success: true,
      twoFactorRequired: true,
      preAuthToken,
      maskedEmail: maskEmail(validUser.email),
    });
  }

  const { accessToken, refreshToken } = await issueTokenPair(validUser.id, req);
  const safeUser = Object.fromEntries(
    Object.keys(SAFE_USER_SELECT).map((key) => [key, validUser[key]]),
  );

  return res.status(200).json({
    success: true,
    token: accessToken,
    refreshToken,
    user: safeUser,
  });
};

export const signOut = async (req, res) => {
  const userId = req.user?.id;
  const sid = req.user?.sid;
  const bearerToken = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7)
    : null;

  try {
    if (sid) {
      await prisma.loginSession.updateMany({
        where: { id: sid, userId, isActive: true },
        data: { isActive: false, logoutTime: new Date(), refreshTokenHash: null, refreshTokenExpiresAt: null },
      });
    } else if (bearerToken) {
      await prisma.loginSession.updateMany({
        where: { userId, isActive: true, sessionToken: hashToken(bearerToken) },
        data: { isActive: false, logoutTime: new Date(), refreshTokenHash: null, refreshTokenExpiresAt: null },
      });
    } else if (userId) {
      await prisma.loginSession.updateMany({
        where: { userId, isActive: true },
        data: { isActive: false, logoutTime: new Date(), refreshTokenHash: null, refreshTokenExpiresAt: null },
      });
    }
  } catch (err) {
    logger.warn({ err: err.message, userId }, 'signout_session_cleanup_failed');
  }

  return res.status(200).json({ success: true, message: 'Signed out successfully' });
};

async function syncFeatureSubscriptionStatus(req, res, featureType, statusField) {
  const { userId } = req.params;
  if (!isValidUuid(userId)) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }
  if (!isSelfOrAdmin(req, userId)) {
    return res.status(403).json({ error: 'Access denied.' });
  }

  const now = new Date();
  const activePayment = await prisma.payment.findFirst({
    where: {
      userId,
      status: 'SUCCESSFUL',
      featureType,
      startDate: { lte: now },
      endDate: { gt: now },
    },
    orderBy: { endDate: 'desc' },
    select: { id: true },
  });

  const nextStatus = activePayment ? 'ACTIVE' : 'INACTIVE';
  const updatedUser = await prisma.appUser.update({
    where: { id: userId },
    data: { [statusField]: nextStatus },
    select: { id: true, subscriptionStatus: true, surveysubscriptionStatus: true, videoSubscriptionStatus: true },
  });

  return res.json({
    message: `Subscription updated to ${nextStatus}!`,
    user: updatedUser,
  });
}

export const updateSubscriptionStatus = (req, res) =>
  syncFeatureSubscriptionStatus(req, res, 'VIDEO', 'videoSubscriptionStatus');

export const updateSurveySubscriptionStatus = (req, res) =>
  syncFeatureSubscriptionStatus(req, res, 'SURVEY', 'surveysubscriptionStatus');

export const checkSubscriptionStatus = async (req, res) => {
  const { userId } = req.params;
  if (!isValidUuid(userId)) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }
  if (!isSelfOrAdmin(req, userId)) {
    return res.status(403).json({ error: 'Access denied.' });
  }

  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: { subscriptionStatus: true },
  });
  if (!user) return res.status(404).json({ error: 'User not found.' });
  return res.json({ subscriptionStatus: user.subscriptionStatus });
};

export const checkSurveySubscriptionStatus = async (req, res) => {
  const { userId } = req.params;
  if (!isValidUuid(userId)) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }
  if (!isSelfOrAdmin(req, userId)) {
    return res.status(403).json({ error: 'Access denied.' });
  }

  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: { surveysubscriptionStatus: true },
  });
  if (!user) return res.status(404).json({ error: 'User not found.' });
  return res.json({ surveysubscriptionStatus: user.surveysubscriptionStatus });
};

export const toggleTwoFactor = async (req, res, next) => {
  const { enabled, password, code } = req.body || {};
  const userId = req.user.id;

  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      firstName: true,
      password: true,
      twoFactorEnabled: true,
      twoFactorCode: true,
      twoFactorCodeExpiry: true,
      twoFactorAttempts: true,
      twoFactorLockedUntil: true,
    },
  });
  if (!user) return next(errorHandler(404, 'User not found'));

  const lockout = check2FALockout(user);
  if (lockout.locked) {
    return res.status(429).json({
      success: false,
      error: `Too many failed attempts. Please try again in ${lockout.waitSeconds} seconds.`,
    });
  }

  if (!enabled && user.twoFactorEnabled) {
    if (!password || typeof password !== 'string') {
      return res.status(400).json({ success: false, error: 'Password required to disable 2FA' });
    }
    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      return res.status(401).json({ success: false, error: 'Invalid password' });
    }

    if (code) {
      if (!user.twoFactorCode || !user.twoFactorCodeExpiry || new Date() > user.twoFactorCodeExpiry) {
        return res.status(400).json({ success: false, error: 'Verification code expired or missing. Request a new code.' });
      }
      if (!verifyHashedCode(code, user.twoFactorCode)) {
        await record2FAFailure(user.id);
        return res.status(400).json({ success: false, error: 'Invalid verification code' });
      }

      const consumed = await prisma.$transaction(async (tx) => {
        const updated = await tx.appUser.updateMany({
          where: {
            id: userId,
            twoFactorCode: user.twoFactorCode,
            twoFactorCodeExpiry: { gt: new Date() },
          },
          data: {
            twoFactorEnabled: false,
            twoFactorCode: null,
            twoFactorCodeExpiry: null,
            twoFactorAttempts: 0,
            twoFactorLockedUntil: null,
            updatedAt: new Date(),
          },
        });
        if (updated.count !== 1) return false;
        await tx.loginSession.updateMany({
          where: { userId, isActive: true },
          data: { isActive: false, logoutTime: new Date(), refreshTokenHash: null, refreshTokenExpiresAt: null },
        });
        return true;
      });
      if (!consumed) {
        return res.status(400).json({ success: false, error: 'Verification code already used or expired' });
      }

      const { accessToken, refreshToken } = await issueTokenPair(userId, req);
      createNotificationFromTemplateHelper(userId, 'SECURITY_ALERT', {
        securityAction: 'Two-factor authentication has been disabled on your account.',
      }).catch(() => {});

      return res.status(200).json({
        success: true,
        data: { enabled: false, token: accessToken, refreshToken },
        message: 'Two-factor authentication disabled successfully',
      });
    }

    const otpCode = generateOTPCode();
    await prisma.appUser.update({
      where: { id: userId },
      data: {
        twoFactorCode: hashCode(otpCode),
        twoFactorCodeExpiry: new Date(Date.now() + 3 * 60 * 1000),
      },
    });
    const emailResult = await send2FACode(user.email, otpCode, user.firstName, 3);
    if (!emailResult.success && isProduction()) {
      return res.status(500).json({ success: false, error: 'Failed to send verification code. Please try again.' });
    }

    return res.status(200).json({
      success: true,
      data: { codeSent: true, email: maskEmail(user.email), expiresIn: 180 },
      message: 'Verification code sent to confirm disabling 2FA',
      ...(!isProduction() && emailResult.devCode ? { devCode: emailResult.devCode } : {}),
    });
  }

  if (enabled && !user.twoFactorEnabled) {
    const otpCode = generateOTPCode();
    await prisma.appUser.update({
      where: { id: userId },
      data: {
        twoFactorCode: hashCode(otpCode),
        twoFactorCodeExpiry: new Date(Date.now() + 3 * 60 * 1000),
      },
    });
    const emailResult = await send2FACode(user.email, otpCode, user.firstName, 3);
    if (!emailResult.success && isProduction()) {
      return res.status(500).json({ success: false, error: 'Failed to send verification code. Please try again.' });
    }

    return res.status(200).json({
      success: true,
      data: { codeSent: true, email: maskEmail(user.email), expiresIn: 180 },
      message: 'Verification code sent to your email',
      ...(!isProduction() && emailResult.devCode ? { devCode: emailResult.devCode } : {}),
    });
  }

  return res.status(200).json({
    success: true,
    data: { enabled: user.twoFactorEnabled },
    message: user.twoFactorEnabled
      ? 'Two-factor authentication is already enabled'
      : 'Two-factor authentication is already disabled',
  });
};

export const verify2FACode = async (req, res, next) => {
  const { code } = req.body || {};
  const userId = req.user.id;

  if (!code || typeof code !== 'string' || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ success: false, error: 'Invalid verification code format' });
  }

  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: {
      id: true,
      twoFactorCode: true,
      twoFactorCodeExpiry: true,
      twoFactorEnabled: true,
      twoFactorAttempts: true,
      twoFactorLockedUntil: true,
    },
  });
  if (!user) return next(errorHandler(404, 'User not found'));

  const lockout = check2FALockout(user);
  if (lockout.locked) {
    return res.status(429).json({
      success: false,
      error: `Too many failed attempts. Please try again in ${lockout.waitSeconds} seconds.`,
    });
  }

  if (user.twoFactorEnabled) {
    return res.status(400).json({ success: false, error: 'Two-factor authentication is already enabled' });
  }
  if (!user.twoFactorCode || !user.twoFactorCodeExpiry || new Date() > user.twoFactorCodeExpiry) {
    return res.status(400).json({ success: false, error: 'Verification code expired or missing. Request a new code.' });
  }
  if (!verifyHashedCode(code, user.twoFactorCode)) {
    await record2FAFailure(user.id);
    return res.status(400).json({ success: false, error: 'Invalid verification code' });
  }

  const consumed = await prisma.$transaction(async (tx) => {
    const updated = await tx.appUser.updateMany({
      where: {
        id: userId,
        twoFactorCode: user.twoFactorCode,
        twoFactorCodeExpiry: { gt: new Date() },
      },
      data: {
        twoFactorEnabled: true,
        twoFactorCode: null,
        twoFactorCodeExpiry: null,
        twoFactorAttempts: 0,
        twoFactorLockedUntil: null,
        updatedAt: new Date(),
      },
    });
    if (updated.count !== 1) return false;
    await tx.loginSession.updateMany({
      where: { userId, isActive: true },
      data: { isActive: false, logoutTime: new Date(), refreshTokenHash: null, refreshTokenExpiresAt: null },
    });
    return true;
  });
  if (!consumed) {
    return res.status(400).json({ success: false, error: 'Verification code already used or expired' });
  }

  const { accessToken, refreshToken } = await issueTokenPair(userId, req);
  createNotificationFromTemplateHelper(userId, 'SECURITY_ALERT', {
    securityAction: 'Two-factor authentication has been enabled on your account.',
  }).catch(() => {});

  return res.status(200).json({
    success: true,
    data: { enabled: true, token: accessToken, refreshToken },
    message: 'Two-factor authentication enabled successfully',
  });
};

export const resend2FACode = async (req, res, next) => {
  const userId = req.user.id;
  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      firstName: true,
      twoFactorCodeExpiry: true,
      twoFactorLockedUntil: true,
    },
  });
  if (!user) return next(errorHandler(404, 'User not found'));

  const lockout = check2FALockout(user);
  if (lockout.locked) {
    return res.status(429).json({
      success: false,
      error: `Too many failed attempts. Please try again in ${lockout.waitSeconds} seconds.`,
    });
  }
  if (!user.twoFactorCodeExpiry) {
    return res.status(400).json({ success: false, error: 'No pending verification. Start the 2FA setup flow first.' });
  }

  const codeSentAt = user.twoFactorCodeExpiry.getTime() - 3 * 60 * 1000;
  const elapsed = Date.now() - codeSentAt;
  if (elapsed < 60 * 1000) {
    const waitSeconds = Math.ceil((60 * 1000 - elapsed) / 1000);
    return res.status(429).json({ success: false, error: `Please wait ${waitSeconds} seconds before requesting a new code` });
  }

  const otpCode = generateOTPCode();
  await prisma.appUser.update({
    where: { id: userId },
    data: {
      twoFactorCode: hashCode(otpCode),
      twoFactorCodeExpiry: new Date(Date.now() + 3 * 60 * 1000),
    },
  });
  const emailResult = await send2FACode(user.email, otpCode, user.firstName, 3);
  if (!emailResult.success && isProduction()) {
    return res.status(500).json({ success: false, error: 'Failed to send verification code. Please try again.' });
  }

  return res.status(200).json({
    success: true,
    data: { codeSent: true, email: maskEmail(user.email), expiresIn: 180 },
    message: 'New verification code sent',
    ...(!isProduction() && emailResult.devCode ? { devCode: emailResult.devCode } : {}),
  });
};

export const send2FALoginCode = async (req, res) => {
  const preAuth = verifyPreAuthToken(req.body?.preAuthToken);
  if (!preAuth) {
    return res.status(401).json({
      success: false,
      code: 'PRE_AUTH_REQUIRED',
      error: 'Valid pre-authentication token is required. Please sign in again.',
    });
  }

  const user = await prisma.appUser.findUnique({
    where: { id: preAuth.id },
    select: {
      id: true,
      email: true,
      firstName: true,
      twoFactorEnabled: true,
      twoFactorCodeExpiry: true,
      twoFactorLockedUntil: true,
      deletedAt: true,
    },
  });

  if (!user || user.deletedAt || !user.twoFactorEnabled) {
    return res.status(401).json({ success: false, error: 'Invalid pre-authentication session' });
  }

  const lockout = check2FALockout(user);
  if (lockout.locked) {
    return res.status(429).json({
      success: false,
      error: `Too many failed attempts. Please try again in ${lockout.waitSeconds} seconds.`,
    });
  }

  if (user.twoFactorCodeExpiry) {
    const codeSentAt = user.twoFactorCodeExpiry.getTime() - 10 * 60 * 1000;
    const elapsed = Date.now() - codeSentAt;
    if (elapsed < 60 * 1000) {
      const waitSeconds = Math.ceil((60 * 1000 - elapsed) / 1000);
      return res.status(429).json({
        success: false,
        error: `Please wait ${waitSeconds} seconds before requesting a new code`,
      });
    }
  }

  const otpCode = generateOTPCode();
  const rawMagicToken = crypto.randomBytes(32).toString('hex');

  await prisma.appUser.update({
    where: { id: user.id },
    data: {
      twoFactorCode: hashCode(otpCode),
      twoFactorCodeExpiry: new Date(Date.now() + 10 * 60 * 1000),
      magicLinkToken: hashCode(rawMagicToken),
      magicLinkExpiry: new Date(Date.now() + 15 * 60 * 1000),
    },
  });

  const magicLinkUrl = `${getServerBaseUrl()}/verify-login?token=${encodeURIComponent(rawMagicToken)}&email=${encodeURIComponent(user.email)}`;
  const emailResult = await send2FACode(user.email, otpCode, user.firstName, 10, magicLinkUrl);

  if (!emailResult.success && isProduction()) {
    return res.status(500).json({ success: false, error: 'Failed to send verification code' });
  }

  return res.status(200).json({
    success: true,
    data: { codeSent: true, email: maskEmail(user.email), expiresIn: 600 },
    message: 'Verification code sent',
    ...(!isProduction() && emailResult.devCode ? { devCode: emailResult.devCode } : {}),
  });
};

export const verify2FALoginCode = async (req, res) => {
  const preAuth = verifyPreAuthToken(req.body?.preAuthToken);
  const { code } = req.body || {};

  if (!preAuth) {
    return res.status(401).json({
      success: false,
      code: 'PRE_AUTH_REQUIRED',
      error: 'Valid pre-authentication token is required. Please sign in again.',
    });
  }
  if (!code || typeof code !== 'string' || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ success: false, error: 'Valid 6-digit code is required' });
  }

  const user = await prisma.appUser.findUnique({
    where: { id: preAuth.id },
    select: {
      ...SAFE_USER_SELECT,
      twoFactorCode: true,
      twoFactorCodeExpiry: true,
      twoFactorAttempts: true,
      twoFactorLockedUntil: true,
      deletedAt: true,
    },
  });

  if (!user || user.deletedAt || !user.twoFactorEnabled) {
    return res.status(401).json({ success: false, error: 'Invalid request' });
  }

  const lockout = check2FALockout(user);
  if (lockout.locked) {
    return res.status(429).json({
      success: false,
      error: `Too many failed attempts. Please try again in ${lockout.waitSeconds} seconds.`,
    });
  }

  if (!user.twoFactorCode || !user.twoFactorCodeExpiry || new Date() > user.twoFactorCodeExpiry) {
    return res.status(400).json({ success: false, error: 'Verification code expired or missing' });
  }

  if (!verifyHashedCode(code, user.twoFactorCode)) {
    await record2FAFailure(user.id);
    return res.status(400).json({ success: false, error: 'Invalid verification code' });
  }

  const consumed = await prisma.appUser.updateMany({
    where: {
      id: user.id,
      twoFactorCode: user.twoFactorCode,
      twoFactorCodeExpiry: { gt: new Date() },
    },
    data: {
      twoFactorCode: null,
      twoFactorCodeExpiry: null,
      twoFactorAttempts: 0,
      twoFactorLockedUntil: null,
      magicLinkToken: null,
      magicLinkExpiry: null,
    },
  });
  if (consumed.count !== 1) {
    return res.status(400).json({ success: false, error: 'Verification code already used or expired' });
  }

  const { accessToken, refreshToken } = await issueTokenPair(user.id, req);
  const safeUser = Object.fromEntries(Object.keys(SAFE_USER_SELECT).map((key) => [key, user[key]]));

  return res.status(200).json({
    success: true,
    message: 'Two-factor authentication verified',
    user: safeUser,
    token: accessToken,
    refreshToken,
  });
};

export const verifyMagicLink = async (req, res) => {
  const preAuth = verifyPreAuthToken(req.body?.preAuthToken);
  const { token } = req.body || {};

  if (!preAuth) {
    return res.status(401).json({
      success: false,
      code: 'PRE_AUTH_REQUIRED',
      error: 'Valid pre-authentication token is required. Please sign in again.',
    });
  }
  if (!token || typeof token !== 'string' || token.length > 256) {
    return res.status(400).json({ success: false, error: 'Token is required' });
  }

  const user = await prisma.appUser.findUnique({
    where: { id: preAuth.id },
    select: {
      ...SAFE_USER_SELECT,
      twoFactorAttempts: true,
      twoFactorLockedUntil: true,
      magicLinkToken: true,
      magicLinkExpiry: true,
      deletedAt: true,
    },
  });

  if (!user || user.deletedAt || !user.twoFactorEnabled) {
    return res.status(401).json({ success: false, error: 'Invalid request' });
  }

  const lockout = check2FALockout(user);
  if (lockout.locked) {
    return res.status(429).json({
      success: false,
      error: `Too many failed attempts. Please try again in ${lockout.waitSeconds} seconds.`,
    });
  }

  if (!user.magicLinkToken || !user.magicLinkExpiry || new Date() > user.magicLinkExpiry) {
    return res.status(400).json({ success: false, error: 'Magic link expired or missing' });
  }

  if (!verifyHashedCode(token, user.magicLinkToken)) {
    await record2FAFailure(user.id);
    return res.status(400).json({ success: false, error: 'Invalid or expired magic link' });
  }

  const consumed = await prisma.appUser.updateMany({
    where: {
      id: user.id,
      magicLinkToken: user.magicLinkToken,
      magicLinkExpiry: { gt: new Date() },
    },
    data: {
      twoFactorCode: null,
      twoFactorCodeExpiry: null,
      twoFactorAttempts: 0,
      twoFactorLockedUntil: null,
      magicLinkToken: null,
      magicLinkExpiry: null,
    },
  });
  if (consumed.count !== 1) {
    return res.status(400).json({ success: false, error: 'Magic link already used or expired' });
  }

  const { accessToken, refreshToken } = await issueTokenPair(user.id, req);
  const safeUser = Object.fromEntries(Object.keys(SAFE_USER_SELECT).map((key) => [key, user[key]]));

  return res.status(200).json({
    success: true,
    message: 'Two-factor authentication verified',
    user: safeUser,
    token: accessToken,
    refreshToken,
  });
};

export const forgotPassword = async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.toLowerCase().trim() : '';
  if (!email) {
    return res.status(400).json({ success: false, message: 'Email is required' });
  }

  const genericResponse = {
    success: true,
    message: "If an account with that email exists, we've sent a password reset link.",
  };

  const user = await prisma.appUser.findUnique({
    where: { email },
    select: { id: true, email: true, firstName: true, deletedAt: true },
  });

  if (!user || user.deletedAt) {
    return res.status(200).json(genericResponse);
  }

  const resetToken = crypto.randomBytes(32).toString('hex');
  await prisma.appUser.update({
    where: { id: user.id },
    data: {
      passwordResetToken: hashCode(resetToken),
      passwordResetExpiry: new Date(Date.now() + 30 * 60 * 1000),
    },
  });

  const resetLink = `${getServerBaseUrl()}/reset-password?token=${encodeURIComponent(resetToken)}&email=${encodeURIComponent(user.email)}`;
  if (isEmailConfigured()) {
    const emailResult = await sendPasswordResetEmail(user.email, resetLink, user.firstName || '');
    if (!emailResult.success) {
      logger.error({ userId: user.id, err: emailResult.error }, 'password_reset_email_failed');
    }
  } else if (!isProduction()) {
    logger.debug({ userId: user.id, resetLink }, 'dev_password_reset_link');
  } else {
    logger.error('email_not_configured_for_password_reset');
  }

  return res.status(200).json(genericResponse);
};

export const resetPassword = async (req, res) => {
  const { token, email: rawEmail, newPassword } = req.body || {};
  const email = typeof rawEmail === 'string' ? rawEmail.toLowerCase().trim() : '';

  if (!token || typeof token !== 'string' || !email || !newPassword) {
    return res.status(400).json({ success: false, message: 'Token, email, and new password are required' });
  }

  const passwordError = validatePasswordStrength(newPassword);
  if (passwordError) {
    return res.status(400).json({ success: false, error: passwordError });
  }

  const hashedToken = hashCode(token);
  const hashedPassword = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);

  const user = await prisma.$transaction(async (tx) => {
    const target = await tx.appUser.findFirst({
      where: {
        email,
        deletedAt: null,
        passwordResetToken: hashedToken,
        passwordResetExpiry: { gt: new Date() },
      },
      select: { id: true },
    });
    if (!target) return null;

    const updated = await tx.appUser.updateMany({
      where: {
        id: target.id,
        passwordResetToken: hashedToken,
        passwordResetExpiry: { gt: new Date() },
      },
      data: {
        password: hashedPassword,
        passwordResetToken: null,
        passwordResetExpiry: null,
      },
    });
    if (updated.count !== 1) return null;

    await tx.loginSession.updateMany({
      where: { userId: target.id, isActive: true },
      data: {
        isActive: false,
        logoutTime: new Date(),
        refreshTokenHash: null,
        refreshTokenExpiresAt: null,
      },
    });

    return target;
  });

  if (!user) {
    return res.status(400).json({
      success: false,
      message: 'Invalid or expired reset token. Please request a new password reset.',
    });
  }

  createNotificationFromTemplateHelper(user.id, 'SECURITY_ALERT', {
    securityAction: "Your password was reset and all sessions were logged out. If this wasn't you, contact support immediately.",
  }).catch(() => {});

  return res.status(200).json({
    success: true,
    message: 'Password has been reset successfully. You can now log in with your new password.',
  });
};

export const validateResetToken = async (req, res) => {
  const { token, email: rawEmail } = req.body || {};
  const email = typeof rawEmail === 'string' ? rawEmail.toLowerCase().trim() : '';

  if (!token || typeof token !== 'string' || !email) {
    return res.status(400).json({
      success: false,
      valid: false,
      message: 'Token and email are required',
    });
  }

  const user = await prisma.appUser.findFirst({
    where: {
      email,
      deletedAt: null,
      passwordResetToken: hashCode(token),
      passwordResetExpiry: { gt: new Date() },
    },
    select: { id: true },
  });

  return res.status(200).json({
    success: true,
    valid: Boolean(user),
    message: user ? 'Token is valid' : 'Invalid or expired reset token',
  });
};

export const refreshAccessToken = async (req, res) => {
  const { refreshToken } = req.body || {};
  if (!refreshToken || typeof refreshToken !== 'string') {
    return res.status(400).json({ success: false, message: 'Refresh token is required' });
  }

  const hashed = hashToken(refreshToken);

  const session = await prisma.loginSession.findFirst({
    where: { refreshTokenHash: hashed, isActive: true },
    select: { id: true, userId: true, tokenFamily: true, refreshTokenExpiresAt: true },
  });

  if (!session) {
    const staleSession = await prisma.loginSession.findFirst({
      where: { refreshTokenHash: hashed, isActive: false },
      select: { tokenFamily: true },
    });

    if (staleSession?.tokenFamily) {
      logger.warn({ tokenFamily: staleSession.tokenFamily }, 'refresh_token_reuse_detected');
      await prisma.loginSession.updateMany({
        where: { tokenFamily: staleSession.tokenFamily },
        data: {
          isActive: false,
          refreshTokenHash: null,
          refreshTokenExpiresAt: null,
          logoutTime: new Date(),
        },
      });
    }

    return res.status(401).json({ success: false, message: 'Invalid refresh token' });
  }

  if (session.refreshTokenExpiresAt && session.refreshTokenExpiresAt < new Date()) {
    await prisma.loginSession.updateMany({
      where: { id: session.id, isActive: true },
      data: { isActive: false, logoutTime: new Date(), refreshTokenHash: null, refreshTokenExpiresAt: null },
    });
    return res.status(401).json({ success: false, message: 'Refresh token expired' });
  }

  const user = await prisma.appUser.findUnique({
    where: { id: session.userId },
    select: { id: true, deletedAt: true },
  });
  if (!user || user.deletedAt) {
    await prisma.loginSession.updateMany({
      where: { userId: session.userId, isActive: true },
      data: { isActive: false, logoutTime: new Date(), refreshTokenHash: null, refreshTokenExpiresAt: null },
    });
    return res.status(401).json({ success: false, message: 'Account unavailable' });
  }

  try {
    const { accessToken, refreshToken: newRefreshToken } = await issueTokenPair(
      session.userId,
      req,
      session.id,
    );

    return res.status(200).json({
      success: true,
      token: accessToken,
      refreshToken: newRefreshToken,
    });
  } catch (err) {
    if (err.statusCode === 401) {
      return res.status(401).json({ success: false, message: 'Invalid refresh token' });
    }
    throw err;
  }
};
