/**
 * Regression tests for submitSurveyResponse (POST /api/surveys/:surveyId/responses).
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
mock.module('../lib/rewardConfig.mjs', {
  exports: {
    getRewardConfig: async () => ({
      surveyCompletionPoints: 10,
      pointsToCashNumerator: 2000,
      pointsToCashDenominator: 50,
    }),
    pointsToUgx: (p, c) => Math.floor((p * c.pointsToCashNumerator) / c.pointsToCashDenominator),
  },
});
mock.module('../lib/eventBus.mjs', { exports: { publishEvent: async () => {} } });
mock.module('../lib/webhookDispatcher.mjs', { exports: { dispatchWebhooks: async () => {} } });
mock.module('../controllers/notificationController.mjs', { exports: { createNotificationFromTemplateHelper: async () => {} } });
mock.module('../lib/achievementChecker.mjs', { exports: { checkAndUnlockAchievements: async () => {} } });
mock.module('../lib/ledger.ts', {
  exports: { recordPointsCredit: async () => ({ id: 'ltx-1', idempotencyKey: 'k', replayed: false }) },
});

const { submitSurveyResponse } = await import('../controllers/surveyController.mjs');

function makeRes() {
  return {
    statusCode: 0,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
}
function makeReq({ surveyId = 's1', body = {}, userId = 'u1' } = {}) {
  return { params: { surveyId }, body, user: userId ? { id: userId } : undefined };
}
const next = (err) => { if (err) throw err; };

const HOUR = 60 * 60 * 1000;
function activeSurvey(overrides = {}) {
  return {
    id: 's1',
    title: 'Customer satisfaction',
    userId: 'owner',
    startDate: new Date(Date.now() - HOUR),
    endDate: new Date(Date.now() + HOUR),
    uploads: [],
    ...overrides,
  };
}

beforeEach(() => {
  prismaMock.survey.findUnique = mock.fn(async () => null);
  prismaMock.survey.updateMany = mock.fn(async () => ({ count: 1 }));
  prismaMock.surveyResponse.findFirst = mock.fn(async () => null);
  prismaMock.surveyResponse.create = mock.fn(async () => ({
    id: 'resp-1',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  }));
  prismaMock.surveyResponse.count = mock.fn(async () => 0);
  prismaMock.appUser.update = mock.fn(async () => ({}));
  prismaMock.$transaction = mock.fn(async (fn) => fn(prismaMock));
});

test('401 when the request is unauthenticated', async () => {
  const res = makeRes();
  await submitSurveyResponse(makeReq({ userId: null, body: { responses: { q1: 'Yes' } } }), res, next);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.submitted, false);
});

test('400 when the responses body is empty', async () => {
  const res = makeRes();
  await submitSurveyResponse(makeReq({ body: { responses: {} } }), res, next);
  assert.equal(res.statusCode, 400);
});

test('accepts the legacy "answers" key as well as "responses"', async () => {
  prismaMock.survey.findUnique = mock.fn(async () => activeSurvey());
  const res = makeRes();
  await submitSurveyResponse(makeReq({ body: { answers: { q1: 'Yes' } } }), res, next);
  assert.equal(res.statusCode, 201);
});

test('404 when the survey does not exist', async () => {
  prismaMock.survey.findUnique = mock.fn(async () => null);
  const res = makeRes();
  await submitSurveyResponse(makeReq({ body: { responses: { q1: 'Yes' } } }), res, next);
  assert.equal(res.statusCode, 404);
});

test('400 when the survey has not started yet', async () => {
  prismaMock.survey.findUnique = mock.fn(async () => activeSurvey({ startDate: new Date(Date.now() + HOUR) }));
  const res = makeRes();
  await submitSurveyResponse(makeReq({ body: { responses: { q1: 'Yes' } } }), res, next);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /not started/i);
});

test('410 when the survey has ended', async () => {
  prismaMock.survey.findUnique = mock.fn(async () => activeSurvey({ endDate: new Date(Date.now() - HOUR) }));
  const res = makeRes();
  await submitSurveyResponse(makeReq({ body: { responses: { q1: 'Yes' } } }), res, next);
  assert.equal(res.statusCode, 410);
});

test('409 when the user has already submitted (pre-check)', async () => {
  prismaMock.survey.findUnique = mock.fn(async () => activeSurvey());
  prismaMock.surveyResponse.findFirst = mock.fn(async () => ({ id: 'old', createdAt: new Date('2026-05-01') }));
  const res = makeRes();
  await submitSurveyResponse(makeReq({ body: { responses: { q1: 'Yes' } } }), res, next);
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.alreadyAttempted, true);
  assert.equal(prismaMock.surveyResponse.create.mock.callCount(), 0);
});

test('409 on the unique-constraint race (P2002)', async () => {
  prismaMock.survey.findUnique = mock.fn(async () => activeSurvey());
  prismaMock.$transaction = mock.fn(async () => {
    const err = new Error('Unique constraint failed');
    err.code = 'P2002';
    throw err;
  });
  const res = makeRes();
  await submitSurveyResponse(makeReq({ body: { responses: { q1: 'Yes' } } }), res, next);
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.alreadyAttempted, true);
});

test('400 with missingQuestionIds when a required visible question is unanswered', async () => {
  prismaMock.survey.findUnique = mock.fn(async () =>
    activeSurvey({
      uploads: [
        { id: 'q1', required: true, conditionalLogic: null },
        { id: 'q2', required: true, conditionalLogic: null },
      ],
    }),
  );
  const res = makeRes();
  await submitSurveyResponse(makeReq({ body: { responses: { q1: 'Yes' } } }), res, next);
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body.missingQuestionIds, ['q2']);
});

test('a required question hidden by conditional logic does NOT block submission', async () => {
  prismaMock.survey.findUnique = mock.fn(async () =>
    activeSurvey({
      uploads: [
        { id: 'q1', required: true, conditionalLogic: null },
        {
          id: 'q2',
          required: true,
          conditionalLogic: {
            logicType: 'all',
            rules: [{ sourceQuestionId: 'q1', operator: 'equals', value: 'Yes' }],
          },
        },
      ],
    }),
  );
  const res = makeRes();
  await submitSurveyResponse(makeReq({ body: { responses: { q1: 'No' } } }), res, next);
  assert.equal(res.statusCode, 201);
});

test('conditional rule matches on the submitted option TEXT', async () => {
  prismaMock.survey.findUnique = mock.fn(async () =>
    activeSurvey({
      uploads: [
        { id: 'q1', required: true, conditionalLogic: null },
        {
          id: 'q2',
          required: true,
          conditionalLogic: {
            logicType: 'all',
            rules: [{ sourceQuestionId: 'q1', operator: 'equals', value: 'Yes' }],
          },
        },
      ],
    }),
  );
  const res = makeRes();
  await submitSurveyResponse(makeReq({ body: { responses: { q1: 'Yes' } } }), res, next);
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body.missingQuestionIds, ['q2']);
});

test('201 success returns the reward fields and persists answers verbatim', async () => {
  prismaMock.survey.findUnique = mock.fn(async () =>
    activeSurvey({ uploads: [{ id: 'q1', required: true, conditionalLogic: null }] }),
  );
  const res = makeRes();
  await submitSurveyResponse(makeReq({ body: { responses: { q1: 'Yes', q2: ['Red', 'Blue'] } } }), res, next);

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.success, true);
  assert.equal(res.body.submitted, true);
  assert.equal(res.body.pointsAwarded, 10);
  assert.equal(res.body.cashEquivalent, 400);
  assert.equal(res.body.responseId, 'resp-1');

  const created = prismaMock.surveyResponse.create.mock.calls[0].arguments[0];
  assert.deepEqual(JSON.parse(created.data.responses), { q1: 'Yes', q2: ['Red', 'Blue'] });
  assert.equal(created.data.userId, 'u1');
  assert.equal(created.data.surveyId, 's1');
});

test('credits the fixed reward points to the submitter', async () => {
  prismaMock.survey.findUnique = mock.fn(async () => activeSurvey());
  const res = makeRes();
  await submitSurveyResponse(makeReq({ body: { responses: { q1: 'Yes' } } }), res, next);

  assert.equal(res.statusCode, 201);
  assert.equal(prismaMock.appUser.update.mock.callCount(), 1);
  const update = prismaMock.appUser.update.mock.calls[0].arguments[0];
  assert.deepEqual(update.where, { id: 'u1' });
  assert.deepEqual(update.data, { points: { increment: 10 } });
});
