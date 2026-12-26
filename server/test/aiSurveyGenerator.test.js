/**
 * Tests for AI survey generation (lib/aiSurveyGenerator.mjs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveProviders,
  parseAndNormalize,
  generateSurveyQuestions,
  AiUnavailableError,
  AiGenerationError,
} from '../lib/aiSurveyGenerator.mjs';

const NVIDIA = { name: 'nvidia', url: 'https://nim/x', apiKey: 'k1', model: 'meta/llama-3.3-70b-instruct' };
const GROQ = { name: 'groq', url: 'https://groq/x', apiKey: 'k2', model: 'llama-3.3-70b-versatile' };

function completion(content) {
  return {
    ok: true,
    status: 200,
    async json() { return { choices: [{ message: { content } }] }; },
    async text() { return content; },
  };
}
function httpError(status) {
  return { ok: false, status, async text() { return 'upstream error'; }, async json() { return {}; } };
}
const goodPayload = JSON.stringify({
  title: 'Coffee Shop CSAT',
  description: 'How was your visit?',
  questions: [
    { text: 'How satisfied were you?', type: 'rating', minValue: 1, maxValue: 5, required: true },
    { text: 'Which drink did you order?', type: 'multiple_choice', options: ['Espresso', 'Latte', 'Tea'] },
    { text: 'Any comments?', type: 'textarea' },
  ],
});

test('resolveProviders includes only providers with a key, NVIDIA first', () => {
  assert.equal(resolveProviders({}).length, 0);
  assert.deepEqual(resolveProviders({ GROQ_API_KEY: 'g' }).map((p) => p.name), ['groq']);
  const both = resolveProviders({ NVIDIA_API_KEY: 'n', GROQ_API_KEY: 'g' });
  assert.deepEqual(both.map((p) => p.name), ['nvidia', 'groq']);
});

test('NVIDIA defaults to Kimi K2.6, Groq to Llama 3.3', () => {
  const [nvidia] = resolveProviders({ NVIDIA_API_KEY: 'n' });
  assert.equal(nvidia.model, 'moonshotai/kimi-k2.6');
  assert.equal(nvidia.url, 'https://integrate.api.nvidia.com/v1/chat/completions');
  const [groq] = resolveProviders({ GROQ_API_KEY: 'g' });
  assert.equal(groq.model, 'llama-3.3-70b-versatile');
});

test('resolveProviders honours model/url overrides', () => {
  const [p] = resolveProviders({ NVIDIA_API_KEY: 'n', NVIDIA_MODEL: 'custom/model' });
  assert.equal(p.model, 'custom/model');
});

test('Groq-only config resolves to one provider', () => {
  const providers = resolveProviders({ GROQ_API_KEY: 'gsk_x', GROQ_MODEL: 'llama-3.3-70b-versatile' });
  assert.equal(providers.length, 1);
  assert.equal(providers[0].name, 'groq');
  assert.equal(providers[0].model, 'llama-3.3-70b-versatile');
});

test('parseAndNormalize maps to the renderer vocabulary and keeps valid bounds', () => {
  const result = parseAndNormalize(goodPayload);
  assert.equal(result.title, 'Coffee Shop CSAT');
  assert.deepEqual(result.questions.map((q) => q.type), ['rating', 'radio', 'paragraph']);
  assert.equal(result.questions[0].minValue, 1);
  assert.equal(result.questions[0].maxValue, 5);
  assert.deepEqual(result.questions[1].options, ['Espresso', 'Latte', 'Tea']);
});

test('parseAndNormalize downgrades a choice type with <2 options to text', () => {
  const result = parseAndNormalize(JSON.stringify({ questions: [{ text: 'Pick', type: 'radio', options: ['only one'] }] }));
  assert.equal(result.questions[0].type, 'text');
});

test('parseAndNormalize drops inverted rating bounds (falls back to 1..5)', () => {
  const result = parseAndNormalize(JSON.stringify({ questions: [{ text: 'Rate', type: 'rating', minValue: 9, maxValue: 2 }] }));
  assert.equal(result.questions[0].minValue, 1);
  assert.equal(result.questions[0].maxValue, 5);
});

test('parseAndNormalize tolerates the model wrapping JSON in prose', () => {
  const wrapped = 'Here is your survey:\n' + goodPayload + '\nHope that helps!';
  assert.equal(parseAndNormalize(wrapped).questions.length, 3);
});

test('parseAndNormalize throws on non-JSON and on zero usable questions', () => {
  assert.throws(() => parseAndNormalize('not json at all'), AiGenerationError);
  assert.throws(() => parseAndNormalize(JSON.stringify({ questions: [{ text: '   ' }] })), AiGenerationError);
});

test('generateSurveyQuestions returns normalized questions from the primary provider', async () => {
  const calls = [];
  const fetchImpl = async (url) => { calls.push(url); return completion(goodPayload); };
  const result = await generateSurveyQuestions({ prompt: 'coffee shop' }, { fetchImpl, providers: [NVIDIA, GROQ] });
  assert.equal(result.provider, 'nvidia');
  assert.equal(result.questions.length, 3);
  assert.equal(calls.length, 1);
});

test('repairs bad output with one retry on the SAME provider before falling through', async () => {
  let n = 0;
  const fetchImpl = async () => { n += 1; return completion(n === 1 ? 'garbage not json' : goodPayload); };
  const result = await generateSurveyQuestions({ prompt: 'x' }, { fetchImpl, providers: [NVIDIA, GROQ] });
  assert.equal(result.provider, 'nvidia');
  assert.equal(n, 2);
});

test('stops within the total time budget instead of exhausting every provider+retry', async () => {
  let t = 0;
  const now = () => t;
  let calls = 0;
  const fetchImpl = async () => { calls += 1; t += 4000; return completion('garbage not json'); };
  await assert.rejects(
    generateSurveyQuestions({ prompt: 'x' }, { fetchImpl, providers: [NVIDIA, GROQ], totalBudgetMs: 5000, now }),
    AiGenerationError,
  );
  assert.equal(calls, 1);
});

test('falls back NVIDIA→Groq on a provider HTTP error (no repair on transport errors)', async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(url);
    if (url === NVIDIA.url) return httpError(500);
    return completion(goodPayload);
  };
  const result = await generateSurveyQuestions({ prompt: 'x' }, { fetchImpl, providers: [NVIDIA, GROQ] });
  assert.equal(result.provider, 'groq');
  assert.deepEqual(seen, [NVIDIA.url, GROQ.url]);
});

test('throws AiGenerationError when every provider fails', async () => {
  const fetchImpl = async () => httpError(503);
  await assert.rejects(
    generateSurveyQuestions({ prompt: 'x' }, { fetchImpl, providers: [NVIDIA, GROQ] }),
    AiGenerationError,
  );
});

test('throws AiUnavailableError when no provider is configured', async () => {
  await assert.rejects(
    generateSurveyQuestions({ prompt: 'x' }, { fetchImpl: async () => completion(goodPayload), providers: [] }),
    AiUnavailableError,
  );
});
