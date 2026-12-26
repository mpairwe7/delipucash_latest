/**
 * Phase 1 security regression tests for surveyController + surveyAccess.
 */
import test, { mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as realR2 from '../lib/r2.mjs';

const prismaMock = {
  survey: {
    findUnique: mock.fn(async () => null),
    update: mock.fn(async (args) => ({ id: 's1', userId: 'owner', ...args.data })),
    updateMany: mock.fn(async () => ({ count: 1 })),
    delete: mock.fn(async () => ({})),
    findMany: mock.fn(async () => []),
  },
  uploadSurvey: {
    update: mock.fn(async () => ({})),
    updateMany: mock.fn(async () => ({ count: 1 })),
    create: mock.fn(async () => ({})),
    deleteMany: mock.fn(async () => ({ count: 0 })),
    findMany: mock.fn(async () => []),
  },
  surveyResponse: {
    findFirst: mock.fn(async () => null),
    count: mock.fn(async () => 0),
  },
  surveyFileUpload: { findMany: mock.fn(async () => []) },
  appUser: { findUnique: mock.fn(async () => ({ role: 'USER' })), update: mock.fn(async () => ({})) },
  payment: { findFirst: mock.fn(async () => null) },
  notification: { findFirst: mock.fn(async () => null) },
  $transaction: mock.fn(async (arg) => (Array.isArray(arg) ? Promise.all(arg) : arg(prismaMock))),
};

mock.module('../lib/prisma.mjs', { exports: { default: prismaMock } });
mock.module('../lib/eventBus.mjs', { exports: { publishEvent: async () => {} } });
mock.module('../lib/webhookDispatcher.mjs', { exports: { dispatchWebhooks: async () => {} } });
mock.module('../controllers/notificationController.mjs', { exports: { createNotificationFromTemplateHelper: async () => {} } });
mock.module('../lib/achievementChecker.mjs', { exports: { checkAndUnlockAchievements: async () => {} } });
mock.module('../lib/rewardConfig.mjs', {
  exports: {
    getRewardConfig: async () => ({ surveyCompletionPoints: 10, pointsToCashNumerator: 2000, pointsToCashDenominator: 50 }),
    pointsToUgx: () => 400,
  },
});

let deleteFileMock = mock.fn(async () => true);
mock.module('../lib/r2.mjs', { exports: { ...realR2, deleteFile: (...args) => deleteFileMock(...args) } });

const { updateSurvey, deleteSurvey } = await import('../controllers/surveyController.mjs');
const { requireSurveyCreatorAccess } = await import('../utils/surveyAccess.mjs');

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

const HOUR = 60 * 60 * 1000;
const ownedSurvey = {
  userId: 'owner',
  startDate: new Date(Date.now() - HOUR),
  endDate: new Date(Date.now() + HOUR),
};

beforeEach(() => {
  prismaMock.survey.findUnique = mock.fn(async () => ({ ...ownedSurvey }));
  prismaMock.survey.update = mock.fn(async (args) => ({ id: 's1', userId: 'owner', ...args.data }));
  prismaMock.survey.delete = mock.fn(async () => ({}));
  prismaMock.uploadSurvey.updateMany = mock.fn(async () => ({ count: 1 }));
  prismaMock.uploadSurvey.create = mock.fn(async () => ({}));
  prismaMock.uploadSurvey.deleteMany = mock.fn(async () => ({ count: 0 }));
  prismaMock.uploadSurvey.findMany = mock.fn(async () => []);
  prismaMock.surveyResponse.count = mock.fn(async () => 0);
  prismaMock.surveyFileUpload.findMany = mock.fn(async () => []);
  prismaMock.appUser.findUnique = mock.fn(async () => ({ role: 'USER' }));
  prismaMock.appUser.update = mock.fn(async () => ({}));
  prismaMock.payment.findFirst = mock.fn(async () => null);
  prismaMock.$transaction = mock.fn(async (arg) => (Array.isArray(arg) ? Promise.all(arg) : arg(prismaMock)));
  deleteFileMock = mock.fn(async () => true);
});

test('updateSurvey rejects a non-owner with 403 and never writes', async () => {
  const res = makeRes();
  await updateSurvey(
    { params: { surveyId: 's1' }, body: { title: 'hacked' }, user: { id: 'intruder' } },
    res, () => {},
  );
  assert.equal(res.statusCode, 403);
  assert.equal(prismaMock.survey.update.mock.callCount(), 0);
});

test('question updates are SCOPED to the owned survey — foreign ids → 400, rolled back', async () => {
  let captured;
  prismaMock.uploadSurvey.updateMany = mock.fn(async (args) => {
    captured = args;
    return { count: 0 };
  });

  const res = makeRes();
  await updateSurvey(
    {
      params: { surveyId: 's1' },
      body: { questions: [{ id: 'someone-elses-question', text: 'pwn', type: 'text', options: [] }] },
      user: { id: 'owner' },
    },
    res, () => {},
  );

  assert.deepEqual(captured.where, { id: 'someone-elses-question', surveyId: 's1' });
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, 'UNKNOWN_QUESTION_IDS');
  assert.deepEqual(res.body.ids, ['someone-elses-question']);
});

test('structural edits are locked once responses exist (409 EDIT_LOCKED)', async () => {
  prismaMock.surveyResponse.count = mock.fn(async () => 5);

  const res = makeRes();
  await updateSurvey(
    {
      params: { surveyId: 's1' },
      body: { questions: [{ id: 'q1', text: 'changed', type: 'text', options: [] }] },
      user: { id: 'owner' },
    },
    res, () => {},
  );

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.code, 'EDIT_LOCKED');
  assert.equal(prismaMock.uploadSurvey.updateMany.mock.callCount(), 0);
});

test('metadata-only edits stay allowed when responses exist', async () => {
  prismaMock.surveyResponse.count = mock.fn(async () => 5);

  const res = makeRes();
  await updateSurvey(
    { params: { surveyId: 's1' }, body: { title: 'New title' }, user: { id: 'owner' } },
    res, () => {},
  );

  assert.equal(res.statusCode, 200);
});

test('single-sided endDate update validates against the EXISTING startDate', async () => {
  const res = makeRes();
  await updateSurvey(
    {
      params: { surveyId: 's1' },
      body: { endDate: new Date(Date.now() - 2 * HOUR).toISOString() },
      user: { id: 'owner' },
    },
    res, () => {},
  );

  assert.equal(res.statusCode, 400);
  assert.equal(prismaMock.survey.update.mock.callCount(), 0);
});

test('updateSurvey validates conditional logic against the merged question list', async () => {
  prismaMock.uploadSurvey.findMany = mock.fn(async () => [{ id: 'q1', conditionalLogic: null }]);

  const res = makeRes();
  await updateSurvey(
    {
      params: { surveyId: 's1' },
      body: {
        questions: [{
          id: 'q1', text: 'Edited', type: 'text', options: [],
          conditionalLogic: { logicType: 'all', rules: [{ sourceQuestionId: 'q_GONE', operator: 'equals', value: 'Yes' }] },
        }],
      },
      user: { id: 'owner' },
    },
    res, () => {},
  );

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.message, 'Invalid conditional logic');
  assert.equal(prismaMock.uploadSurvey.updateMany.mock.callCount(), 0);
});

test('question types are validated and legacy aliases normalize (multiple_choice → radio)', async () => {
  let captured;
  prismaMock.uploadSurvey.updateMany = mock.fn(async (args) => { captured = args; return { count: 1 }; });

  const res = makeRes();
  await updateSurvey(
    {
      params: { surveyId: 's1' },
      body: { questions: [{ id: 'q1', text: 'Pick one', type: 'multiple_choice', options: ['A'] }] },
      user: { id: 'owner' },
    },
    res, () => {},
  );
  assert.equal(res.statusCode, 200);
  assert.equal(captured.data.type, 'radio');

  const res2 = makeRes();
  await updateSurvey(
    { params: { surveyId: 's1' }, body: { questions: [{ id: 'q1', text: 'x', type: 'hologram' }] }, user: { id: 'owner' } },
    res2, () => {},
  );
  assert.equal(res2.statusCode, 400);
});

test('deleteSurvey rejects a non-owner with 403', async () => {
  const res = makeRes();
  await deleteSurvey({ params: { surveyId: 's1' }, user: { id: 'intruder' } }, res, () => {});
  assert.equal(res.statusCode, 403);
  assert.equal(prismaMock.survey.delete.mock.callCount(), 0);
});

test('deleteSurvey refuses when responses exist (409, nothing deleted)', async () => {
  prismaMock.surveyResponse.count = mock.fn(async () => 3);

  const res = makeRes();
  await deleteSurvey({ params: { surveyId: 's1' }, user: { id: 'owner' } }, res, () => {});

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.code, 'SURVEY_HAS_RESPONSES');
  assert.equal(prismaMock.$transaction.mock.callCount(), 0);
  assert.equal(prismaMock.uploadSurvey.deleteMany.mock.callCount(), 0);
  assert.equal(deleteFileMock.mock.callCount(), 0);
});

test('zero-response delete is transactional and cleans R2 AFTER the commit', async () => {
  const order = [];
  prismaMock.surveyFileUpload.findMany = mock.fn(async () => [{ r2Key: 'surveys/f1.pdf' }]);
  prismaMock.$transaction = mock.fn(async (arg) => {
    order.push('transaction');
    return Array.isArray(arg) ? Promise.all(arg) : arg(prismaMock);
  });
  deleteFileMock = mock.fn(async (key) => { order.push(`r2:${key}`); return true; });

  const res = makeRes();
  await deleteSurvey({ params: { surveyId: 's1' }, user: { id: 'owner' } }, res, () => {});

  assert.equal(res.statusCode, 200);
  assert.deepEqual(order, ['transaction', 'r2:surveys/f1.pdf']);
});

test('a response landing mid-delete (P2003) returns 409, not 500', async () => {
  prismaMock.$transaction = mock.fn(async () => {
    const e = new Error('fk violation');
    e.code = 'P2003';
    throw e;
  });

  const res = makeRes();
  await deleteSurvey({ params: { surveyId: 's1' }, user: { id: 'owner' } }, res, () => {});

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.code, 'SURVEY_HAS_RESPONSES');
});

function runGate(user, payment = null) {
  prismaMock.appUser.findUnique = mock.fn(async () => user);
  prismaMock.payment.findFirst = mock.fn(async () => payment);
  const res = makeRes();
  let nextCalled = false;
  return requireSurveyCreatorAccess({ user: { id: 'u1' } }, res, () => { nextCalled = true; })
    .then(() => ({ res, nextCalled }));
}

test('no subscription → 403 SUBSCRIPTION_REQUIRED', async () => {
  const { res, nextCalled } = await runGate({ role: 'USER', surveysubscriptionStatus: 'INACTIVE', subscriptionStatus: 'INACTIVE' });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, 'SUBSCRIPTION_REQUIRED');
});

test('survey subscription ACTIVE → allowed', async () => {
  const { nextCalled } = await runGate({ role: 'USER', surveysubscriptionStatus: 'ACTIVE', subscriptionStatus: 'INACTIVE' });
  assert.equal(nextCalled, true);
});

test('legacy subscriptionStatus ACTIVE → allowed', async () => {
  const { nextCalled } = await runGate({ role: 'USER', surveysubscriptionStatus: 'INACTIVE', subscriptionStatus: 'ACTIVE' });
  assert.equal(nextCalled, true);
});

test('unexpired SUCCESSFUL MoMo SURVEY payment → allowed', async () => {
  const { nextCalled } = await runGate(
    { role: 'USER', surveysubscriptionStatus: 'INACTIVE', subscriptionStatus: 'INACTIVE' },
    { id: 'pay-1' },
  );
  assert.equal(nextCalled, true);
});

test('the MoMo predicate enforces the ACTIVE billing window (startDate AND endDate)', async () => {
  let captured;
  prismaMock.appUser.findUnique = mock.fn(async () => ({ role: 'USER', surveysubscriptionStatus: 'INACTIVE', subscriptionStatus: 'INACTIVE' }));
  prismaMock.payment.findFirst = mock.fn(async (args) => { captured = args; return null; });

  const res = makeRes();
  await requireSurveyCreatorAccess({ user: { id: 'u1' } }, res, () => {});

  assert.ok('lte' in captured.where.startDate);
  assert.ok('gt' in captured.where.endDate);
  assert.equal(res.statusCode, 403);
});

test('ADMIN bypasses the paywall', async () => {
  const { nextCalled } = await runGate({ role: 'ADMIN', surveysubscriptionStatus: 'INACTIVE', subscriptionStatus: 'INACTIVE' });
  assert.equal(nextCalled, true);
});

test('expired MoMo SURVEY payment clears stale flag only when it matches currentSubscriptionId or predates updatedAt', async () => {
  const expiredAt = new Date(Date.now() - 60_000);
  let updateCount = 0;
  prismaMock.appUser.findUnique = mock.fn(async () => ({
    role: 'USER',
    surveysubscriptionStatus: 'ACTIVE',
    subscriptionStatus: 'INACTIVE',
    currentSubscriptionId: 'expired-pay',
    updatedAt: expiredAt,
  }));
  prismaMock.payment.findFirst = mock.fn(async ({ where }) => {
    if (where.endDate?.gt) return null;
    return { id: 'expired-pay', endDate: expiredAt };
  });
  prismaMock.appUser.update = mock.fn(async () => { updateCount += 1; return {}; });

  const resStale = makeRes();
  await requireSurveyCreatorAccess({ user: { id: 'u1' } }, resStale, () => {});
  assert.equal(resStale.statusCode, 403);
  assert.equal(updateCount, 1);

  updateCount = 0;
  prismaMock.appUser.findUnique = mock.fn(async () => ({
    role: 'USER',
    surveysubscriptionStatus: 'ACTIVE',
    subscriptionStatus: 'INACTIVE',
    currentSubscriptionId: 'gp-sub-new',
    updatedAt: new Date(Date.now() + 60_000),
  }));
  let gpAllowed = false;
  const resGp = makeRes();
  await requireSurveyCreatorAccess({ user: { id: 'u1' } }, resGp, () => { gpAllowed = true; });
  assert.equal(gpAllowed, true);
  assert.equal(updateCount, 0);
});
