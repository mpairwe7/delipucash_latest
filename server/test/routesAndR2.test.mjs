/**
 * Integration tests against the real Express 5 app (createApp()) on an ephemeral port.
 * Verifies headers, route precedence, auth enforcement on R2/responses/attempts,
 * Play Integrity gating on withdrawals, deprecated login-session 410, and jsonSafe.
 */
import crypto from 'node:crypto';
import http from 'node:http';
import test, { mock, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as realR2 from '../lib/r2.mjs';

const TEST_SECRET = 'test-secret-that-is-well-over-thirty-two-bytes-long-987654';
const CALLBACK_SECRET = 'test-callback-secret-for-raw-body-hmac-123456';
process.env.JWT_SECRET = TEST_SECRET;
process.env.CALLBACK_SECRET = CALLBACK_SECRET;
process.env.NODE_ENV = 'test';

const USER_ID = '44444444-4444-4444-8444-444444444444';
const SESSION_ID = '44444444-4444-4444-8444-444444444445';

const prismaMock = {
  $queryRaw: mock.fn(async () => [{ ok: 1 }]),
  $disconnect: mock.fn(async () => {}),
  appUser: {
    findUnique: mock.fn(async () => ({ id: USER_ID, role: 'USER', deletedAt: null })),
  },
  loginSession: {
    findUnique: mock.fn(async () => ({ id: SESSION_ID, isActive: true, userId: USER_ID })),
  },
  survey: {
    findUnique: mock.fn(async () => null),
  },
  surveyTemplate: {
    findMany: mock.fn(async () => []),
  },
  notification: {
    findUnique: mock.fn(async () => null),
    deleteMany: mock.fn(async () => ({ count: 0 })),
  },
  payment: {
    findUnique: mock.fn(async () => null),
  },
  video: {
    updateMany: mock.fn(async () => ({ count: 0 })),
  },
  ledgerAccount: {
    findUnique: mock.fn(async () => null),
  },
};

mock.module('../lib/prisma.mjs', { exports: { default: prismaMock, disconnectPrisma: async () => {} } });
mock.module('../lib/r2.mjs', { exports: { ...realR2, deleteFile: mock.fn(async () => true) } });

const { createApp } = await import('../app.mjs');
const { generateAccessToken } = await import('../utils/tokenUtils.mjs');
const { serializeJsonSafe } = await import('../lib/jsonSafe.ts');

let server;
let baseUrl;
let authHeader;

before(async () => {
  const app = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
  authHeader = { Authorization: `Bearer ${generateAccessToken(USER_ID, SESSION_ID)}` };
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('GET /api/health returns 200 with Helmet headers and X-Request-Id', async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.status, 200);
  assert.ok(res.headers.get('x-request-id'));
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('Express 5 unknown /api path returns 404 JSON', async () => {
  const res = await fetch(`${baseUrl}/api/does-not-exist`);
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.equal(body.success, false);
  assert.equal(body.message, 'API endpoint not found');
});

test('static survey sub-router (/api/surveys/templates) is not shadowed by /:surveyId', async () => {
  const res = await fetch(`${baseUrl}/api/surveys/templates`);
  // Should either return 200/401 from templates handler, NOT call prisma.survey.findUnique({ where: { id: 'templates' } })
  assert.notEqual(res.status, 404);
  assert.equal(prismaMock.survey.findUnique.mock.callCount(), 0);
});

test('DELETE /api/notifications/cleanup is not shadowed by /:notificationId', async () => {
  const res = await fetch(`${baseUrl}/api/notifications/cleanup`, {
    method: 'DELETE',
    headers: authHeader,
  });
  assert.notEqual(res.status, 404);
  assert.equal(prismaMock.notification.findUnique.mock.callCount(), 0);
});

test('all 5 formerly-unauthenticated R2 routes return 401 without a token', async () => {
  const checks = [
    { method: 'POST', path: '/api/r2/presign/upload' },
    { method: 'POST', path: '/api/r2/presign/download' },
    { method: 'POST', path: '/api/r2/livestream/chunk' },
    { method: 'POST', path: '/api/r2/livestream/finalize' },
    { method: 'DELETE', path: '/api/r2/delete/videos/u/a.mp4' },
  ];
  for (const c of checks) {
    const res = await fetch(`${baseUrl}${c.path}`, { method: c.method });
    assert.equal(res.status, 401, `expected 401 on ${c.method} ${c.path}`);
  }
});

test('response like and attempt record routes require authentication (401)', async () => {
  const r1 = await fetch(`${baseUrl}/api/responses/${USER_ID}/like`, { method: 'POST' });
  assert.equal(r1.status, 401);

  const r2 = await fetch(`${baseUrl}/api/attempts/record`, { method: 'POST' });
  assert.equal(r2.status, 401);
});

test('POST /api/payments/withdraw returns 403 without Play Integrity verification', async () => {
  const res = await fetch(`${baseUrl}/api/payments/withdraw`, {
    method: 'POST',
    headers: { ...authHeader, 'Content-Type': 'application/json' },
    body: JSON.stringify({ pointsToRedeem: 100, provider: 'MTN', phoneNumber: '0770000001', type: 'CASH' }),
  });
  assert.equal(res.status, 403);
  const body = await res.json();
  assert.equal(body.error, 'INTEGRITY_FAILED');
});

test('POST /api/users/login-session returns 410 Gone', async () => {
  const res = await fetch(`${baseUrl}/api/users/login-session`, {
    method: 'POST',
    headers: { ...authHeader, 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(res.status, 410);
});

test('serializeJsonSafe preserves Date ISO strings while stringifying BigInt', () => {
  const dt = new Date('2026-12-26T12:00:00.000Z');
  const out = serializeJsonSafe({
    size: 9007199254740995n,
    createdAt: dt,
    nested: [{ count: 42n, at: dt }],
  });
  assert.equal(out.size, '9007199254740995');
  assert.equal(out.createdAt, '2026-12-26T12:00:00.000Z');
  assert.equal(out.nested[0].count, '42');
  assert.equal(out.nested[0].at, '2026-12-26T12:00:00.000Z');
});

test('R2 wildcard delete allows owned video key, blocks traversal, and forbids survey-files prefix', async () => {
  const okRes = await fetch(`${baseUrl}/api/r2/delete/videos/${USER_ID}/a.mp4`, {
    method: 'DELETE',
    headers: authHeader,
  });
  assert.equal(okRes.status, 200);

  const normalizedTraversalRes = await fetch(`${baseUrl}/api/r2/delete/videos/${USER_ID}/%2e%2e/other/a.mp4`, {
    method: 'DELETE',
    headers: authHeader,
  });
  assert.equal(normalizedTraversalRes.status, 403);

  const rawTraversalStatus = await new Promise((resolve, reject) => {
    const req = http.request(
      `${baseUrl}/`,
      {
        method: 'DELETE',
        path: `/api/r2/delete/videos/${USER_ID}/%2e%2e/other/a.mp4`,
        headers: authHeader,
      },
      (res) => {
        res.resume();
        resolve(res.statusCode);
      },
    );
    req.on('error', reject);
    req.end();
  });
  assert.equal(rawTraversalStatus, 400);

  const surveyFileRes = await fetch(`${baseUrl}/api/r2/delete/survey-files/${USER_ID}/a.pdf`, {
    method: 'DELETE',
    headers: authHeader,
  });
  assert.equal(surveyFileRes.status, 403);
});

test('POST /api/payments/callback preserves rawBody whitespace for HMAC verification', async () => {
  const rawJson = '{  "transactionId": "tx-missing",   "status": "SUCCESSFUL" }';
  const timestamp = String(Date.now());
  const signature = crypto
    .createHmac('sha256', CALLBACK_SECRET)
    .update(`${timestamp}.`)
    .update(Buffer.from(rawJson, 'utf8'))
    .digest('hex');

  const res = await fetch(`${baseUrl}/api/payments/callback`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-callback-timestamp': timestamp,
      'x-callback-signature': signature,
    },
    body: rawJson,
  });
  // Passed HMAC verification and reached DB lookup (mocked null -> 404, not 401)
  assert.equal(res.status, 404);
});

test('POST /api/surveys/create requires auth (verifyToken runs before rate limiter)', async () => {
  const res = await fetch(`${baseUrl}/api/surveys/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(res.status, 401);
});

test('roadmap endpoints enforce auth and serve OpenAPI 3.1.0 spec appropriately', async () => {
  const unauthLedger = await fetch(`${baseUrl}/api/ledger/me`);
  assert.equal(unauthLedger.status, 401);
  const authLedger = await fetch(`${baseUrl}/api/ledger/me`, { headers: authHeader });
  assert.equal(authLedger.status, 200);

  const unauthAttest = await fetch(`${baseUrl}/api/attestation/challenge`);
  assert.equal(unauthAttest.status, 401);
  const authAttest = await fetch(`${baseUrl}/api/attestation/challenge`, { headers: authHeader });
  assert.equal(authAttest.status, 200);
  const attestBody = await authAttest.json();
  assert.ok(attestBody.challenge && attestBody.nonce);

  const unsignedJob = await fetch(`${baseUrl}/api/internal/jobs/payout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'REDEMPTION', targetId: USER_ID }),
  });
  assert.equal(unsignedJob.status, 401);

  const specTestRes = await fetch(`${baseUrl}/api/openapi.json`);
  assert.equal(specTestRes.status, 200);
  const spec = await specTestRes.json();
  assert.equal(spec.openapi, '3.1.0');

  const prevEnv = process.env.NODE_ENV;
  const prevEnable = process.env.ENABLE_OPENAPI_SPEC;
  process.env.NODE_ENV = 'production';
  delete process.env.ENABLE_OPENAPI_SPEC;
  try {
    const specProdRes = await fetch(`${baseUrl}/api/openapi.json`);
    assert.equal(specProdRes.status, 401);
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevEnable !== undefined) process.env.ENABLE_OPENAPI_SPEC = prevEnable;
  }
});

test('bulk reward-questions route skips 100KB parser on exact, trailing-slash, and mixed-case paths', async () => {
  const bigBody = JSON.stringify({ questions: [], pad: 'a'.repeat(150_000) });
  const prevFindUnique = prismaMock.appUser.findUnique;
  prismaMock.appUser.findUnique = mock.fn(async () => ({
    id: USER_ID,
    role: 'MODERATOR',
    deletedAt: null,
  }));
  const modToken = generateAccessToken(USER_ID, SESSION_ID);
  const modHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${modToken}`,
  };
  try {
    for (const bulkPath of [
      '/api/reward-questions/bulk',
      '/api/reward-questions/bulk/',
      '/API/Reward-Questions/Bulk',
    ]) {
      const res = await fetch(`${baseUrl}${bulkPath}`, {
        method: 'POST',
        headers: modHeaders,
        body: bigBody,
      });
      assert.equal(res.status, 400, `Expected 400 on ${bulkPath}, got ${res.status}`);
    }

    const unauthRes = await fetch(`${baseUrl}/api/reward-questions/bulk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: bigBody,
    });
    assert.equal(unauthRes.status, 401);

    const standardRes = await fetch(`${baseUrl}/api/reward-questions/create`, {
      method: 'POST',
      headers: modHeaders,
      body: bigBody,
    });
    assert.equal(standardRes.status, 413);
  } finally {
    prismaMock.appUser.findUnique = prevFindUnique;
  }
});
