/**
 * Regression tests for createResponse (POST /api/questions/:questionId/responses).
 *
 * Locks the contract the mobile client depends on:
 *  - already-answered (P2002) returns 409 with stable `code: 'ALREADY_RESPONDED'`.
 *  - a successful response carries `rewardEarned` (points credited for answering).
 *  - attribution always comes from req.user.id, never req.body.userId.
 */
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

const QUESTION_ID = '11111111-1111-4111-8111-111111111111';

const prismaMock = {
  question: {
    findUnique: mock.fn(async () => ({ id: QUESTION_ID, rewardAmount: 0, isInstantReward: false, userId: 'owner' })),
  },
  response: {
    create: mock.fn(async () => ({
      id: 'r-new',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      user: { id: 'u-1' },
    })),
  },
  appUser: { update: mock.fn(async () => ({})) },
  $transaction: mock.fn(async (fn) => fn(prismaMock)),
};

mock.module('../lib/prisma.mjs', { exports: { default: prismaMock } });
mock.module('../lib/eventBus.mjs', { exports: { publishEvent: async () => {} } });
mock.module('../lib/queryStrategies.mjs', { exports: { buildOptimizedQuery: () => ({}) } });
mock.module('../lib/ledger.ts', {
  exports: { recordPointsCredit: async () => ({ id: 'ltx-1', idempotencyKey: 'k', replayed: false }) },
});

const { createResponse } = await import('../controllers/questionController.mjs');

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

test('createResponse returns 409 with ALREADY_RESPONDED on duplicate (P2002)', async () => {
  prismaMock.question.findUnique = mock.fn(async () => ({ id: QUESTION_ID, rewardAmount: 0, isInstantReward: false, userId: 'owner' }));
  prismaMock.response.create = mock.fn(async () => {
    const err = new Error('Unique constraint failed');
    err.code = 'P2002';
    throw err;
  });
  prismaMock.$transaction = mock.fn(async (fn) => fn(prismaMock));

  const req = { params: { questionId: QUESTION_ID }, body: { responseText: 'hi', userId: 'spoofed' }, user: { id: 'u-1' } };
  const res = makeRes();
  await createResponse(req, res);

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.success, false);
  assert.equal(res.body.code, 'ALREADY_RESPONDED');
});

test('createResponse succeeds with rewardEarned when a reward applies and uses req.user.id', async () => {
  let createdData = null;
  prismaMock.question.findUnique = mock.fn(async () => ({ id: QUESTION_ID, rewardAmount: 50, isInstantReward: false, userId: 'owner' }));
  prismaMock.response.create = mock.fn(async (args) => {
    createdData = args.data;
    return {
      id: 'r-new',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      user: { id: 'u-1' },
    };
  });
  prismaMock.appUser.update = mock.fn(async () => ({}));
  prismaMock.$transaction = mock.fn(async (fn) => fn(prismaMock));

  const req = { params: { questionId: QUESTION_ID }, body: { responseText: 'a real answer', userId: 'spoofed' }, user: { id: 'u-1' } };
  const res = makeRes();
  await createResponse(req, res);

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.success, true);
  assert.equal(res.body.rewardEarned, 50);
  assert.equal(createdData.userId, 'u-1');
  assert.equal(prismaMock.appUser.update.mock.callCount(), 1);
});
