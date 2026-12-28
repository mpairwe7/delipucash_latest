import test, { mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const makeVideo = (overrides = {}) => ({
  id: 'vid-1',
  title: 'Test Video',
  description: 'Sample description',
  videoUrl: 'https://www.youtube.com/watch?v=XJwn-VYxWek',
  thumbnail: 'https://i.ytimg.com/vi/XJwn-VYxWek/hqdefault.jpg',
  userId: 'creator-1',
  duration: 42,
  likes: 20,
  views: 200,
  sharesCount: 4,
  completionsCount: 80,
  commentsCount: 2,
  topicTags: ['nimukama', 'kennel', 'k9'],
  r2VideoKey: null,
  r2ThumbnailKey: null,
  createdAt: new Date(Date.now() - 3 * 3600_000),
  updatedAt: new Date(Date.now() - 3 * 3600_000),
  user: { id: 'creator-1', firstName: 'Nimukama', lastName: 'Mixed Farm', avatar: null, followersCount: 10 },
  ...overrides,
});

const prismaMock = {
  video: {
    findMany: mock.fn(async () => []),
    findUnique: mock.fn(async () => null),
    count: mock.fn(async () => 0),
  },
  livestream: {
    findMany: mock.fn(async () => []),
    findFirst: mock.fn(async () => null),
  },
  videoLike: {
    findMany: mock.fn(async () => []),
    findFirst: mock.fn(async () => null),
  },
  videoBookmark: {
    findMany: mock.fn(async () => []),
    findFirst: mock.fn(async () => null),
  },
  userBlock: {
    findMany: mock.fn(async () => []),
  },
  videoFeedback: {
    findMany: mock.fn(async () => []),
  },
  videoEvent: {
    groupBy: mock.fn(async () => []),
  },
  creatorFollow: {
    findMany: mock.fn(async () => []),
  },
};

const getSignedDownloadUrlMock = mock.fn(async (key) => `https://signed.example/${key}`);

mock.module('../lib/prisma.mjs', { exports: { default: prismaMock } });
mock.module('../lib/r2.mjs', {
  exports: {
    getSignedDownloadUrl: getSignedDownloadUrlMock,
    deleteFile: mock.fn(async () => true),
    URL_EXPIRY: { DOWNLOAD_URL_EXPIRY: 86400 },
  },
});

const { getTrendingVideos, getPersonalizedVideos, searchVideos, getVideoById } =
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
  prismaMock.video.findMany = mock.fn(async () => []);
  prismaMock.video.findUnique = mock.fn(async () => null);
  prismaMock.video.count = mock.fn(async () => 0);
  prismaMock.livestream.findMany = mock.fn(async () => []);
  prismaMock.livestream.findFirst = mock.fn(async () => null);
  prismaMock.videoLike.findMany = mock.fn(async () => []);
  prismaMock.videoLike.findFirst = mock.fn(async () => null);
  prismaMock.videoBookmark.findMany = mock.fn(async () => []);
  prismaMock.videoBookmark.findFirst = mock.fn(async () => null);
  prismaMock.userBlock.findMany = mock.fn(async () => []);
  prismaMock.videoFeedback.findMany = mock.fn(async () => []);
  prismaMock.videoEvent.groupBy = mock.fn(async () => []);
  prismaMock.creatorFollow.findMany = mock.fn(async () => []);
});

test('getTrendingVideos falls back to all-time videos when 7-day window is empty and backfills overflow', async () => {
  const oldVideos = Array.from({ length: 5 }, (_, i) =>
    makeVideo({
      id: `old-${i}`,
      userId: i < 4 ? 'creator-a' : 'creator-b',
      views: 500 - i * 10,
      createdAt: new Date(Date.now() - 30 * 24 * 3600_000),
      updatedAt: new Date(Date.now() - 30 * 24 * 3600_000),
    }),
  );

  let callIndex = 0;
  prismaMock.video.findMany = mock.fn(async () => {
    callIndex += 1;
    return callIndex === 1 ? [] : oldVideos;
  });
  prismaMock.video.count = mock.fn(async () => (callIndex === 1 ? 0 : oldVideos.length));

  const res = makeRes();
  await getTrendingVideos(
    { query: { page: '1', limit: '5' }, user: { id: 'u-trend-fallback' } },
    res,
    () => {},
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.length, 5);
  assert.equal(res.body.data[0].trendingReason, 'all_time_popular');
});

test('getPersonalizedVideos cold-start returns full page and backfills diversity overflow', async () => {
  const catalog = Array.from({ length: 6 }, (_, i) =>
    makeVideo({
      id: `cat-${i}`,
      userId: i < 4 ? 'creator-a' : 'creator-b',
      views: 50 + i * 20,
    }),
  );

  prismaMock.video.findMany = mock.fn(async () => catalog);
  prismaMock.video.count = mock.fn(async () => catalog.length);

  const res = makeRes();
  await getPersonalizedVideos(
    { query: { page: '1', limit: '6' }, user: { id: 'u-cold-start' } },
    res,
    () => {},
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.length, 6);
  const firstThreeCreators = new Set(res.body.data.slice(0, 3).map((v) => v.userId));
  assert.equal(firstThreeCreators.size, 2);
});

test('searchVideos queries topicTags and creator names and ranks tag/creator matches', async () => {
  let capturedWhere = null;
  const tagVideo = makeVideo({
    id: 'vid-tag',
    title: 'Delta Hold Drill',
    description: 'Working dog clip',
    topicTags: ['nimukama', 'kennel'],
    user: { id: 'c1', firstName: 'NMF', lastName: 'K9', avatar: null },
  });
  const creatorVideo = makeVideo({
    id: 'vid-creator',
    title: 'Field Walk',
    description: 'Morning patrol',
    topicTags: ['uganda'],
    user: { id: 'c2', firstName: 'Nimukama', lastName: 'Mixed Farm', avatar: null },
  });

  prismaMock.video.findMany = mock.fn(async (args) => {
    capturedWhere = args.where;
    return [creatorVideo, tagVideo];
  });
  prismaMock.video.count = mock.fn(async () => 2);

  const res = makeRes();
  await searchVideos(
    { query: { q: 'Nimukama', page: '1', limit: '10' }, user: null },
    res,
    () => {},
  );

  assert.equal(res.statusCode, 200);
  assert.ok(capturedWhere.OR.some((clause) => clause.topicTags?.has === 'nimukama'));
  assert.ok(capturedWhere.OR.some((clause) => clause.user?.firstName?.contains === 'Nimukama'));
  assert.ok(capturedWhere.OR.some((clause) => clause.user?.lastName?.contains === 'Nimukama'));
  assert.equal(res.body.data[0].id, 'vid-tag');
  assert.equal(res.body.data[1].id, 'vid-creator');
});

test('getVideoById preserves external YouTube videoUrl and thumbnail untouched', async () => {
  const ytVideo = makeVideo({
    id: 'yt-1',
    videoUrl: 'https://www.youtube.com/shorts/v0eVk90kwWg',
    thumbnail: 'https://i.ytimg.com/vi/v0eVk90kwWg/hqdefault.jpg',
    r2VideoKey: null,
    r2ThumbnailKey: null,
  });
  prismaMock.video.findUnique = mock.fn(async () => ytVideo);

  const res = makeRes();
  await getVideoById({ params: { id: 'yt-1' }, user: null }, res, () => {});

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.videoUrl, 'https://www.youtube.com/shorts/v0eVk90kwWg');
  assert.equal(res.body.data.thumbnail, 'https://i.ytimg.com/vi/v0eVk90kwWg/hqdefault.jpg');
});

test('getTrendingVideos serves overflow items on page 2 instead of dropping them', async () => {
  const catalog = Array.from({ length: 5 }, (_, i) =>
    makeVideo({
      id: `t-${i}`,
      userId: 'creator-a',
      views: 500 - i * 10,
    }),
  );
  prismaMock.video.findMany = mock.fn(async () => catalog);
  prismaMock.video.count = mock.fn(async () => catalog.length);

  const page1 = makeRes();
  await getTrendingVideos({ query: { page: '1', limit: '3' }, user: { id: 'u-ov-1' } }, page1, () => {});
  const page2 = makeRes();
  await getTrendingVideos({ query: { page: '2', limit: '3' }, user: { id: 'u-ov-1' } }, page2, () => {});

  assert.equal(page1.body.data.length, 3);
  assert.equal(page2.body.data.length, 2);
  assert.equal(page1.body.pagination.totalPages, 2);
  assert.equal(page2.body.pagination.hasMore, false);
});

test('getPersonalizedVideos aligns totalPages with post-filter length and honors hide_creator', async () => {
  const catalog = [
    makeVideo({ id: 'keep-1', userId: 'creator-good' }),
    makeVideo({ id: 'keep-2', userId: 'creator-good' }),
    makeVideo({ id: 'drop-1', userId: 'creator-hidden' }),
  ];
  prismaMock.videoFeedback = {
    findMany: mock.fn(async () => [{ videoId: 'old-hidden-vid', action: 'hide_creator' }]),
  };
  prismaMock.video.findMany = mock.fn(async (args) => {
    if (args?.where?.id?.in) return [{ userId: 'creator-hidden' }];
    return catalog;
  });
  prismaMock.video.count = mock.fn(async () => 20);

  const res = makeRes();
  await getPersonalizedVideos({ query: { page: '1', limit: '2' }, user: { id: 'u-hide' } }, res, () => {});

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.length, 2);
  assert.ok(res.body.data.every((v) => v.userId === 'creator-good'));
  assert.equal(res.body.pagination.total, 2);
  assert.equal(res.body.pagination.totalPages, 1);
  assert.equal(res.body.pagination.hasMore, false);
});

test('searchVideos paginates deterministically after relevance sorting', async () => {
  const rows = [
    makeVideo({ id: 'older-exact', title: 'Ken', description: 'Exact match', createdAt: new Date('2026-01-01T00:00:00Z') }),
    makeVideo({ id: 'newer-desc', title: 'Other', description: 'mentions ken inside', createdAt: new Date('2026-02-01T00:00:00Z') }),
    makeVideo({ id: 'mid-title', title: 'Ken drill', description: 'Prefix', createdAt: new Date('2026-01-15T00:00:00Z') }),
  ];
  prismaMock.video.findMany = mock.fn(async () => rows);
  prismaMock.video.count = mock.fn(async () => rows.length);

  const p1 = makeRes();
  await searchVideos({ query: { q: 'Ken', page: '1', limit: '2' }, user: null }, p1, () => {});
  const p2 = makeRes();
  await searchVideos({ query: { q: 'Ken', page: '2', limit: '2' }, user: null }, p2, () => {});

  assert.deepEqual(p1.body.data.map((v) => v.id), ['older-exact', 'mid-title']);
  assert.deepEqual(p2.body.data.map((v) => v.id), ['newer-desc']);
});

test('getTrendingVideos applies blocked, not_interested, and hide_creator exclusions before take', async () => {
  const capturedWheres = [];
  const eligible = makeVideo({ id: 'visible-old', userId: 'creator-visible', views: 50 });

  prismaMock.userBlock.findMany = mock.fn(async () => [{ blockedId: 'creator-blocked' }]);
  prismaMock.videoFeedback.findMany = mock.fn(async () => [
    { videoId: 'vid-dismissed', action: 'not_interested' },
    { videoId: 'vid-from-hidden', action: 'hide_creator' },
  ]);
  prismaMock.video.findMany = mock.fn(async (args) => {
    if (args?.where?.id?.in) return [{ userId: 'creator-hidden' }];
    capturedWheres.push(args.where);
    return capturedWheres.length === 1 ? [eligible] : [];
  });

  const res = makeRes();
  await getTrendingVideos(
    { query: { page: '1', limit: '2' }, user: { id: 'u-excl-trend' } },
    res,
    () => {},
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.length, 1);
  assert.equal(res.body.data[0].id, 'visible-old');
  assert.ok(capturedWheres[0].userId?.notIn.includes('creator-blocked'));
  assert.ok(capturedWheres[0].userId?.notIn.includes('creator-hidden'));
  assert.deepEqual(capturedWheres[0].id?.notIn, ['vid-dismissed']);
});

test('getPersonalizedVideos applies blocked, not_interested, and hide_creator exclusions before take', async () => {
  let candidateWhere = null;
  const eligible = makeVideo({ id: 'p-visible', userId: 'creator-ok' });

  prismaMock.userBlock.findMany = mock.fn(async () => [{ blockedId: 'creator-blocked' }]);
  prismaMock.videoFeedback.findMany = mock.fn(async () => [
    { videoId: 'vid-nope', action: 'not_interested' },
    { videoId: 'vid-hide-me', action: 'hide_creator' },
  ]);
  prismaMock.video.findMany = mock.fn(async (args) => {
    if (args?.where?.id?.in) return [{ userId: 'creator-hidden' }];
    candidateWhere = args.where;
    return [eligible];
  });

  const res = makeRes();
  await getPersonalizedVideos(
    { query: { page: '1', limit: '2', exclude: JSON.stringify(['vid-seen-session']) }, user: { id: 'u-excl-pers' } },
    res,
    () => {},
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.length, 1);
  assert.equal(res.body.data[0].id, 'p-visible');
  assert.ok(candidateWhere.userId?.notIn.includes('creator-blocked'));
  assert.ok(candidateWhere.userId?.notIn.includes('creator-hidden'));
  assert.ok(candidateWhere.id?.notIn.includes('vid-seen-session'));
  assert.ok(candidateWhere.id?.notIn.includes('vid-nope'));
});

test('searchVideos signs only the requested page after ranking all matches', async () => {
  getSignedDownloadUrlMock.mock.resetCalls();
  const rows = Array.from({ length: 12 }, (_, i) =>
    makeVideo({
      id: `r2-${i}`,
      title: i === 11 ? 'Nimukama' : `Farm clip ${i}`,
      description: 'nimukama dog training',
      r2VideoKey: `videos/r2-${i}.mp4`,
      r2ThumbnailKey: `thumbs/r2-${i}.jpg`,
      createdAt: new Date(Date.UTC(2026, 0, i + 1)),
    }),
  );
  prismaMock.video.findMany = mock.fn(async () => rows);

  const res = makeRes();
  await searchVideos({ query: { q: 'nimukama', page: '1', limit: '3' }, user: null }, res, () => {});

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.length, 3);
  assert.equal(res.body.data[0].id, 'r2-11');
  assert.equal(res.body.pagination.total, 12);
  assert.equal(res.body.pagination.totalPages, 4);
  assert.equal(res.body.pagination.hasMore, true);
  assert.equal(getSignedDownloadUrlMock.mock.callCount(), 6);
});
