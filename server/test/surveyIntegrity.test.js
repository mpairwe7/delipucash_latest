/**
 * Phase 1 submission-integrity regression tests — the atomic maxResponses guard.
 */
import test, { mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const prismaMock = {
  survey: {
    findUnique: mock.fn(async () => null),
    updateMany: mock.fn(async () => ({ count: 1 })),
  },
  surveyResponse: {
    findFirst: mock.fn(async () => null),
    create: mock.fn(async () => ({ id: 'resp-1', createdAt: new Date('2026-01-01T00:00:00.000Z') })),
    count: mock.fn(async () => 0),
  },
  appUser: { update: mock.fn(async () => ({})) },
  $transaction: mock.fn(async (fn) => fn(prismaMock)),
};

mock.module('../lib/prisma.mjs', { exports: { default: prismaMock } });
mock.module('../lib/eventBus.mjs', { exports: { publishEvent: async () => {} } });
mock.module('../lib/webhookDispatcher.mjs', { exports: { dispatchWebhooks: async () => {} } });
mock.module('../controllers/notificationController.mjs', { exports: { createNotificationFromTemplateHelper: async () => {} } });
mock.module('../lib/achievementChecker.mjs', { exports: { checkAndUnlockAchievements: async () => {} } });
mock.module('../lib/ledger.ts', {
  exports: { recordPointsCredit: async () => ({ id: 'ltx-1', idempotencyKey: 'k', replayed: false }) },
});
mock.module('../lib/rewardConfig.mjs', {
  exports: {
    getRewardConfig: async () => ({ surveyCompletionPoints: 10, pointsToCashNumerator: 2000, pointsToCashDenominator: 50 }),
    pointsToUgx: (p, c) => Math.floor((p * c.pointsToCashNumerator) / c.pointsToCashDenominator),
  },
});

const { submitSurveyResponse } = await import('../controllers/surveyController.mjs');

function makeRes() {
  return {
    statusCode: 0,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}
const next = (err) => { if (err) throw err; };

const HOUR = 60 * 60 * 1000;
function cappedSurvey(overrides = {}) {
  return {
    id: 's1',
    title: 'Capped survey',
    userId: 'owner',
    maxResponses: 100,
    startDate: new Date(Date.now() - HOUR),
    endDate: new Date(Date.now() + HOUR),
    uploads: [],
    ...overrides,
  };
}

beforeEach(() => {
  prismaMock.survey.findUnique = mock.fn(async () => cappedSurvey());
  prismaMock.survey.updateMany = mock.fn(async () => ({ count: 1 }));
  prismaMock.surveyResponse.findFirst = mock.fn(async () => null);
  prismaMock.surveyResponse.create = mock.fn(async () => ({ id: 'resp-1', createdAt: new Date('2026-01-01T00:00:00.000Z') }));
  prismaMock.surveyResponse.count = mock.fn(async () => 0);
  prismaMock.appUser.update = mock.fn(async () => ({}));
  prismaMock.$transaction = mock.fn(async (fn) => fn(prismaMock));
});

test('the guard carries the cap condition + increment in ONE statement', async () => {
  let captured;
  prismaMock.survey.updateMany = mock.fn(async (args) => { captured = args; return { count: 1 }; });

  const res = makeRes();
  await submitSurveyResponse(
    { params: { surveyId: 's1' }, body: { responses: { q1: 'Yes' } }, user: { id: 'u1' } },
    res, next,
  );

  assert.equal(res.statusCode, 201);
  assert.deepEqual(captured.where, { id: 's1', responsesSubmitted: { lt: 100 } });
  assert.deepEqual(captured.data, { responsesSubmitted: { increment: 1 } });
});

test('cap reached → 410 SURVEY_FULL, no response row, no points', async () => {
  prismaMock.survey.updateMany = mock.fn(async () => ({ count: 0 }));

  const res = makeRes();
  await submitSurveyResponse(
    { params: { surveyId: 's1' }, body: { responses: { q1: 'Yes' } }, user: { id: 'u1' } },
    res, next,
  );

  assert.equal(res.statusCode, 410);
  assert.equal(res.body.code, 'SURVEY_FULL');
  assert.equal(res.body.submitted, false);
  assert.equal(prismaMock.surveyResponse.create.mock.callCount(), 0);
  assert.equal(prismaMock.appUser.update.mock.callCount(), 0);
});

test('a survey without a cap still increments the counter (no lt condition)', async () => {
  prismaMock.survey.findUnique = mock.fn(async () => cappedSurvey({ maxResponses: null }));
  let captured;
  prismaMock.survey.updateMany = mock.fn(async (args) => { captured = args; return { count: 1 }; });

  const res = makeRes();
  await submitSurveyResponse(
    { params: { surveyId: 's1' }, body: { responses: { q1: 'Yes' } }, user: { id: 'u1' } },
    res, next,
  );

  assert.equal(res.statusCode, 201);
  assert.deepEqual(captured.where, { id: 's1' });
  assert.deepEqual(captured.data, { responsesSubmitted: { increment: 1 } });
});

test('duplicate-attempt race (P2002) still returns 409 from inside the guarded transaction', async () => {
  prismaMock.surveyResponse.create = mock.fn(async () => {
    const e = new Error('dup'); e.code = 'P2002'; throw e;
  });

  const res = makeRes();
  await submitSurveyResponse(
    { params: { surveyId: 's1' }, body: { responses: { q1: 'Yes' } }, user: { id: 'u1' } },
    res, next,
  );

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.alreadyAttempted, true);
});

test('points are still credited atomically on success (201 carries the reward fields)', async () => {
  const res = makeRes();
  await submitSurveyResponse(
    { params: { surveyId: 's1' }, body: { responses: { q1: 'Yes' } }, user: { id: 'u1' } },
    res, next,
  );

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.pointsAwarded, 10);
  assert.equal(res.body.cashEquivalent, 400);
  assert.deepEqual(prismaMock.appUser.update.mock.calls[0].arguments[0], {
    where: { id: 'u1' },
    data: { points: { increment: 10 } },
  });
});
