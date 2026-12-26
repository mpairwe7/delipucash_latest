import crypto from 'node:crypto';
import test, { mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const RED_ID = '55555555-5555-4555-8555-555555555551';
const RED_ID_2 = '55555555-5555-4555-8555-555555555552';
let statusResult = 'NOT_FOUND';
let payResult: { success: boolean; pending?: boolean; reference?: string } = { success: true, reference: 'ref-1' };
const ledgerEvents: string[] = [];
const userUpdates: Array<Record<string, unknown>> = [];
const jobState = new Map<string, { status: string; attempts: number; maxAttempts: number; lastAttemptAt: Date | null; lastError: string | null }>();
let redemptionRow: Record<string, unknown> | null = null;
let paymentCalls = 0;

const prismaMock = {
  rewardRedemption: {
    findUnique: mock.fn(async ({ where }: { where: { id: string } }) => {
      if (redemptionRow && redemptionRow.id === where.id) return redemptionRow;
      return {
        id: where.id,
        userId: 'u-1',
        cashValue: 2000,
        pointsDeducted: 50,
        provider: 'MTN',
        phoneNumber: '256770000001',
        status: 'PENDING',
        transactionRef: 'ref-1',
        attemptCount: 0,
      };
    }),
    findMany: mock.fn(async (): Promise<Array<{ id: string }>> => []),
    update: mock.fn(async () => ({})),
    updateMany: mock.fn(async () => ({ count: 1 })),
  },
  instantRewardWinner: {
    findUnique: mock.fn(async () => null),
    findMany: mock.fn(async (): Promise<Array<{ id: string }>> => []),
    update: mock.fn(async () => ({})),
    updateMany: mock.fn(async () => ({ count: 1 })),
  },
  payment: { findMany: mock.fn(async () => []), updateMany: mock.fn(async () => ({ count: 1 })) },
  appUser: {
    findUnique: mock.fn(async () => ({ id: 'u-1' })),
    update: mock.fn(async (args: Record<string, unknown>) => {
      userUpdates.push(args);
      return {};
    }),
  },
  payoutJob: {
    findUnique: mock.fn(async ({ where }: { where: { kind_targetId: { kind: string; targetId: string } } }) => {
      const k = `${where.kind_targetId.kind}:${where.kind_targetId.targetId}`;
      return jobState.get(k) ?? { status: 'QUEUED', attempts: 0, maxAttempts: 5, lastAttemptAt: null, lastError: null };
    }),
    upsert: mock.fn(async ({ where, create }: { where: { kind_targetId: { kind: string; targetId: string } }; create: { status: string; attempts: number; maxAttempts: number } }) => {
      const k = `${where.kind_targetId.kind}:${where.kind_targetId.targetId}`;
      if (!jobState.has(k)) {
        jobState.set(k, { status: create.status, attempts: create.attempts, maxAttempts: create.maxAttempts, lastAttemptAt: null, lastError: null });
      }
      return jobState.get(k);
    }),
    updateMany: mock.fn(async ({ where, data }: { where: { kind: string; targetId: string; OR?: Array<{ status: string }> }; data: { status: string; lastAttemptAt: Date } }) => {
      const k = `${where.kind}:${where.targetId}`;
      const existing = jobState.get(k);
      if (!existing) return { count: 0 };
      const allowed = existing.status === 'QUEUED';
      if (!allowed) return { count: 0 };
      existing.status = data.status;
      existing.attempts += 1;
      existing.lastAttemptAt = data.lastAttemptAt;
      return { count: 1 };
    }),
    update: mock.fn(async ({ where, data }: { where: { kind_targetId: { kind: string; targetId: string } }; data: { status?: string; lastError?: string | null } }) => {
      const k = `${where.kind_targetId.kind}:${where.kind_targetId.targetId}`;
      const existing = jobState.get(k);
      if (existing) {
        if (data.status !== undefined) existing.status = data.status;
        if (data.lastError !== undefined) existing.lastError = data.lastError;
      }
      return existing ?? {};
    }),
  },
  $transaction: mock.fn(async (fn: (tx: unknown) => unknown) => fn(prismaMock)),
};

mock.module('../lib/prisma.mjs', { exports: { default: prismaMock } });
mock.module('../lib/eventBus.mjs', { exports: { publishEvent: async () => {} } });
mock.module('../controllers/notificationController.mjs', { exports: { createNotificationFromTemplateHelper: async () => {} } });
mock.module('../lib/achievementChecker.mjs', { exports: { checkAndUnlockAchievements: async () => {} } });
mock.module('../controllers/rewardController.mjs', { exports: { qualifyReferralOnFirstRedemption: async () => {} } });
mock.module('../lib/ledger.ts', {
  exports: {
    recordWithdrawalSettlement: async () => { ledgerEvents.push('settle'); },
    recordWithdrawalRelease: async () => { ledgerEvents.push('release'); },
  },
});
mock.module('../controllers/paymentController.mjs', {
  exports: {
    processMtnPayment: async () => { paymentCalls += 1; return payResult; },
    processAirtelPayment: async () => { paymentCalls += 1; return payResult; },
    checkMtnDisbursementStatus: async () => statusResult,
    checkAirtelDisbursementStatus: async () => statusResult,
    checkMtnCollectionStatus: async () => 'PENDING',
    checkAirtelCollectionStatus: async () => 'PENDING',
  },
});

const { verifyInternalJobAuth } = await import('../lib/payoutQueue.ts');
const { handlePayoutJob, handleReconcileSweep } = await import('../controllers/internalJobController.ts');

function signQStashJwt(signingKey: string, url: string, body: string): string {
  const bodyHash = crypto.createHash('sha256').update(body).digest('base64url');
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({
    iss: 'Upstash',
    sub: url,
    nbf: now - 5,
    exp: now + 60,
    body: bodyHash,
  })).toString('base64url');
  const sig = crypto.createHmac('sha256', signingKey).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${sig}`;
}

function makeRes() {
  return {
    statusCode: 200,
    body: null as Record<string, unknown> | null,
    status(c: number) { this.statusCode = c; return this; },
    json(b: Record<string, unknown>) { this.body = b; return this; },
  };
}

beforeEach(() => {
  statusResult = 'NOT_FOUND';
  payResult = { success: true, reference: 'ref-1' };
  ledgerEvents.length = 0;
  userUpdates.length = 0;
  jobState.clear();
  redemptionRow = null;
  paymentCalls = 0;
  delete process.env.CRON_SECRET;
  delete process.env.QSTASH_CURRENT_SIGNING_KEY;
  delete process.env.QSTASH_NEXT_SIGNING_KEY;
  delete process.env.QSTASH_TOKEN;
  delete process.env.SERVER_URL;
  prismaMock.appUser.update = mock.fn(async (args: Record<string, unknown>) => {
    userUpdates.push(args);
    return {};
  });
  prismaMock.rewardRedemption.updateMany = mock.fn(async () => ({ count: 1 }));
});

test('verifyInternalJobAuth fails closed when secrets are unconfigured and verifies CRON_SECRET', async () => {
  const unconfigured = await verifyInternalJobAuth({
    headers: {},
    body: {},
    originalUrl: '/api/internal/jobs/payout',
    path: '/payout',
  });
  assert.equal(unconfigured.ok, false);

  process.env.CRON_SECRET = 'super-secret-cron-token-123';
  const bad = await verifyInternalJobAuth({
    headers: { authorization: 'Bearer wrong' },
    body: {},
    originalUrl: '/api/internal/jobs/payout',
    path: '/payout',
  });
  assert.equal(bad.ok, false);

  const ok = await verifyInternalJobAuth({
    headers: { authorization: 'Bearer super-secret-cron-token-123' },
    body: {},
    originalUrl: '/api/internal/jobs/payout',
    path: '/payout',
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.source, 'cron');
});

test('verifyInternalJobAuth binds QStash signature to url, requires rawBody on POST, and supports bodyless GET', async () => {
  const signingKey = 'sig-key-for-qstash-test-1234567890';
  process.env.QSTASH_CURRENT_SIGNING_KEY = signingKey;
  process.env.SERVER_URL = 'https://api.example.com';

  const rawBody = JSON.stringify({ kind: 'REDEMPTION', targetId: RED_ID });
  const token = signQStashJwt(signingKey, 'https://api.example.com/api/internal/jobs/payout', rawBody);

  const ok = await verifyInternalJobAuth({
    method: 'POST',
    headers: { 'upstash-signature': token },
    rawBody: Buffer.from(rawBody, 'utf8'),
    body: JSON.parse(rawBody),
    originalUrl: '/api/internal/jobs/payout',
    path: '/payout',
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.source, 'qstash');

  const wrongUrl = await verifyInternalJobAuth({
    method: 'POST',
    headers: { 'upstash-signature': token },
    rawBody: Buffer.from(rawBody, 'utf8'),
    originalUrl: '/api/internal/jobs/reconcile-one',
    path: '/reconcile-one',
  });
  assert.equal(wrongUrl.ok, false);

  const missingRaw = await verifyInternalJobAuth({
    method: 'POST',
    headers: { 'upstash-signature': token },
    body: JSON.parse(rawBody),
    originalUrl: '/api/internal/jobs/payout',
    path: '/payout',
  });
  assert.equal(missingRaw.ok, false);
  assert.equal(missingRaw.reason, 'missing_raw_body');

  const getToken = signQStashJwt(signingKey, 'https://api.example.com/api/internal/jobs/reconcile-sweep', '');
  const okGet = await verifyInternalJobAuth({
    method: 'GET',
    headers: { 'upstash-signature': getToken },
    originalUrl: '/api/internal/jobs/reconcile-sweep',
    path: '/reconcile-sweep',
  });
  assert.equal(okGet.ok, true);
  assert.equal(okGet.source, 'qstash');
});

test('handlePayoutJob settles ledger on SUCCESSFUL, releases on FAILED, and short-circuits provider FAILED', async () => {
  const resOk = makeRes();
  await handlePayoutJob(
    { body: { kind: 'REDEMPTION', targetId: RED_ID } } as unknown as Parameters<typeof handlePayoutJob>[0],
    resOk as unknown as Parameters<typeof handlePayoutJob>[1],
    () => {},
  );
  assert.equal(resOk.statusCode, 200);
  assert.equal(resOk.body?.status, 'SUCCESSFUL');
  assert.deepEqual(ledgerEvents, ['settle']);
  assert.equal(prismaMock.appUser.update.mock.callCount(), 0);

  jobState.clear();
  ledgerEvents.length = 0;
  payResult = { success: false, pending: false, reference: 'ref-1' };
  const resFail = makeRes();
  await handlePayoutJob(
    { body: { kind: 'REDEMPTION', targetId: RED_ID } } as unknown as Parameters<typeof handlePayoutJob>[0],
    resFail as unknown as Parameters<typeof handlePayoutJob>[1],
    () => {},
  );
  assert.equal(resFail.statusCode, 200);
  assert.equal(resFail.body?.status, 'FAILED');
  assert.deepEqual(ledgerEvents, ['release']);
  assert.equal(userUpdates.length, 1);
  assert.deepEqual(userUpdates[0]?.data, { points: { increment: 50 } });

  jobState.clear();
  ledgerEvents.length = 0;
  paymentCalls = 0;
  statusResult = 'FAILED';
  const resShort = makeRes();
  await handlePayoutJob(
    { body: { kind: 'REDEMPTION', targetId: RED_ID } } as unknown as Parameters<typeof handlePayoutJob>[0],
    resShort as unknown as Parameters<typeof handlePayoutJob>[1],
    () => {},
  );
  assert.equal(resShort.body?.status, 'FAILED');
  assert.equal(paymentCalls, 0);
  assert.deepEqual(ledgerEvents, ['release']);
});

test('handlePayoutJob skips concurrent worker via CAS lease, refunds on unknown provider, and dead-letters at maxAttempts', async () => {
  jobState.set(`REDEMPTION:${RED_ID}`, {
    status: 'PROCESSING',
    attempts: 1,
    maxAttempts: 5,
    lastAttemptAt: new Date(),
    lastError: null,
  });
  const resSkip = makeRes();
  await handlePayoutJob(
    { body: { kind: 'REDEMPTION', targetId: RED_ID } } as unknown as Parameters<typeof handlePayoutJob>[0],
    resSkip as unknown as Parameters<typeof handlePayoutJob>[1],
    () => {},
  );
  assert.equal(resSkip.body?.skipped, true);
  assert.equal(resSkip.body?.status, 'PROCESSING');
  assert.equal(paymentCalls, 0);

  jobState.clear();
  redemptionRow = {
    id: RED_ID,
    userId: 'u-1',
    cashValue: 2000,
    pointsDeducted: 50,
    provider: 'UNKNOWN',
    phoneNumber: '12345',
    status: 'PENDING',
    transactionRef: 'ref-bad',
    attemptCount: 0,
  };
  const resBadProv = makeRes();
  await handlePayoutJob(
    { body: { kind: 'REDEMPTION', targetId: RED_ID } } as unknown as Parameters<typeof handlePayoutJob>[0],
    resBadProv as unknown as Parameters<typeof handlePayoutJob>[1],
    () => {},
  );
  assert.equal(resBadProv.body?.status, 'FAILED');
  assert.deepEqual(ledgerEvents, ['release']);

  redemptionRow = null;
  statusResult = 'PENDING';
  jobState.set(`REDEMPTION:${RED_ID}`, {
    status: 'QUEUED',
    attempts: 4,
    maxAttempts: 5,
    lastAttemptAt: null,
    lastError: null,
  });
  const resDead = makeRes();
  await handlePayoutJob(
    { body: { kind: 'REDEMPTION', targetId: RED_ID } } as unknown as Parameters<typeof handlePayoutJob>[0],
    resDead as unknown as Parameters<typeof handlePayoutJob>[1],
    () => {},
  );
  assert.equal(resDead.body?.status, 'PENDING');
  assert.equal(jobState.get(`REDEMPTION:${RED_ID}`)?.status, 'DEAD_LETTER');
});

test('handleReconcileSweep isolates per-item errors and completes remaining items', async () => {
  prismaMock.rewardRedemption.findMany = mock.fn(async () => [{ id: RED_ID }, { id: RED_ID_2 }]);
  const origFindUnique = prismaMock.rewardRedemption.findUnique;
  prismaMock.rewardRedemption.findUnique = mock.fn(async ({ where }: { where: { id: string } }) => {
    if (where.id === RED_ID) throw new Error('boom');
    return origFindUnique({ where });
  });
  statusResult = 'SUCCESSFUL';

  const res = makeRes();
  await handleReconcileSweep(
    {} as Parameters<typeof handleReconcileSweep>[0],
    res as unknown as Parameters<typeof handleReconcileSweep>[1],
    () => {},
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body?.errors, 1);
  assert.equal(res.body?.redemptionsChecked, 1);
  prismaMock.rewardRedemption.findUnique = origFindUnique;
});
