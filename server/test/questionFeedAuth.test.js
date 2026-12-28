import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-question-feed-auth';

const QUESTION_ID = '22222222-2222-4222-8222-222222222222';

const prismaMock = {
  appUser: {
    findUnique: mock.fn(async () => null),
  },
  loginSession: {
    findUnique: mock.fn(async () => null),
  },
  question: {
    findMany: mock.fn(async () => []),
    count: mock.fn(async () => 0),
    findUnique: mock.fn(async () => ({
      id: QUESTION_ID,
      text: 'Test question',
      userId: 'owner-1',
      category: 'General',
      rewardAmount: 0,
      isInstantReward: false,
      viewCount: 3,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      _count: { responses: 4, votes: 5 },
      responses: [{ id: 'r-1', responseText: 'Answer', userId: 'u-1' }],
      user: { id: 'owner-1', firstName: 'Grace', lastName: 'Hopper', avatar: null, points: 10 },
    })),
  },
  questionVote: {
    groupBy: mock.fn(async () => [
      { type: 'up', _count: { id: 3 } },
      { type: 'down', _count: { id: 2 } },
    ]),
    findFirst: mock.fn(async () => ({ type: 'up' })),
  },
  response: {
    findFirst: mock.fn(async () => ({ id: 'r-1' })),
  },
};

mock.module('../lib/prisma.mjs', { exports: { default: prismaMock } });
mock.module('../lib/eventBus.mjs', { exports: { publishEvent: async () => {} } });
mock.module('../lib/queryStrategies.mjs', { exports: { buildOptimizedQuery: (_m, opts) => opts } });
mock.module('../lib/ledger.ts', {
  exports: { recordPointsCredit: async () => ({ id: 'ltx-1', idempotencyKey: 'k', replayed: false }) },
});

const { softAuth } = await import('../utils/verifyUser.mjs');
const { getQuestions, getQuestionById } = await import('../controllers/questionController.mjs');

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

test('softAuth passes an expired JWT through with req.user unset', async () => {
  const expiredToken = jwt.sign(
    { id: 'u-expired' },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: -10 }
  );
  const req = { headers: { authorization: `Bearer ${expiredToken}` } };
  let nextCalled = false;
  let nextErr = null;

  await softAuth(req, {}, (err) => {
    nextCalled = true;
    nextErr = err ?? null;
  });

  assert.equal(nextCalled, true);
  assert.equal(nextErr, null);
  assert.equal(req.user, undefined);
  assert.equal(prismaMock.appUser.findUnique.mock.callCount(), 0);
});

test('getQuestions returns empty list for my-activity when req.user is missing', async () => {
  prismaMock.question.findMany.mock.resetCalls();
  prismaMock.question.count.mock.resetCalls();

  const req = { query: { tab: 'my-activity', page: '1', limit: '20' } };
  const res = makeRes();
  await getQuestions(req, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.data, []);
  assert.equal(res.body.pagination.total, 0);
  assert.equal(res.body.pagination.hasMore, false);
  assert.equal(prismaMock.question.findMany.mock.callCount(), 0);
  assert.equal(prismaMock.question.count.mock.callCount(), 0);
});

test('getQuestionById returns vote counts, userHasVoted, userHasResponded, and totalAnswers', async () => {
  const req = { params: { questionId: QUESTION_ID }, user: { id: 'u-1' } };
  const res = makeRes();
  await getQuestionById(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.totalAnswers, 4);
  assert.equal(res.body.data.upvotes, 3);
  assert.equal(res.body.data.downvotes, 2);
  assert.equal(res.body.data.userHasVoted, 'up');
  assert.equal(res.body.data.userHasResponded, true);
});
