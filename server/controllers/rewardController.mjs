import crypto from 'node:crypto';
import prisma from '../lib/prisma.mjs';
import { buildOptimizedQuery } from '../lib/queryStrategies.mjs';
import { getRewardConfig as fetchRewardConfig, pointsToUgx } from '../lib/rewardConfig.mjs';
import { publishEvent } from '../lib/eventBus.mjs';
import { createPaymentLogger, maskPhone } from '../lib/paymentLogger.mjs';
import { createNotificationFromTemplateHelper } from './notificationController.mjs';
import { checkAndUnlockAchievements } from '../lib/achievementChecker.mjs';
import { send2FACode } from '../lib/emailService.mjs';
import { isValidUuid } from '../lib/validation.ts';
import {
  recordPointsCredit,
  recordWithdrawalHold,
  recordWithdrawalSettlement,
  recordWithdrawalRelease,
} from '../lib/ledger.ts';
import { isQueueEnabled, enqueueRedemptionPayout } from '../lib/payoutQueue.ts';

const log = createPaymentLogger('reward-redeem');
const VELOCITY_24H_LIMIT = 3;
const VELOCITY_24H_WINDOW_MS = 24 * 60 * 60 * 1000;
const VELOCITY_BURST_WINDOW_MS = 5 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;

function normalizeUgandaPhone(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.length < 9 || digits.length > 13) return null;
  let local = digits;
  if (local.startsWith('256') && local.length === 12) local = '0' + local.slice(3);
  else if (local.length === 9 && /^[37]/.test(local)) local = '0' + local;
  if (!/^0(7[05678]|39)\d{7}$/.test(local)) return null;
  return { local, canonical: '256' + local.slice(1) };
}

function detectProvider(localPhone) {
  if (/^0(7[678]|39)/.test(localPhone)) return 'MTN';
  if (/^07[05]/.test(localPhone)) return 'AIRTEL';
  return null;
}

function hashCodeForStorage(code) {
  return crypto.createHash('sha256').update(String(code)).digest('hex');
}

function classifyDisbursementOutcome(result) {
  if (result?.success) return 'SUCCESSFUL';
  if (result?.pending === true) return 'PENDING';
  return 'FAILED';
}

function isPhoneVerified(verifiedJson, canonicalPhone, rawDigits) {
  if (!Array.isArray(verifiedJson)) return false;
  return verifiedJson.includes(canonicalPhone) || (rawDigits ? verifiedJson.includes(rawDigits) : false);
}

async function enforceVelocityLimits(tx, userId) {
  const since24h = new Date(Date.now() - VELOCITY_24H_WINDOW_MS);
  const sinceBurst = new Date(Date.now() - VELOCITY_BURST_WINDOW_MS);

  const [count24h, recentBurst] = await Promise.all([
    tx.rewardRedemption.count({
      where: { userId, status: { in: ['SUCCESSFUL', 'PENDING'] }, requestedAt: { gte: since24h } },
    }),
    tx.rewardRedemption.findFirst({
      where: { userId, status: { in: ['SUCCESSFUL', 'PENDING'] }, requestedAt: { gte: sinceBurst } },
      select: { requestedAt: true },
      orderBy: { requestedAt: 'desc' },
    }),
  ]);

  if (count24h >= VELOCITY_24H_LIMIT) {
    const err = new Error(`You can make at most ${VELOCITY_24H_LIMIT} withdrawals every 24 hours. Try again later.`);
    err.statusCode = 429;
    err.code = 'VELOCITY_24H';
    throw err;
  }
  if (recentBurst) {
    const waitMs = VELOCITY_BURST_WINDOW_MS - (Date.now() - recentBurst.requestedAt.getTime());
    const waitMinutes = Math.max(1, Math.ceil(waitMs / 60000));
    const err = new Error(`Please wait ${waitMinutes} minute${waitMinutes === 1 ? '' : 's'} before making another withdrawal.`);
    err.statusCode = 429;
    err.code = 'VELOCITY_BURST';
    throw err;
  }
}

export const addReward = async (req, res) => {
  const { userPhoneNumber, points, description } = req.body || {};
  const parsedPoints = Number(points);

  if (!userPhoneNumber || typeof userPhoneNumber !== 'string') {
    return res.status(400).json({ error: 'userPhoneNumber is required.' });
  }
  if (!Number.isInteger(parsedPoints) || parsedPoints <= 0 || parsedPoints > 1_000_000) {
    return res.status(400).json({ error: 'points must be a positive integer between 1 and 1,000,000.' });
  }

  const user = await prisma.appUser.findFirst({
    where: { phone: userPhoneNumber, deletedAt: null },
    select: { id: true, email: true },
  });
  if (!user) return res.status(404).json({ error: 'User not found.' });

  const reward = await prisma.$transaction(async (tx) => {
    const created = await tx.reward.create({
      data: {
        userEmail: user.email,
        points: parsedPoints,
        description: typeof description === 'string' ? description.slice(0, 200) : 'admin_reward',
      },
    });
    const credit = await recordPointsCredit(tx, {
      userId: user.id,
      points: parsedPoints,
      entryType: 'CREDIT_ADMIN',
      referenceType: 'Reward',
      referenceId: created.id,
      idempotencyKey: `reward:admin:${created.id}`,
      description: created.description,
    });
    if (!credit.replayed) {
      await tx.appUser.update({
        where: { id: user.id },
        data: { points: { increment: parsedPoints } },
      });
    }
    return created;
  });

  return res.status(201).json({ message: 'Reward added', reward });
};

export const getRewardsByUser = async (req, res) => {
  const { phoneNumber } = req.params;
  const user = await prisma.appUser.findFirst({
    where: { phone: phoneNumber, deletedAt: null },
    select: { id: true, email: true },
  });
  if (!user) return res.status(404).json({ error: 'User not found.' });

  const isPrivileged = ['ADMIN', 'MODERATOR'].includes(req.user?.role);
  if (user.id !== req.user?.id && !isPrivileged) {
    return res.status(403).json({ error: 'Access denied.' });
  }

  const limit = Math.min(Math.max(1, Math.trunc(Number(req.query.limit) || 50)), 100);
  const page = Math.max(1, Math.trunc(Number(req.query.page) || 1));

  const rewards = await prisma.reward.findMany(
    buildOptimizedQuery('Reward', {
      where: { userEmail: user.email },
      orderBy: [{ createdAt: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
  );

  return res.json(rewards.map(({ userEmail: _e, ...rest }) => rest));
};

export const getRewardsByUserId = async (req, res) => {
  const { userId } = req.params;
  if (!isValidUuid(userId)) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }

  const isPrivileged = ['ADMIN', 'MODERATOR'].includes(req.user?.role);
  if (userId !== req.user?.id && !isPrivileged) {
    return res.status(403).json({ error: 'Access denied.' });
  }

  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: { email: true, deletedAt: true },
  });
  if (!user || user.deletedAt) return res.status(404).json({ error: 'User not found.' });

  const limit = Math.min(Math.max(1, Math.trunc(Number(req.query.limit) || 50)), 100);
  const page = Math.max(1, Math.trunc(Number(req.query.page) || 1));

  const rewards = await prisma.reward.findMany(
    buildOptimizedQuery('Reward', {
      where: { userEmail: user.email },
      orderBy: [{ createdAt: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
  );

  return res.json(rewards.map(({ userEmail: _e, ...rest }) => rest));
};

function getUtcTodayStart(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function hoursUntilMidnightUtc(now = new Date()) {
  const tomorrow = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  return Math.ceil((tomorrow - now) / (1000 * 60 * 60));
}

async function calculateStreak(client, userEmail, now = new Date()) {
  const rewards = await client.reward.findMany({
    where: { userEmail, description: 'daily_reward' },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
    take: 400,
  });
  if (rewards.length === 0) return { streak: 0, claimedToday: false };

  const claimedDates = new Set(
    rewards.map((r) => new Date(r.createdAt).toISOString().slice(0, 10)),
  );
  const todayStart = getUtcTodayStart(now);
  const todayKey = todayStart.toISOString().slice(0, 10);
  const claimedExactToday = claimedDates.has(todayKey);
  const claimedToday =
    claimedExactToday || rewards.some((r) => new Date(r.createdAt) >= todayStart);

  let streak = 0;
  const cursor = getUtcTodayStart(now);
  cursor.setUTCDate(cursor.getUTCDate() - 1);

  while (claimedDates.has(cursor.toISOString().slice(0, 10))) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return { streak, claimedToday, claimedExactToday };
}

export const getDailyRewardStatus = async (req, res) => {
  const userId = req.user?.id;
  if (!userId) return res.status(401).json({ error: 'Authentication required.' });

  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: { email: true, deletedAt: true },
  });
  if (!user || user.deletedAt) return res.status(404).json({ error: 'User not found.' });

  const now = new Date();
  const { streak, claimedToday, claimedExactToday } = await calculateStreak(prisma, user.email, now);

  if (claimedToday) {
    return res.json({
      isAvailable: false,
      nextRewardIn: hoursUntilMidnightUtc(now),
      currentStreak: claimedExactToday ? streak + 1 : streak,
      todayReward: 0,
      streakBonus: 0,
    });
  }

  return res.json({
    isAvailable: true,
    nextRewardIn: 0,
    currentStreak: streak,
    todayReward: 25,
    streakBonus: Math.min(streak * 5, 100),
  });
};

export const claimDailyReward = async (req, res) => {
  const userId = req.user?.id;
  if (!userId) return res.status(401).json({ error: 'Authentication required.' });

  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: { email: true, deletedAt: true },
  });
  if (!user || user.deletedAt) return res.status(404).json({ error: 'User not found.' });

  let claimed;
  try {
    claimed = await prisma.$transaction(
      async (tx) => {
        const txNow = new Date();
        const txDayKey = getUtcTodayStart(txNow).toISOString().slice(0, 10);
        const { streak, claimedToday } = await calculateStreak(tx, user.email, txNow);
        if (claimedToday) {
          const err = new Error('Daily reward already claimed today.');
          err.statusCode = 400;
          throw err;
        }

        const streakBonus = Math.min(streak * 5, 100);
        const totalReward = 25 + streakBonus;

        const createdReward = await tx.reward.create({
          data: {
            userEmail: user.email,
            points: totalReward,
            description: 'daily_reward',
            createdAt: txNow,
          },
        });
        const credit = await recordPointsCredit(tx, {
          userId,
          points: totalReward,
          entryType: 'CREDIT_DAILY_REWARD',
          referenceType: 'Reward',
          referenceId: createdReward.id,
          idempotencyKey: `reward:daily:${userId}:${txDayKey}`,
          description: 'Daily Reward',
        });
        if (credit.replayed) {
          const err = new Error('Daily reward already claimed today.');
          err.statusCode = 400;
          throw err;
        }
        await tx.appUser.update({
          where: { id: userId },
          data: { points: { increment: totalReward } },
        });

        return {
          totalReward,
          streak: streak + 1,
          streakBonus,
          nextRewardIn: hoursUntilMidnightUtc(txNow),
        };
      },
      { isolationLevel: 'Serializable' },
    );
  } catch (err) {
    if (err.statusCode === 400) {
      return res.status(400).json({ success: false, error: err.message });
    }
    if (err.code === 'P2034') {
      return res.status(409).json({ success: false, error: 'Daily reward claim in progress. Try again.' });
    }
    throw err;
  }

  publishEvent(userId, 'transaction.new', {
    type: 'reward',
    amount: claimed.totalReward,
    description: 'Daily Reward',
  }).catch(() => {});

  return res.json({
    success: true,
    data: {
      reward: claimed.totalReward,
      streak: claimed.streak,
      message: 'Daily reward claimed!',
      isAvailable: false,
      nextRewardIn: claimed.nextRewardIn,
      streakBonus: claimed.streakBonus,
    },
  });
};

export const redeemRewards = async (req, res) => {
  const userId = req.user.id;
  const {
    pointsToRedeem: rawPointsToRedeem,
    points: legacyPoints,
    cashValue: legacyCashValue,
    provider,
    phoneNumber,
    type: rawType,
    redemptionType,
    idempotencyKey,
  } = req.body || {};
  const pointsToRedeem = rawPointsToRedeem ?? legacyPoints;
  const type = rawType ?? redemptionType;

  if (pointsToRedeem === undefined && legacyCashValue === undefined) {
    return res.status(400).json({ success: false, error: 'MISSING_POINTS', message: 'Please enter the amount you want to redeem.' });
  }
  if (!provider || !phoneNumber || !type) {
    return res.status(400).json({ success: false, error: 'MISSING_FIELDS', message: 'Please provide your phone number and payment provider.' });
  }
  if (!['MTN', 'AIRTEL'].includes(provider)) {
    return res.status(400).json({ success: false, error: 'INVALID_PROVIDER', message: 'Provider must be MTN or Airtel.' });
  }
  if (!['CASH', 'AIRTIME'].includes(type)) {
    return res.status(400).json({ success: false, error: 'INVALID_TYPE', message: 'Redemption type must be Cash or Airtime.' });
  }

  const rewardConfig = await fetchRewardConfig();
  const rawPoints = pointsToRedeem !== undefined ? Number(pointsToRedeem) : NaN;
  const rawCash = legacyCashValue !== undefined ? Number(legacyCashValue) : NaN;

  let pointsRequired;
  if (pointsToRedeem !== undefined) {
    if (!Number.isFinite(rawPoints) || rawPoints <= 0) {
      return res.status(400).json({ success: false, error: 'INVALID_AMOUNT', message: 'Redemption amount must be a positive number.' });
    }
    pointsRequired = Math.floor(rawPoints);
  } else {
    if (!Number.isFinite(rawCash) || rawCash <= 0) {
      return res.status(400).json({ success: false, error: 'INVALID_AMOUNT', message: 'Redemption amount must be a positive number.' });
    }
    pointsRequired = Math.ceil((rawCash * rewardConfig.pointsToCashDenominator) / rewardConfig.pointsToCashNumerator);
  }

  const cashValue = pointsToUgx(pointsRequired, rewardConfig);
  if (!Number.isSafeInteger(pointsRequired) || pointsRequired <= 0 || !Number.isSafeInteger(cashValue) || cashValue <= 0) {
    return res.status(400).json({ success: false, error: 'INVALID_AMOUNT', message: 'Redemption amount must be positive.' });
  }

  if (pointsRequired < rewardConfig.minWithdrawalPoints) {
    return res.status(400).json({
      success: false,
      error: 'BELOW_MINIMUM',
      message: `Minimum ${rewardConfig.minWithdrawalPoints} points required for withdrawal.`,
    });
  }

  const rawDigits = String(phoneNumber).replace(/\D/g, '');
  const normalizedPhone = normalizeUgandaPhone(phoneNumber);
  if (!normalizedPhone) {
    return res.status(400).json({ success: false, error: 'INVALID_PHONE', message: 'Invalid Uganda mobile money phone number.' });
  }

  const expectedProvider = detectProvider(normalizedPhone.local);
  if (expectedProvider !== provider) {
    return res.status(400).json({
      success: false,
      error: 'PROVIDER_PHONE_MISMATCH',
      message: `Phone number does not match ${provider} prefix.`,
    });
  }

  const userPhoneState = await prisma.appUser.findUnique({
    where: { id: userId },
    select: { verifiedMomoNumbers: true, deletedAt: true },
  });
  if (!userPhoneState || userPhoneState.deletedAt) {
    return res.status(404).json({ success: false, error: 'USER_NOT_FOUND', message: 'Account not found.' });
  }
  if (!isPhoneVerified(userPhoneState.verifiedMomoNumbers, normalizedPhone.canonical, rawDigits)) {
    return res.status(412).json({
      success: false,
      error: 'PHONE_NOT_VERIFIED',
      message: 'Verify this MoMo number with a one-time code before your first withdrawal to it.',
      requiresVerification: true,
      phoneNumber: maskPhone(normalizedPhone.canonical),
    });
  }

  const scopedKey = typeof idempotencyKey === 'string' && idempotencyKey.trim()
    ? idempotencyKey.trim().slice(0, 128)
    : null;

  let redemption;
  try {
    redemption = await prisma.$transaction(async (tx) => {
      if (scopedKey) {
        const existing = await tx.rewardRedemption.findFirst({
          where: { userId, idempotencyKey: scopedKey },
        });
        if (existing) {
          if (existing.status === 'SUCCESSFUL') {
            return {
              _idempotent: true,
              success: true,
              transactionRef: existing.transactionRef || existing.idempotencyKey,
              message: 'Redemption already processed successfully.',
              pointsDeducted: 0,
              cashValue: existing.cashValue,
              provider: existing.provider,
              status: 'SUCCESSFUL',
            };
          }
          if (existing.status === 'PENDING') {
            const err = new Error('A redemption with this key is already being processed.');
            err.statusCode = 409;
            throw err;
          }
          const err = new Error('A previous redemption with this key failed. Please retry with a new idempotency key.');
          err.statusCode = 409;
          err.code = 'IDEMPOTENCY_PREVIOUSLY_FAILED';
          throw err;
        }
      }

      await enforceVelocityLimits(tx, userId);

      const debited = await tx.appUser.updateMany({
        where: { id: userId, deletedAt: null, points: { gte: pointsRequired } },
        data: { points: { decrement: pointsRequired } },
      });
      if (debited.count !== 1) {
        const err = new Error(`Insufficient points. Need ${pointsRequired} points.`);
        err.statusCode = 400;
        throw err;
      }

      const created = await tx.rewardRedemption.create({
        data: {
          userId,
          cashValue,
          pointsDeducted: pointsRequired,
          provider,
          phoneNumber: normalizedPhone.canonical,
          type,
          status: 'PENDING',
          idempotencyKey: scopedKey,
          transactionRef: crypto.randomUUID(),
        },
      });
      const holdTx = await recordWithdrawalHold(tx, {
        userId,
        points: pointsRequired,
        redemptionId: created.id,
        idempotencyKey: `withdrawal:hold:${created.id}`,
        metadata: { provider, cashValue, type },
      });
      await tx.rewardRedemption.update({
        where: { id: created.id },
        data: { ledgerTxId: holdTx.id },
      });
      return { ...created, ledgerTxId: holdTx.id };
    }, { isolationLevel: 'Serializable', timeout: 10_000 });
  } catch (err) {
    if (err.code === 'P2034') {
      return res.status(409).json({
        success: false,
        error: 'CONCURRENT_WITHDRAWAL',
        message: 'Another withdrawal is in progress. Please try again.',
      });
    }
    if (err.code === 'P2002') {
      return res.status(409).json({
        success: false,
        error: 'DUPLICATE_REQUEST',
        message: 'A redemption with this idempotency key is already being processed.',
      });
    }
    const statusCode = err.statusCode || 500;
    return res.status(statusCode).json({ success: false, error: err.code || err.message, message: err.message });
  }

  if (redemption._idempotent) {
    const { _idempotent, ...responseData } = redemption;
    return res.json(responseData);
  }

  if (isQueueEnabled()) {
    const enqueued = await enqueueRedemptionPayout(redemption.id, {
      deduplicationId: `redemption-${redemption.id}`,
    });
    return res.status(202).json({
      success: true,
      queued: enqueued.queued,
      message: `${cashValue.toLocaleString()} UGX withdrawal queued for processing. You'll be notified when complete.`,
      redemptionId: redemption.id,
      transactionRef: redemption.transactionRef,
      pointsDeducted: pointsRequired,
      cashValue,
      provider,
      status: 'PENDING',
    });
  }

  const { processMtnPayment, processAirtelPayment } = await import('./paymentController.mjs');
  let paymentResult;
  try {
    paymentResult =
      provider === 'MTN'
        ? await processMtnPayment({
            amount: cashValue,
            phoneNumber: normalizedPhone.canonical,
            userId,
            reason: 'DelipuCash reward redemption',
            referenceId: redemption.transactionRef,
          })
        : await processAirtelPayment({
            amount: cashValue,
            phoneNumber: normalizedPhone.canonical,
            userId,
            reason: 'DelipuCash reward redemption',
            referenceId: redemption.transactionRef,
          });
  } catch (paymentError) {
    log.error('Ambiguous payment provider error during redemption — holding PENDING', {
      redemptionId: redemption.id,
      provider,
      phone: maskPhone(normalizedPhone.canonical),
      error: paymentError.message,
    });
    paymentResult = { success: false, pending: true, reference: redemption.transactionRef };
  }

  const finalStatus = classifyDisbursementOutcome(paymentResult);
  const isProviderPending = finalStatus === 'PENDING';

  const heldPoints = redemption.pointsDeducted || pointsRequired;
  try {
    await prisma.$transaction(async (tx) => {
      const guarded = await tx.rewardRedemption.updateMany({
        where: { id: redemption.id, status: 'PENDING' },
        data: {
          status: finalStatus,
          transactionRef: paymentResult?.reference ?? redemption.transactionRef,
          ledgerTxId: redemption.ledgerTxId ?? null,
          errorMessage: paymentResult?.success
            ? null
            : isProviderPending
              ? 'Payment is being processed by the provider.'
              : 'Payment provider returned failure.',
          completedAt: paymentResult?.success ? new Date() : null,
        },
      });
      if (guarded.count === 1 && finalStatus === 'SUCCESSFUL') {
        await recordWithdrawalSettlement(tx, {
          userId,
          points: heldPoints,
          redemptionId: redemption.id,
          transactionRef: paymentResult?.reference ?? redemption.transactionRef,
        });
      } else if (guarded.count === 1 && finalStatus === 'FAILED') {
        await tx.appUser.update({
          where: { id: userId },
          data: { points: { increment: heldPoints } },
        });
        await recordWithdrawalRelease(tx, {
          userId,
          points: heldPoints,
          redemptionId: redemption.id,
          reason: 'Payment provider returned definite failure',
        });
      }
    });
  } catch (phase3Error) {
    log.error('CRITICAL: Phase 3 DB update failed', {
      redemptionId: redemption.id,
      error: phase3Error.message,
      paymentSuccess: Boolean(paymentResult?.success),
      paymentRef: paymentResult?.reference,
    });

    if (paymentResult?.success) {
      return res.json({
        success: true,
        transactionRef: paymentResult.reference,
        message: `${cashValue.toLocaleString()} UGX has been sent to your ${provider} number!`,
        pointsDeducted: pointsRequired,
        cashValue,
        provider,
        status: 'SUCCESSFUL',
      });
    }

    return res.status(502).json({
      success: false,
      error: 'PAYMENT_PENDING',
      message: "Payment is still being reconciled. Your points are on hold — you'll be notified of the outcome.",
    });
  }

  publishEvent(userId, 'transaction.statusUpdate', {
    transactionId: redemption.id,
    status: finalStatus,
    amount: cashValue,
  }).catch(() => {});

  if (paymentResult?.success) {
    createNotificationFromTemplateHelper(userId, 'REWARD_REDEEMED', {
      amount: cashValue.toLocaleString(),
      phoneNumber: maskPhone(normalizedPhone.canonical),
    }).catch(() => {});
    checkAndUnlockAchievements(userId).catch(() => {});
    qualifyReferralOnFirstRedemption(userId, redemption.id).catch((err) =>
      log.warn('Referral qualification skipped', { userId, error: err.message }),
    );

    return res.json({
      success: true,
      transactionRef: paymentResult.reference,
      message: `${cashValue.toLocaleString()} UGX has been sent to your ${provider} number!`,
      pointsDeducted: pointsRequired,
      cashValue,
      provider,
      status: 'SUCCESSFUL',
    });
  }

  if (isProviderPending) {
    return res.status(202).json({
      success: true,
      transactionRef: paymentResult.reference || redemption.transactionRef,
      message: `${cashValue.toLocaleString()} UGX payment is being processed. You'll be notified when complete.`,
      pointsDeducted: pointsRequired,
      cashValue,
      provider,
      status: 'PENDING',
    });
  }

  return res.status(502).json({
    success: false,
    error: 'PAYMENT_FAILED',
    message: 'Payment processing failed. Your points have been refunded.',
  });
};

export async function qualifyReferralOnFirstRedemption(inviteeId, redemptionId) {
  const referral = await prisma.referral.findUnique({
    where: { inviteeId },
    select: { id: true, inviterId: true, inviteeId: true, status: true, rewardPoints: true },
  });
  if (!referral || referral.status !== 'PENDING') return;

  const successfulCount = await prisma.rewardRedemption.count({
    where: { userId: inviteeId, status: 'SUCCESSFUL' },
  });
  if (successfulCount !== 1) return;

  const [inviter, invitee] = await Promise.all([
    prisma.appUser.findUnique({ where: { id: referral.inviterId }, select: { email: true, deletedAt: true } }),
    prisma.appUser.findUnique({ where: { id: referral.inviteeId }, select: { email: true, deletedAt: true } }),
  ]);
  if (!inviter || inviter.deletedAt || !invitee || invitee.deletedAt) return;

  const bonus = referral.rewardPoints || 500;
  try {
    const qualified = await prisma.$transaction(async (tx) => {
      const updated = await tx.referral.updateMany({
        where: { id: referral.id, status: 'PENDING' },
        data: { status: 'QUALIFIED', qualifiedAt: new Date(), paidAt: new Date() },
      });
      if (updated.count !== 1) return false;
      const inviterCredit = await recordPointsCredit(tx, {
        userId: referral.inviterId,
        points: bonus,
        entryType: 'CREDIT_REFERRAL',
        referenceType: 'Referral',
        referenceId: referral.id,
        idempotencyKey: `referral:qualified:inviter:${referral.id}`,
        description: 'Referral qualified bonus (inviter)',
      });
      const inviteeCredit = await recordPointsCredit(tx, {
        userId: referral.inviteeId,
        points: bonus,
        entryType: 'CREDIT_REFERRAL',
        referenceType: 'Referral',
        referenceId: referral.id,
        idempotencyKey: `referral:qualified:invitee:${referral.id}`,
        description: 'Referral qualified bonus (invitee)',
      });
      if (!inviterCredit.replayed) {
        await tx.appUser.update({ where: { id: referral.inviterId }, data: { points: { increment: bonus } } });
      }
      if (!inviteeCredit.replayed) {
        await tx.appUser.update({ where: { id: referral.inviteeId }, data: { points: { increment: bonus } } });
      }
      const rewardRows = [
        ...(!inviterCredit.replayed ? [{ userEmail: inviter.email, points: bonus, description: 'referral_qualified' }] : []),
        ...(!inviteeCredit.replayed ? [{ userEmail: invitee.email, points: bonus, description: 'referral_qualified' }] : []),
      ];
      if (rewardRows.length > 0) {
        await tx.reward.createMany({ data: rewardRows });
      }
      return true;
    });
    if (qualified) {
      createNotificationFromTemplateHelper(referral.inviterId, 'REFERRAL_BONUS', { bonus }).catch(() => {});
      createNotificationFromTemplateHelper(referral.inviteeId, 'REFERRAL_BONUS', { bonus }).catch(() => {});
    }
  } catch (err) {
    log.warn('Referral qualify transaction failed', { redemptionId, inviteeId, error: err.message });
  }
}

export const sendPhoneVerificationCode = async (req, res) => {
  const userId = req.user?.id;
  if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

  const normalized = normalizeUgandaPhone(req.body?.phoneNumber);
  if (!normalized) {
    return res.status(400).json({ success: false, message: 'Invalid Uganda mobile money phone number' });
  }

  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: { email: true, firstName: true, twoFactorLockedUntil: true, deletedAt: true },
  });
  if (!user || user.deletedAt) return res.status(404).json({ success: false, message: 'Account not found' });
  if (user.twoFactorLockedUntil && new Date() < user.twoFactorLockedUntil) {
    const waitSeconds = Math.ceil((user.twoFactorLockedUntil.getTime() - Date.now()) / 1000);
    return res.status(429).json({ success: false, message: `Too many attempts. Try again in ${waitSeconds} seconds.` });
  }

  const code = crypto.randomInt(100000, 1_000_000).toString();
  const codeHash = hashCodeForStorage(`momo:${normalized.canonical}:${code}`);
  await prisma.appUser.update({
    where: { id: userId },
    data: {
      twoFactorCode: codeHash,
      twoFactorCodeExpiry: new Date(Date.now() + 3 * 60 * 1000),
    },
  });

  if (user.email) {
    send2FACode(user.email, code, user.firstName || '', 3).catch(() => {});
  }

  return res.json({ success: true, message: 'Verification code sent', expiresIn: 180 });
};

export const verifyPhone = async (req, res) => {
  const userId = req.user?.id;
  if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

  const normalized = normalizeUgandaPhone(req.body?.phoneNumber);
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  if (!normalized || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ success: false, message: 'Valid phone number and 6-digit code required' });
  }

  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: {
      twoFactorCode: true,
      twoFactorCodeExpiry: true,
      twoFactorAttempts: true,
      twoFactorLockedUntil: true,
      verifiedMomoNumbers: true,
      deletedAt: true,
    },
  });
  if (!user || user.deletedAt) return res.status(404).json({ success: false, message: 'Account not found' });

  if (user.twoFactorLockedUntil && new Date() < user.twoFactorLockedUntil) {
    const waitSeconds = Math.ceil((user.twoFactorLockedUntil.getTime() - Date.now()) / 1000);
    return res.status(429).json({ success: false, message: `Too many attempts. Try again in ${waitSeconds} seconds.` });
  }
  if (!user.twoFactorCode || !user.twoFactorCodeExpiry || user.twoFactorCodeExpiry < new Date()) {
    return res.status(400).json({ success: false, message: 'Code expired — request a new one.' });
  }

  const expected = hashCodeForStorage(`momo:${normalized.canonical}:${code}`);
  const expectedBuf = Buffer.from(expected, 'hex');
  const storedBuf = Buffer.from(user.twoFactorCode, 'hex');
  if (expectedBuf.length !== storedBuf.length || !crypto.timingSafeEqual(expectedBuf, storedBuf)) {
    const updated = await prisma.appUser.update({
      where: { id: userId },
      data: { twoFactorAttempts: { increment: 1 } },
      select: { twoFactorAttempts: true },
    });
    if (updated.twoFactorAttempts >= MAX_OTP_ATTEMPTS) {
      await prisma.appUser.update({
        where: { id: userId },
        data: {
          twoFactorLockedUntil: new Date(Date.now() + LOCKOUT_DURATION_MS),
          twoFactorCode: null,
          twoFactorCodeExpiry: null,
        },
      });
    }
    return res.status(401).json({ success: false, message: 'Invalid code' });
  }

  const existing = Array.isArray(user.verifiedMomoNumbers) ? [...user.verifiedMomoNumbers] : [];
  if (!existing.includes(normalized.canonical)) existing.push(normalized.canonical);

  const consumed = await prisma.appUser.updateMany({
    where: {
      id: userId,
      twoFactorCode: user.twoFactorCode,
      twoFactorCodeExpiry: { gt: new Date() },
    },
    data: {
      verifiedMomoNumbers: existing,
      twoFactorCode: null,
      twoFactorCodeExpiry: null,
      twoFactorAttempts: 0,
      twoFactorLockedUntil: null,
    },
  });
  if (consumed.count !== 1) {
    return res.status(400).json({ success: false, message: 'Code already used or expired.' });
  }

  return res.json({
    success: true,
    message: 'Phone verified',
    verifiedNumber: maskPhone(normalized.canonical),
  });
};
