/**
 * Phase 2 revenue-integrity regression tests for AdController.
 */
import test, { mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const txMock = {
  adImpression: { create: mock.fn(async () => ({})) },
  adClick: { create: mock.fn(async () => ({})) },
  ad: { updateMany: mock.fn(async () => ({ count: 1 })) },
};
const prismaMock = {
  ad: {
    findUnique: mock.fn(async () => null),
    findMany: mock.fn(async () => []),
    count: mock.fn(async () => 0),
    updateMany: mock.fn(async () => ({ count: 1 })),
  },
  adImpression: { create: mock.fn(async () => ({})) },
  adClick: { create: mock.fn(async () => ({})) },
  $transaction: mock.fn(async (fn) => fn(txMock)),
};

mock.module('../lib/prisma.mjs', { exports: { default: prismaMock } });

const { trackAdImpression, getAllAds } = await import('../controllers/AdController.mjs');

function makeRes() {
  return {
    statusCode: 200, body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

const servableCpmAd = {
  id: 'ad-1', pricingModel: 'cpm', bidAmount: 1000, totalBudget: 100, amountSpent: 0,
  dailyBudgetLimit: null, dailySpend: 0, dailySpendDate: null, isActive: true, status: 'approved',
};

beforeEach(() => {
  prismaMock.ad.findUnique = mock.fn(async () => ({ ...servableCpmAd }));
  prismaMock.ad.findMany = mock.fn(async () => []);
  prismaMock.ad.count = mock.fn(async () => 0);
  prismaMock.$transaction = mock.fn(async (fn) => fn(txMock));
  txMock.adImpression.create = mock.fn(async () => ({}));
  txMock.ad.updateMany = mock.fn(async () => ({ count: 1 }));
});

test('a first impression logs a deduped event row + counts, attributed to the TOKEN user', async () => {
  let captured;
  txMock.adImpression.create = mock.fn(async (args) => { captured = args; return {}; });

  const res = makeRes();
  await trackAdImpression(
    {
      params: { adId: 'ad-1' },
      body: { eventId: 'evt-1', wasVisible: true, viewportPercentage: 75, userId: 'SPOOFED', placement: 'question' },
      user: { id: 'real-user' },
      headers: { 'user-agent': 'node-test' },
      ip: '1.2.3.4',
    },
    res, () => {},
  );

  assert.equal(res.body.success, true);
  assert.equal(captured.data.eventId, 'evt-1');
  assert.equal(captured.data.userId, 'real-user');
  assert.equal(captured.data.viewable, true);
  assert.equal(captured.data.viewportPercentage, 75);
  assert.equal(captured.data.placement, 'question');
});

test('a duplicate eventId is idempotent — counter is NOT incremented again', async () => {
  txMock.adImpression.create = mock.fn(async () => { const e = new Error('dup'); e.code = 'P2002'; throw e; });
  const updateManySpy = mock.fn(async () => ({ count: 1 }));
  txMock.ad.updateMany = updateManySpy;

  const res = makeRes();
  await trackAdImpression(
    { params: { adId: 'ad-1' }, body: { eventId: 'evt-dup' }, user: {}, headers: {}, ip: '1.2.3.4' },
    res, () => {},
  );

  assert.equal(res.body.success, true);
  assert.equal(res.body.duplicate, true);
  assert.equal(updateManySpy.mock.callCount(), 0);
});

test('daily budget cap returns 429 when the day spend + cost exceeds the limit', async () => {
  prismaMock.ad.findUnique = mock.fn(async () => ({
    ...servableCpmAd, dailyBudgetLimit: 0.5, dailySpend: 0.5, dailySpendDate: new Date(),
  }));

  const res = makeRes();
  await trackAdImpression(
    { params: { adId: 'ad-1' }, body: { eventId: 'e' }, user: {}, headers: {}, ip: '' },
    res, () => {},
  );

  assert.equal(res.statusCode, 429);
  assert.equal(res.body.message, 'Daily budget reached');
});

test('getAllAds filters to active + approved + in-window', async () => {
  let whereCaptured;
  prismaMock.ad.findMany = mock.fn(async (args) => { whereCaptured = args.where; return []; });

  const res = makeRes();
  await getAllAds({ query: {} }, res, () => {});

  assert.equal(whereCaptured.isActive, true);
  assert.equal(whereCaptured.status, 'approved');
  assert.equal(Array.isArray(whereCaptured.AND), true);
});

test('getAllAds clamps limit/offset and rejects invalid type or placement', async () => {
  let argsCaptured;
  prismaMock.ad.findMany = mock.fn(async (args) => { argsCaptured = args; return []; });

  const badType = makeRes();
  await getAllAds({ query: { type: 'video' } }, badType, () => {});
  assert.equal(badType.statusCode, 400);

  const badPlacement = makeRes();
  await getAllAds({ query: { placement: 'mars' } }, badPlacement, () => {});
  assert.equal(badPlacement.statusCode, 400);

  const clamped = makeRes();
  await getAllAds({ query: { limit: '999', offset: '-10' } }, clamped, () => {});
  assert.equal(clamped.statusCode, 200);
  assert.equal(argsCaptured.take, 100);
  assert.equal(argsCaptured.skip, 0);
  assert.equal(clamped.body.pagination.limit, 100);
  assert.equal(clamped.body.pagination.offset, 0);
});
