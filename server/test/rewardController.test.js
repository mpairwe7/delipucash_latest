/**
 * Unit tests for real rewardController handlers (redeemRewards, verifyPhone, claimDailyReward).
 */
import crypto from 'node:crypto';
import test, { mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const hashCode = (c) => crypto.createHash('sha256').update(String(c)).digest('hex');

let mtnPayImpl = async ({ referenceId }) => ({ success: true, reference: referenceId });
let airtelPayImpl = async ({ referenceId }) => ({ success: true, reference: referenceId });

const prismaMock = {
  appUser: {
    findUnique: mock.fn(async () => null),
    update: mock.fn(async () => ({})),
    updateMany: mock.fn(async () => ({ count: 1 })),
  },
  reward: {
    findFirst: mock.fn(async () => null),
    findMany: mock.fn(async () => []),
    create: mock.fn(async () => ({})),
    createMany: mock.fn(async () => ({ count: 0 })),
  },
  rewardRedemption: {
    count: mock.fn(async () => 0),
    findFirst: mock.fn(async () => null),
    create: mock.fn(async (args) => ({ id: 'red-1', ...args.data })),
    update: mock.fn(async (args) => ({ id: args.where.id, ...args.data })),
    updateMany: mock.fn(async () => ({ count: 1 })),
  },
  referral: {
    findUnique: mock.fn(async () => null),
  },
  $transaction: mock.fn(async (fn) => fn(prismaMock)),
};

mock.module('../lib/prisma.mjs', { exports: { default: prismaMock } });
mock.module('../lib/rewardConfig.mjs', {
  exports: {
    getRewardConfig: async () => ({
      surveyCompletionPoints: 10,
      pointsToCashNumerator: 2000,
      pointsToCashDenominator: 50,
      minWithdrawalPoints: 50,
    }),
    pointsToUgx: (p, c) => Math.floor((p * c.pointsToCashNumerator) / c.pointsToCashDenominator),
  },
});
mock.module('../lib/eventBus.mjs', { exports: { publishEvent: async () => {} } });
mock.module('../controllers/notificationController.mjs', { exports: { createNotificationFromTemplateHelper: async () => {} } });
mock.module('../lib/achievementChecker.mjs', { exports: { checkAndUnlockAchievements: async () => {} } });
mock.module('../lib/emailService.mjs', { exports: { send2FACode: async () => ({ success: true }) } });
let ledgerCreditReplayed = false;
const ledgerCreditCalls = [];
mock.module('../lib/ledger.ts', {
  exports: {
    recordPointsCredit: async (_tx, args) => {
      ledgerCreditCalls.push(args);
      return { id: 'ltx-credit', idempotencyKey: args?.idempotencyKey ?? 'k', replayed: ledgerCreditReplayed };
    },
    recordWithdrawalHold: async () => ({ id: 'ltx-hold', idempotencyKey: 'k', replayed: false }),
    recordWithdrawalSettlement: async () => ({ id: 'ltx-settle', idempotencyKey: 'k', replayed: false }),
    recordWithdrawalRelease: async () => ({ id: 'ltx-release', idempotencyKey: 'k', replayed: false }),
  },
});
let queueEnabledFlag = false;
const enqueueCalls = [];
mock.module('../lib/payoutQueue.ts', {
  exports: {
    isQueueEnabled: () => queueEnabledFlag,
    enqueueRedemptionPayout: async (id) => {
      enqueueCalls.push(id);
      return { queued: true, messageId: 'msg-1' };
    },
  },
});
mock.module('../controllers/paymentController.mjs', {
  exports: {
    processMtnPayment: (...args) => mtnPayImpl(...args),
    processAirtelPayment: (...args) => airtelPayImpl(...args),
  },
});

const { redeemRewards, verifyPhone, claimDailyReward, getDailyRewardStatus } = await import('../controllers/rewardController.mjs');

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

beforeEach(() => {
  queueEnabledFlag = false;
  enqueueCalls.length = 0;
  ledgerCreditCalls.length = 0;
  ledgerCreditReplayed = false;
  mtnPayImpl = async ({ referenceId }) => ({ success: true, reference: referenceId });
  airtelPayImpl = async ({ referenceId }) => ({ success: true, reference: referenceId });
  prismaMock.appUser.findUnique = mock.fn(async () => ({
    email: 'u@example.com',
    verifiedMomoNumbers: ['256770000001'],
    deletedAt: null,
  }));
  prismaMock.appUser.update = mock.fn(async () => ({ twoFactorAttempts: 1 }));
  prismaMock.appUser.updateMany = mock.fn(async () => ({ count: 1 }));
  prismaMock.reward.findFirst = mock.fn(async () => null);
  prismaMock.reward.findMany = mock.fn(async () => []);
  prismaMock.reward.create = mock.fn(async () => ({}));
  prismaMock.rewardRedemption.count = mock.fn(async () => 0);
  prismaMock.rewardRedemption.findFirst = mock.fn(async () => null);
  prismaMock.rewardRedemption.create = mock.fn(async (args) => ({ id: 'red-1', ...args.data }));
  prismaMock.rewardRedemption.updateMany = mock.fn(async () => ({ count: 1 }));
  prismaMock.referral.findUnique = mock.fn(async () => null);
  prismaMock.$transaction = mock.fn(async (fn) => fn(prismaMock));
});

test('redeemRewards rejects NaN and negative amounts', async () => {
  const resNaN = makeRes();
  await redeemRewards(
    { user: { id: 'u-1' }, body: { pointsToRedeem: 'abc', provider: 'MTN', phoneNumber: '0770000001', type: 'CASH' } },
    resNaN,
  );
  assert.equal(resNaN.statusCode, 400);
  assert.equal(resNaN.body.error, 'INVALID_AMOUNT');

  const resNeg = makeRes();
  await redeemRewards(
    { user: { id: 'u-1' }, body: { pointsToRedeem: -100, provider: 'MTN', phoneNumber: '0770000001', type: 'CASH' } },
    resNeg,
  );
  assert.equal(resNeg.statusCode, 400);
  assert.equal(resNeg.body.error, 'INVALID_AMOUNT');
});

test('redeemRewards rejects provider/phone prefix mismatch', async () => {
  const res = makeRes();
  await redeemRewards(
    { user: { id: 'u-1' }, body: { pointsToRedeem: 50, provider: 'AIRTEL', phoneNumber: '0770000001', type: 'CASH' } },
    res,
  );
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error, 'PROVIDER_PHONE_MISMATCH');
});

test('redeemRewards accepts quiz aliases (points + redemptionType)', async () => {
  const res = makeRes();
  await redeemRewards(
    {
      user: { id: 'u-1' },
      body: { points: 50, provider: 'MTN', phoneNumber: '0770000001', redemptionType: 'CASH', idempotencyKey: 'k-1' },
    },
    res,
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.pointsDeducted, 50);
  assert.equal(res.body.cashValue, 2000);
});

test('redeemRewards fails cleanly when atomic points debit returns count 0', async () => {
  prismaMock.appUser.updateMany = mock.fn(async () => ({ count: 0 }));
  const res = makeRes();
  await redeemRewards(
    { user: { id: 'u-1' }, body: { pointsToRedeem: 50, provider: 'MTN', phoneNumber: '0770000001', type: 'CASH' } },
    res,
  );
  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /insufficient points/i);
  assert.equal(prismaMock.rewardRedemption.create.mock.callCount(), 0);
});

test('redeemRewards keeps redemption PENDING and does not refund on ambiguous provider throw', async () => {
  mtnPayImpl = async () => { throw new Error('ETIMEDOUT'); };
  let capturedStatus = null;
  prismaMock.rewardRedemption.updateMany = mock.fn(async (args) => {
    capturedStatus = args.data.status;
    return { count: 1 };
  });

  const res = makeRes();
  await redeemRewards(
    { user: { id: 'u-1' }, body: { pointsToRedeem: 50, provider: 'MTN', phoneNumber: '0770000001', type: 'CASH' } },
    res,
  );

  assert.equal(res.statusCode, 202);
  assert.equal(capturedStatus, 'PENDING');
  assert.equal(prismaMock.appUser.update.mock.callCount(), 0);
});

test('verifyPhone locks account after 5 failed OTP attempts', async () => {
  prismaMock.appUser.findUnique = mock.fn(async () => ({
    twoFactorCode: hashCode('momo:256770000001:123456'),
    twoFactorCodeExpiry: new Date(Date.now() + 60_000),
    twoFactorAttempts: 4,
    twoFactorLockedUntil: null,
    verifiedMomoNumbers: [],
    deletedAt: null,
  }));
  const updates = [];
  prismaMock.appUser.update = mock.fn(async (args) => {
    updates.push(args.data);
    return { twoFactorAttempts: 5 };
  });

  const res = makeRes();
  await verifyPhone(
    { user: { id: 'u-1' }, body: { phoneNumber: '0770000001', code: '999999' } },
    res,
  );

  assert.equal(res.statusCode, 401);
  assert.equal(updates.length, 2);
  assert.ok(updates[1].twoFactorLockedUntil instanceof Date);
  assert.equal(updates[1].twoFactorCode, null);
});

test('claimDailyReward uses Serializable isolation and prevents double claim', async () => {
  let capturedOpts = null;
  prismaMock.$transaction = mock.fn(async (fn, opts) => {
    capturedOpts = opts;
    return fn(prismaMock);
  });
  prismaMock.reward.findMany = mock.fn(async () => [{ createdAt: new Date() }]);

  const res = makeRes();
  await claimDailyReward({ user: { id: 'u-1' } }, res);

  assert.equal(capturedOpts?.isolationLevel, 'Serializable');
  assert.equal(res.statusCode, 400);
  assert.equal(prismaMock.appUser.update.mock.callCount(), 0);
});

test('redeemRewards replays an existing SUCCESSFUL idempotencyKey even inside the velocity burst window', async () => {
  prismaMock.rewardRedemption.findFirst = mock.fn(async ({ where }) => {
    if (where.idempotencyKey === 'idem-ok') {
      return {
        id: 'red-old',
        status: 'SUCCESSFUL',
        transactionRef: 'tx-old',
        cashValue: 2000,
        provider: 'MTN',
        idempotencyKey: 'idem-ok',
      };
    }
    return { requestedAt: new Date() };
  });
  prismaMock.rewardRedemption.count = mock.fn(async () => 3);

  const res = makeRes();
  await redeemRewards(
    {
      user: { id: 'u-1' },
      body: { pointsToRedeem: 50, provider: 'MTN', phoneNumber: '0770000001', type: 'CASH', idempotencyKey: 'idem-ok' },
    },
    res,
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.transactionRef, 'tx-old');
  assert.equal(res.body.pointsDeducted, 0);
});

test('redeemRewards enqueues payout and returns 202 queued=true when QStash queue mode is active', async () => {
  queueEnabledFlag = true;
  let mtnCalled = false;
  mtnPayImpl = async () => { mtnCalled = true; return { success: true }; };

  const res = makeRes();
  await redeemRewards(
    {
      user: { id: 'u-1' },
      body: { pointsToRedeem: 50, provider: 'MTN', phoneNumber: '0770000001', type: 'CASH' },
    },
    res,
  );
  assert.equal(res.statusCode, 202);
  assert.equal(res.body.queued, true);
  assert.equal(res.body.status, 'PENDING');
  assert.equal(mtnCalled, false);
  assert.deepEqual(enqueueCalls, ['red-1']);
});

test('getDailyRewardStatus counts today when already claimed (day 1 streak)', async () => {
  prismaMock.reward.findMany = mock.fn(async () => [
    { createdAt: new Date() },
  ]);

  const res = makeRes();
  await getDailyRewardStatus({ user: { id: 'u-1' } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.isAvailable, false);
  assert.equal(res.body.currentStreak, 1);
  assert.ok(res.body.nextRewardIn >= 1);
});

test('getDailyRewardStatus computes multi-day consecutive streak and stops at gap', async () => {
  const daysAgo = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);
  let capturedWhere = null;
  prismaMock.reward.findMany = mock.fn(async (args) => {
    capturedWhere = args.where;
    return [
      { createdAt: daysAgo(0) },
      { createdAt: daysAgo(1) },
      { createdAt: daysAgo(2) },
      { createdAt: daysAgo(4) },
    ];
  });

  const res = makeRes();
  await getDailyRewardStatus({ user: { id: 'u-1' } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.isAvailable, false);
  assert.equal(res.body.currentStreak, 3);
  assert.equal(capturedWhere.userEmail, 'u@example.com');
  assert.equal(capturedWhere.description, 'daily_reward');
});

test('getDailyRewardStatus caps unclaimed streakBonus at 100 and returns streak 0 with no prior days', async () => {
  prismaMock.reward.findMany = mock.fn(async () => []);

  const resEmpty = makeRes();
  await getDailyRewardStatus({ user: { id: 'u-1' } }, resEmpty);
  assert.equal(resEmpty.statusCode, 200);
  assert.equal(resEmpty.body.isAvailable, true);
  assert.equal(resEmpty.body.currentStreak, 0);
  assert.equal(resEmpty.body.nextRewardIn, 0);
  assert.equal(resEmpty.body.todayReward, 25);
  assert.equal(resEmpty.body.streakBonus, 0);

  const daysAgo = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);
  prismaMock.reward.findMany = mock.fn(async () =>
    Array.from({ length: 25 }, (_, i) => ({ createdAt: daysAgo(i + 1) })),
  );
  const resCap = makeRes();
  await getDailyRewardStatus({ user: { id: 'u-1' } }, resCap);
  assert.equal(resCap.statusCode, 200);
  assert.equal(resCap.body.isAvailable, true);
  assert.equal(resCap.body.currentStreak, 25);
  assert.equal(resCap.body.streakBonus, 100);
});

test('claimDailyReward stamps Reward.createdAt with the same UTC day as idempotencyKey', async () => {
  let capturedRewardData = null;
  prismaMock.reward.findMany = mock.fn(async () => []);
  prismaMock.reward.create = mock.fn(async ({ data }) => {
    capturedRewardData = data;
    return { id: 'rew-1', ...data };
  });

  const res = makeRes();
  await claimDailyReward({ user: { id: 'u-1' } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.ok(res.body.data.nextRewardIn >= 1);
  assert.ok(capturedRewardData.createdAt instanceof Date);
  const createdDay = capturedRewardData.createdAt.toISOString().slice(0, 10);
  assert.equal(ledgerCreditCalls.length, 1);
  assert.equal(ledgerCreditCalls[0].idempotencyKey, `reward:daily:u-1:${createdDay}`);
});

test('claimDailyReward rejects when a future/post-midnight reward row already exists', async () => {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  prismaMock.reward.findMany = mock.fn(async () => [{ createdAt: tomorrow }]);

  const res = makeRes();
  await claimDailyReward({ user: { id: 'u-1' } }, res);

  assert.equal(res.statusCode, 400);
  assert.equal(ledgerCreditCalls.length, 0);
  assert.equal(prismaMock.reward.create.mock.callCount(), 0);
  assert.equal(prismaMock.appUser.update.mock.callCount(), 0);
});

test('getDailyRewardStatus does not inflate currentStreak when only a future-dated reward exists', async () => {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  prismaMock.reward.findMany = mock.fn(async () => [{ createdAt: tomorrow }]);

  const res = makeRes();
  await getDailyRewardStatus({ user: { id: 'u-1' } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.isAvailable, false);
  assert.equal(res.body.currentStreak, 0);
});

test('claimDailyReward rejects with 400 and skips balance update when ledger credit is replayed', async () => {
  ledgerCreditReplayed = true;
  prismaMock.reward.findMany = mock.fn(async () => []);

  const res = makeRes();
  await claimDailyReward({ user: { id: 'u-1' } }, res);

  assert.equal(res.statusCode, 400);
  assert.equal(prismaMock.appUser.update.mock.callCount(), 0);
});
