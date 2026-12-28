import http from 'node:http';
import test, { mock, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.JWT_SECRET = 'test-secret-that-is-well-over-thirty-two-bytes-long-987654';
process.env.NODE_ENV = 'test';

const prismaMock = {
  $queryRaw: mock.fn(async () => [{ ok: 1 }]),
  $disconnect: mock.fn(async () => {}),
  survey: {
    findUnique: mock.fn(async () => null),
  },
};

mock.module('../lib/prisma.mjs', { exports: { default: prismaMock, disconnectPrisma: async () => {} } });

const { getSurveyById } = await import('../controllers/surveyController.mjs');
const { createApp } = await import('../app.mjs');

let server;
let baseUrl;

before(async () => {
  const app = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('getSurveyById rejects non-UUID surveyId with 400 without querying Prisma', async () => {
  prismaMock.survey.findUnique.mock.resetCalls();
  const res = {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };

  await getSurveyById({ params: { surveyId: 'running' } }, res);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.success, false);
  assert.equal(prismaMock.survey.findUnique.mock.callCount(), 0);
});

test('GET /api/surveys/running returns 400 from router.param instead of 500', async () => {
  prismaMock.survey.findUnique.mock.resetCalls();
  const res = await fetch(`${baseUrl}/api/surveys/running`);
  const body = await res.json();

  assert.equal(res.status, 400);
  assert.equal(body.success, false);
  assert.equal(body.message, 'Invalid survey ID');
  assert.equal(prismaMock.survey.findUnique.mock.callCount(), 0);
});
