/**
 * Phase 1 security regression tests for AdController.
 */
import test, { mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const prismaMock = {
  ad: {
    findUnique: mock.fn(async () => null),
    update: mock.fn(async (args) => ({ id: 'ad-1', ...args.data })),
    updateMany: mock.fn(async () => ({ count: 1 })),
    delete: mock.fn(async () => ({})),
  },
  appUser: {
    findUnique: mock.fn(async () => ({ role: 'USER' })),
  },
};

mock.module('../lib/prisma.mjs', { exports: { default: prismaMock } });

const { trackAdImpression, updateAd, deleteAd } = await import('../controllers/AdController.mjs');

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

const servableCpmAd = {
  id: 'ad-1', userId: 'owner', pricingModel: 'cpm', bidAmount: 1000,
  totalBudget: 100, amountSpent: 0, isActive: true, status: 'approved',
};

beforeEach(() => {
  prismaMock.ad.findUnique = mock.fn(async () => null);
  prismaMock.ad.updateMany = mock.fn(async () => ({ count: 1 }));
  prismaMock.ad.update = mock.fn(async (args) => ({ id: 'ad-1', ...args.data }));
  prismaMock.ad.delete = mock.fn(async () => ({}));
  prismaMock.appUser.findUnique = mock.fn(async () => ({ role: 'USER' }));
});

test('trackAdImpression charges atomically with a budget ceiling + servable guard', async () => {
  prismaMock.ad.findUnique = mock.fn(async () => ({ ...servableCpmAd }));
  let captured;
  prismaMock.ad.updateMany = mock.fn(async (args) => { captured = args; return { count: 1 }; });

  const res = makeRes();
  await trackAdImpression({ params: { adId: 'ad-1' }, body: {} }, res, () => {});

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(captured.where.id, 'ad-1');
  assert.equal(captured.where.isActive, true);
  assert.equal(captured.where.status, 'approved');
  assert.deepEqual(captured.where.amountSpent, { lte: 99 });
  assert.equal(Array.isArray(captured.where.AND), true);
  assert.deepEqual(captured.data.impressions, { increment: 1 });
  assert.deepEqual(captured.data.amountSpent, { increment: 1 });
});

test('trackAdImpression auto-pauses when the budget is exhausted', async () => {
  prismaMock.ad.findUnique = mock.fn(async () => ({ ...servableCpmAd, amountSpent: 100 }));
  let pauseArgs;
  prismaMock.ad.updateMany = mock.fn(async (args) => {
    if (args.data?.status === 'completed') { pauseArgs = args; return { count: 1 }; }
    return { count: 0 };
  });

  const res = makeRes();
  await trackAdImpression({ params: { adId: 'ad-1' }, body: {} }, res, () => {});

  assert.equal(res.body.success, false);
  assert.equal(res.body.message, 'Budget exhausted');
  assert.equal(pauseArgs.data.status, 'completed');
  assert.equal(pauseArgs.data.isActive, false);
});

test('trackAdImpression returns 409 when the ad is not servable (and does not overspend)', async () => {
  prismaMock.ad.findUnique = mock.fn(async () => ({ ...servableCpmAd, amountSpent: 0 }));
  prismaMock.ad.updateMany = mock.fn(async () => ({ count: 0 }));

  const res = makeRes();
  await trackAdImpression({ params: { adId: 'ad-1' }, body: {} }, res, () => {});

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.success, false);
  assert.equal(res.body.message, 'Ad not servable');
});

test('trackAdImpression 404s for a missing ad', async () => {
  prismaMock.ad.findUnique = mock.fn(async () => null);
  const res = makeRes();
  await trackAdImpression({ params: { adId: 'missing' }, body: {} }, res, () => {});
  assert.equal(res.statusCode, 404);
});

test('updateAd rejects a non-owner with 403', async () => {
  prismaMock.ad.findUnique = mock.fn(async () => ({ id: 'ad-1', userId: 'owner' }));
  prismaMock.appUser.findUnique = mock.fn(async () => ({ role: 'USER' }));

  const res = makeRes();
  await updateAd(
    { params: { adId: 'ad-1' }, body: { title: 'hijack' }, user: { id: 'attacker' } },
    res, () => {},
  );

  assert.equal(res.statusCode, 403);
  assert.equal(prismaMock.ad.update.mock.callCount(), 0);
});

test('updateAd whitelists fields — owner cannot self-approve or reset spend', async () => {
  prismaMock.ad.findUnique = mock.fn(async () => ({ id: 'ad-1', userId: 'owner' }));
  let captured;
  prismaMock.ad.update = mock.fn(async (args) => { captured = args; return { id: 'ad-1' }; });

  const res = makeRes();
  await updateAd(
    {
      params: { adId: 'ad-1' },
      body: { title: 'New title', status: 'approved', amountSpent: 0, isActive: true, clicks: 9999 },
      user: { id: 'owner' },
    },
    res, () => {},
  );

  assert.equal(res.statusCode, 200);
  assert.equal(captured.data.title, 'New title');
  assert.equal(captured.data.status, undefined);
  assert.equal(captured.data.amountSpent, undefined);
  assert.equal(captured.data.isActive, undefined);
  assert.equal(captured.data.clicks, undefined);
});

test('deleteAd rejects a non-owner with 403', async () => {
  prismaMock.ad.findUnique = mock.fn(async () => ({ id: 'ad-1', userId: 'owner' }));
  prismaMock.appUser.findUnique = mock.fn(async () => ({ role: 'USER' }));

  const res = makeRes();
  await deleteAd({ params: { adId: 'ad-1' }, user: { id: 'attacker' } }, res, () => {});

  assert.equal(res.statusCode, 403);
  assert.equal(prismaMock.ad.delete.mock.callCount(), 0);
});

test('admin/moderator may update an ad they do not own', async () => {
  prismaMock.ad.findUnique = mock.fn(async () => ({ id: 'ad-1', userId: 'owner' }));
  prismaMock.appUser.findUnique = mock.fn(async () => ({ role: 'MODERATOR' }));
  prismaMock.ad.update = mock.fn(async (args) => ({ id: 'ad-1', ...args.data }));

  const res = makeRes();
  await updateAd(
    { params: { adId: 'ad-1' }, body: { title: 'moderated' }, user: { id: 'mod' } },
    res, () => {},
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
});
