/**
 * Financial integrity regression suite.
 * Covers callback HMAC verification, fail-closed 503 provider verification,
 * instant-reward double-payout prevention, and config bounds / ratio cap.
 */
import crypto from 'node:crypto';
import test, { mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const CALLBACK_SECRET = 'test-callback-hmac-secret-123456';
process.env.CALLBACK_SECRET = CALLBACK_SECRET;

let axiosGetImpl = async () => ({ data: { status: 'SUCCESSFUL' } });
let axiosPostImpl = async () => ({ data: {} });

const prismaMock = {
  payment: {
    findUnique: mock.fn(async () => null),
    updateMany: mock.fn(async () => ({ count: 1 })),
  },
  appUser: {
    findUnique: mock.fn(async () => ({ id: 'u-win', email: 'win@example.com', phone: '0770000001', deletedAt: null })),
    update: mock.fn(async () => ({})),
  },
  reward: {
    create: mock.fn(async () => ({})),
  },
  rewardQuestion: {
    findUnique: mock.fn(async () => null),
    updateMany: mock.fn(async () => ({ count: 1 })),
  },
  rewardQuestionAttempt: {
    findFirst: mock.fn(async () => null),
    create: mock.fn(async () => ({})),
  },
  instantRewardWinner: {
    findUnique: mock.fn(async () => null),
    create: mock.fn(async (args) => ({ id: 'win-1', ...args.data })),
    update: mock.fn(async (args) => ({ id: 'win-1', ...args.data })),
  },
  appConfig: {
    findUnique: mock.fn(async () => ({ pointsToCashNumerator: 2000, pointsToCashDenominator: 50 })),
    upsert: mock.fn(async (args) => ({ id: 'singleton', ...args.update })),
  },
  $transaction: mock.fn(async (fn) => fn(prismaMock)),
};

mock.module('axios', {
  exports: {
    default: {
      get: (...args) => axiosGetImpl(...args),
      post: (...args) => axiosPostImpl(...args),
    },
  },
});
mock.module('../lib/prisma.mjs', { exports: { default: prismaMock } });
mock.module('../lib/eventBus.mjs', { exports: { publishEvent: async () => {} } });
mock.module('../controllers/notificationController.mjs', { exports: { createNotificationFromTemplateHelper: async () => {} } });
mock.module('../lib/achievementChecker.mjs', { exports: { checkAndUnlockAchievements: async () => {} } });
mock.module('../lib/ledger.ts', {
  exports: { recordPointsCredit: async () => ({ id: 'ltx-1', idempotencyKey: 'k', replayed: false }) },
});
mock.module('../lib/mtnConfig.mjs', {
  exports: {
    getMtnToken: async () => 'mtn-tok',
    MTN_BASE_URL: 'https://mtn.test',
    MTN_CURRENCY: 'UGX',
    isSandbox: true,
    convertAmount: (a) => a,
    formatMtnPhone: (p) => String(p),
    getMtnHeaders: () => ({}),
  },
});
mock.module('../lib/airtelConfig.mjs', {
  exports: {
    getAirtelToken: async () => 'airtel-tok',
    AIRTEL_BASE_URL: 'https://airtel.test',
    formatAirtelPhone: (p) => String(p),
    getAirtelHeaders: () => ({}),
    classifyAirtelStatus: () => ({ state: 'SUCCESSFUL' }),
    pollAirtelStatus: async () => ({ state: 'SUCCESSFUL' }),
  },
});
mock.module('../lib/rewardConfig.mjs', {
  exports: {
    getRewardConfig: async () => ({
      surveyCompletionPoints: 10,
      pointsToCashNumerator: 2000,
      pointsToCashDenominator: 50,
      minWithdrawalPoints: 50,
      defaultRegularRewardAmount: 500,
      defaultInstantRewardAmount: 1000,
      referralBonusPoints: 100,
    }),
    ugxToPoints: (u) => Math.round(u / 40),
    invalidateRewardConfigCache: async () => {},
  },
});
mock.module('../lib/subscriptionConfig.mjs', {
  exports: {
    getSubscriptionConfig: async () => ({ subVideoWeeklyPrice: 1000, subVideoMonthlyPrice: 3000 }),
    invalidateSubscriptionConfigCache: async () => {},
    SUBSCRIPTION_PRICE_FIELDS: { subVideoWeeklyPrice: true, subVideoMonthlyPrice: true },
  },
});

const {
  verifyCallbackSignature,
  handleCallback,
  processMtnPayment,
  initiateDisbursement,
} = await import('../controllers/paymentController.mjs');
const { submitRewardQuestionAnswer } = await import('../controllers/rewardQuestionController.mjs');
const { updateRewardConfig, updateSubscriptionPriceConfig } = await import('../controllers/configController.mjs');

function signRequest(bodyObj, { timestamp = String(Date.now()), rawOverride } = {}) {
  const rawBody = rawOverride ?? Buffer.from(JSON.stringify(bodyObj), 'utf8');
  const sig = crypto
    .createHmac('sha256', CALLBACK_SECRET)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest('hex');
  return {
    headers: { 'x-callback-signature': sig, 'x-callback-timestamp': timestamp },
    rawBody,
    body: bodyObj,
  };
}

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

beforeEach(() => {
  axiosGetImpl = async () => ({ data: { status: 'SUCCESSFUL' } });
  axiosPostImpl = async () => ({ data: {} });
  prismaMock.payment.findUnique = mock.fn(async () => null);
  prismaMock.payment.updateMany = mock.fn(async () => ({ count: 1 }));
  prismaMock.appUser.findUnique = mock.fn(async () => ({ id: 'u-win', email: 'win@example.com', phone: '0770000001', deletedAt: null }));
  prismaMock.appUser.update = mock.fn(async () => ({}));
  prismaMock.reward.create = mock.fn(async () => ({}));
  prismaMock.rewardQuestion.updateMany = mock.fn(async () => ({ count: 1 }));
  prismaMock.rewardQuestionAttempt.findFirst = mock.fn(async () => null);
  prismaMock.rewardQuestionAttempt.create = mock.fn(async () => ({}));
  prismaMock.instantRewardWinner.findUnique = mock.fn(async () => null);
  prismaMock.instantRewardWinner.create = mock.fn(async (args) => ({ id: 'win-1', ...args.data }));
  prismaMock.instantRewardWinner.update = mock.fn(async (args) => ({ id: 'win-1', ...args.data }));
  prismaMock.$transaction = mock.fn(async (fn) => fn(prismaMock));
});

test('verifyCallbackSignature rejects NaN timestamp, expired timestamp, and tampered rawBody', () => {
  const payload = { transactionId: 'tx-1', status: 'SUCCESSFUL' };
  assert.equal(verifyCallbackSignature(signRequest(payload)), true);
  assert.equal(verifyCallbackSignature(signRequest(payload, { timestamp: 'not-a-number' })), false);
  assert.equal(verifyCallbackSignature(signRequest(payload, { timestamp: String(Date.now() - 10 * 60 * 1000) })), false);

  const validForOriginal = signRequest(payload);
  validForOriginal.rawBody = Buffer.from(JSON.stringify({ transactionId: 'tx-1', status: 'FAILED' }), 'utf8');
  assert.equal(verifyCallbackSignature(validForOriginal), false);
});

test('handleCallback ignores body.provider (uses existing.provider) and returns 503 on provider error', async () => {
  const calledUrls = [];
  axiosGetImpl = async (url) => {
    calledUrls.push(url);
    throw new Error('MTN upstream timeout');
  };

  prismaMock.payment.findUnique = mock.fn(async () => ({
    id: 'pay-1',
    TransactionId: 'tx-mtn-1',
    provider: 'MTN',
    status: 'PENDING',
    userId: 'u-1',
    featureType: 'VIDEO',
    phoneNumber: '256770000001',
    amount: 1000,
  }));

  const req = signRequest({ transactionId: 'tx-mtn-1', status: 'SUCCESSFUL', provider: 'AIRTEL' });
  const res = makeRes();
  await handleCallback(req, res);

  assert.equal(res.statusCode, 503);
  assert.ok(calledUrls[0].startsWith('https://mtn.test/collection/'));
});

test('instant reward winner is NOT double-credited points and checks disbursement status before transfer', async () => {
  const rqId = '22222222-2222-4222-8222-222222222222';
  const axiosUrls = [];
  axiosGetImpl = async (url) => {
    axiosUrls.push(`GET ${url}`);
    return { data: { status: 'SUCCESSFUL' } };
  };
  axiosPostImpl = async (url) => {
    axiosUrls.push(`POST ${url}`);
    return { data: {} };
  };

  prismaMock.rewardQuestion.findUnique = mock.fn(async () => ({
    id: rqId,
    userId: 'creator-id',
    text: 'Capital of Uganda?',
    correctAnswer: 'A',
    questionType: 'multiple_choice',
    isInstantReward: true,
    isActive: true,
    isCompleted: false,
    maxWinners: 2,
    winnersCount: 0,
    rewardAmount: 1000,
    expiryTime: null,
  }));

  let winnerLookups = 0;
  prismaMock.instantRewardWinner.findUnique = mock.fn(async () => {
    winnerLookups += 1;
    if (winnerLookups === 1) return null; // duplicate check
    return { id: 'win-1', paymentStatus: 'SUCCESSFUL', paymentReference: 'ref-1' };
  });

  const res = makeRes();
  await submitRewardQuestionAnswer(
    { params: { id: rqId }, body: { selectedAnswer: 'A' }, user: { id: 'u-win' } },
    res,
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.isWinner, true);
  assert.equal(res.body.pointsAwarded, 0);
  assert.equal(res.body.rewardEarned, 1000);
  // Instant winner must NOT get redeemable points credited
  assert.equal(prismaMock.appUser.update.mock.callCount(), 0);
  // Must check DISBURSEMENT status endpoint first; already SUCCESSFUL → no POST transfer!
  assert.ok(axiosUrls.some((u) => u.startsWith('GET https://mtn.test/disbursement/v1_0/transfer/')));
  assert.equal(axiosUrls.some((u) => u.startsWith('POST ')), false);
});

test('configController enforces upper bounds, rejects booleans, and enforces 5000 UGX/point ratio cap', async () => {
  const res1 = makeRes();
  await updateRewardConfig({ user: { id: 'admin' }, body: { surveyCompletionPoints: 99_999 } }, res1);
  assert.equal(res1.statusCode, 400);

  const resBool = makeRes();
  await updateRewardConfig({ user: { id: 'admin' }, body: { surveyCompletionPoints: true } }, resBool);
  assert.equal(resBool.statusCode, 400);

  const res2 = makeRes();
  await updateRewardConfig({ user: { id: 'admin' }, body: { pointsToCashNumerator: 500_000, pointsToCashDenominator: 1 } }, res2);
  assert.equal(res2.statusCode, 400);
  assert.match(res2.body.error, /5000 UGX per point/);

  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const res3 = makeRes();
    await updateSubscriptionPriceConfig({ user: { id: 'admin' }, body: { subVideoWeeklyPrice: 200 } }, res3);
    assert.equal(res3.statusCode, 400);

    const resOver = makeRes();
    await updateSubscriptionPriceConfig({ user: { id: 'admin' }, body: { subVideoWeeklyPrice: 5_000_001 } }, resOver);
    assert.equal(resOver.statusCode, 400);
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
});

test('processMtnPayment returns pending=true on post-dispatch timeout (prevents double-spend refund)', async () => {
  axiosPostImpl = async () => {
    const err = new Error('timeout of 20000ms exceeded');
    err.code = 'ECONNABORTED';
    throw err;
  };
  const result = await processMtnPayment({
    amount: 1000,
    phoneNumber: '0770000001',
    userId: 'u-1',
    reason: 'reward',
    referenceId: '55555555-5555-4555-8555-555555555555',
  });
  assert.equal(result.success, false);
  assert.equal(result.pending, true);
  assert.equal(result.reference, '55555555-5555-4555-8555-555555555555');
});

test('processInstantRewardPayment stays PENDING without POST transfer when status check is PENDING, and proceeds on 404 NOT_FOUND', async () => {
  const rqId = '22222222-2222-4222-8222-222222222223';
  const axiosUrls = [];
  axiosGetImpl = async (url) => {
    axiosUrls.push(`GET ${url}`);
    return { data: { status: 'PENDING' } };
  };
  axiosPostImpl = async (url) => {
    axiosUrls.push(`POST ${url}`);
    return { data: {} };
  };
  prismaMock.rewardQuestion.findUnique = mock.fn(async () => ({
    id: rqId,
    userId: 'creator-id',
    text: 'Test?',
    correctAnswer: 'A',
    questionType: 'multiple_choice',
    isInstantReward: true,
    isActive: true,
    isCompleted: false,
    maxWinners: 2,
    winnersCount: 0,
    rewardAmount: 1000,
    expiryTime: null,
  }));
  let lookups = 0;
  prismaMock.instantRewardWinner.findUnique = mock.fn(async () => {
    lookups += 1;
    if (lookups === 1) return null;
    return { id: 'win-1', paymentStatus: 'PENDING', paymentReference: 'ref-pend' };
  });

  const resPending = makeRes();
  await submitRewardQuestionAnswer(
    { params: { id: rqId }, body: { selectedAnswer: 'A' }, user: { id: 'u-win' } },
    resPending,
  );
  assert.equal(resPending.statusCode, 200);
  assert.equal(resPending.body.paymentStatus, 'PENDING');
  assert.equal(axiosUrls.some((u) => u.startsWith('POST ')), false);

  const axiosUrls404 = [];
  axiosGetImpl = async (url) => {
    axiosUrls404.push(`GET ${url}`);
    const err = new Error('not found');
    err.response = { status: 404 };
    throw err;
  };
  axiosPostImpl = async (url) => {
    axiosUrls404.push(`POST ${url}`);
    const err = new Error('timeout');
    err.code = 'ECONNABORTED';
    throw err;
  };
  lookups = 0;
  const res404 = makeRes();
  await submitRewardQuestionAnswer(
    { params: { id: rqId }, body: { selectedAnswer: 'A' }, user: { id: 'u-win' } },
    res404,
  );
  assert.equal(res404.statusCode, 200);
  assert.equal(axiosUrls404.some((u) => u.startsWith('POST https://mtn.test/disbursement/v1_0/transfer')), true);
});

test('initiateDisbursement rejects non-UUID X-Idempotency-Key with 400', async () => {
  const res = makeRes();
  await initiateDisbursement(
    {
      user: { id: 'admin' },
      headers: { 'x-idempotency-key': 'not-a-uuid' },
      body: { amount: 1000, phoneNumber: '0770000001', provider: 'MTN' },
    },
    res,
  );
  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /valid UUID/);
});
