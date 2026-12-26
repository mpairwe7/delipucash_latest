/**
 * Phase 1 creation-path regression tests for createSurvey + uploadSurvey.
 */
import test, { mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

let uuidCounter = 0;
const prismaMock = {
  survey: {
    create: mock.fn(async (args) => ({ id: 'survey-uuid-1', ...args.data })),
  },
  uploadSurvey: {
    create: mock.fn(async (args) => ({ id: `uuid-${++uuidCounter}`, ...args.data })),
    update: mock.fn(async (args) => ({ id: args.where.id, ...args.data })),
  },
  $transaction: mock.fn(async (fn) => fn(prismaMock)),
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

const { uploadSurvey, createSurvey } = await import('../controllers/surveyController.mjs');

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

const DAY = 24 * 60 * 60 * 1000;
function validBody(overrides = {}) {
  return {
    title: 'Customer pulse',
    description: 'How are we doing?',
    startDate: new Date(Date.now()).toISOString(),
    endDate: new Date(Date.now() + DAY).toISOString(),
    questions: [
      { clientId: 'q_1', text: 'Happy?', type: 'radio', options: ['Yes', 'No'], required: true },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  uuidCounter = 0;
  prismaMock.survey.create = mock.fn(async (args) => ({ id: 'survey-uuid-1', ...args.data }));
  prismaMock.uploadSurvey.create = mock.fn(async (args) => ({ id: `uuid-${++uuidCounter}`, ...args.data }));
  prismaMock.uploadSurvey.update = mock.fn(async (args) => ({ id: args.where.id, ...args.data }));
  prismaMock.$transaction = mock.fn(async (fn) => fn(prismaMock));
});

const invalidCases = [
  ['missing title', { title: '   ' }],
  ['empty questions', { questions: [] }],
  ['invalid dates', { startDate: 'not-a-date' }],
  ['end before start', { endDate: new Date(Date.now() - DAY).toISOString() }],
  ['question missing text', { questions: [{ clientId: 'q_1', text: '', type: 'radio', options: [] }] }],
  ['unknown question type', { questions: [{ clientId: 'q_1', text: 'Hm?', type: 'hologram', options: [] }] }],
];

for (const [label, overrides] of invalidCases) {
  test(`uploadSurvey 400 on ${label} (no survey created)`, async () => {
    const res = makeRes();
    await uploadSurvey({ body: validBody(overrides), user: { id: 'creator' } }, res, () => {});
    assert.equal(res.statusCode, 400);
    assert.equal(prismaMock.survey.create.mock.callCount(), 0);
  });
}

test('uploadSurvey 400 on a conditional rule referencing a LATER question', async () => {
  const res = makeRes();
  await uploadSurvey(
    {
      body: validBody({
        questions: [
          {
            clientId: 'q_1', text: 'First', type: 'radio', options: ['A'],
            conditionalLogic: { logicType: 'all', rules: [{ sourceQuestionId: 'q_2', operator: 'equals', value: 'A' }] },
          },
          { clientId: 'q_2', text: 'Second', type: 'text', options: [] },
        ],
      }),
      user: { id: 'creator' },
    },
    res, () => {},
  );
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.message, 'Invalid conditional logic');
});

test('uploadSurvey 400 on a rule referencing a nonexistent question id', async () => {
  const res = makeRes();
  await uploadSurvey(
    {
      body: validBody({
        questions: [
          { clientId: 'q_1', text: 'First', type: 'radio', options: ['A'] },
          {
            clientId: 'q_2', text: 'Second', type: 'text', options: [],
            conditionalLogic: { logicType: 'all', rules: [{ sourceQuestionId: 'q_GONE', operator: 'equals', value: 'A' }] },
          },
        ],
      }),
      user: { id: 'creator' },
    },
    res, () => {},
  );
  assert.equal(res.statusCode, 400);
});

test('legacy aliases normalize to the renderer vocabulary (textarea → paragraph)', async () => {
  const res = makeRes();
  await uploadSurvey(
    { body: validBody({ questions: [{ clientId: 'q_1', text: 'Tell us', type: 'textarea', options: [] }] }), user: { id: 'creator' } },
    res, () => {},
  );
  assert.equal(res.statusCode, 201);
  assert.equal(prismaMock.uploadSurvey.create.mock.calls[0].arguments[0].data.type, 'paragraph');
});

test('createSurvey accepts the app vocabulary (radio) and normalizes nps → rating', async () => {
  const res = makeRes();
  await createSurvey(
    {
      body: {
        surveyTitle: 'Legacy payload',
        surveyDescription: 'desc',
        startDate: new Date().toISOString(),
        endDate: new Date(Date.now() + DAY).toISOString(),
        questions: [
          { question: 'Pick', type: 'radio', options: ['A'] },
          { question: 'Score us', type: 'nps', options: [] },
        ],
      },
      user: { id: 'creator' },
    },
    res, () => {},
  );
  assert.equal(res.statusCode, 201);
  const types = prismaMock.uploadSurvey.create.mock.calls.map((c) => c.arguments[0].data.type);
  assert.deepEqual(types, ['radio', 'rating']);
});

test('conditional-logic rule ids are remapped from builder clientIds to created UUIDs', async () => {
  const res = makeRes();
  await uploadSurvey(
    {
      body: validBody({
        questions: [
          { clientId: 'q_17_1', text: 'Do you drive?', type: 'radio', options: ['Yes', 'No'] },
          {
            clientId: 'q_17_2', text: 'Which car?', type: 'text', options: [],
            conditionalLogic: { logicType: 'all', rules: [{ sourceQuestionId: 'q_17_1', operator: 'equals', value: 'Yes' }] },
          },
        ],
      }),
      user: { id: 'creator' },
    },
    res, () => {},
  );

  assert.equal(res.statusCode, 201);
  assert.equal(prismaMock.uploadSurvey.create.mock.calls.every((c) => c.arguments[0].data.conditionalLogic === null), true);
  const updateArgs = prismaMock.uploadSurvey.update.mock.calls[0].arguments[0];
  assert.equal(updateArgs.where.id, 'uuid-2');
  assert.equal(updateArgs.data.conditionalLogic.rules[0].sourceQuestionId, 'uuid-1');
});

test('creation is atomic — a mid-transaction failure returns 500 with no partial survey reported', async () => {
  prismaMock.uploadSurvey.create = mock.fn(async () => { throw new Error('disk full'); });

  const res = makeRes();
  await uploadSurvey({ body: validBody(), user: { id: 'creator' } }, res, () => {});

  assert.equal(res.statusCode, 500);
});
