import crypto from 'node:crypto';
import prisma from '../lib/prisma.mjs';
import {
  processMtnCollection,
  processAirtelCollection,
  checkMtnCollectionStatus,
  checkAirtelCollectionStatus,
} from './paymentController.mjs';
import { createNotificationFromTemplateHelper } from './notificationController.mjs';
import { createPaymentLogger, maskPhone } from '../lib/paymentLogger.mjs';
import { publishEvent } from '../lib/eventBus.mjs';
import { getSubscriptionConfig } from '../lib/subscriptionConfig.mjs';
import { isValidUuid } from '../lib/validation.ts';
import { isStoreProvider } from '../lib/billingCatalog.mjs';

const log = createPaymentLogger('survey-payment');

const SURVEY_SUBSCRIPTION_PLANS = [
  { id: 'plan_once', type: 'ONCE', name: 'Single Access', description: 'One-time access to a single survey', price: 500, currency: 'UGX', durationDays: 1, features: ['Access to 1 survey', 'Basic analytics'], isActive: true },
  { id: 'plan_daily', type: 'DAILY', name: 'Daily', description: '24 hours of unlimited survey access', price: 500, currency: 'UGX', durationDays: 1, features: ['Unlimited surveys for 24 hours', 'Basic analytics'], isActive: true },
  { id: 'plan_weekly', type: 'WEEKLY', name: 'Weekly', description: '7 days of unlimited survey access', price: 1500, currency: 'UGX', durationDays: 7, features: ['Unlimited surveys', 'Basic analytics', 'Email support'], isActive: true },
  { id: 'plan_monthly', type: 'MONTHLY', name: 'Monthly', description: '30 days of unlimited survey access', price: 5000, currency: 'UGX', durationDays: 30, features: ['Unlimited surveys', 'Advanced analytics', 'Priority support', 'Export data'], isPopular: true, isActive: true },
  { id: 'plan_quarterly', type: 'QUARTERLY', name: 'Quarterly', description: '90 days of unlimited survey access', price: 12000, currency: 'UGX', durationDays: 90, features: ['Unlimited surveys', 'Advanced analytics', 'Priority support', 'Export data', 'API access'], savings: 'Save 20%', isActive: true },
  { id: 'plan_half_yearly', type: 'HALF_YEARLY', name: 'Half Yearly', description: '180 days of unlimited survey access', price: 22000, currency: 'UGX', durationDays: 180, features: ['Unlimited surveys', 'Advanced analytics', 'Priority support', 'Export data', 'API access', 'Custom branding'], savings: 'Save 27%', isActive: true },
  { id: 'plan_yearly', type: 'YEARLY', name: 'Yearly', description: '365 days of unlimited survey access', price: 40000, currency: 'UGX', durationDays: 365, features: ['Unlimited surveys', 'Advanced analytics', 'Priority support', 'Export data', 'API access', 'Custom branding', 'Dedicated support'], savings: 'Save 33%', isBestValue: true, isActive: true },
  { id: 'plan_lifetime', type: 'LIFETIME', name: 'Lifetime', description: 'Unlimited lifetime access', price: 100000, currency: 'UGX', durationDays: 36500, features: ['Lifetime access', 'All premium features', 'VIP support', 'Early access to new features'], isBestValue: true, isActive: true },
];

const VIDEO_SUBSCRIPTION_PLANS = [
  { id: 'vplan_daily', type: 'DAILY', name: 'Daily', description: '24 hours of video premium access', price: 500, currency: 'UGX', durationDays: 1, features: ['Upload up to 500 MB', 'Record up to 30 minutes'], isActive: true },
  { id: 'vplan_weekly', type: 'WEEKLY', name: 'Weekly', description: '7 days of video premium access', price: 1000, currency: 'UGX', durationDays: 7, features: ['Upload up to 500 MB', 'Record up to 30 minutes', 'Livestream up to 2 hours'], isActive: true },
  { id: 'vplan_monthly', type: 'MONTHLY', name: 'Monthly', description: '30 days of video premium access', price: 3500, currency: 'UGX', durationDays: 30, features: ['Upload up to 500 MB', 'Record up to 30 minutes', 'Livestream up to 2 hours', 'Ad-free video experience'], isPopular: true, isActive: true },
  { id: 'vplan_quarterly', type: 'QUARTERLY', name: 'Quarterly', description: '90 days of video premium access', price: 9000, currency: 'UGX', durationDays: 90, features: ['Upload up to 500 MB', 'Record up to 30 minutes', 'Livestream up to 2 hours', 'Ad-free video experience'], savings: 'Save 14%', isActive: true },
  { id: 'vplan_half_yearly', type: 'HALF_YEARLY', name: 'Half Yearly', description: '180 days of video premium access', price: 16000, currency: 'UGX', durationDays: 180, features: ['Upload up to 500 MB', 'Record up to 30 minutes', 'Livestream up to 2 hours', 'Ad-free video experience', 'Priority video processing'], savings: 'Save 24%', isActive: true },
  { id: 'vplan_yearly', type: 'YEARLY', name: 'Yearly', description: '365 days of video premium access', price: 28000, currency: 'UGX', durationDays: 365, features: ['Upload up to 500 MB', 'Record up to 30 minutes', 'Livestream up to 2 hours', 'Ad-free video experience', 'Priority video processing'], savings: 'Save 33%', isBestValue: true, isActive: true },
  { id: 'vplan_lifetime', type: 'LIFETIME', name: 'Lifetime', description: 'Unlimited lifetime video premium access', price: 70000, currency: 'UGX', durationDays: 36500, features: ['Lifetime video premium', 'All video features', 'Priority processing', 'Early access to new features'], isBestValue: true, isActive: true },
];

const SURVEY_PRICE_FIELDS = {
  ONCE: 'subSurveyOncePrice',
  DAILY: 'subSurveyDailyPrice',
  WEEKLY: 'subSurveyWeeklyPrice',
  MONTHLY: 'subSurveyMonthlyPrice',
  QUARTERLY: 'subSurveyQuarterlyPrice',
  HALF_YEARLY: 'subSurveyHalfYearlyPrice',
  YEARLY: 'subSurveyYearlyPrice',
  LIFETIME: 'subSurveyLifetimePrice',
};

const VIDEO_PRICE_FIELDS = {
  DAILY: 'subVideoDailyPrice',
  WEEKLY: 'subVideoWeeklyPrice',
  MONTHLY: 'subVideoMonthlyPrice',
  QUARTERLY: 'subVideoQuarterlyPrice',
  HALF_YEARLY: 'subVideoHalfYearlyPrice',
  YEARLY: 'subVideoYearlyPrice',
  LIFETIME: 'subVideoLifetimePrice',
};

const VALID_FEATURE_TYPES = ['SURVEY', 'VIDEO'];
const VALID_PROVIDERS = ['MTN', 'AIRTEL'];
const PROVIDER_RECHECK_INTERVAL_MS = 30_000;
const MAX_CHECK_CACHE_SIZE = 5_000;
const STALE_PENDING_MS = 15 * 60 * 1000;
const lastProviderCheck = new Map();

function pruneCheckCache(now) {
  if (lastProviderCheck.size < MAX_CHECK_CACHE_SIZE) return;
  for (const [k, ts] of lastProviderCheck.entries()) {
    if (now - ts > PROVIDER_RECHECK_INTERVAL_MS * 2) lastProviderCheck.delete(k);
  }
  while (lastProviderCheck.size >= MAX_CHECK_CACHE_SIZE) {
    const oldest = lastProviderCheck.keys().next().value;
    if (oldest === undefined) break;
    lastProviderCheck.delete(oldest);
  }
}

const calculateEndDate = (startDate, durationDays) => {
  const endDate = new Date(startDate);
  endDate.setDate(endDate.getDate() + durationDays);
  return endDate;
};

function applyPriceOverrides(plans, priceFields, dbConfig) {
  return plans.map((plan) => {
    const field = priceFields[plan.type];
    if (field && dbConfig[field] != null) {
      return { ...plan, price: dbConfig[field] };
    }
    return plan;
  });
}

const getPlanByType = async (type, featureType = 'SURVEY') => {
  const plans = featureType === 'VIDEO' ? VIDEO_SUBSCRIPTION_PLANS : SURVEY_SUBSCRIPTION_PLANS;
  const plan = plans.find((p) => p.type === type);
  if (!plan) return undefined;
  const dbConfig = await getSubscriptionConfig();
  const priceFields = featureType === 'VIDEO' ? VIDEO_PRICE_FIELDS : SURVEY_PRICE_FIELDS;
  const field = priceFields[type];
  if (field && dbConfig[field] != null) {
    return { ...plan, price: dbConfig[field] };
  }
  return plan;
};

const getStatusMessage = (status) => {
  if (status === 'SUCCESSFUL') return 'Payment completed successfully';
  if (status === 'FAILED') return 'Payment failed. Please try again.';
  if (status === 'PENDING') return 'Waiting for payment confirmation...';
  return 'Unknown status';
};

function formatPaymentResponse(payment, currency = 'UGX') {
  return {
    id: payment.id,
    userId: payment.userId,
    amount: payment.amount,
    currency,
    phoneNumber: isStoreProvider(payment.provider) ? null : maskPhone(payment.phoneNumber),
    provider: payment.provider,
    planType: payment.subscriptionType,
    featureType: payment.featureType,
    transactionId: payment.TransactionId,
    externalReference: null,
    status: payment.status,
    statusMessage: getStatusMessage(payment.status),
    subscriptionId: payment.status === 'SUCCESSFUL' ? payment.id : null,
    initiatedAt: payment.createdAt.toISOString(),
    completedAt: payment.status === 'SUCCESSFUL' ? payment.updatedAt.toISOString() : null,
    failedAt: payment.status === 'FAILED' ? payment.updatedAt.toISOString() : null,
    createdAt: payment.createdAt.toISOString(),
    updatedAt: payment.updatedAt.toISOString(),
  };
}

async function resolveExpiredMomoFlag(
  userId,
  featureType,
  userStatusValue,
  activePayment,
  now,
  currentSubscriptionId = null,
  userUpdatedAt = null,
) {
  if (activePayment) {
    return {
      isActive: true,
      source: isStoreProvider(activePayment.provider) ? 'GOOGLE_PLAY' : 'MOBILE_MONEY',
    };
  }
  if (userStatusValue !== 'ACTIVE') return { isActive: false, source: 'NONE' };

  const latestExpired = await prisma.payment.findFirst({
    where: { userId, status: 'SUCCESSFUL', featureType, endDate: { lt: now } },
    orderBy: { endDate: 'desc' },
    select: { id: true, endDate: true },
  });
  const belongsToExpiredMomo =
    latestExpired &&
    (currentSubscriptionId === latestExpired.id ||
      (userUpdatedAt && new Date(userUpdatedAt) <= new Date(latestExpired.endDate)));

  if (!belongsToExpiredMomo) {
    return { isActive: true, source: 'GOOGLE_PLAY' };
  }

  const statusField = featureType === 'VIDEO' ? 'videoSubscriptionStatus' : 'surveysubscriptionStatus';
  await prisma.appUser.update({
    where: { id: userId },
    data: { [statusField]: 'INACTIVE' },
  }).catch(() => {});
  return { isActive: false, source: 'NONE' };
}

export const getPlans = async (req, res) => {
  const featureType = req.query.featureType === 'VIDEO' ? 'VIDEO' : 'SURVEY';
  const basePlans = featureType === 'VIDEO' ? VIDEO_SUBSCRIPTION_PLANS : SURVEY_SUBSCRIPTION_PLANS;
  const priceFields = featureType === 'VIDEO' ? VIDEO_PRICE_FIELDS : SURVEY_PRICE_FIELDS;
  const dbConfig = await getSubscriptionConfig();
  const plans = applyPriceOverrides(basePlans, priceFields, dbConfig);
  return res.json(plans.filter((p) => p.isActive));
};

export const getSubscriptionStatus = async (req, res) => {
  const userId = req.user?.id;
  const featureType = req.query.featureType === 'VIDEO' ? 'VIDEO' : 'SURVEY';
  if (!userId) return res.status(401).json({ error: 'Authentication required', code: 'AUTH_REQUIRED' });

  const statusField = featureType === 'VIDEO' ? 'videoSubscriptionStatus' : 'surveysubscriptionStatus';
  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: { [statusField]: true, currentSubscriptionId: true, updatedAt: true },
  });
  if (!user) return res.status(404).json({ error: 'User not found', code: 'USER_NOT_FOUND' });

  const now = new Date();
  const latestPayment = await prisma.payment.findFirst({
    where: { userId, status: 'SUCCESSFUL', featureType, endDate: { gt: now } },
    orderBy: { endDate: 'desc' },
  });

  const resolved = await resolveExpiredMomoFlag(
    userId,
    featureType,
    user[statusField],
    latestPayment,
    now,
    user.currentSubscriptionId,
    user.updatedAt,
  );
  let remainingDays = 0;
  let subscription = null;

  if (latestPayment) {
    remainingDays = Math.ceil((latestPayment.endDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
    subscription = {
      id: latestPayment.id,
      userId: latestPayment.userId,
      planType: latestPayment.subscriptionType,
      status: 'ACTIVE',
      startDate: latestPayment.startDate.toISOString(),
      endDate: latestPayment.endDate.toISOString(),
      autoRenew: isStoreProvider(latestPayment.provider),
      paymentId: latestPayment.id,
      createdAt: latestPayment.createdAt.toISOString(),
      updatedAt: latestPayment.updatedAt.toISOString(),
    };
  }

  const basePlans = featureType === 'VIDEO' ? VIDEO_SUBSCRIPTION_PLANS : SURVEY_SUBSCRIPTION_PLANS;
  const priceFields = featureType === 'VIDEO' ? VIDEO_PRICE_FIELDS : SURVEY_PRICE_FIELDS;
  const dbConfig = await getSubscriptionConfig();
  const plans = applyPriceOverrides(basePlans, priceFields, dbConfig);

  return res.json({
    hasActiveSubscription: resolved.isActive,
    subscription,
    remainingDays,
    canRenew: remainingDays <= 7,
    availablePlans: plans.filter((p) => p.isActive),
  });
};

export const initiatePayment = async (req, res) => {
  const { phoneNumber, provider, planType, featureType: rawFeatureType } = req.body || {};
  const featureType = VALID_FEATURE_TYPES.includes(rawFeatureType) ? rawFeatureType : 'SURVEY';
  if (rawFeatureType && !VALID_FEATURE_TYPES.includes(rawFeatureType)) {
    return res.status(400).json({
      error: `Invalid featureType. Allowed: ${VALID_FEATURE_TYPES.join(', ')}`,
      code: 'INVALID_FEATURE_TYPE',
    });
  }

  const actualUserId = req.user?.id;
  if (!actualUserId) return res.status(401).json({ error: 'Authentication required', code: 'AUTH_REQUIRED' });
  if (!phoneNumber || !provider || !planType) {
    return res.status(400).json({ error: 'Missing required fields: phoneNumber, provider, planType', code: 'MISSING_FIELDS' });
  }
  if (!VALID_PROVIDERS.includes(provider)) {
    return res.status(400).json({ error: `Invalid payment provider. Allowed: ${VALID_PROVIDERS.join(', ')}`, code: 'INVALID_PROVIDER' });
  }

  const rawKey = req.headers['x-idempotency-key'] || req.body?.idempotencyKey;
  const idempotencyKey = typeof rawKey === 'string' && rawKey.trim() ? rawKey.trim().slice(0, 128) : null;

  const plan = await getPlanByType(planType, featureType);
  if (!plan) return res.status(400).json({ error: 'Invalid subscription plan type', code: 'INVALID_PLAN' });

  const cleanPhone = String(phoneNumber).replace(/\D/g, '');
  if (cleanPhone.length < 9 || cleanPhone.length > 13) {
    return res.status(400).json({ error: 'Invalid phone number format', code: 'INVALID_PHONE' });
  }

  const user = await prisma.appUser.findUnique({ where: { id: actualUserId }, select: { id: true, deletedAt: true } });
  if (!user || user.deletedAt) return res.status(404).json({ error: 'User not found', code: 'USER_NOT_FOUND' });

  if (idempotencyKey) {
    const existingByKey = await prisma.payment.findUnique({
      where: { userId_idempotencyKey: { userId: actualUserId, idempotencyKey } },
    });

    if (existingByKey) {
      if (
        existingByKey.subscriptionType !== planType ||
        existingByKey.featureType !== featureType ||
        existingByKey.provider !== provider
      ) {
        return res.status(409).json({
          error: 'Idempotency key already used with different payment parameters.',
          code: 'IDEMPOTENCY_MISMATCH',
        });
      }
      const existingPlan = await getPlanByType(existingByKey.subscriptionType, existingByKey.featureType);
      return res.status(200).json({
        payment: formatPaymentResponse(existingByKey, existingPlan?.currency || 'UGX'),
        message: 'Payment already initiated.',
        requiresConfirmation: existingByKey.status === 'PENDING',
        expiresAt: new Date(existingByKey.createdAt.getTime() + 5 * 60 * 1000).toISOString(),
        idempotent: true,
      });
    }
  }

  const now = new Date();
  const transactionId = crypto.randomUUID();
  const endDate = calculateEndDate(now, plan.durationDays);

  let payment;
  try {
    payment = await prisma.$transaction(async (tx) => {
      const staleCutoff = new Date(Date.now() - STALE_PENDING_MS);
      await tx.payment.updateMany({
        where: {
          userId: actualUserId,
          featureType,
          provider: { in: VALID_PROVIDERS },
          status: 'PENDING',
          createdAt: { lt: staleCutoff },
        },
        data: { status: 'FAILED' },
      });

      const existingPending = await tx.payment.findFirst({
        where: { userId: actualUserId, featureType, provider: { in: VALID_PROVIDERS }, status: 'PENDING' },
        select: { id: true },
      });
      if (existingPending) {
        const err = new Error('A payment is already in progress. Please wait for it to complete.');
        err.statusCode = 409;
        err.code = 'CONCURRENT_PAYMENT';
        err.existingPaymentId = existingPending.id;
        throw err;
      }

      return tx.payment.create({
        data: {
          amount: plan.price,
          phoneNumber: cleanPhone,
          provider,
          TransactionId: transactionId,
          idempotencyKey,
          status: 'PENDING',
          subscriptionType: planType,
          featureType,
          startDate: now,
          endDate,
          userId: actualUserId,
        },
      });
    });
  } catch (err) {
    if (err.statusCode === 409 || err.code === 'P2002') {
      return res.status(409).json({
        error: 'A payment is already in progress. Please wait for it to complete.',
        code: 'CONCURRENT_PAYMENT',
        ...(err.existingPaymentId ? { existingPaymentId: err.existingPaymentId } : {}),
      });
    }
    throw err;
  }

  const outcome = await triggerMobileMoneyRequest(
    payment.id,
    provider,
    plan.price,
    cleanPhone,
    transactionId,
    featureType,
  );

  const refreshed = await prisma.payment.findUnique({ where: { id: payment.id } }) || payment;
  const maskedPhone = maskPhone(cleanPhone);
  const expiresAt = new Date(now.getTime() + 5 * 60 * 1000);
  const statusCode = outcome.status === 'SUCCESSFUL' ? 200 : outcome.status === 'PENDING' ? 201 : 502;

  return res.status(statusCode).json({
    payment: formatPaymentResponse(refreshed, plan.currency),
    message:
      outcome.status === 'SUCCESSFUL'
        ? `Payment of ${plan.price.toLocaleString()} ${plan.currency} completed successfully.`
        : outcome.status === 'PENDING'
          ? `A payment request of ${plan.price.toLocaleString()} ${plan.currency} has been sent to your ${provider} number (${maskedPhone}). Please check your phone to complete the payment.`
          : 'Payment initiation failed. Please try again.',
    requiresConfirmation: outcome.status === 'PENDING',
    expiresAt: expiresAt.toISOString(),
  });
};

const triggerMobileMoneyRequest = async (paymentId, provider, amount, phoneNumber, transactionId, featureType = 'SURVEY') => {
  const statusField = featureType === 'VIDEO' ? 'videoSubscriptionStatus' : 'surveysubscriptionStatus';

  try {
    const result = await Promise.race([
      provider === 'MTN'
        ? processMtnCollection({ amount, phoneNumber, referenceId: transactionId })
        : processAirtelCollection({ amount, phoneNumber, referenceId: transactionId }),
      new Promise((resolve) =>
        setTimeout(() => resolve({ success: false, pending: true, referenceId: transactionId }), 25_000),
      ),
    ]);

    if (result?.success) {
      const updated = await prisma.$transaction(async (tx) => {
        const guarded = await tx.payment.updateMany({
          where: { id: paymentId, status: 'PENDING' },
          data: { status: 'SUCCESSFUL' },
        });
        if (guarded.count !== 1) return null;
        const p = await tx.payment.findUnique({ where: { id: paymentId } });
        if (p) {
          await tx.appUser.update({
            where: { id: p.userId },
            data: { [statusField]: 'ACTIVE', currentSubscriptionId: p.id },
          });
        }
        return p;
      });
      if (updated) {
        publishEvent(updated.userId, 'payment.status', {
          paymentId: updated.id, status: 'SUCCESSFUL', amount: updated.amount, provider,
        }).catch(() => {});
        const subscriptionType = featureType === 'VIDEO' ? 'Video Premium' : 'Survey Premium';
        createNotificationFromTemplateHelper(updated.userId, 'SUBSCRIPTION_ACTIVE', { subscriptionType }).catch(() => {});
      }
      return { status: 'SUCCESSFUL' };
    }

    if (result?.pending) {
      return { status: 'PENDING' };
    }

    const failed = await prisma.$transaction(async (tx) => {
      const guarded = await tx.payment.updateMany({
        where: { id: paymentId, status: 'PENDING' },
        data: { status: 'FAILED' },
      });
      return guarded.count === 1 ? tx.payment.findUnique({ where: { id: paymentId } }) : null;
    });
    if (failed) {
      publishEvent(failed.userId, 'payment.status', {
        paymentId: failed.id, status: 'FAILED', amount: failed.amount, provider,
      }).catch(() => {});
      createNotificationFromTemplateHelper(failed.userId, 'PAYMENT_FAILED', { amount: failed.amount }).catch(() => {});
    }
    return { status: 'FAILED' };
  } catch (error) {
    log.error(`Error processing ${provider} collection`, { paymentId, message: error.message });
    return { status: 'PENDING' };
  }
};

export const checkPaymentStatus = async (req, res) => {
  const { paymentId } = req.params;
  if (!isValidUuid(paymentId)) {
    return res.status(400).json({ error: 'Invalid payment ID', code: 'INVALID_ID' });
  }

  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          surveysubscriptionStatus: true,
          videoSubscriptionStatus: true,
        },
      },
    },
  });

  if (!payment) return res.status(404).json({ error: 'Payment not found', code: 'PAYMENT_NOT_FOUND' });

  const isPrivileged = ['ADMIN', 'MODERATOR'].includes(req.user?.role);
  if (payment.userId !== req.user?.id && !isPrivileged) {
    return res.status(403).json({ error: 'Access denied', code: 'ACCESS_DENIED' });
  }

  if (payment.status === 'PENDING' && payment.TransactionId && VALID_PROVIDERS.includes(payment.provider)) {
    const nowMs = Date.now();
    const ageMs = nowMs - new Date(payment.createdAt).getTime();
    const lastCheck = lastProviderCheck.get(paymentId) || 0;
    if (ageMs > 30_000 && nowMs - lastCheck > PROVIDER_RECHECK_INTERVAL_MS) {
      pruneCheckCache(nowMs);
      lastProviderCheck.set(paymentId, nowMs);
      try {
        const liveStatus = payment.provider === 'MTN'
          ? await checkMtnCollectionStatus(payment.TransactionId)
          : await checkAirtelCollectionStatus(payment.TransactionId);

        if (liveStatus !== 'PENDING') {
          const statusField = payment.featureType === 'VIDEO' ? 'videoSubscriptionStatus' : 'surveysubscriptionStatus';
          const changed = await prisma.$transaction(async (tx) => {
            const guarded = await tx.payment.updateMany({
              where: { id: paymentId, status: 'PENDING' },
              data: { status: liveStatus },
            });
            if (guarded.count !== 1) return false;
            if (liveStatus === 'SUCCESSFUL') {
              await tx.appUser.update({
                where: { id: payment.userId },
                data: { [statusField]: 'ACTIVE', currentSubscriptionId: payment.id },
              });
            }
            return true;
          });
          if (changed) {
            payment.status = liveStatus;
            publishEvent(payment.userId, 'payment.status', {
              paymentId: payment.id, status: liveStatus, amount: payment.amount, provider: payment.provider,
            }).catch(() => {});
          }
          lastProviderCheck.delete(paymentId);
        }
      } catch (err) {
        log.warn('Live status re-check failed', { paymentId, message: err.message });
      }
    }
  } else {
    lastProviderCheck.delete(paymentId);
  }

  const plan = await getPlanByType(payment.subscriptionType, payment.featureType);
  const subscription = payment.status === 'SUCCESSFUL'
    ? {
        id: payment.id,
        userId: payment.userId,
        planId: plan?.id || 'unknown',
        planType: payment.subscriptionType,
        status: 'ACTIVE',
        startDate: payment.startDate.toISOString(),
        endDate: payment.endDate.toISOString(),
        autoRenew: isStoreProvider(payment.provider),
        paymentId: payment.id,
        createdAt: payment.createdAt.toISOString(),
        updatedAt: payment.updatedAt.toISOString(),
      }
    : null;

  return res.json({
    payment: formatPaymentResponse(payment, plan?.currency || 'UGX'),
    subscription,
    user: payment.user,
  });
};

export const getPaymentHistory = async (req, res) => {
  const userId = req.user?.id;
  if (!userId) return res.status(401).json({ error: 'Authentication required', code: 'AUTH_REQUIRED' });

  const rawPage = Number(req.query.page ?? 1);
  const rawLimit = Number(req.query.limit ?? 20);
  const page = Number.isFinite(rawPage) ? Math.min(Math.max(1, Math.trunc(rawPage)), 100) : 1;
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(1, Math.trunc(rawLimit)), 100) : 20;

  const where = { userId };
  if (req.query.featureType && VALID_FEATURE_TYPES.includes(req.query.featureType)) {
    where.featureType = req.query.featureType;
  }

  const payments = await prisma.payment.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    skip: (page - 1) * limit,
    take: limit,
  });

  const formattedPayments = await Promise.all(
    payments.map(async (payment) => {
      const plan = await getPlanByType(payment.subscriptionType, payment.featureType);
      return formatPaymentResponse(payment, plan?.currency || 'UGX');
    }),
  );

  return res.json(formattedPayments);
};

export const cancelSubscription = async (_req, res) => {
  return res.status(501).json({
    error: 'Auto-renewal cancellation is not yet supported for MoMo subscriptions',
    code: 'NOT_IMPLEMENTED',
  });
};

async function checkSubscriptionExpiryNotifications(userId, now) {
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  for (const featureType of VALID_FEATURE_TYPES) {
    const expiredPayment = await prisma.payment.findFirst({
      where: { userId, status: 'SUCCESSFUL', featureType, endDate: { lt: now } },
      orderBy: { endDate: 'desc' },
      select: { id: true },
    });
    if (!expiredPayment) continue;

    const activePayment = await prisma.payment.findFirst({
      where: { userId, status: 'SUCCESSFUL', featureType, endDate: { gt: now } },
      select: { id: true },
    });
    if (activePayment) continue;

    const recentNotif = await prisma.notification.findFirst({
      where: {
        userId,
        type: 'SUBSCRIPTION_EXPIRED',
        createdAt: { gte: sevenDaysAgo },
        metadata: { path: ['featureType'], equals: featureType },
      },
      select: { id: true },
    });
    if (recentNotif) continue;

    const featureLabel = featureType === 'VIDEO' ? 'Video Premium' : 'Survey Premium';
    await createNotificationFromTemplateHelper(userId, 'SUBSCRIPTION_EXPIRED', {
      subscriptionType: featureLabel,
      featureType,
    }).catch(() => {});
  }
}

export const getUnifiedSubscriptionStatus = async (req, res) => {
  const userId = req.user?.id;
  if (!userId) return res.status(401).json({ error: 'Authentication required', code: 'AUTH_REQUIRED' });

  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: {
      surveysubscriptionStatus: true,
      videoSubscriptionStatus: true,
      subscriptionStatus: true,
      currentSubscriptionId: true,
      updatedAt: true,
    },
  });
  if (!user) return res.status(404).json({ error: 'User not found', code: 'USER_NOT_FOUND' });

  const now = new Date();
  const [surveyPayment, videoPayment] = await Promise.all([
    prisma.payment.findFirst({
      where: { userId, status: 'SUCCESSFUL', featureType: 'SURVEY', endDate: { gt: now } },
      orderBy: { endDate: 'desc' },
    }),
    prisma.payment.findFirst({
      where: { userId, status: 'SUCCESSFUL', featureType: 'VIDEO', endDate: { gt: now } },
      orderBy: { endDate: 'desc' },
    }),
  ]);

  const [surveyResolved, videoResolved] = await Promise.all([
    resolveExpiredMomoFlag(
      userId,
      'SURVEY',
      user.surveysubscriptionStatus,
      surveyPayment,
      now,
      user.currentSubscriptionId,
      user.updatedAt,
    ),
    resolveExpiredMomoFlag(
      userId,
      'VIDEO',
      user.videoSubscriptionStatus,
      videoPayment,
      now,
      user.currentSubscriptionId,
      user.updatedAt,
    ),
  ]);

  const buildFeature = (payment, resolved) => ({
    isActive: resolved.isActive,
    source: resolved.source,
    expirationDate: payment ? payment.endDate.toISOString() : null,
    remainingDays: payment ? Math.ceil((payment.endDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)) : 0,
    planType: payment ? payment.subscriptionType : null,
  });

  const survey = buildFeature(surveyPayment, surveyResolved);
  const video = buildFeature(videoPayment, videoResolved);
  const legacyActive = survey.isActive || video.isActive || user.subscriptionStatus === 'ACTIVE';
  const legacySource = survey.source !== 'NONE'
    ? survey.source
    : video.source !== 'NONE'
      ? video.source
      : user.subscriptionStatus === 'ACTIVE'
        ? 'GOOGLE_PLAY'
        : 'NONE';

  res.json({
    survey,
    video,
    isActive: legacyActive,
    source: legacySource,
    expirationDate: survey.expirationDate || video.expirationDate,
    remainingDays: Math.max(survey.remainingDays, video.remainingDays),
    planType: survey.planType || video.planType,
  });

  checkSubscriptionExpiryNotifications(userId, now).catch(() => {});
};

export const cleanupStalePayments = async (_req, res) => {
  const cutoff = new Date(Date.now() - STALE_PENDING_MS);
  const stale = await prisma.payment.findMany({
    where: { status: 'PENDING', provider: { in: VALID_PROVIDERS }, createdAt: { lt: cutoff } },
    orderBy: { createdAt: 'asc' },
    take: 25,
  });

  let confirmed = 0;
  let failed = 0;
  let stillPending = 0;

  for (const payment of stale) {
    let liveStatus = 'FAILED';
    if (payment.TransactionId) {
      try {
        liveStatus = payment.provider === 'MTN'
          ? await checkMtnCollectionStatus(payment.TransactionId)
          : await checkAirtelCollectionStatus(payment.TransactionId);
      } catch {
        stillPending += 1;
        continue;
      }
    }

    if (liveStatus === 'PENDING') {
      stillPending += 1;
      continue;
    }

    const statusField = payment.featureType === 'VIDEO' ? 'videoSubscriptionStatus' : 'surveysubscriptionStatus';
    await prisma.$transaction(async (tx) => {
      const guarded = await tx.payment.updateMany({
        where: { id: payment.id, status: 'PENDING' },
        data: { status: liveStatus },
      });
      if (guarded.count === 1 && liveStatus === 'SUCCESSFUL') {
        await tx.appUser.update({
          where: { id: payment.userId },
          data: { [statusField]: 'ACTIVE', currentSubscriptionId: payment.id },
        });
      }
    });

    if (liveStatus === 'SUCCESSFUL') confirmed += 1;
    else failed += 1;
  }

  return res.json({
    cleaned: failed,
    confirmed,
    stillPending,
    cutoffTime: cutoff.toISOString(),
  });
};

export default {
  getPlans,
  getSubscriptionStatus,
  getUnifiedSubscriptionStatus,
  initiatePayment,
  checkPaymentStatus,
  getPaymentHistory,
  cancelSubscription,
  cleanupStalePayments,
};
