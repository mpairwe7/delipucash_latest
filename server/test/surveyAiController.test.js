/**
 * Tests for the AI generate endpoint controller.
 * Locks request validation and error mapping.
 */
import test, { mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import * as realGen from '../lib/aiSurveyGenerator.mjs';

const REAL_MODULE = { ...realGen };
const { AiUnavailableError, AiGenerationError } = REAL_MODULE;

let genImpl = REAL_MODULE.generateSurveyQuestions;
mock.module('../lib/aiSurveyGenerator.mjs', {
  exports: {
    ...REAL_MODULE,
    generateSurveyQuestions: (...args) => genImpl(...args),
  },
});

const { generateAiSurvey } = await import('../controllers/surveyAiController.mjs');

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}
const run = (body) => {
  const res = makeRes();
  return generateAiSurvey({ body, user: { id: 'u1' } }, res, (e) => { if (e) throw e; }).then(() => res);
};

beforeEach(() => {
  genImpl = mock.fn(async () => ({
    title: 'T', description: 'D',
    questions: [{ text: 'Q', type: 'text', options: [], required: false }],
    provider: 'nvidia',
  }));
});

afterEach(() => {
  genImpl = REAL_MODULE.generateSurveyQuestions;
});

test('400 when prompt is missing or blank', async () => {
  assert.equal((await run({})).statusCode, 400);
  assert.equal((await run({ prompt: '   ' })).statusCode, 400);
});

test('400 when prompt exceeds the length cap', async () => {
  const res = await run({ prompt: 'x'.repeat(1001) });
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, 'PROMPT_TOO_LONG');
});

test('400 on an out-of-range question count', async () => {
  assert.equal((await run({ prompt: 'hi', count: 0 })).statusCode, 400);
  assert.equal((await run({ prompt: 'hi', count: 99 })).statusCode, 400);
  assert.equal((await run({ prompt: 'hi', count: 2.5 })).statusCode, 400);
});

test('200 returns the generated draft (title/description/questions, no provider leak)', async () => {
  const res = await run({ prompt: 'coffee shop satisfaction', count: 6 });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.title, 'T');
  assert.equal(res.body.description, 'D');
  assert.equal(res.body.questions.length, 1);
  assert.equal(res.body.provider, undefined);
});

test('503 when the generator reports it is not configured', async () => {
  genImpl = mock.fn(async () => { throw new AiUnavailableError('no key'); });
  const res = await run({ prompt: 'hi' });
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.code, 'AI_UNAVAILABLE');
});

test('502 when generation fails', async () => {
  genImpl = mock.fn(async () => { throw new AiGenerationError('all providers failed'); });
  const res = await run({ prompt: 'hi' });
  assert.equal(res.statusCode, 502);
  assert.equal(res.body.code, 'AI_GENERATION_FAILED');
});
