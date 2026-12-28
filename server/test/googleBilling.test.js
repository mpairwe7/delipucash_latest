import crypto from 'node:crypto';
import http from 'node:http';
import test, { mock, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const TEST_JWT_SECRET = 'billing-test-jwt-secret-well-over-32-bytes-1234567890';
const TEST_RC_TOKEN = 'rc-webhook-bearer-token-secret-xyz';
const TEST_RC_HMAC = 'rc-webhook-hmac-secret-abc';
const TEST_RC_API_KEY = 'sk_test_revenuecat_secret_key';
const TEST_PUBSUB_AUDIENCE = 'https://delipucash-latest.vercel.app/api/billing/webhooks/google-play';
const TEST_PUBSUB_EMAIL = 'pubsub-rtdn@delipucash.iam.gserviceaccount.com';

const { privateKey: oidcPrivateKey, publicKey: oidcPublicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const oidcPublicJwk = {
  ...oidcPublicKey.export({ format: 'jwk' }),
  kid: 'test-kid-1',
  alg: 'RS256',
  use: 'sig',
};

const { privateKey: saPrivateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const TEST_SA_JSON = JSON.stringify({
  client_email: 'play-billing@delipucash.iam.gserviceaccount.com',
  private_key: saPrivateKey.export({ type: 'pkcs8', format: 'pem' }),
});

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = TEST_JWT_SECRET;
process.env.GOOGLE_PLAY_PACKAGE_NAME = 'com.arolainc.DelipuCash';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222';
const ADMIN_ID = '33333333-3333-4333-8333-333333333333';
const MOD_ID = '44444444-4444-4444-8444-444444444444';
const SESSION_ID = '55555555-5555-4555-8555-555555555555';

const state = {
  users: new Map(),
  payments: [],
  notifications: [],
  seq: 1,
};

function resetState() {
  state.users.clear();
  state.payments = [];
  state.notifications = [];
  state.seq = 1;
  const now = new Date();
  state.users.set(USER_ID, {
    id: USER_ID,
    email: 'user@test.com',
    firstName: 'Test',
    lastName: 'User',
    role: 'USER',
    deletedAt: null,
    surveysubscriptionStatus: 'INACTIVE',
    videoSubscriptionStatus: 'INACTIVE',
    subscriptionStatus: 'INACTIVE',
    currentSubscriptionId: null,
    points: 100,
    updatedAt: now,
  });
  state.users.set(OTHER_USER_ID, {
    id: OTHER_USER_ID,
    email: 'other@test.com',
    firstName: 'Other',
    lastName: 'User',
    role: 'USER',
    deletedAt: null,
    surveysubscriptionStatus: 'INACTIVE',
    videoSubscriptionStatus: 'INACTIVE',
    subscriptionStatus: 'INACTIVE',
    currentSubscriptionId: null,
    points: 0,
    updatedAt: now,
  });
  state.users.set(ADMIN_ID, {
    id: ADMIN_ID,
    email: 'admin@test.com',
    firstName: 'Admin',
    lastName: 'One',
    role: 'ADMIN',
    deletedAt: null,
    surveysubscriptionStatus: 'INACTIVE',
    videoSubscriptionStatus: 'INACTIVE',
    subscriptionStatus: 'INACTIVE',
    currentSubscriptionId: null,
    points: 0,
    updatedAt: now,
  });
  state.users.set(MOD_ID, {
    id: MOD_ID,
    email: 'mod@test.com',
    firstName: 'Mod',
    lastName: 'One',
    role: 'MODERATOR',
    deletedAt: null,
    surveysubscriptionStatus: 'INACTIVE',
    videoSubscriptionStatus: 'INACTIVE',
    subscriptionStatus: 'INACTIVE',
    currentSubscriptionId: null,
    points: 0,
    updatedAt: now,
  });
}

function matchesWhere(row, where = {}) {
  for (const [k, v] of Object.entries(where)) {
    if (k === 'OR' && Array.isArray(v)) {
      if (!v.some((clause) => matchesWhere(row, clause))) return false;
      continue;
    }
    if (v && typeof v === 'object' && !(v instanceof Date)) {
      if ('gt' in v && !(row[k] > v.gt)) return false;
      if ('gte' in v && !(row[k] >= v.gte)) return false;
      if ('lt' in v && !(row[k] < v.lt)) return false;
      if ('in' in v && !v.in.includes(row[k])) return false;
      if ('startsWith' in v && (typeof row[k] !== 'string' || !row[k].startsWith(v.startsWith))) return false;
      continue;
    }
    if (row[k] !== v) return false;
  }
  return true;
}

const prismaMock = {
  $transaction: mock.fn(async (fn) => (typeof fn === 'function' ? fn(prismaMock) : Promise.all(fn))),
  $queryRaw: mock.fn(async () => [{ ok: 1 }]),
  appConfig: {
    findUnique: mock.fn(async () => null),
  },
  loginSession: {
    findUnique: mock.fn(async ({ where }) => {
      if (where.id === SESSION_ID) {
        return { id: SESSION_ID, isActive: true, userId: state.activeSessionUserId || USER_ID };
      }
      return null;
    }),
  },
  appUser: {
    findUnique: mock.fn(async ({ where }) => {
      const u = state.users.get(where.id);
      return u ? { ...u } : null;
    }),
    update: mock.fn(async ({ where, data }) => {
      const u = state.users.get(where.id);
      if (!u) throw new Error('User not found');
      const next = { ...u, ...data, updatedAt: new Date() };
      state.users.set(where.id, next);
      return { ...next };
    }),
    count: mock.fn(async ({ where }) =>
      [...state.users.values()].filter((u) => matchesWhere(u, where)).length,
    ),
  },
  payment: {
    findUnique: mock.fn(async ({ where }) => {
      if (where.TransactionId) {
        return state.payments.find((p) => p.TransactionId === where.TransactionId) || null;
      }
      if (where.id) {
        return state.payments.find((p) => p.id === where.id) || null;
      }
      return null;
    }),
    findFirst: mock.fn(async ({ where, orderBy }) => {
      const rows = state.payments.filter((p) => matchesWhere(p, where));
      if (orderBy?.endDate === 'desc') rows.sort((a, b) => b.endDate - a.endDate);
      if (orderBy?.createdAt === 'desc') rows.sort((a, b) => b.createdAt - a.createdAt);
      if (orderBy?.createdAt === 'asc') rows.sort((a, b) => a.createdAt - b.createdAt);
      return rows[0] || null;
    }),
    findMany: mock.fn(async ({ where, orderBy, skip = 0, take, include }) => {
      const rows = state.payments.filter((p) => matchesWhere(p, where));
      if (orderBy?.endDate === 'desc') rows.sort((a, b) => b.endDate - a.endDate);
      if (orderBy?.createdAt === 'desc') rows.sort((a, b) => b.createdAt - a.createdAt);
      if (orderBy?.createdAt === 'asc') rows.sort((a, b) => a.createdAt - b.createdAt);
      const sliced = take !== undefined ? rows.slice(skip, skip + take) : rows.slice(skip);
      return sliced.map((p) =>
        include?.user
          ? {
              ...p,
              user: (() => {
                const u = state.users.get(p.userId);
                return u
                  ? { id: u.id, firstName: u.firstName, lastName: u.lastName, email: u.email }
                  : null;
              })(),
            }
          : { ...p },
      );
    }),
    create: mock.fn(async ({ data }) => {
      const now = new Date();
      const row = {
        id: `00000000-0000-4000-8000-${String(state.seq++).padStart(12, '0')}`,
        createdAt: now,
        updatedAt: now,
        ...data,
      };
      state.payments.push(row);
      return { ...row };
    }),
    update: mock.fn(async ({ where, data }) => {
      const idx = state.payments.findIndex((p) => p.id === where.id);
      if (idx === -1) throw new Error('Payment not found');
      state.payments[idx] = { ...state.payments[idx], ...data, updatedAt: new Date() };
      return { ...state.payments[idx] };
    }),
    updateMany: mock.fn(async ({ where, data }) => {
      let count = 0;
      for (let i = 0; i < state.payments.length; i++) {
        if (matchesWhere(state.payments[i], where)) {
          state.payments[i] = { ...state.payments[i], ...data, updatedAt: new Date() };
          count++;
        }
      }
      return { count };
    }),
    count: mock.fn(async ({ where }) => state.payments.filter((p) => matchesWhere(p, where)).length),
    groupBy: mock.fn(async ({ by, where }) => {
      const field = by[0];
      const buckets = new Map();
      for (const row of state.payments.filter((p) => matchesWhere(p, where))) {
        const key = row[field];
        const prev = buckets.get(key) || { [field]: key, _sum: { amount: 0 }, _count: { _all: 0 } };
        prev._sum.amount += Number(row.amount || 0);
        prev._count._all += 1;
        buckets.set(key, prev);
      }
      return [...buckets.values()];
    }),
  },
  notification: {
    create: mock.fn(async ({ data }) => {
      state.notifications.push(data);
      return { id: `notif-${state.notifications.length}`, ...data };
    }),
    findFirst: mock.fn(async () => null),
  },
  reward: { findMany: mock.fn(async () => []), count: mock.fn(async () => 0), aggregate: mock.fn(async () => ({ _sum: { points: 0 } })) },
  rewardRedemption: { findMany: mock.fn(async () => []), count: mock.fn(async () => 0), aggregate: mock.fn(async () => ({ _sum: { cashValue: 0 } })) },
  instantRewardWinner: { findMany: mock.fn(async () => []), count: mock.fn(async () => 0), aggregate: mock.fn(async () => ({ _sum: { amountAwarded: 0 } })) },
};

mock.module('../lib/prisma.mjs', { exports: { default: prismaMock, disconnectPrisma: async () => {} } });

const { createApp } = await import('../app.mjs');
const { generateAccessToken } = await import('../utils/tokenUtils.mjs');
const { resolveProductMeta, resolveCatalogPriceUGX } = await import('../lib/billingCatalog.mjs');
const { resetBillingCachesForTests } = await import('../lib/googlePlayBilling.mjs');
const { resetBillingEventCacheForTests } = await import('../controllers/billingController.mjs');

let server;
let baseUrl;
const realFetch = globalThis.fetch;

function authFor(userId) {
  state.activeSessionUserId = userId;
  return `Bearer ${generateAccessToken(userId, SESSION_ID)}`;
}

function signPubSubJwt(overrides = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  const enc = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const header = { alg: 'RS256', typ: 'JWT', kid: 'test-kid-1' };
  const payload = {
    iss: 'https://accounts.google.com',
    aud: TEST_PUBSUB_AUDIENCE,
    email: TEST_PUBSUB_EMAIL,
    email_verified: true,
    iat: nowSec,
    exp: nowSec + 3600,
    ...overrides,
  };
  const signingInput = `${enc(header)}.${enc(payload)}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(signingInput), oidcPrivateKey).toString('base64url');
  return `${signingInput}.${sig}`;
}

function hmacHeader(rawBody, secret, ts = Math.floor(Date.now() / 1000)) {
  const digest = crypto.createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex');
  return `t=${ts},v1=${digest}`;
}

before(async () => {
  const app = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  globalThis.fetch = realFetch;
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  resetState();
  resetBillingCachesForTests();
  resetBillingEventCacheForTests();
  globalThis.fetch = realFetch;
  delete process.env.REVENUECAT_WEBHOOK_AUTH_TOKEN;
  delete process.env.REVENUECAT_WEBHOOK_SECRET;
  delete process.env.REVENUECAT_SECRET_API_KEY;
  delete process.env.GOOGLE_PLAY_PUBSUB_AUDIENCE;
  delete process.env.GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT_EMAIL;
  delete process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON;
  delete process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON;
});

test('billingCatalog resolves subscriptions, base-plan suffixes, and one-time products', () => {
  const monthly = resolveProductMeta('survey_subscription_monthly:monthly-base');
  assert.equal(monthly.featureType, 'SURVEY');
  assert.equal(monthly.subscriptionType, 'MONTHLY');
  assert.equal(resolveCatalogPriceUGX(monthly, { subSurveyMonthlyPrice: 6500 }), 6500);

  const singleUpload = resolveProductMeta('video_upload_single');
  assert.equal(singleUpload.featureType, 'VIDEO');
  assert.equal(singleUpload.isOneTime, true);

  const lifetime = resolveProductMeta('survey_lifetime_access');
  assert.equal(lifetime.subscriptionType, 'LIFETIME');

  assert.equal(resolveProductMeta('unknown_sku'), null);
});

test('RevenueCat webhook fails closed when unconfigured and rejects invalid auth', async () => {
  let res = await realFetch(`${baseUrl}/api/billing/webhooks/revenuecat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event: { type: 'TEST' } }),
  });
  assert.equal(res.status, 503);

  process.env.REVENUECAT_WEBHOOK_AUTH_TOKEN = TEST_RC_TOKEN;
  res = await realFetch(`${baseUrl}/api/billing/webhooks/revenuecat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer wrong' },
    body: JSON.stringify({ event: { type: 'TEST' } }),
  });
  assert.equal(res.status, 401);

  res = await realFetch(`${baseUrl}/api/billing/webhooks/revenuecat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TEST_RC_TOKEN}` },
    body: JSON.stringify({ event: { type: 'TEST' } }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.test, true);
});

test('RevenueCat webhook accepts HMAC, deduplicates, activates, refunds, and preserves MoMo entitlement', async () => {
  process.env.REVENUECAT_WEBHOOK_SECRET = TEST_RC_HMAC;
  const futureMs = Date.now() + 30 * 24 * 60 * 60 * 1000;

  state.payments.push({
    id: '00000000-0000-4000-8000-999999999999',
    userId: USER_ID,
    provider: 'MTN',
    phoneNumber: '256771234567',
    TransactionId: 'momo-tx-video-1',
    amount: 3500,
    status: 'SUCCESSFUL',
    featureType: 'VIDEO',
    subscriptionType: 'MONTHLY',
    startDate: new Date(),
    endDate: new Date(futureMs),
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const purchasePayload = JSON.stringify({
    event: {
      id: 'evt-rc-1',
      type: 'INITIAL_PURCHASE',
      app_user_id: USER_ID,
      store: 'PLAY_STORE',
      product_id: 'survey_subscription_monthly:monthly-base',
      transaction_id: 'GPA.1234-5678-9012-00001',
      purchased_at_ms: Date.now(),
      expiration_at_ms: futureMs,
      currency: 'UGX',
      price_in_purchased_currency: 5000,
    },
  });

  let res = await realFetch(`${baseUrl}/api/billing/webhooks/revenuecat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-RevenueCat-Webhook-Signature': hmacHeader(purchasePayload, TEST_RC_HMAC),
    },
    body: purchasePayload,
  });
  assert.equal(res.status, 200);
  assert.equal(state.users.get(USER_ID).surveysubscriptionStatus, 'ACTIVE');
  assert.equal(state.users.get(USER_ID).videoSubscriptionStatus, 'ACTIVE');
  assert.equal(state.payments.find((p) => p.TransactionId === 'GPA.1234-5678-9012-00001')?.provider, 'GOOGLE_PLAY');

  res = await realFetch(`${baseUrl}/api/billing/webhooks/revenuecat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-RevenueCat-Webhook-Signature': hmacHeader(purchasePayload, TEST_RC_HMAC),
    },
    body: purchasePayload,
  });
  assert.equal((await res.json()).duplicate, true);

  const anonPayload = JSON.stringify({
    event: { id: 'evt-anon', type: 'INITIAL_PURCHASE', app_user_id: '$RCAnonymousID:abc', product_id: 'survey_subscription_monthly' },
  });
  res = await realFetch(`${baseUrl}/api/billing/webhooks/revenuecat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-RevenueCat-Webhook-Signature': hmacHeader(anonPayload, TEST_RC_HMAC) },
    body: anonPayload,
  });
  assert.equal((await res.json()).ignored, true);

  const refundPayload = JSON.stringify({
    event: {
      id: 'evt-rc-refund',
      type: 'REFUND',
      app_user_id: USER_ID,
      store: 'PLAY_STORE',
      product_id: 'survey_subscription_monthly',
      transaction_id: 'GPA.1234-5678-9012-00001',
    },
  });
  res = await realFetch(`${baseUrl}/api/billing/webhooks/revenuecat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-RevenueCat-Webhook-Signature': hmacHeader(refundPayload, TEST_RC_HMAC) },
    body: refundPayload,
  });
  assert.equal(res.status, 200);
  assert.equal(state.users.get(USER_ID).surveysubscriptionStatus, 'INACTIVE');
  assert.equal(state.users.get(USER_ID).videoSubscriptionStatus, 'ACTIVE');
});

test('POST /api/billing/google-play/verify verifies Play v3, acknowledges pending, and blocks cross-user hijack', async () => {
  process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON = TEST_SA_JSON;
  const futureIso = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  let acknowledgeCalled = false;

  globalThis.fetch = async (url, init) => {
    const s = String(url);
    if (s.includes('oauth2.googleapis.com/token')) {
      return new Response(JSON.stringify({ access_token: 'mock-google-token', expires_in: 3600 }), { status: 200 });
    }
    if (s.includes('/subscriptionsv2/tokens/')) {
      return new Response(JSON.stringify({
        subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
        latestOrderId: 'GPA.9999-0001',
        acknowledgementState: 'ACKNOWLEDGEMENT_STATE_PENDING',
        startTime: new Date().toISOString(),
        externalAccountIdentifiers: { obfuscatedExternalAccountId: USER_ID },
        lineItems: [{
          productId: 'video_premium_monthly',
          expiryTime: futureIso,
          autoRenewingPlan: { autoRenewEnabled: true },
        }],
      }), { status: 200 });
    }
    if (s.includes(':acknowledge')) {
      acknowledgeCalled = true;
      return new Response(null, { status: 204 });
    }
    return realFetch(url, init);
  };

  let res = await realFetch(`${baseUrl}/api/billing/google-play/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: authFor(USER_ID) },
    body: JSON.stringify({
      purchaseToken: 'play_purchase_token_valid_123456',
      productId: 'video_premium_monthly',
      purchaseType: 'subscription',
    }),
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.data.acknowledged, true);
  assert.equal(acknowledgeCalled, true);
  assert.equal(state.users.get(USER_ID).videoSubscriptionStatus, 'ACTIVE');

  res = await realFetch(`${baseUrl}/api/billing/google-play/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: authFor(OTHER_USER_ID) },
    body: JSON.stringify({
      purchaseToken: 'play_purchase_token_valid_123456',
      productId: 'video_premium_monthly',
      purchaseType: 'subscription',
    }),
  });
  assert.equal(res.status, 409);
});

test('POST /api/billing/webhooks/google-play verifies Pub/Sub OIDC JWT and handles RTDN events', async () => {
  process.env.GOOGLE_PLAY_PUBSUB_AUDIENCE = TEST_PUBSUB_AUDIENCE;
  process.env.GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT_EMAIL = TEST_PUBSUB_EMAIL;
  process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON = TEST_SA_JSON;

  globalThis.fetch = async (url, init) => {
    const s = String(url);
    if (s.includes('oauth2/v3/certs')) {
      return new Response(JSON.stringify({ keys: [oidcPublicJwk] }), {
        status: 200,
        headers: { 'cache-control': 'max-age=3600' },
      });
    }
    if (s.includes('oauth2.googleapis.com/token')) {
      return new Response(JSON.stringify({ access_token: 'mock-google-token', expires_in: 3600 }), { status: 200 });
    }
    if (s.includes('/subscriptionsv2/tokens/')) {
      return new Response(JSON.stringify(playSubscriptionState), { status: 200 });
    }
    return realFetch(url, init);
  };

  let playSubscriptionState = {
    subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
    latestOrderId: 'GPA.RTDN-100',
    acknowledgementState: 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED',
    startTime: new Date().toISOString(),
    externalAccountIdentifiers: { obfuscatedExternalAccountId: USER_ID },
    lineItems: [{ productId: 'survey_subscription_weekly', expiryTime: new Date(Date.now() + 7 * 86400_000).toISOString() }],
  };

  const badJwt = signPubSubJwt({ aud: 'https://wrong.example.com' });
  let res = await realFetch(`${baseUrl}/api/billing/webhooks/google-play`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${badJwt}` },
    body: JSON.stringify({ message: { messageId: 'm0', data: Buffer.from(JSON.stringify({ packageName: 'com.arolainc.DelipuCash', testNotification: {} })).toString('base64') } }),
  });
  assert.equal(res.status, 401);

  const validJwt = signPubSubJwt();
  const rtdnPayload = {
    packageName: 'com.arolainc.DelipuCash',
    subscriptionNotification: {
      notificationType: 4,
      purchaseToken: 'rtdn_token_9876543210',
      subscriptionId: 'survey_subscription_weekly',
    },
  };
  res = await realFetch(`${baseUrl}/api/billing/webhooks/google-play`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${validJwt}` },
    body: JSON.stringify({
      message: { messageId: 'msg-rtdn-1', data: Buffer.from(JSON.stringify(rtdnPayload)).toString('base64') },
    }),
  });
  assert.equal(res.status, 200);
  assert.equal(state.users.get(USER_ID).surveysubscriptionStatus, 'ACTIVE');
  assert.equal(state.users.get(USER_ID).subscriptionStatus, 'INACTIVE');

  const expirePayload = {
    packageName: 'com.arolainc.DelipuCash',
    subscriptionNotification: {
      notificationType: 13,
      purchaseToken: 'rtdn_token_9876543210',
      subscriptionId: 'survey_subscription_weekly',
    },
  };
  res = await realFetch(`${baseUrl}/api/billing/webhooks/google-play`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${validJwt}` },
    body: JSON.stringify({
      message: { messageId: 'msg-rtdn-stale-expire', data: Buffer.from(JSON.stringify(expirePayload)).toString('base64') },
    }),
  });
  assert.equal(res.status, 200);
  assert.equal(state.users.get(USER_ID).surveysubscriptionStatus, 'ACTIVE');

  playSubscriptionState = {
    ...playSubscriptionState,
    subscriptionState: 'SUBSCRIPTION_STATE_EXPIRED',
    lineItems: [{ productId: 'survey_subscription_weekly', expiryTime: new Date(Date.now() - 60_000).toISOString() }],
  };
  res = await realFetch(`${baseUrl}/api/billing/webhooks/google-play`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${validJwt}` },
    body: JSON.stringify({
      message: { messageId: 'msg-rtdn-expire', data: Buffer.from(JSON.stringify(expirePayload)).toString('base64') },
    }),
  });
  assert.equal(res.status, 200);
  assert.equal(state.users.get(USER_ID).surveysubscriptionStatus, 'INACTIVE');
  assert.equal(state.payments.find((p) => p.TransactionId === 'GPA.RTDN-100')?.status, 'SUCCESSFUL');

  playSubscriptionState = {
    ...playSubscriptionState,
    subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
    lineItems: [{ productId: 'survey_subscription_weekly', expiryTime: new Date(Date.now() + 7 * 86400_000).toISOString() }],
  };
  const renewPayload = {
    packageName: 'com.arolainc.DelipuCash',
    subscriptionNotification: {
      notificationType: 2,
      purchaseToken: 'rtdn_token_9876543210',
      subscriptionId: 'survey_subscription_weekly',
    },
  };
  res = await realFetch(`${baseUrl}/api/billing/webhooks/google-play`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${validJwt}` },
    body: JSON.stringify({
      message: { messageId: 'msg-rtdn-renew', data: Buffer.from(JSON.stringify(renewPayload)).toString('base64') },
    }),
  });
  assert.equal(res.status, 200);
  assert.equal(state.users.get(USER_ID).surveysubscriptionStatus, 'ACTIVE');

  const voidPayload = {
    packageName: 'com.arolainc.DelipuCash',
    voidedPurchaseNotification: { orderId: 'GPA.RTDN-100', purchaseToken: 'rtdn_token_9876543210' },
  };
  res = await realFetch(`${baseUrl}/api/billing/webhooks/google-play`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${validJwt}` },
    body: JSON.stringify({
      message: { messageId: 'msg-rtdn-2', data: Buffer.from(JSON.stringify(voidPayload)).toString('base64') },
    }),
  });
  assert.equal(res.status, 200);
  assert.equal(state.users.get(USER_ID).surveysubscriptionStatus, 'INACTIVE');
  assert.equal(state.payments.find((p) => p.TransactionId === 'GPA.RTDN-100')?.status, 'FAILED');
});

test('Pub/Sub fails closed without service account email, releases dedup lock on 500, and preserves renewal rows', async () => {
  process.env.GOOGLE_PLAY_PUBSUB_AUDIENCE = TEST_PUBSUB_AUDIENCE;
  process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON = TEST_SA_JSON;
  const validJwt = signPubSubJwt();

  let res = await realFetch(`${baseUrl}/api/billing/webhooks/google-play`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${validJwt}` },
    body: JSON.stringify({ message: { messageId: 'm-no-email', data: Buffer.from(JSON.stringify({ packageName: 'com.arolainc.DelipuCash', testNotification: {} })).toString('base64') } }),
  });
  assert.equal(res.status, 503);

  process.env.GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT_EMAIL = TEST_PUBSUB_EMAIL;
  let currentOrder = 'GPA.CYC-1';
  let failOnce = true;

  globalThis.fetch = async (url, init) => {
    const s = String(url);
    if (s.includes('oauth2/v3/certs')) {
      return new Response(JSON.stringify({ keys: [oidcPublicJwk] }), {
        status: 200,
        headers: { 'cache-control': 'max-age=3600' },
      });
    }
    if (s.includes('oauth2.googleapis.com/token')) {
      return new Response(JSON.stringify({ access_token: 'mock-google-token', expires_in: 3600 }), { status: 200 });
    }
    if (s.includes('/subscriptionsv2/tokens/')) {
      if (failOnce) {
        failOnce = false;
        return new Response('temporary outage', { status: 503 });
      }
      return new Response(JSON.stringify({
        subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
        latestOrderId: currentOrder,
        acknowledgementState: 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED',
        startTime: new Date().toISOString(),
        externalAccountIdentifiers: { obfuscatedExternalAccountId: USER_ID },
        lineItems: [{ productId: 'survey_subscription_monthly', expiryTime: new Date(Date.now() + 30 * 86400_000).toISOString() }],
      }), { status: 200 });
    }
    return realFetch(url, init);
  };

  const makeBody = (msgId, notificationType) => JSON.stringify({
    message: {
      messageId: msgId,
      data: Buffer.from(JSON.stringify({
        packageName: 'com.arolainc.DelipuCash',
        subscriptionNotification: {
          notificationType,
          purchaseToken: 'shared_renewal_token_123456',
          subscriptionId: 'survey_subscription_monthly',
        },
      })).toString('base64'),
    },
  });

  res = await realFetch(`${baseUrl}/api/billing/webhooks/google-play`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${validJwt}` },
    body: makeBody('msg-retry-1', 4),
  });
  assert.equal(res.status, 500);

  res = await realFetch(`${baseUrl}/api/billing/webhooks/google-play`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${validJwt}` },
    body: makeBody('msg-retry-1', 4),
  });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).handled, 'subscriptionNotification');

  currentOrder = 'GPA.CYC-2';
  res = await realFetch(`${baseUrl}/api/billing/webhooks/google-play`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${validJwt}` },
    body: makeBody('msg-renew-2', 2),
  });
  assert.equal(res.status, 200);
  assert.equal(state.payments.filter((p) => p.TransactionId.startsWith('GPA.CYC-')).length, 2);
});

test('POST /api/billing/sync pulls RevenueCat REST API without trusting client claims', async () => {
  process.env.REVENUECAT_SECRET_API_KEY = TEST_RC_API_KEY;
  const futureIso = new Date(Date.now() + 30 * 86400_000).toISOString();

  globalThis.fetch = async (url, init) => {
    if (String(url).includes('/v1/subscribers/')) {
      return new Response(JSON.stringify({
        subscriber: {
          subscriptions: {
            survey_subscription_monthly: {
              store: 'play_store',
              purchase_date: new Date().toISOString(),
              expires_date: futureIso,
              store_transaction_id: 'GPA.SYNC-001',
            },
          },
          non_subscriptions: {},
        },
      }), { status: 200 });
    }
    return realFetch(url, init);
  };

  const res = await realFetch(`${baseUrl}/api/billing/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: authFor(USER_ID) },
    body: JSON.stringify({ claimPremium: true }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.synced, true);
  assert.equal(body.data.survey.isActive, true);
  assert.equal(body.data.survey.source, 'GOOGLE_PLAY');
});

test('GET /api/billing/admin/revenue enforces strict ADMIN RBAC and computes UGX store fees', async () => {
  const future = new Date(Date.now() + 30 * 86400_000);
  state.users.get(USER_ID).surveysubscriptionStatus = 'ACTIVE';
  state.users.get(USER_ID).subscriptionStatus = 'ACTIVE';
  state.payments.push(
    {
      id: '00000000-0000-4000-8000-000000000101',
      userId: USER_ID,
      provider: 'GOOGLE_PLAY',
      phoneNumber: 'GOOGLE_PLAY',
      TransactionId: 'GPA.REV-1',
      amount: 10000,
      status: 'SUCCESSFUL',
      featureType: 'SURVEY',
      subscriptionType: 'MONTHLY',
      startDate: new Date(),
      endDate: future,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: '00000000-0000-4000-8000-000000000102',
      userId: USER_ID,
      provider: 'MTN',
      phoneNumber: '256771234567',
      TransactionId: 'MTN-REV-1',
      amount: 5000,
      status: 'SUCCESSFUL',
      featureType: 'VIDEO',
      subscriptionType: 'MONTHLY',
      startDate: new Date(),
      endDate: future,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: '00000000-0000-4000-8000-000000000103',
      userId: USER_ID,
      provider: 'GOOGLE_PLAY',
      phoneNumber: 'GOOGLE_PLAY',
      TransactionId: 'GPA.REV-REFUND',
      amount: 3500,
      status: 'FAILED',
      featureType: 'VIDEO',
      subscriptionType: 'MONTHLY',
      startDate: new Date(),
      endDate: future,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  );

  let res = await realFetch(`${baseUrl}/api/billing/admin/revenue`, {
    headers: { Authorization: authFor(USER_ID) },
  });
  assert.equal(res.status, 403);

  res = await realFetch(`${baseUrl}/api/billing/admin/revenue`, {
    headers: { Authorization: authFor(MOD_ID) },
  });
  assert.equal(res.status, 403);

  res = await realFetch(`${baseUrl}/api/billing/admin/revenue?period=30d`, {
    headers: { Authorization: authFor(ADMIN_ID) },
  });
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.equal(data.summary.grossRevenueUGX, 15000);
  assert.equal(data.summary.estimatedStoreFeesUGX, 1500);
  assert.equal(data.summary.netRevenueUGX, 13500);
  assert.equal(data.summary.failedOrRefundedCount, 1);
  assert.equal(data.summary.failedOrRefundedAmountUGX, 3500);
  assert.equal(data.activeSubscribers.total, 1);
  assert.equal(data.recentCollections.find((r) => r.transactionId === 'GPA.REV-1')?.phoneNumber, null);
});

test('unified-status and transactions expose google_play cleanly without garbled phone masks', async () => {
  const future = new Date(Date.now() + 14 * 86400_000);
  state.payments.push({
    id: '00000000-0000-4000-8000-000000000201',
    userId: USER_ID,
    provider: 'GOOGLE_PLAY',
    phoneNumber: 'GOOGLE_PLAY',
    TransactionId: 'GPA.UNI-1',
    amount: 5000,
    status: 'SUCCESSFUL',
    featureType: 'SURVEY',
    subscriptionType: 'MONTHLY',
    startDate: new Date(),
    endDate: future,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const unifiedRes = await realFetch(`${baseUrl}/api/survey-payments/unified-status`, {
    headers: { Authorization: authFor(USER_ID) },
  });
  assert.equal(unifiedRes.status, 200);
  const unified = await unifiedRes.json();
  assert.equal(unified.survey.isActive, true);
  assert.equal(unified.survey.source, 'GOOGLE_PLAY');

  const txRes = await realFetch(`${baseUrl}/api/transactions?type=payment`, {
    headers: { Authorization: authFor(USER_ID) },
  });
  assert.equal(txRes.status, 200);
  const txBody = await txRes.json();
  const row = txBody.data.transactions[0];
  assert.equal(row.paymentMethod, 'google_play');
  assert.equal(row.phoneNumber, null);
});

test('CodeRabbit regressions: SHA-256 ownership, refund ordering, TRANSFER, zero price, amount preservation, unclassified RTDN retry', async () => {
  process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON = TEST_SA_JSON;
  process.env.REVENUECAT_WEBHOOK_SECRET = TEST_RC_HMAC;
  process.env.REVENUECAT_SECRET_API_KEY = TEST_RC_API_KEY;
  process.env.GOOGLE_PLAY_PUBSUB_AUDIENCE = TEST_PUBSUB_AUDIENCE;
  process.env.GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT_EMAIL = TEST_PUBSUB_EMAIL;

  const userSha256 = crypto.createHash('sha256').update(USER_ID).digest('hex');
  const futureIso = new Date(Date.now() + 30 * 86400_000).toISOString();
  const futureMs = Date.now() + 30 * 86400_000;
  let verifyOrder = 'GPA.SHA-1';

  globalThis.fetch = async (url, init) => {
    const s = String(url);
    if (s.includes('oauth2.googleapis.com/token')) {
      return new Response(JSON.stringify({ access_token: 'mock-google-token', expires_in: 3600 }), { status: 200 });
    }
    if (s.includes('oauth2/v3/certs')) {
      return new Response(JSON.stringify({ keys: [oidcPublicJwk] }), {
        status: 200,
        headers: { 'cache-control': 'max-age=3600' },
      });
    }
    if (s.includes('/subscriptionsv2/tokens/')) {
      return new Response(JSON.stringify({
        subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
        latestOrderId: verifyOrder,
        acknowledgementState: 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED',
        startTime: new Date().toISOString(),
        externalAccountIdentifiers: { obfuscatedExternalAccountId: userSha256 },
        lineItems: [{ productId: 'survey_subscription_monthly', expiryTime: futureIso }],
      }), { status: 200 });
    }
    if (s.includes('/v1/subscribers/')) {
      return new Response(JSON.stringify({
        subscriber: { subscriptions: {}, non_subscriptions: {} },
      }), { status: 200 });
    }
    return realFetch(url, init);
  };

  let res = await realFetch(`${baseUrl}/api/billing/google-play/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: authFor(USER_ID) },
    body: JSON.stringify({ purchaseToken: 'sha_token_1234567890', productId: 'survey_subscription_monthly' }),
  });
  assert.equal(res.status, 200);
  assert.equal(state.users.get(USER_ID).surveysubscriptionStatus, 'ACTIVE');
  assert.equal(state.users.get(USER_ID).subscriptionStatus, 'INACTIVE');

  verifyOrder = 'GPA.SHA-2';
  res = await realFetch(`${baseUrl}/api/billing/google-play/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: authFor(OTHER_USER_ID) },
    body: JSON.stringify({ purchaseToken: 'sha_token_1234567890', productId: 'survey_subscription_monthly' }),
  });
  assert.equal(res.status, 409);

  const zeroBody = JSON.stringify({
    event: {
      id: 'evt-zero-1',
      type: 'INITIAL_PURCHASE',
      app_user_id: USER_ID,
      store: 'PLAY_STORE',
      product_id: 'survey_subscription_monthly',
      transaction_id: 'GPA.ZERO-1',
      purchased_at_ms: Date.now(),
      expiration_at_ms: futureMs,
      currency: 'UGX',
      price_in_purchased_currency: 0,
    },
  });
  res = await realFetch(`${baseUrl}/api/billing/webhooks/revenuecat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-RevenueCat-Webhook-Signature': hmacHeader(zeroBody, TEST_RC_HMAC) },
    body: zeroBody,
  });
  assert.equal(res.status, 200);
  assert.equal(state.payments.find((p) => p.TransactionId === 'GPA.ZERO-1')?.amount, 0);
  state.payments.find((p) => p.TransactionId === 'GPA.ZERO-1').status = 'FAILED';

  const authPriceBody = JSON.stringify({
    event: {
      id: 'evt-auth-price',
      type: 'INITIAL_PURCHASE',
      app_user_id: USER_ID,
      store: 'PLAY_STORE',
      product_id: 'survey_subscription_monthly',
      transaction_id: 'GPA.AUTH-1',
      purchased_at_ms: Date.now(),
      expiration_at_ms: futureMs,
      currency: 'UGX',
      price_in_purchased_currency: 4200,
    },
  });
  await realFetch(`${baseUrl}/api/billing/webhooks/revenuecat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-RevenueCat-Webhook-Signature': hmacHeader(authPriceBody, TEST_RC_HMAC) },
    body: authPriceBody,
  });
  const estBody = JSON.stringify({
    event: {
      id: 'evt-est-price',
      type: 'RENEWAL',
      app_user_id: USER_ID,
      store: 'PLAY_STORE',
      product_id: 'survey_subscription_monthly',
      transaction_id: 'GPA.AUTH-1',
      purchased_at_ms: Date.now(),
      expiration_at_ms: futureMs,
      currency: 'USD',
      price_in_purchased_currency: 1.5,
    },
  });
  await realFetch(`${baseUrl}/api/billing/webhooks/revenuecat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-RevenueCat-Webhook-Signature': hmacHeader(estBody, TEST_RC_HMAC) },
    body: estBody,
  });
  assert.equal(state.payments.find((p) => p.TransactionId === 'GPA.AUTH-1')?.amount, 4200);

  const refundBody = JSON.stringify({
    event: {
      id: 'evt-ref-ord',
      type: 'REFUND',
      app_user_id: USER_ID,
      store: 'PLAY_STORE',
      product_id: 'survey_subscription_monthly',
      transaction_id: 'GPA.AUTH-1',
    },
  });
  await realFetch(`${baseUrl}/api/billing/webhooks/revenuecat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-RevenueCat-Webhook-Signature': hmacHeader(refundBody, TEST_RC_HMAC) },
    body: refundBody,
  });
  const staleActBody = JSON.stringify({
    event: {
      id: 'evt-stale-act',
      type: 'RENEWAL',
      app_user_id: USER_ID,
      store: 'PLAY_STORE',
      product_id: 'survey_subscription_monthly',
      transaction_id: 'GPA.AUTH-1',
      purchased_at_ms: Date.now(),
      expiration_at_ms: futureMs,
      currency: 'UGX',
      price_in_purchased_currency: 4200,
    },
  });
  res = await realFetch(`${baseUrl}/api/billing/webhooks/revenuecat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-RevenueCat-Webhook-Signature': hmacHeader(staleActBody, TEST_RC_HMAC) },
    body: staleActBody,
  });
  assert.equal((await res.json()).skippedRevoked, true);
  assert.equal(state.payments.find((p) => p.TransactionId === 'GPA.AUTH-1')?.status, 'FAILED');

  state.payments.push({
    id: '00000000-0000-4000-8000-888888888888',
    userId: USER_ID,
    provider: 'MTN',
    phoneNumber: '256771234567',
    TransactionId: 'momo-keep-1',
    amount: 3500,
    status: 'SUCCESSFUL',
    featureType: 'VIDEO',
    subscriptionType: 'MONTHLY',
    startDate: new Date(),
    endDate: new Date(futureMs),
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const transferBody = JSON.stringify({
    event: {
      id: 'evt-transfer-1',
      type: 'TRANSFER',
      transferred_from: [USER_ID],
      transferred_to: [OTHER_USER_ID],
      transaction_id: 'GPA.SHA-1',
    },
  });
  res = await realFetch(`${baseUrl}/api/billing/webhooks/revenuecat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-RevenueCat-Webhook-Signature': hmacHeader(transferBody, TEST_RC_HMAC) },
    body: transferBody,
  });
  assert.equal(res.status, 200);
  assert.equal(state.payments.find((p) => p.TransactionId === 'GPA.SHA-1')?.userId, OTHER_USER_ID);
  assert.equal(state.payments.find((p) => p.TransactionId === 'momo-keep-1')?.userId, USER_ID);
  assert.equal(state.users.get(USER_ID).surveysubscriptionStatus, 'INACTIVE');
  assert.equal(state.users.get(USER_ID).videoSubscriptionStatus, 'ACTIVE');
  assert.equal(state.users.get(OTHER_USER_ID).surveysubscriptionStatus, 'ACTIVE');

  const origTx = prismaMock.$transaction;
  let throwDbOnce = true;
  prismaMock.$transaction = mock.fn(async (fn) => {
    if (throwDbOnce) {
      throwDbOnce = false;
      throw new Error('connection reset');
    }
    return origTx(fn);
  });
  const validJwt = signPubSubJwt();
  const rtdnRetryBody = JSON.stringify({
    message: {
      messageId: 'msg-unclassified-1',
      data: Buffer.from(JSON.stringify({
        packageName: 'com.arolainc.DelipuCash',
        subscriptionNotification: { notificationType: 4, purchaseToken: 'sha_token_1234567890', subscriptionId: 'survey_subscription_monthly' },
      })).toString('base64'),
    },
  });
  res = await realFetch(`${baseUrl}/api/billing/webhooks/google-play`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${validJwt}` },
    body: rtdnRetryBody,
  });
  assert.equal(res.status, 500);
  res = await realFetch(`${baseUrl}/api/billing/webhooks/google-play`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${validJwt}` },
    body: rtdnRetryBody,
  });
  assert.equal(res.status, 200);
  prismaMock.$transaction = origTx;
});
