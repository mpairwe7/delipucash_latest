import prisma from '../lib/prisma.mjs';
import { createPaymentLogger, maskPhone } from '../lib/paymentLogger.mjs';
import { publishEvent } from '../lib/eventBus.mjs';
import { redisEnabled, rGet, rSet, rSetNXResult, rDel } from '../lib/redis.mjs';
import { getSubscriptionConfig } from '../lib/subscriptionConfig.mjs';
import { isValidUuid } from '../lib/validation.ts';
import { isProduction } from '../lib/env.ts';
import { createNotificationFromTemplateHelper } from './notificationController.mjs';
import {
  ENTITLEMENT_TO_FEATURES,
  GOOGLE_PLAY_FEE_RATE,
  isStoreProvider,
  mapStoreToProvider,
  normalizeProductId,
  resolveCatalogPriceUGX,
  resolveProductMeta,
} from '../lib/billingCatalog.mjs';
import {
  acknowledgePlayProduct,
  acknowledgePlaySubscription,
  buildBillingError,
  fetchRevenueCatSubscriber,
  getPlayPackageName,
  hashPurchaseToken,
  isGooglePlayConfigured,
  isPermanentBillingError,
  isRevenueCatConfigured,
  matchesExternalAccountId,
  verifyPlayProductPurchase,
  verifyPlaySubscriptionV2,
  verifyPubSubOidcJwt,
  verifyRevenueCatWebhookAuth,
} from '../lib/googlePlayBilling.mjs';

const log = createPaymentLogger('billing');

const EVENT_DEDUP_TTL_SEC = 24 * 60 * 60;
const EVENT_INFLIGHT_TTL_SEC = 60;
const MAX_SEEN_EVENTS = 10_000;
const seenEventsLocal = new Map();

const ACTIVE_PLAY_STATES = new Set([
  'SUBSCRIPTION_STATE_ACTIVE',
  'SUBSCRIPTION_STATE_IN_GRACE_PERIOD',
  'SUBSCRIPTION_STATE_CANCELED',
]);
const INACTIVE_PLAY_STATES = new Set(['SUBSCRIPTION_STATE_EXPIRED', 'SUBSCRIPTION_STATE_ON_HOLD', 'SUBSCRIPTION_STATE_PAUSED']);

const VALID_PERIODS = Object.freeze({
  '7d': 7,
  '30d': 30,
  '90d': 90,
  all: null,
});
const VALID_ADMIN_PROVIDERS = new Set(['GOOGLE_PLAY', 'APP_STORE', 'MTN', 'AIRTEL']);
const VALID_FEATURES = new Set(['SURVEY', 'VIDEO']);
const MAX_PAGE = 50;

export function resetBillingEventCacheForTests() {
  seenEventsLocal.clear();
}

function pruneSeenEvents(nowMs) {
  if (seenEventsLocal.size < MAX_SEEN_EVENTS) return;
  for (const [k, entry] of seenEventsLocal.entries()) {
    if (!entry || entry.expiresAt <= nowMs) seenEventsLocal.delete(k);
  }
  while (seenEventsLocal.size >= MAX_SEEN_EVENTS) {
    const oldest = seenEventsLocal.keys().next().value;
    if (oldest === undefined) break;
    seenEventsLocal.delete(oldest);
  }
}

async function claimWebhookEvent(eventKey) {
  if (!eventKey) return 'claimed';
  const redisKey = `billing:evt:${eventKey}`;
  if (redisEnabled) {
    const res = await rSetNXResult(redisKey, 'inflight', EVENT_INFLIGHT_TTL_SEC, 800);
    if (res.ok) {
      if (res.value === 'OK') return 'claimed';
      const existingState = await rGet(redisKey, 800);
      return existingState === 'done' ? 'duplicate' : 'inflight';
    }
  }
  const nowMs = Date.now();
  const existing = seenEventsLocal.get(eventKey);
  if (existing && existing.expiresAt > nowMs) {
    return existing.state === 'done' ? 'duplicate' : 'inflight';
  }
  pruneSeenEvents(nowMs);
  seenEventsLocal.set(eventKey, { state: 'inflight', expiresAt: nowMs + EVENT_INFLIGHT_TTL_SEC * 1000 });
  return 'claimed';
}

async function completeWebhookEvent(eventKey) {
  if (!eventKey) return;
  const nowMs = Date.now();
  seenEventsLocal.set(eventKey, { state: 'done', expiresAt: nowMs + EVENT_DEDUP_TTL_SEC * 1000 });
  if (redisEnabled) {
    await rSet(`billing:evt:${eventKey}`, 'done', { ex: EVENT_DEDUP_TTL_SEC }, 800);
  }
}

async function releaseWebhookEvent(eventKey) {
  if (!eventKey) return;
  seenEventsLocal.delete(eventKey);
  if (redisEnabled) {
    await rDel(`billing:evt:${eventKey}`, 800);
  }
}

function buildOrderIdempotencyKey(tokenHash, orderId) {
  if (!orderId) return tokenHash;
  return `${tokenHash}:${orderId}`.slice(0, 128);
}

function classifyPlaySubscriptionState(subscriptionState, expiryTime, now) {
  if (subscriptionState === 'SUBSCRIPTION_STATE_PENDING') {
    return { status: 'PENDING', isActiveState: false, clampExpiry: false };
  }
  if (ACTIVE_PLAY_STATES.has(subscriptionState)) {
    const isFuture = !expiryTime || expiryTime.getTime() > now.getTime();
    return { status: 'SUCCESSFUL', isActiveState: isFuture, clampExpiry: false };
  }
  if (INACTIVE_PLAY_STATES.has(subscriptionState)) {
    return { status: 'SUCCESSFUL', isActiveState: false, clampExpiry: true };
  }
  return { status: 'FAILED', isActiveState: false, clampExpiry: true };
}

function getManageUrl(packageName = getPlayPackageName()) {
  return `https://play.google.com/store/account/subscriptions?package=${encodeURIComponent(packageName)}`;
}

function addDays(date, days) {
  const next = new Date(date.getTime());
  next.setDate(next.getDate() + days);
  return next;
}

function featureLabel(featureType) {
  return featureType === 'VIDEO' ? 'Video Premium' : 'Survey Premium';
}

function resolveFeatureFallbackMetas(entitlementIds) {
  if (!Array.isArray(entitlementIds)) return [];
  const seen = new Set();
  const metas = [];
  for (const id of entitlementIds) {
    const features = ENTITLEMENT_TO_FEATURES[id];
    if (!Array.isArray(features)) continue;
    for (const featureType of features) {
      if (seen.has(featureType)) continue;
      seen.add(featureType);
      metas.push({
        featureType,
        subscriptionType: 'MONTHLY',
        durationDays: 30,
        priceField: featureType === 'VIDEO' ? 'subVideoMonthlyPrice' : 'subSurveyMonthlyPrice',
        fallbackPriceUGX: featureType === 'VIDEO' ? 3500 : 5000,
        isOneTime: false,
      });
    }
  }
  return metas;
}

function resolveAmountFromEvent(event, meta, dbConfig) {
  if (
    event?.currency === 'UGX' &&
    typeof event?.price_in_purchased_currency === 'number' &&
    Number.isFinite(event.price_in_purchased_currency) &&
    event.price_in_purchased_currency >= 0
  ) {
    return { amountUGX: Math.round(event.price_in_purchased_currency), authoritative: true };
  }
  return { amountUGX: meta ? resolveCatalogPriceUGX(meta, dbConfig) : 0, authoritative: false };
}

export async function reconcileUserEntitlements(tx, userId, now = new Date()) {
  if (typeof tx.$executeRaw === 'function') {
    await tx.$executeRaw`SELECT id FROM "AppUser" WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
  }

  const activePayments = await tx.payment.findMany({
    where: {
      userId,
      status: 'SUCCESSFUL',
      endDate: { gt: now },
    },
    orderBy: { endDate: 'desc' },
    select: { id: true, featureType: true, provider: true, subscriptionType: true, endDate: true },
  });

  const activeSurvey = activePayments.find((p) => p.featureType === 'SURVEY') || null;
  const activeVideo = activePayments.find((p) => p.featureType === 'VIDEO') || null;
  const latestActive = activePayments[0] || null;

  const updated = await tx.appUser.update({
    where: { id: userId },
    data: {
      surveysubscriptionStatus: activeSurvey ? 'ACTIVE' : 'INACTIVE',
      videoSubscriptionStatus: activeVideo ? 'ACTIVE' : 'INACTIVE',
      currentSubscriptionId: latestActive ? latestActive.id : null,
    },
    select: {
      surveysubscriptionStatus: true,
      videoSubscriptionStatus: true,
      subscriptionStatus: true,
      currentSubscriptionId: true,
    },
  });

  return { updated, activeSurvey, activeVideo };
}

export async function recordBillingPayment(
  tx,
  {
    userId,
    provider,
    transactionId,
    idempotencyKey = null,
    tokenHash = null,
    amountUGX,
    amountAuthoritative = false,
    featureType,
    subscriptionType,
    status,
    startDate,
    endDate,
    allowRevokeOverride = false,
  },
) {
  let existing = await tx.payment.findUnique({ where: { TransactionId: transactionId } });
  const isTokenPlaceholderTx =
    typeof transactionId === 'string' && transactionId.startsWith('gplay_token:');
  let promotedPlaceholder = false;
  if (!existing && tokenHash && !isTokenPlaceholderTx) {
    const placeholder = await tx.payment.findFirst({
      where: { userId, TransactionId: tokenHash },
    });
    if (placeholder) {
      existing = placeholder;
      promotedPlaceholder = true;
    }
  }
  if (!existing && idempotencyKey && isTokenPlaceholderTx) {
    existing = await tx.payment.findFirst({
      where: { userId, idempotencyKey },
    });
  }

  if (existing && existing.userId !== userId) {
    throw buildBillingError(409, 'TOKEN_OWNED_BY_ANOTHER_USER', 'This purchase is already linked to another account.');
  }

  const normalizedAmount = Number.isFinite(amountUGX) && amountUGX >= 0 ? Math.round(amountUGX) : 0;

  if (existing) {
    if (existing.status === 'FAILED' && status !== 'FAILED' && !allowRevokeOverride) {
      return { payment: existing, created: false, previousStatus: 'FAILED', skippedRevoked: true };
    }

    const shouldUpdateAmount = amountAuthoritative || existing.amount === 0;
    const payment = await tx.payment.update({
      where: { id: existing.id },
      data: {
        ...(promotedPlaceholder ? { TransactionId: transactionId, idempotencyKey } : {}),
        status,
        endDate,
        startDate,
        featureType,
        subscriptionType,
        ...(shouldUpdateAmount ? { amount: normalizedAmount } : {}),
        ...(!promotedPlaceholder && idempotencyKey && !existing.idempotencyKey ? { idempotencyKey } : {}),
      },
    });
    return { payment, created: false, previousStatus: existing.status, skippedRevoked: false };
  }

  const payment = await tx.payment.create({
    data: {
      userId,
      amount: normalizedAmount,
      phoneNumber: provider,
      provider,
      TransactionId: transactionId,
      idempotencyKey,
      status,
      subscriptionType,
      featureType,
      startDate,
      endDate,
    },
  });
  return { payment, created: true, previousStatus: null, skippedRevoked: false };
}

function formatBillingPaymentSummary(payment) {
  const store = isStoreProvider(payment.provider);
  return {
    id: payment.id,
    amount: payment.amount,
    currency: 'UGX',
    provider: payment.provider,
    phoneNumber: store ? null : maskPhone(payment.phoneNumber),
    featureType: payment.featureType,
    subscriptionType: payment.subscriptionType,
    status: payment.status,
    transactionId: payment.TransactionId,
    startDate: payment.startDate.toISOString(),
    endDate: payment.endDate.toISOString(),
    createdAt: payment.createdAt.toISOString(),
  };
}

function buildFeatureResponse(payment, now) {
  const isActive = Boolean(payment);
  const source = payment
    ? isStoreProvider(payment.provider)
      ? 'GOOGLE_PLAY'
      : 'MOBILE_MONEY'
    : 'NONE';

  return {
    isActive,
    source,
    provider: payment?.provider ?? null,
    planType: payment?.subscriptionType ?? null,
    expirationDate: payment ? payment.endDate.toISOString() : null,
    remainingDays: payment ? Math.max(0, Math.ceil((payment.endDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))) : 0,
    autoRenew: false,
  };
}

async function assertTokenOwnershipBeforeAck(tokenHash, orderId, userId) {
  let ownedByUser = false;
  if (orderId) {
    const byOrder = await prisma.payment.findUnique({
      where: { TransactionId: orderId },
      select: { userId: true },
    });
    if (byOrder) {
      if (byOrder.userId !== userId) {
        throw buildBillingError(409, 'TOKEN_OWNED_BY_ANOTHER_USER', 'This purchase is already linked to another account.');
      }
      ownedByUser = true;
    }
  }
  const byToken = await prisma.payment.findFirst({
    where: { idempotencyKey: { startsWith: tokenHash } },
    orderBy: { createdAt: 'desc' },
    select: { userId: true },
  });
  if (byToken) {
    if (byToken.userId !== userId) {
      throw buildBillingError(409, 'TOKEN_OWNED_BY_ANOTHER_USER', 'This purchase token is already linked to another account.');
    }
    ownedByUser = true;
  }
  return ownedByUser;
}

async function processVerifiedPlayPurchase({ userId, purchaseToken, productId, purchaseType }) {
  const requestedMeta = resolveProductMeta(productId);
  if (!requestedMeta) {
    throw buildBillingError(400, 'UNKNOWN_PRODUCT', `Unknown billing product: ${productId}`);
  }

  const effectiveType = purchaseType || (requestedMeta.isOneTime ? 'inapp' : 'subscription');
  const dbConfig = await getSubscriptionConfig();
  const tokenHash = hashPurchaseToken(purchaseToken);
  const now = new Date();

  let acknowledged;
  let paymentInput;

  if (effectiveType === 'inapp') {
    const verified = await verifyPlayProductPurchase(requestedMeta.productId, purchaseToken);
    const ownedLocally = await assertTokenOwnershipBeforeAck(tokenHash, verified.orderId, userId);
    if (!ownedLocally && verified.obfuscatedExternalAccountId && !matchesExternalAccountId(verified.obfuscatedExternalAccountId, userId)) {
      throw buildBillingError(409, 'TOKEN_OWNED_BY_ANOTHER_USER', 'This purchase token belongs to another user.');
    }

    const status = verified.purchaseState === 0
      ? 'SUCCESSFUL'
      : verified.purchaseState === 2
        ? 'PENDING'
        : 'FAILED';

    if (status === 'SUCCESSFUL' && verified.acknowledgementState === 0) {
      acknowledged = await acknowledgePlayProduct(requestedMeta.productId, purchaseToken);
      if (!acknowledged) {
        throw buildBillingError(502, 'PLAY_ACK_FAILED', 'Google Play product acknowledgement failed; please retry.', true);
      }
    } else {
      acknowledged = verified.acknowledgementState === 1;
    }

    paymentInput = {
      userId,
      provider: 'GOOGLE_PLAY',
      transactionId: verified.orderId || tokenHash,
      idempotencyKey: buildOrderIdempotencyKey(tokenHash, verified.orderId),
      tokenHash,
      amountUGX: resolveCatalogPriceUGX(requestedMeta, dbConfig),
      amountAuthoritative: false,
      featureType: requestedMeta.featureType,
      subscriptionType: requestedMeta.subscriptionType,
      status,
      startDate: verified.purchaseTime,
      endDate: addDays(verified.purchaseTime, requestedMeta.durationDays),
    };
  } else {
    const verified = await verifyPlaySubscriptionV2(purchaseToken);
    const ownedLocally = await assertTokenOwnershipBeforeAck(tokenHash, verified.latestOrderId, userId);
    if (!ownedLocally && verified.obfuscatedExternalAccountId && !matchesExternalAccountId(verified.obfuscatedExternalAccountId, userId)) {
      throw buildBillingError(409, 'TOKEN_OWNED_BY_ANOTHER_USER', 'This subscription token belongs to another user.');
    }

    const resolvedMeta = (verified.productId && resolveProductMeta(verified.productId)) || requestedMeta;
    const classified = classifyPlaySubscriptionState(verified.subscriptionState, verified.expiryTime, now);
    const { isActiveState, status } = classified;
    const endDate = classified.clampExpiry
      ? (verified.expiryTime && verified.expiryTime < now ? verified.expiryTime : now)
      : (verified.expiryTime || addDays(verified.startTime, resolvedMeta.durationDays));

    if (isActiveState && verified.acknowledgementState === 'ACKNOWLEDGEMENT_STATE_PENDING') {
      acknowledged = await acknowledgePlaySubscription(resolvedMeta.productId, purchaseToken);
      if (!acknowledged) {
        throw buildBillingError(502, 'PLAY_ACK_FAILED', 'Google Play subscription acknowledgement failed; please retry.', true);
      }
    } else {
      acknowledged = verified.acknowledgementState === 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED';
    }

    paymentInput = {
      userId,
      provider: 'GOOGLE_PLAY',
      transactionId: verified.latestOrderId || tokenHash,
      idempotencyKey: buildOrderIdempotencyKey(tokenHash, verified.latestOrderId),
      tokenHash,
      amountUGX: resolveCatalogPriceUGX(resolvedMeta, dbConfig),
      amountAuthoritative: false,
      featureType: resolvedMeta.featureType,
      subscriptionType: resolvedMeta.subscriptionType,
      status,
      startDate: verified.startTime,
      endDate,
      autoRenewEnabled: verified.autoRenewEnabled,
      subscriptionState: verified.subscriptionState,
    };
  }

  const txResult = await prisma.$transaction(async (tx) => {
    const record = await recordBillingPayment(tx, paymentInput);
    const reconciled = await reconcileUserEntitlements(tx, userId, now);
    return { ...record, ...reconciled };
  });

  if (txResult.payment.status === 'SUCCESSFUL' && (txResult.created || txResult.previousStatus !== 'SUCCESSFUL')) {
    publishEvent(userId, 'payment.status', {
      paymentId: txResult.payment.id,
      status: 'SUCCESSFUL',
      provider: 'GOOGLE_PLAY',
      featureType: txResult.payment.featureType,
    }).catch(() => {});
    createNotificationFromTemplateHelper(userId, 'SUBSCRIPTION_ACTIVE', {
      subscriptionType: featureLabel(txResult.payment.featureType),
      featureType: txResult.payment.featureType,
    }).catch(() => {});
  }

  return {
    payment: formatBillingPaymentSummary(txResult.payment),
    acknowledged,
    subscriptionState: paymentInput.subscriptionState ?? null,
    autoRenewEnabled: paymentInput.autoRenewEnabled ?? false,
    entitlements: txResult.updated,
  };
}

async function syncFromRevenueCatSubscriber(userId, now = new Date()) {
  const subscriber = await fetchRevenueCatSubscriber(userId);
  if (!subscriber) {
    return { synced: true, recordsUpdated: 0, subscriberFound: false };
  }

  const dbConfig = await getSubscriptionConfig();
  const candidates = [];

  const subscriptions = subscriber.subscriptions && typeof subscriber.subscriptions === 'object'
    ? subscriber.subscriptions
    : {};
  for (const [rawProductId, sub] of Object.entries(subscriptions)) {
    if (!sub || typeof sub !== 'object') continue;
    const meta = resolveProductMeta(rawProductId);
    if (!meta) continue;
    const purchaseDate = sub.purchase_date ? new Date(sub.purchase_date) : now;
    const expiresDate = sub.expires_date ? new Date(sub.expires_date) : addDays(purchaseDate, meta.durationDays);
    if (Number.isNaN(purchaseDate.getTime()) || Number.isNaN(expiresDate.getTime())) continue;

    const provider = mapStoreToProvider(sub.store);
    const txId = sub.store_transaction_id || `rc:${userId}:${meta.productId}:${purchaseDate.getTime()}`;
    const refunded = Boolean(sub.refunded_at);
    const status = refunded ? 'FAILED' : 'SUCCESSFUL';

    candidates.push({
      userId,
      provider,
      transactionId: txId,
      idempotencyKey: null,
      amountUGX: resolveCatalogPriceUGX(meta, dbConfig),
      featureType: meta.featureType,
      subscriptionType: meta.subscriptionType,
      status,
      startDate: purchaseDate,
      endDate: expiresDate,
    });
  }

  const nonSubscriptions = subscriber.non_subscriptions && typeof subscriber.non_subscriptions === 'object'
    ? subscriber.non_subscriptions
    : {};
  for (const [rawProductId, purchases] of Object.entries(nonSubscriptions)) {
    const meta = resolveProductMeta(rawProductId);
    if (!meta || !Array.isArray(purchases)) continue;
    for (const item of purchases) {
      if (!item || typeof item !== 'object') continue;
      const purchaseDate = item.purchase_date ? new Date(item.purchase_date) : now;
      if (Number.isNaN(purchaseDate.getTime())) continue;
      const provider = mapStoreToProvider(item.store);
      const txId = item.store_transaction_id || item.id || `rc_ot:${userId}:${meta.productId}:${purchaseDate.getTime()}`;
      candidates.push({
        userId,
        provider,
        transactionId: txId,
        idempotencyKey: null,
        amountUGX: resolveCatalogPriceUGX(meta, dbConfig),
        featureType: meta.featureType,
        subscriptionType: meta.subscriptionType,
        status: item.refunded_at ? 'FAILED' : 'SUCCESSFUL',
        startDate: purchaseDate,
        endDate: addDays(purchaseDate, meta.durationDays),
      });
    }
  }

  const result = await prisma.$transaction(async (tx) => {
    let newlyActivated = null;
    for (const item of candidates) {
      try {
        const rec = await recordBillingPayment(tx, item);
        if (rec.created && rec.payment.status === 'SUCCESSFUL' && rec.payment.endDate > now) {
          newlyActivated = rec.payment;
        }
      } catch (err) {
        if (err?.code === 'TOKEN_OWNED_BY_ANOTHER_USER') {
          log.warn({ userId, txId: item.transactionId }, 'Skipped RC transaction owned by another user');
          continue;
        }
        throw err;
      }
    }
    const reconciled = await reconcileUserEntitlements(tx, userId, now);
    return { recordsUpdated: candidates.length, newlyActivated, reconciled };
  });

  if (result.newlyActivated) {
    publishEvent(userId, 'payment.status', {
      paymentId: result.newlyActivated.id,
      status: 'SUCCESSFUL',
      provider: result.newlyActivated.provider,
      featureType: result.newlyActivated.featureType,
    }).catch(() => {});
  }

  return {
    synced: true,
    subscriberFound: true,
    recordsUpdated: result.recordsUpdated,
    entitlements: result.reconciled.updated,
  };
}

async function loadUserBillingStatus(userId) {
  const now = new Date();
  const [user, surveyPayment, videoPayment, recentPayments] = await Promise.all([
    prisma.appUser.findUnique({
      where: { id: userId },
      select: {
        surveysubscriptionStatus: true,
        videoSubscriptionStatus: true,
        subscriptionStatus: true,
      },
    }),
    prisma.payment.findFirst({
      where: { userId, status: 'SUCCESSFUL', featureType: 'SURVEY', endDate: { gt: now } },
      orderBy: { endDate: 'desc' },
    }),
    prisma.payment.findFirst({
      where: { userId, status: 'SUCCESSFUL', featureType: 'VIDEO', endDate: { gt: now } },
      orderBy: { endDate: 'desc' },
    }),
    prisma.payment.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 10,
    }),
  ]);

  if (!user) return null;

  return {
    survey: buildFeatureResponse(surveyPayment, now),
    video: buildFeatureResponse(videoPayment, now),
    manageUrl: getManageUrl(),
    providersConfigured: {
      revenueCat: isRevenueCatConfigured(),
      googlePlay: isGooglePlayConfigured(),
    },
    recentPayments: recentPayments.map(formatBillingPaymentSummary),
  };
}

export const getBillingStatus = async (req, res, next) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ success: false, error: 'Authentication required' });
    const status = await loadUserBillingStatus(userId);
    if (!status) return res.status(404).json({ success: false, error: 'User not found' });
    return res.json({ success: true, data: status });
  } catch (err) {
    return next(err);
  }
};

export const verifyGooglePlayPurchase = async (req, res, next) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ success: false, error: 'Authentication required' });

    const { purchaseToken, productId, purchaseType } = req.body || {};
    if (typeof purchaseToken !== 'string' || purchaseToken.trim().length < 10) {
      return res.status(400).json({ success: false, code: 'INVALID_PURCHASE_TOKEN', error: 'A valid purchaseToken is required' });
    }
    if (typeof productId !== 'string' || !productId.trim()) {
      return res.status(400).json({ success: false, code: 'INVALID_PRODUCT_ID', error: 'productId is required' });
    }
    if (purchaseType && purchaseType !== 'subscription' && purchaseType !== 'inapp') {
      return res.status(400).json({ success: false, code: 'INVALID_PURCHASE_TYPE', error: 'purchaseType must be subscription or inapp' });
    }

    const result = await processVerifiedPlayPurchase({
      userId,
      purchaseToken: purchaseToken.trim(),
      productId: productId.trim(),
      purchaseType,
    });
    return res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
};

export const syncBilling = async (req, res, next) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ success: false, error: 'Authentication required' });

    const { purchaseToken, productId, purchaseType } = req.body || {};
    const hasTokenPayload =
      typeof purchaseToken === 'string' &&
      purchaseToken.trim().length >= 10 &&
      typeof productId === 'string' &&
      productId.trim().length > 0;

    const playReady = isGooglePlayConfigured();
    const rcReady = isRevenueCatConfigured();

    if (!playReady && !rcReady) {
      if (isProduction()) {
        return res.status(503).json({
          success: false,
          code: 'BILLING_PROVIDER_NOT_CONFIGURED',
          error: 'Billing verification providers are not configured on this server.',
        });
      }
      const status = await loadUserBillingStatus(userId);
      return res.json({
        success: true,
        synced: false,
        configured: false,
        data: status,
      });
    }

    let playResult = null;
    let rcResult = null;

    if (hasTokenPayload && playReady) {
      playResult = await processVerifiedPlayPurchase({
        userId,
        purchaseToken: purchaseToken.trim(),
        productId: productId.trim(),
        purchaseType,
      });
    }

    if (rcReady) {
      rcResult = await syncFromRevenueCatSubscriber(userId);
    }

    const status = await loadUserBillingStatus(userId);
    return res.json({
      success: true,
      synced: Boolean(playResult || rcResult),
      configured: true,
      playResult,
      revenueCatResult: rcResult,
      data: status,
    });
  } catch (err) {
    return next(err);
  }
};

export const handleRevenueCatWebhook = async (req, res) => {
  const auth = verifyRevenueCatWebhookAuth(req);
  if (!auth.ok) {
    return res.status(auth.status).json({
      received: false,
      error: auth.reason === 'webhook_not_configured'
        ? 'RevenueCat webhook authentication is not configured'
        : 'Unauthorized webhook request',
    });
  }

  const event = req.body?.event;
  if (!event || typeof event !== 'object' || typeof event.type !== 'string') {
    return res.status(400).json({ received: false, error: 'Missing webhook event payload' });
  }

  if (event.type === 'TEST') {
    return res.json({ received: true, test: true });
  }

  const rcEventKey = event.id ? `rc:${event.id}` : null;
  if (rcEventKey) {
    const claimState = await claimWebhookEvent(rcEventKey);
    if (claimState === 'duplicate') {
      return res.json({ received: true, duplicate: true });
    }
    if (claimState === 'inflight') {
      return res.status(503).json({ received: false, retry: true });
    }
  }

  try {
    const now = new Date();
    if (event.type === 'TRANSFER') {
      const fromIds = [...new Set((Array.isArray(event.transferred_from) ? event.transferred_from : []).filter((id) => isValidUuid(id)))];
      const toIds = [...new Set((Array.isArray(event.transferred_to) ? event.transferred_to : []).filter((id) => isValidUuid(id)))];
      const recipientId = toIds[0] || null;
      const recipient = recipientId
        ? await prisma.appUser.findUnique({ where: { id: recipientId }, select: { id: true } })
        : null;
      const explicitTxId = event.transaction_id || event.original_transaction_id || null;
      let transferTxIds = explicitTxId ? [explicitTxId] : [];
      if (!explicitTxId && recipient && isRevenueCatConfigured()) {
        const sub = await fetchRevenueCatSubscriber(recipient.id);
        const ids = new Set();
        for (const item of Object.values(sub?.subscriptions || {})) {
          if (item?.store_transaction_id) ids.add(item.store_transaction_id);
        }
        for (const list of Object.values(sub?.non_subscriptions || {})) {
          if (!Array.isArray(list)) continue;
          for (const item of list) {
            if (item?.store_transaction_id) ids.add(item.store_transaction_id);
          }
        }
        transferTxIds = [...ids];
      }

      await prisma.$transaction(async (tx) => {
        if (recipient && fromIds.length > 0 && transferTxIds.length > 0) {
          await tx.payment.updateMany({
            where: {
              userId: { in: fromIds },
              provider: { in: ['GOOGLE_PLAY', 'APP_STORE'] },
              status: 'SUCCESSFUL',
              endDate: { gt: now },
              TransactionId: { in: transferTxIds },
            },
            data: { userId: recipient.id },
          });
        }
        const impacted = [...new Set([...fromIds, ...toIds])];
        for (const targetId of impacted) {
          const exists = await tx.appUser.findUnique({ where: { id: targetId }, select: { id: true } });
          if (!exists) continue;
          await reconcileUserEntitlements(tx, targetId, now);
        }
      });

      if (recipient && isRevenueCatConfigured()) {
        await syncFromRevenueCatSubscriber(recipient.id, now);
      }
      await completeWebhookEvent(rcEventKey);
      return res.json({ received: true, handled: 'TRANSFER', users: new Set([...fromIds, ...toIds]).size, movedTxCount: transferTxIds.length });
    }

    const appUserId = typeof event.app_user_id === 'string' ? event.app_user_id.trim() : '';
    if (!isValidUuid(appUserId)) {
      await completeWebhookEvent(rcEventKey);
      return res.json({ received: true, ignored: true, reason: 'non_uuid_app_user_id' });
    }

    const user = await prisma.appUser.findUnique({ where: { id: appUserId }, select: { id: true } });
    if (!user) {
      await completeWebhookEvent(rcEventKey);
      return res.json({ received: true, ignored: true, reason: 'user_not_found' });
    }

    const provider = mapStoreToProvider(event.store);
    const primaryMeta = resolveProductMeta(event.product_id);
    const metas = primaryMeta
      ? [primaryMeta]
      : resolveFeatureFallbackMetas(event.entitlement_ids).sort((a, b) => a.featureType.localeCompare(b.featureType));
    const meta = metas[0] || null;
    const dbConfig = await getSubscriptionConfig();

    const purchasedMs = Number(event.purchased_at_ms);
    const expirationMs = Number(event.expiration_at_ms);
    const startDate = Number.isFinite(purchasedMs) && purchasedMs > 0 ? new Date(purchasedMs) : now;
    const endDate = Number.isFinite(expirationMs) && expirationMs > 0
      ? new Date(expirationMs)
      : meta
        ? addDays(startDate, meta.durationDays)
        : addDays(startDate, 30);
    const transactionId =
      event.transaction_id ||
      event.original_transaction_id ||
      event.id ||
      `rc:${appUserId}:${normalizeProductId(event.product_id) || 'sub'}:${startDate.getTime()}`;

    const amountInfo = resolveAmountFromEvent(event, meta, dbConfig);

    switch (event.type) {
      case 'INITIAL_PURCHASE':
      case 'RENEWAL':
      case 'NON_RENEWING_PURCHASE':
      case 'PRODUCT_CHANGE':
      case 'UNCANCELLATION': {
        if (metas.length === 0) {
          await completeWebhookEvent(rcEventKey);
          return res.json({ received: true, ignored: true, reason: 'unknown_product' });
        }
        const txResult = await prisma.$transaction(async (tx) => {
          let skippedRevoked = false;
          for (let i = 0; i < metas.length; i++) {
            const itemMeta = metas[i];
            const itemTxId = i === 0 ? transactionId : `${transactionId}:${itemMeta.featureType}`;
            const rec = await recordBillingPayment(tx, {
              userId: appUserId,
              provider,
              transactionId: itemTxId,
              amountUGX: i === 0 ? amountInfo.amountUGX : 0,
              amountAuthoritative: i === 0 ? amountInfo.authoritative : true,
              featureType: itemMeta.featureType,
              subscriptionType: itemMeta.subscriptionType,
              status: 'SUCCESSFUL',
              startDate,
              endDate,
            });
            if (rec.skippedRevoked) skippedRevoked = true;
          }
          await reconcileUserEntitlements(tx, appUserId, now);
          return { skippedRevoked };
        });

        await completeWebhookEvent(rcEventKey);
        if (!txResult.skippedRevoked && (event.type === 'INITIAL_PURCHASE' || event.type === 'RENEWAL' || event.type === 'NON_RENEWING_PURCHASE')) {
          createNotificationFromTemplateHelper(appUserId, 'SUBSCRIPTION_ACTIVE', {
            subscriptionType: featureLabel(meta.featureType),
            featureType: meta.featureType,
          }).catch(() => {});
          publishEvent(appUserId, 'payment.status', {
            status: 'SUCCESSFUL',
            provider,
            featureType: meta.featureType,
          }).catch(() => {});
        }
        return res.json({ received: true, handled: event.type, skippedRevoked: txResult.skippedRevoked });
      }

      case 'CANCELLATION': {
        const isRefund = event.cancel_reason === 'CUSTOMER_SUPPORT';
        if (isRefund) {
          await prisma.$transaction(async (tx) => {
            await tx.payment.updateMany({
              where: {
                userId: appUserId,
                OR: [
                  { TransactionId: transactionId },
                  { TransactionId: { startsWith: `${transactionId}:` } },
                ],
              },
              data: { status: 'FAILED' },
            });
            await reconcileUserEntitlements(tx, appUserId, now);
          });
        } else {
          await prisma.$transaction((tx) => reconcileUserEntitlements(tx, appUserId, now));
        }
        await completeWebhookEvent(rcEventKey);
        return res.json({ received: true, handled: event.type, refunded: isRefund });
      }

      case 'REFUND':
      case 'REVOCATION': {
        await prisma.$transaction(async (tx) => {
          await tx.payment.updateMany({
            where: {
              userId: appUserId,
              OR: [
                { TransactionId: transactionId },
                { TransactionId: { startsWith: `${transactionId}:` } },
              ],
            },
            data: { status: 'FAILED' },
          });
          await reconcileUserEntitlements(tx, appUserId, now);
        });
        await completeWebhookEvent(rcEventKey);
        return res.json({ received: true, handled: event.type });
      }

      case 'BILLING_ISSUE': {
        await prisma.$transaction((tx) => reconcileUserEntitlements(tx, appUserId, now));
        await completeWebhookEvent(rcEventKey);
        createNotificationFromTemplateHelper(appUserId, 'PAYMENT_FAILED', {
          amount: amountInfo.amountUGX,
        }).catch(() => {});
        return res.json({ received: true, handled: event.type });
      }

      case 'SUBSCRIPTION_PAUSED':
      case 'EXPIRATION': {
        await prisma.$transaction(async (tx) => {
          if (event.type === 'EXPIRATION') {
            await tx.payment.updateMany({
              where: {
                userId: appUserId,
                OR: [
                  { TransactionId: transactionId },
                  { TransactionId: { startsWith: `${transactionId}:` } },
                ],
                endDate: { gt: now },
              },
              data: { endDate: now },
            });
          }
          await reconcileUserEntitlements(tx, appUserId, now);
        });
        await completeWebhookEvent(rcEventKey);
        if (meta) {
          createNotificationFromTemplateHelper(appUserId, 'SUBSCRIPTION_EXPIRED', {
            subscriptionType: featureLabel(meta.featureType),
            featureType: meta.featureType,
          }).catch(() => {});
        }
        return res.json({ received: true, handled: event.type });
      }

      default:
        await completeWebhookEvent(rcEventKey);
        return res.json({ received: true, ignored: true, reason: `unhandled_type:${event.type}` });
    }
  } catch (err) {
    if (err?.code === 'TOKEN_OWNED_BY_ANOTHER_USER') {
      await completeWebhookEvent(rcEventKey);
      log.warn({ eventId: event.id }, 'RevenueCat webhook token conflict');
      return res.json({ received: true, conflict: true });
    }
    await releaseWebhookEvent(rcEventKey);
    log.error({ err: err.message, eventType: event.type }, 'RevenueCat webhook processing failed');
    return res.status(500).json({ received: false, error: 'Webhook processing failed' });
  }
};

export const handleGooglePlayRtdnWebhook = async (req, res) => {
  const auth = await verifyPubSubOidcJwt(req);
  if (!auth.ok) {
    return res.status(auth.status).json({
      received: false,
      error: auth.reason === 'pubsub_not_configured'
        ? 'Google Play Pub/Sub audience is not configured'
        : 'Unauthorized Pub/Sub push request',
    });
  }

  const encodedData = req.body?.message?.data;
  if (typeof encodedData !== 'string' || !encodedData.trim()) {
    return res.status(400).json({ received: false, error: 'Invalid Pub/Sub message envelope' });
  }

  let notification;
  try {
    notification = JSON.parse(Buffer.from(encodedData, 'base64').toString('utf8'));
  } catch {
    return res.status(400).json({ received: false, error: 'Invalid base64 notification payload' });
  }

  const expectedPackage = getPlayPackageName();
  if (notification?.packageName && notification.packageName !== expectedPackage) {
    return res.json({ received: true, ignored: true, reason: 'package_mismatch' });
  }

  const messageId = req.body?.message?.messageId;
  const gplayEventKey = messageId ? `gplay:${messageId}` : null;
  if (gplayEventKey) {
    const claimState = await claimWebhookEvent(gplayEventKey);
    if (claimState === 'duplicate') {
      return res.json({ received: true, duplicate: true });
    }
    if (claimState === 'inflight') {
      return res.status(503).json({ received: false, retry: true });
    }
  }

  if (notification?.testNotification) {
    await completeWebhookEvent(gplayEventKey);
    return res.json({ received: true, test: true });
  }

  const now = new Date();
  try {
    if (notification?.voidedPurchaseNotification) {
      const { orderId, purchaseToken } = notification.voidedPurchaseNotification;
      const tokenHash = purchaseToken ? hashPurchaseToken(purchaseToken) : null;
      if (!orderId && !tokenHash) {
        await completeWebhookEvent(gplayEventKey);
        return res.json({ received: true, ignored: true, reason: 'missing_void_identifiers' });
      }
      let existing = orderId
        ? await prisma.payment.findUnique({ where: { TransactionId: orderId } })
        : null;
      if (!existing && tokenHash) {
        existing = await prisma.payment.findFirst({
          where: { idempotencyKey: { startsWith: tokenHash } },
          orderBy: { createdAt: 'desc' },
        });
      }
      if (!existing) {
        await completeWebhookEvent(gplayEventKey);
        return res.json({ received: true, ignored: true, reason: 'payment_not_found' });
      }
      await prisma.$transaction(async (tx) => {
        const updated = await tx.payment.update({
          where: { id: existing.id },
          data: { status: 'FAILED' },
          select: { userId: true },
        });
        const owners = new Set([existing.userId, updated.userId]);
        for (const ownerId of owners) {
          await reconcileUserEntitlements(tx, ownerId, now);
        }
      });
      await completeWebhookEvent(gplayEventKey);
      return res.json({ received: true, handled: 'voidedPurchaseNotification' });
    }

    if (notification?.subscriptionNotification) {
      const { purchaseToken, subscriptionId, notificationType } = notification.subscriptionNotification;
      if (!purchaseToken) {
        await completeWebhookEvent(gplayEventKey);
        return res.json({ received: true, ignored: true, reason: 'missing_purchase_token' });
      }
      const tokenHash = hashPurchaseToken(purchaseToken);
      const verified = await verifyPlaySubscriptionV2(purchaseToken, expectedPackage);
      let userId = verified.obfuscatedExternalAccountId;
      if (!isValidUuid(userId)) {
        const existing = verified.latestOrderId
          ? await prisma.payment.findUnique({ where: { TransactionId: verified.latestOrderId }, select: { userId: true } })
          : null;
        if (existing) {
          userId = existing.userId;
        } else {
          const fallback = await prisma.payment.findFirst({
            where: { idempotencyKey: { startsWith: tokenHash } },
            orderBy: { createdAt: 'desc' },
            select: { userId: true },
          });
          userId = fallback?.userId || null;
        }
      }
      if (!isValidUuid(userId)) {
        await completeWebhookEvent(gplayEventKey);
        return res.json({ received: true, ignored: true, reason: 'user_not_resolved' });
      }

      const meta = resolveProductMeta(verified.productId || subscriptionId);
      if (!meta) {
        await completeWebhookEvent(gplayEventKey);
        return res.json({ received: true, ignored: true, reason: 'unknown_product' });
      }

      const classified = classifyPlaySubscriptionState(verified.subscriptionState, verified.expiryTime, now);
      if (classified.isActiveState && verified.acknowledgementState === 'ACKNOWLEDGEMENT_STATE_PENDING') {
        const ackOk = await acknowledgePlaySubscription(meta.productId, purchaseToken, expectedPackage);
        if (!ackOk) {
          throw buildBillingError(502, 'PLAY_ACK_FAILED', 'Google Play subscription acknowledgement failed', true);
        }
      }

      const dbConfig = await getSubscriptionConfig();
      const isRevoked = notificationType === 12;
      const isPending = notificationType === 20 || classified.status === 'PENDING';
      const shouldClamp = isRevoked || classified.clampExpiry;

      const status = isRevoked ? 'FAILED' : isPending ? 'PENDING' : classified.status;
      const endDate = shouldClamp
        ? (verified.expiryTime && verified.expiryTime < now ? verified.expiryTime : now)
        : (verified.expiryTime || addDays(verified.startTime, meta.durationDays));

      await prisma.$transaction(async (tx) => {
        await recordBillingPayment(tx, {
          userId,
          provider: 'GOOGLE_PLAY',
          transactionId: verified.latestOrderId || tokenHash,
          idempotencyKey: buildOrderIdempotencyKey(tokenHash, verified.latestOrderId),
          tokenHash,
          amountUGX: resolveCatalogPriceUGX(meta, dbConfig),
          amountAuthoritative: false,
          featureType: meta.featureType,
          subscriptionType: meta.subscriptionType,
          status,
          startDate: verified.startTime,
          endDate,
        });
        await reconcileUserEntitlements(tx, userId, now);
      });

      await completeWebhookEvent(gplayEventKey);

      if (notificationType === 2 || notificationType === 4 || notificationType === 7) {
        createNotificationFromTemplateHelper(userId, 'SUBSCRIPTION_ACTIVE', {
          subscriptionType: featureLabel(meta.featureType),
          featureType: meta.featureType,
        }).catch(() => {});
      } else if (notificationType === 6 || notificationType === 5) {
        createNotificationFromTemplateHelper(userId, 'PAYMENT_FAILED', {
          amount: resolveCatalogPriceUGX(meta, dbConfig),
        }).catch(() => {});
      } else if (notificationType === 12 || (notificationType === 13 && !classified.isActiveState)) {
        createNotificationFromTemplateHelper(userId, 'SUBSCRIPTION_EXPIRED', {
          subscriptionType: featureLabel(meta.featureType),
          featureType: meta.featureType,
        }).catch(() => {});
      }

      return res.json({ received: true, handled: 'subscriptionNotification', notificationType });
    }

    if (notification?.oneTimeProductNotification) {
      const { purchaseToken, sku } = notification.oneTimeProductNotification;
      if (!purchaseToken || !sku) {
        await completeWebhookEvent(gplayEventKey);
        return res.json({ received: true, ignored: true, reason: 'missing_onetime_fields' });
      }
      const meta = resolveProductMeta(sku);
      if (!meta) {
        await completeWebhookEvent(gplayEventKey);
        return res.json({ received: true, ignored: true, reason: 'unknown_product' });
      }
      const tokenHash = hashPurchaseToken(purchaseToken);
      const verified = await verifyPlayProductPurchase(meta.productId, purchaseToken, expectedPackage);
      let userId = verified.obfuscatedExternalAccountId;
      if (!isValidUuid(userId)) {
        const existing = verified.orderId
          ? await prisma.payment.findUnique({ where: { TransactionId: verified.orderId }, select: { userId: true } })
          : null;
        if (existing) {
          userId = existing.userId;
        } else {
          const fallback = await prisma.payment.findFirst({
            where: { idempotencyKey: { startsWith: tokenHash } },
            orderBy: { createdAt: 'desc' },
            select: { userId: true },
          });
          userId = fallback?.userId || null;
        }
      }
      if (!isValidUuid(userId)) {
        await completeWebhookEvent(gplayEventKey);
        return res.json({ received: true, ignored: true, reason: 'user_not_resolved' });
      }

      const status = verified.purchaseState === 0
        ? 'SUCCESSFUL'
        : verified.purchaseState === 2
          ? 'PENDING'
          : 'FAILED';
      if (status === 'SUCCESSFUL' && verified.acknowledgementState === 0) {
        const ackOk = await acknowledgePlayProduct(meta.productId, purchaseToken, expectedPackage);
        if (!ackOk) {
          throw buildBillingError(502, 'PLAY_ACK_FAILED', 'Google Play product acknowledgement failed', true);
        }
      }

      const dbConfig = await getSubscriptionConfig();
      await prisma.$transaction(async (tx) => {
        await recordBillingPayment(tx, {
          userId,
          provider: 'GOOGLE_PLAY',
          transactionId: verified.orderId || tokenHash,
          idempotencyKey: buildOrderIdempotencyKey(tokenHash, verified.orderId),
          tokenHash,
          amountUGX: resolveCatalogPriceUGX(meta, dbConfig),
          amountAuthoritative: false,
          featureType: meta.featureType,
          subscriptionType: meta.subscriptionType,
          status,
          startDate: verified.purchaseTime,
          endDate: addDays(verified.purchaseTime, meta.durationDays),
        });
        await reconcileUserEntitlements(tx, userId, now);
      });
      await completeWebhookEvent(gplayEventKey);
      return res.json({ received: true, handled: 'oneTimeProductNotification' });
    }

    await completeWebhookEvent(gplayEventKey);
    return res.json({ received: true, ignored: true, reason: 'unsupported_notification' });
  } catch (err) {
    if (err?.code === 'TOKEN_OWNED_BY_ANOTHER_USER') {
      await completeWebhookEvent(gplayEventKey);
      return res.json({ received: true, conflict: true });
    }
    if (isPermanentBillingError(err)) {
      await completeWebhookEvent(gplayEventKey);
      log.error({ err: err.message, code: err.code }, 'Irrecoverable RTDN error — acknowledging');
      return res.json({ received: true, error: err.code || 'verification_failed' });
    }
    await releaseWebhookEvent(gplayEventKey);
    log.warn({ err: err.message, code: err.code }, 'Operational RTDN error — requesting Pub/Sub retry');
    return res.status(500).json({ received: false, error: 'Transient billing error' });
  }
};

export const getAdminRevenueCollections = async (req, res, next) => {
  try {
    const periodRaw = typeof req.query.period === 'string' ? req.query.period : '30d';
    const period = Object.prototype.hasOwnProperty.call(VALID_PERIODS, periodRaw) ? periodRaw : '30d';
    const providerRaw = typeof req.query.provider === 'string' ? req.query.provider.toUpperCase() : 'ALL';
    const featureRaw = typeof req.query.featureType === 'string' ? req.query.featureType.toUpperCase() : 'ALL';
    const page = Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), MAX_PAGE);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 50);

    const where = {};
    const days = VALID_PERIODS[period];
    if (days !== null) {
      where.createdAt = { gte: new Date(Date.now() - days * 24 * 60 * 60 * 1000) };
    }
    if (providerRaw !== 'ALL' && VALID_ADMIN_PROVIDERS.has(providerRaw)) {
      where.provider = providerRaw;
    }
    if (featureRaw !== 'ALL' && VALID_FEATURES.has(featureRaw)) {
      where.featureType = featureRaw;
    }

    const skip = (page - 1) * limit;

    const [
      providerGroups,
      featureGroups,
      statusGroups,
      totalCount,
      recentRows,
      activeTotal,
      activeSurvey,
      activeVideo,
    ] = await Promise.all([
      prisma.payment.groupBy({
        by: ['provider'],
        where: { ...where, status: 'SUCCESSFUL' },
        _sum: { amount: true },
        _count: { _all: true },
      }),
      prisma.payment.groupBy({
        by: ['featureType'],
        where: { ...where, status: 'SUCCESSFUL' },
        _sum: { amount: true },
        _count: { _all: true },
      }),
      prisma.payment.groupBy({
        by: ['status'],
        where,
        _sum: { amount: true },
        _count: { _all: true },
      }),
      prisma.payment.count({ where }),
      prisma.payment.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          user: {
            select: { id: true, firstName: true, lastName: true, email: true },
          },
        },
      }),
      prisma.appUser.count({
        where: {
          deletedAt: null,
          OR: [
            { surveysubscriptionStatus: 'ACTIVE' },
            { videoSubscriptionStatus: 'ACTIVE' },
            { subscriptionStatus: 'ACTIVE' },
          ],
        },
      }),
      prisma.appUser.count({ where: { deletedAt: null, surveysubscriptionStatus: 'ACTIVE' } }),
      prisma.appUser.count({ where: { deletedAt: null, videoSubscriptionStatus: 'ACTIVE' } }),
    ]);

    const byProvider = providerGroups
      .map((row) => {
        const grossUGX = Math.round(row._sum.amount || 0);
        const estimatedFeeUGX = isStoreProvider(row.provider)
          ? Math.round(grossUGX * GOOGLE_PLAY_FEE_RATE)
          : 0;
        return {
          provider: row.provider,
          count: row._count._all,
          grossUGX,
          estimatedFeeUGX,
          netUGX: grossUGX - estimatedFeeUGX,
        };
      })
      .sort((a, b) => b.grossUGX - a.grossUGX);

    const byFeature = featureGroups.map((row) => ({
      featureType: row.featureType,
      count: row._count._all,
      grossUGX: Math.round(row._sum.amount || 0),
    }));

    const grossRevenueUGX = byProvider.reduce((sum, item) => sum + item.grossUGX, 0);
    const estimatedStoreFeesUGX = byProvider.reduce((sum, item) => sum + item.estimatedFeeUGX, 0);
    const netRevenueUGX = grossRevenueUGX - estimatedStoreFeesUGX;

    const findStatus = (status) => statusGroups.find((row) => row.status === status);
    const successfulCount = findStatus('SUCCESSFUL')?._count._all ?? 0;
    const pendingCount = findStatus('PENDING')?._count._all ?? 0;
    const failedGroup = findStatus('FAILED');
    const failedOrRefundedCount = failedGroup?._count._all ?? 0;
    const failedOrRefundedAmountUGX = Math.round(failedGroup?._sum.amount || 0);

    const totalPages = Math.min(Math.max(Math.ceil(totalCount / limit), 1), MAX_PAGE);

    return res.json({
      success: true,
      data: {
        summary: {
          period,
          currency: 'UGX',
          grossRevenueUGX,
          estimatedStoreFeesUGX,
          netRevenueUGX,
          successfulCount,
          pendingCount,
          failedOrRefundedCount,
          failedOrRefundedAmountUGX,
          storeFeeRate: GOOGLE_PLAY_FEE_RATE,
        },
        activeSubscribers: {
          total: activeTotal,
          survey: activeSurvey,
          video: activeVideo,
        },
        byProvider,
        byFeature,
        recentCollections: recentRows.map((row) => ({
          ...formatBillingPaymentSummary(row),
          user: row.user,
        })),
        pagination: {
          page,
          limit,
          total: totalCount,
          totalPages,
          hasMore: page < totalPages,
        },
      },
    });
  } catch (err) {
    return next(err);
  }
};

export default {
  getBillingStatus,
  syncBilling,
  verifyGooglePlayPurchase,
  handleRevenueCatWebhook,
  handleGooglePlayRtdnWebhook,
  getAdminRevenueCollections,
};
