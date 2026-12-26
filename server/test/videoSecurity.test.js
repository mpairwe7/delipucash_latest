/**
 * Phase 1 security regression tests for videoController.
 */
import test, { mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as realR2 from '../lib/r2.mjs';

const txMock = {
  comment: {
    deleteMany: mock.fn(async () => ({ count: 0 })),
    create: mock.fn(async () => ({})),
  },
  video: {
    delete: mock.fn(async () => ({})),
    update: mock.fn(async () => ({})),
  },
};
const prismaMock = {
  video: {
    findUnique: mock.fn(async () => null),
    update: mock.fn(async (args) => ({ id: 'vid-1', ...args.data, createdAt: new Date(), updatedAt: new Date(), user: { id: 'owner', firstName: 'O', lastName: 'W', avatar: null } })),
    delete: mock.fn(async () => ({})),
  },
  comment: {
    deleteMany: mock.fn(async () => ({ count: 0 })),
    create: mock.fn(async () => ({})),
  },
  appUser: {
    findUnique: mock.fn(async () => ({ role: 'USER' })),
  },
  $transaction: mock.fn(async (arg) => (Array.isArray(arg) ? Promise.all(arg) : arg(txMock))),
};

mock.module('../lib/prisma.mjs', { exports: { default: prismaMock } });

let deleteFileMock = mock.fn(async () => true);
mock.module('../lib/r2.mjs', { exports: { ...realR2, deleteFile: (...args) => deleteFileMock(...args) } });

const { updateVideo, deleteVideo, commentPost } = await import('../controllers/videoController.mjs');

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

const ownedVideo = {
  id: 'vid-1', userId: 'owner', title: 't', description: 'd',
  videoUrl: 'https://cdn/v.mp4', thumbnail: 'https://cdn/t.jpg',
  r2VideoKey: null, r2ThumbnailKey: null,
};

beforeEach(() => {
  prismaMock.video.findUnique = mock.fn(async () => ({ ...ownedVideo }));
  prismaMock.video.update = mock.fn(async (args) => ({
    id: 'vid-1', ...args.data, createdAt: new Date(), updatedAt: new Date(),
    user: { id: 'owner', firstName: 'O', lastName: 'W', avatar: null },
  }));
  prismaMock.video.delete = mock.fn(async () => ({}));
  prismaMock.comment.deleteMany = mock.fn(async () => ({ count: 0 }));
  prismaMock.comment.create = mock.fn(async () => ({}));
  txMock.comment.deleteMany = mock.fn(async (...args) => prismaMock.comment.deleteMany(...args));
  txMock.comment.create = mock.fn(async (...args) => prismaMock.comment.create(...args));
  txMock.video.delete = mock.fn(async (...args) => prismaMock.video.delete(...args));
  txMock.video.update = mock.fn(async (...args) => prismaMock.video.update(...args));
  prismaMock.appUser.findUnique = mock.fn(async () => ({ role: 'USER' }));
  prismaMock.$transaction = mock.fn(async (arg) => (Array.isArray(arg) ? Promise.all(arg) : arg(txMock)));
  deleteFileMock = mock.fn(async () => true);
});

test('updateVideo rejects a non-owner with 403 and never writes', async () => {
  const res = makeRes();
  await updateVideo(
    { params: { id: 'vid-1' }, body: { title: 'hacked' }, user: { id: 'intruder' } },
    res, () => {},
  );

  assert.equal(res.statusCode, 403);
  assert.equal(prismaMock.video.update.mock.callCount(), 0);
});

test('updateVideo allows the owner and whitelists fields (videoUrl/counters dropped)', async () => {
  let captured;
  prismaMock.video.update = mock.fn(async (args) => {
    captured = args;
    return {
      id: 'vid-1', ...ownedVideo, ...args.data, createdAt: new Date(), updatedAt: new Date(),
      user: { id: 'owner', firstName: 'O', lastName: 'W', avatar: null },
    };
  });

  const res = makeRes();
  await updateVideo(
    {
      params: { id: 'vid-1' },
      body: { title: 'new title', description: 'new desc', videoUrl: 'https://evil/x.mp4', views: 9999, likes: 9999 },
      user: { id: 'owner' },
    },
    res, () => {},
  );

  assert.equal(res.statusCode, 200);
  assert.deepEqual(captured.data, { title: 'new title', description: 'new desc' });
});

test('updateVideo allows a MODERATOR who is not the owner', async () => {
  prismaMock.appUser.findUnique = mock.fn(async () => ({ role: 'MODERATOR' }));

  const res = makeRes();
  await updateVideo(
    { params: { id: 'vid-1' }, body: { title: 'moderated' }, user: { id: 'mod-user' } },
    res, () => {},
  );

  assert.equal(res.statusCode, 200);
  assert.equal(prismaMock.video.update.mock.callCount(), 1);
});

test('updateVideo returns 404 when the video does not exist', async () => {
  prismaMock.video.findUnique = mock.fn(async () => null);

  const res = makeRes();
  await updateVideo({ params: { id: 'nope' }, body: { title: 'x' }, user: { id: 'owner' } }, res, () => {});

  assert.equal(res.statusCode, 404);
});

test('deleteVideo rejects a non-owner with 403 and never deletes', async () => {
  const res = makeRes();
  await deleteVideo({ params: { id: 'vid-1' }, user: { id: 'intruder' } }, res, () => {});

  assert.equal(res.statusCode, 403);
  assert.equal(prismaMock.$transaction.mock.callCount(), 0);
  assert.equal(prismaMock.video.delete.mock.callCount(), 0);
});

test('deleteVideo deletes comments + video atomically (one transaction)', async () => {
  let deleteManyArgs, deleteArgs;
  prismaMock.comment.deleteMany = mock.fn(async (args) => { deleteManyArgs = args; return { count: 2 }; });
  prismaMock.video.delete = mock.fn(async (args) => { deleteArgs = args; return {}; });

  const res = makeRes();
  await deleteVideo({ params: { id: 'vid-1' }, user: { id: 'owner' } }, res, () => {});

  assert.equal(res.statusCode, 200);
  assert.equal(prismaMock.$transaction.mock.callCount(), 1);
  assert.deepEqual(deleteManyArgs.where, { videoId: 'vid-1' });
  assert.deepEqual(deleteArgs.where, { id: 'vid-1' });
});

test('deleteVideo cleans up R2 objects, and an R2 failure does not fail the request', async () => {
  prismaMock.video.findUnique = mock.fn(async () => ({
    ...ownedVideo, r2VideoKey: 'videos/v1.mp4', r2ThumbnailKey: 'thumbs/v1.jpg',
  }));
  const deletedKeys = [];
  deleteFileMock = mock.fn(async (key) => {
    deletedKeys.push(key);
    throw new Error('R2 unavailable');
  });

  const res = makeRes();
  await deleteVideo({ params: { id: 'vid-1' }, user: { id: 'owner' } }, res, () => {});

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.message, 'Video deleted successfully');
  assert.deepEqual(deletedKeys, ['videos/v1.mp4', 'thumbs/v1.jpg']);
});

test('commentPost rejects text over 500 chars with 400', async () => {
  const res = makeRes();
  await commentPost(
    { params: { id: 'vid-1' }, body: { text: 'x'.repeat(501) }, user: { id: 'commenter' } },
    res, () => {},
  );

  assert.equal(res.statusCode, 400);
  assert.equal(prismaMock.comment.create.mock.callCount(), 0);
});

test('commentPost rejects non-http(s) media URLs with 400', async () => {
  const res = makeRes();
  await commentPost(
    { params: { id: 'vid-1' }, body: { text: 'hi', media: ['javascript:alert(1)'] }, user: { id: 'commenter' } },
    res, () => {},
  );

  assert.equal(res.statusCode, 400);
  assert.equal(prismaMock.comment.create.mock.callCount(), 0);
});

test('commentPost rejects more than 4 media URLs with 400', async () => {
  const res = makeRes();
  await commentPost(
    {
      params: { id: 'vid-1' },
      body: { text: 'hi', media: Array.from({ length: 5 }, (_, i) => `https://cdn/m${i}.jpg`) },
      user: { id: 'commenter' },
    },
    res, () => {},
  );

  assert.equal(res.statusCode, 400);
  assert.equal(prismaMock.comment.create.mock.callCount(), 0);
});

test('commentPost accepts a comment at the limits (500 chars, 4 valid URLs)', async () => {
  prismaMock.appUser.findUnique = mock.fn(async () => ({ id: 'owner' }));
  prismaMock.comment.create = mock.fn(async (args) => ({
    id: 'c-1', text: args.data.text, mediaUrls: args.data.mediaUrls,
    userId: args.data.userId, videoId: args.data.videoId, createdAt: new Date(),
    user: { id: 'owner', firstName: 'O', lastName: 'W', avatar: null },
  }));

  const res = makeRes();
  await commentPost(
    {
      params: { id: 'vid-1' },
      body: { text: 'x'.repeat(500), media: Array.from({ length: 4 }, (_, i) => `https://cdn/m${i}.jpg`) },
      user: { id: 'owner' },
    },
    res, () => {},
  );

  assert.equal(res.statusCode, 201);
  assert.equal(prismaMock.comment.create.mock.callCount(), 1);
});
