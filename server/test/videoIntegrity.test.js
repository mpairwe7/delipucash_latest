/**
 * Phase 2 view-integrity regression tests for videoController.
 */
import test, { mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const txMock = {
  videoViewEvent: { create: mock.fn(async () => ({})) },
  video: { update: mock.fn(async () => ({})) },
};
const prismaMock = {
  video: {
    findUnique: mock.fn(async () => ({ id: 'vid-1', views: 7 })),
  },
  videoEvent: {
    createMany: mock.fn(async () => ({ count: 0 })),
  },
  $transaction: mock.fn(async (fn) => fn(txMock)),
};

mock.module('../lib/prisma.mjs', { exports: { default: prismaMock } });

const { incrementVideoViews, recordVideoCompletion, ingestVideoEvents } =
  await import('../controllers/videoController.mjs');

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

beforeEach(() => {
  prismaMock.video.findUnique = mock.fn(async () => ({ id: 'vid-1', views: 7 }));
  prismaMock.videoEvent.createMany = mock.fn(async () => ({ count: 0 }));
  prismaMock.$transaction = mock.fn(async (fn) => fn(txMock));
  txMock.videoViewEvent.create = mock.fn(async () => ({}));
  txMock.video.update = mock.fn(async () => ({}));
});

test('a first view logs a deduped event row + increments, attributed to the TOKEN user', async () => {
  let eventArgs, updateArgs;
  txMock.videoViewEvent.create = mock.fn(async (args) => { eventArgs = args; return {}; });
  txMock.video.update = mock.fn(async (args) => { updateArgs = args; return {}; });

  const res = makeRes();
  await incrementVideoViews(
    {
      params: { id: 'vid-1' },
      body: { sessionId: 'sess-1', userId: 'SPOOFED' },
      user: { id: 'real-user' },
      headers: { 'user-agent': 'node-test' },
      ip: '1.2.3.4',
    },
    res, () => {},
  );

  assert.equal(res.statusCode, 200);
  assert.equal(prismaMock.$transaction.mock.callCount(), 1);
  assert.equal(eventArgs.data.videoId, 'vid-1');
  assert.equal(eventArgs.data.kind, 'view');
  assert.equal(eventArgs.data.userId, 'real-user');
  assert.equal(eventArgs.data.viewerKey, 'real-user');
  assert.equal(eventArgs.data.dayBucket.getUTCHours(), 0);
  assert.equal(eventArgs.data.dayBucket.getUTCMinutes(), 0);
  assert.deepEqual(updateArgs.data.views, { increment: 1 });
  assert.equal(res.body.success, true);
  assert.equal(res.body.views, 8);
  assert.equal(res.body.video, undefined);
});

test('a duplicate view (same viewer/day → P2002) is idempotent — counter NOT incremented', async () => {
  txMock.videoViewEvent.create = mock.fn(async () => {
    const e = new Error('dup'); e.code = 'P2002'; throw e;
  });
  const updateSpy = mock.fn(async () => ({}));
  txMock.video.update = updateSpy;

  const res = makeRes();
  await incrementVideoViews(
    { params: { id: 'vid-1' }, body: { sessionId: 'sess-1' }, user: {}, headers: {}, ip: '1.2.3.4' },
    res, () => {},
  );

  assert.equal(res.statusCode, 200);
  assert.equal(updateSpy.mock.callCount(), 0);
  assert.equal(res.body.views, 7);
});

test('an anonymous view dedups on the client session id', async () => {
  let eventArgs;
  txMock.videoViewEvent.create = mock.fn(async (args) => { eventArgs = args; return {}; });

  const res = makeRes();
  await incrementVideoViews(
    { params: { id: 'vid-1' }, body: { sessionId: 'anon-sess' }, headers: {}, ip: '1.2.3.4' },
    res, () => {},
  );

  assert.equal(eventArgs.data.userId, null);
  assert.equal(eventArgs.data.viewerKey, 's:anon-sess');
});

test('an anonymous view without a session id falls back to an ip+ua hash key', async () => {
  let eventArgs;
  txMock.videoViewEvent.create = mock.fn(async (args) => { eventArgs = args; return {}; });

  const res = makeRes();
  await incrementVideoViews(
    { params: { id: 'vid-1' }, body: {}, headers: { 'user-agent': 'node-test' }, ip: '1.2.3.4' },
    res, () => {},
  );

  assert.equal(eventArgs.data.viewerKey.startsWith('a:'), true);
  assert.ok(eventArgs.data.viewerKey.length > 2);
});

test('a missing video returns 404 without recording anything', async () => {
  prismaMock.video.findUnique = mock.fn(async () => null);

  const res = makeRes();
  await incrementVideoViews({ params: { id: 'nope' }, body: {}, headers: {}, ip: '1.2.3.4' }, res, () => {});

  assert.equal(res.statusCode, 404);
  assert.equal(prismaMock.$transaction.mock.callCount(), 0);
});

test('a completion logs kind=completion and increments completionsCount', async () => {
  let eventArgs, updateArgs;
  txMock.videoViewEvent.create = mock.fn(async (args) => { eventArgs = args; return {}; });
  txMock.video.update = mock.fn(async (args) => { updateArgs = args; return {}; });

  const res = makeRes();
  await recordVideoCompletion(
    { params: { id: 'vid-1' }, body: { sessionId: 'sess-1' }, user: { id: 'real-user' }, headers: {}, ip: '1.2.3.4' },
    res, () => {},
  );

  assert.equal(res.statusCode, 200);
  assert.equal(eventArgs.data.kind, 'completion');
  assert.deepEqual(updateArgs.data.completionsCount, { increment: 1 });
  assert.equal(res.body.success, true);
  assert.equal(res.body.counted, true);
});

test('a repeat completion is absorbed by the dedup', async () => {
  txMock.videoViewEvent.create = mock.fn(async () => {
    const e = new Error('dup'); e.code = 'P2002'; throw e;
  });
  const updateSpy = mock.fn(async () => ({}));
  txMock.video.update = updateSpy;

  const res = makeRes();
  await recordVideoCompletion(
    { params: { id: 'vid-1' }, body: { sessionId: 'sess-1' }, user: {}, headers: {}, ip: '1.2.3.4' },
    res, () => {},
  );

  assert.equal(res.statusCode, 200);
  assert.equal(updateSpy.mock.callCount(), 0);
  assert.equal(res.body.counted, false);
});

test('ingestVideoEvents clamps oversized payloads to {} and long session ids to 128 chars', async () => {
  let captured;
  prismaMock.videoEvent.createMany = mock.fn(async (args) => { captured = args; return { count: 2 }; });

  const res = makeRes();
  await ingestVideoEvents(
    {
      body: {
        sessionId: 's'.repeat(300),
        events: [
          { videoId: 'vid-1', eventType: 'play_3s', payload: { blob: 'x'.repeat(5000) } },
          { videoId: 'vid-1', eventType: 'impression', payload: { ok: true } },
        ],
      },
      headers: {},
    },
    res, () => {},
  );

  assert.equal(res.body.success, true);
  assert.equal(res.body.ingested, 2);
  assert.deepEqual(captured.data[0].payload, {});
  assert.deepEqual(captured.data[1].payload, { ok: true });
  assert.equal(captured.data[0].sessionId.length, 128);
});
