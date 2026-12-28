import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

const VALID_AD_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_USER_ID = '33333333-3333-4333-8333-333333333333';

const prismaMock = {
  rewardQuestion: {
    createManyAndReturn: mock.fn(async ({ data }) =>
      data.map((row, idx) => ({
        id: `rq-${idx + 1}`,
        ...row,
        winnersCount: 0,
        isCompleted: false,
        createdAt: new Date('2026-06-15T12:00:00.000Z'),
        updatedAt: new Date('2026-06-15T12:00:00.000Z'),
      })),
    ),
  },
  appUser: {
    findUnique: mock.fn(async () => ({ id: ADMIN_ID, role: 'MODERATOR' })),
  },
  uploadQuestion: {
    createManyAndReturn: mock.fn(async ({ data }) =>
      data.map((row, idx) => ({ id: `uq-${idx + 1}`, ...row })),
    ),
  },
  ad: {
    findMany: mock.fn(async () => []),
    findUnique: mock.fn(async () => null),
    count: mock.fn(async () => 0),
    create: mock.fn(async ({ data }) => ({ id: VALID_AD_ID, ...data })),
    updateMany: mock.fn(async () => ({ count: 1 })),
  },
};

mock.module('../lib/prisma.mjs', { exports: { default: prismaMock } });
mock.module('../lib/rewardConfig.mjs', {
  exports: {
    getRewardConfig: async () => ({
      surveyCompletionPoints: 10,
      pointsToCashNumerator: 2000,
      pointsToCashDenominator: 50,
      minWithdrawalPoints: 50,
      defaultRegularRewardAmount: 200,
      defaultInstantRewardAmount: 500,
      referralBonusPoints: 60,
    }),
    ugxToPoints: (u) => Math.ceil((u * 50) / 2000),
  },
});
mock.module('../lib/eventBus.mjs', {
  exports: { publishEvent: async () => {} },
});
mock.module('../lib/achievementChecker.mjs', {
  exports: { checkAndUnlockAchievements: async () => {} },
});
mock.module('../controllers/notificationController.mjs', {
  exports: { createNotificationFromTemplateHelper: async () => {} },
});
mock.module('../lib/r2.mjs', {
  exports: {
    getSignedDownloadUrl: async (key) => `https://signed.r2.local/${key}`,
    isSafeR2Key: (key) => typeof key === 'string' && key.length > 0 && !key.includes('..') && !key.startsWith('/'),
    STORAGE_PATHS: {
      VIDEOS: 'videos',
      THUMBNAILS: 'thumbnails',
      AVATARS: 'avatars',
      LIVESTREAMS: 'livestreams',
    },
    URL_EXPIRY: { DOWNLOAD_URL_EXPIRY: 86400 },
  },
});

const { createRewardQuestion, bulkCreateRewardQuestions } = await import('../controllers/rewardQuestionController.mjs');
const { uploadQuestions } = await import('../controllers/questionController.mjs');
const {
  getPendingAds,
  approveAd,
  rejectAd,
  pauseAd,
  resumeAd,
  createAd,
} = await import('../controllers/AdController.mjs');

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
}

test('bulkCreateRewardQuestions normalizes options, resolves keys, uses auth userId, and reports partial failures', async () => {
  prismaMock.rewardQuestion.createManyAndReturn.mock.resetCalls();

  const res = makeRes();
  await bulkCreateRewardQuestions(
    {
      user: { id: ADMIN_ID, role: 'MODERATOR' },
      body: {
        userId: 'spoofed-user-id',
        questions: [
          {
            text: 'What is the capital city of Uganda?',
            options: ['Nairobi', 'Kampala', 'Kigali'],
            correctAnswer: 'kampala',
          },
          {
            text: 'Name the branch of AI focused on learning from data.',
            type: 'text',
            options: { placeholder: 'Type answer', maxLength: 50 },
            correctAnswer: 'Machine learning|ML',
          },
          {
            text: 'Multi answer rejected?',
            options: ['A', 'B', 'C'],
            correctAnswer: ['A', 'B'],
          },
          {
            text: 'Bad reward rejected?',
            options: ['Yes', 'No'],
            correctAnswer: 'Yes',
            rewardAmount: -10,
          },
          {
            text: 'Case-insensitive duplicate keys rejected?',
            options: { a: 'Yes', A: 'No' },
            correctAnswer: 'a',
          },
          {
            text: 'Boolean reward rejected?',
            options: ['Yes', 'No'],
            correctAnswer: 'Yes',
            rewardAmount: false,
          },
        ],
      },
    },
    res,
  );

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.success, true);
  assert.equal(res.body.created, 2);
  assert.equal(res.body.failed, 4);
  assert.equal(res.body.errors.length, 4);

  const inserted = prismaMock.rewardQuestion.createManyAndReturn.mock.calls[0].arguments[0].data;
  assert.equal(inserted[0].userId, ADMIN_ID);
  assert.deepEqual(inserted[0].options, { A: 'Nairobi', B: 'Kampala', C: 'Kigali' });
  assert.equal(inserted[0].correctAnswer, 'B');
  assert.equal(inserted[0].rewardAmount, 200);
  assert.equal(inserted[0].isInstantReward, false);

  assert.equal(inserted[1].questionType, 'text_input');
  assert.equal(inserted[1].matchMode, 'case_insensitive');
  assert.equal(inserted[1].correctAnswer, 'Machine learning|ML');
  assert.deepEqual(inserted[1].options, { placeholder: 'Type answer', maxLength: 50 });
});

test('createRewardQuestion rejects negative rewardAmount instead of defaulting', async () => {
  const res = makeRes();
  await createRewardQuestion(
    {
      user: { id: ADMIN_ID, role: 'MODERATOR' },
      body: {
        text: 'Valid question text here?',
        options: { A: 'One', B: 'Two' },
        correctAnswer: 'A',
        rewardAmount: -10,
      },
    },
    res,
  );
  assert.equal(res.statusCode, 400);
});

test('bulkCreateRewardQuestions rejects >100 questions and all-invalid batches', async () => {
  const tooMany = Array.from({ length: 101 }, (_, i) => ({
    text: `Question ${i} text`,
    options: ['One', 'Two'],
    correctAnswer: 'One',
  }));
  const resCap = makeRes();
  await bulkCreateRewardQuestions({ user: { id: ADMIN_ID }, body: { questions: tooMany } }, resCap);
  assert.equal(resCap.statusCode, 400);

  const resInvalid = makeRes();
  await bulkCreateRewardQuestions(
    { user: { id: ADMIN_ID }, body: { questions: [{ text: 'No', options: [], correctAnswer: '' }] } },
    resInvalid,
  );
  assert.equal(resInvalid.statusCode, 400);
  assert.equal(resInvalid.body.created, 0);
  assert.equal(resInvalid.body.failed, 1);
});

test('uploadQuestions strictly whitelists fields, drops inverted min/max, and uses createManyAndReturn', async () => {
  prismaMock.uploadQuestion.createManyAndReturn.mock.resetCalls();

  const res = makeRes();
  await uploadQuestions(
    {
      user: { id: ADMIN_ID },
      body: {
        questions: [
          {
            text: '  Valid uploaded question?  ',
            type: 'single_choice',
            options: ['A', 'B'],
            correctAnswer: 'A',
            isAdminOverride: true,
            category: 'ShouldBeDropped',
            minValue: '3',
            maxValue: 'bad-int',
          },
          { text: 'Inverted bounds?', minValue: 10, maxValue: 2 },
          { text: '   ' },
        ],
      },
    },
    res,
  );

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.count, 1);
  const inserted = prismaMock.uploadQuestion.createManyAndReturn.mock.calls[0].arguments[0].data[0];
  assert.equal(inserted.text, 'Valid uploaded question?');
  assert.equal(inserted.userId, ADMIN_ID);
  assert.deepEqual(inserted.correctAnswers, ['A']);
  assert.equal(inserted.minValue, 3);
  assert.equal(inserted.maxValue, null);
  assert.equal('isAdminOverride' in inserted, false);
  assert.equal('category' in inserted, false);
});

test('getPendingAds clamps pagination and signs only owned R2 media URLs', async () => {
  prismaMock.ad.findMany.mock.resetCalls();
  prismaMock.ad.findMany.mock.mockImplementationOnce(async () => [
    {
      id: VALID_AD_ID,
      userId: ADMIN_ID,
      title: 'Pending Campaign',
      r2ImageKey: `thumbnails/${ADMIN_ID}/img.png`,
      imageUrl: 'https://raw.example/img.png',
      videoUrl: null,
      thumbnailUrl: null,
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      userId: ADMIN_ID,
      title: 'Legacy Foreign Key Campaign',
      r2ImageKey: `videos/${OTHER_USER_ID}/secret.mp4`,
      imageUrl: 'https://raw.example/fallback.png',
      videoUrl: null,
      thumbnailUrl: null,
    },
  ]);
  prismaMock.ad.count.mock.mockImplementationOnce(async () => 2);

  const res = makeRes();
  await getPendingAds({ query: { limit: '500', offset: '-10' } }, res);

  assert.equal(res.statusCode, 200);
  const findArgs = prismaMock.ad.findMany.mock.calls[0].arguments[0];
  assert.equal(findArgs.take, 50);
  assert.equal(findArgs.skip, 0);
  assert.equal(res.body.data[0].imageUrl, `https://signed.r2.local/thumbnails/${ADMIN_ID}/img.png`);
  assert.equal(res.body.data[1].imageUrl, 'https://raw.example/fallback.png');
  assert.equal(res.body.pagination.limit, 50);
  assert.equal(res.body.pagination.offset, 0);
});

test('approveAd and rejectAd enforce pending-only transitions, preserve isActive, and validate UUID/reason', async () => {
  const resBadApprove = makeRes();
  await approveAd({ params: { adId: 'not-a-uuid' }, user: { id: ADMIN_ID } }, resBadApprove);
  assert.equal(resBadApprove.statusCode, 400);

  prismaMock.ad.findUnique = mock.fn(async () => null);
  const resMissingApprove = makeRes();
  await approveAd({ params: { adId: VALID_AD_ID }, user: { id: ADMIN_ID } }, resMissingApprove);
  assert.equal(resMissingApprove.statusCode, 404);

  prismaMock.ad.findUnique = mock.fn(async () => ({ id: VALID_AD_ID, status: 'completed', isActive: false }));
  const resCompletedApprove = makeRes();
  await approveAd({ params: { adId: VALID_AD_ID }, user: { id: ADMIN_ID } }, resCompletedApprove);
  assert.equal(resCompletedApprove.statusCode, 409);

  prismaMock.ad.updateMany = mock.fn(async () => ({ count: 1 }));
  prismaMock.ad.findUnique = mock.fn(async ({ select }) =>
    select ? { id: VALID_AD_ID, status: 'pending', isActive: false } : { id: VALID_AD_ID, status: 'approved', isActive: false },
  );
  const resOkApprove = makeRes();
  await approveAd({ params: { adId: VALID_AD_ID }, user: { id: ADMIN_ID } }, resOkApprove);
  assert.equal(resOkApprove.statusCode, 200);
  const approveData = prismaMock.ad.updateMany.mock.calls[0].arguments[0].data;
  assert.equal(approveData.status, 'approved');
  assert.equal(approveData.isActive, false);
  assert.equal(approveData.approvedBy, ADMIN_ID);

  const resShortReason = makeRes();
  await rejectAd(
    { params: { adId: VALID_AD_ID }, user: { id: ADMIN_ID }, body: { reason: 'no' } },
    resShortReason,
  );
  assert.equal(resShortReason.statusCode, 400);

  prismaMock.ad.findUnique = mock.fn(async () => ({ id: VALID_AD_ID, status: 'approved' }));
  const resAlreadyLiveReject = makeRes();
  await rejectAd(
    {
      params: { adId: VALID_AD_ID },
      user: { id: ADMIN_ID },
      body: { reason: 'Late rejection attempt', expectedStatus: 'pending' },
    },
    resAlreadyLiveReject,
  );
  assert.equal(resAlreadyLiveReject.statusCode, 409);

  prismaMock.ad.updateMany = mock.fn(async () => ({ count: 1 }));
  prismaMock.ad.findUnique = mock.fn(async ({ select }) =>
    select
      ? { id: VALID_AD_ID, status: 'approved', approvedAt: new Date() }
      : { id: VALID_AD_ID, status: 'rejected', isActive: false, approvedAt: null },
  );
  const resTakedownReject = makeRes();
  await rejectAd(
    { params: { adId: VALID_AD_ID }, user: { id: ADMIN_ID }, body: { reason: 'Policy takedown' } },
    resTakedownReject,
  );
  assert.equal(resTakedownReject.statusCode, 200);
  const takedownData = prismaMock.ad.updateMany.mock.calls[0].arguments[0].data;
  assert.equal(takedownData.status, 'rejected');
  assert.equal(takedownData.approvedAt, null);
  assert.equal(takedownData.isActive, false);

  prismaMock.ad.updateMany = mock.fn(async () => ({ count: 1 }));
  prismaMock.ad.findUnique = mock.fn(async ({ select }) =>
    select ? { id: VALID_AD_ID, status: 'pending' } : { id: VALID_AD_ID, status: 'rejected', isActive: false },
  );
  const resOkReject = makeRes();
  await rejectAd(
    { params: { adId: VALID_AD_ID }, user: { id: ADMIN_ID }, body: { reason: '  Misleading copy  ' } },
    resOkReject,
  );
  assert.equal(resOkReject.statusCode, 200);
  const rejectData = prismaMock.ad.updateMany.mock.calls[0].arguments[0].data;
  assert.equal(rejectData.status, 'rejected');
  assert.equal(rejectData.isActive, false);
  assert.equal(rejectData.approvedAt, null);
  assert.equal(rejectData.rejectionReason, 'Misleading copy');

  const now = new Date();
  prismaMock.ad.updateMany = mock.fn(async () => ({ count: 0 }));
  prismaMock.ad.findUnique = mock.fn(async ({ select }) =>
    select
      ? {
          id: VALID_AD_ID,
          status: 'rejected',
          approvedBy: ADMIN_ID,
          rejectionReason: 'Misleading copy',
          updatedAt: now,
        }
      : { id: VALID_AD_ID, status: 'rejected', isActive: false, rejectionReason: 'Misleading copy' },
  );
  const resRejectReplay = makeRes();
  await rejectAd(
    { params: { adId: VALID_AD_ID }, user: { id: ADMIN_ID }, body: { reason: 'Misleading copy' } },
    resRejectReplay,
  );
  assert.equal(resRejectReplay.statusCode, 200);
  assert.equal(prismaMock.ad.updateMany.mock.callCount(), 0);
});

test('approveAd recovers legacy unapproved paused ads, checks revision, and replays idempotently', async () => {
  const loadedAt = new Date('2026-12-28T08:00:00.000Z');
  const modifiedAt = new Date('2026-12-28T08:05:00.000Z');

  prismaMock.ad.updateMany = mock.fn(async () => ({ count: 1 }));
  prismaMock.ad.findUnique = mock.fn(async ({ select }) =>
    select
      ? { id: VALID_AD_ID, status: 'paused', isActive: false, approvedAt: null, updatedAt: loadedAt }
      : { id: VALID_AD_ID, status: 'approved', isActive: false, approvedAt: modifiedAt },
  );
  const resRecover = makeRes();
  await approveAd(
    { params: { adId: VALID_AD_ID }, user: { id: ADMIN_ID }, body: { expectedUpdatedAt: loadedAt.toISOString() } },
    resRecover,
  );
  assert.equal(resRecover.statusCode, 200);

  prismaMock.ad.updateMany = mock.fn(async () => ({ count: 0 }));
  prismaMock.ad.findUnique = mock.fn(async () => ({
    id: VALID_AD_ID,
    status: 'pending',
    isActive: true,
    approvedAt: null,
    updatedAt: modifiedAt,
  }));
  const resStale = makeRes();
  await approveAd(
    { params: { adId: VALID_AD_ID }, user: { id: ADMIN_ID }, body: { expectedUpdatedAt: loadedAt.toISOString() } },
    resStale,
  );
  assert.equal(resStale.statusCode, 409);

  const modified500ms = new Date(loadedAt.getTime() + 500);
  prismaMock.ad.findUnique = mock.fn(async () => ({
    id: VALID_AD_ID,
    status: 'pending',
    isActive: true,
    approvedAt: null,
    updatedAt: modified500ms,
  }));
  const resStale500ms = makeRes();
  await approveAd(
    { params: { adId: VALID_AD_ID }, user: { id: ADMIN_ID }, body: { expectedUpdatedAt: loadedAt.toISOString() } },
    resStale500ms,
  );
  assert.equal(resStale500ms.statusCode, 409);

  const recentApproved = new Date();
  prismaMock.ad.updateMany = mock.fn(async () => ({ count: 0 }));
  prismaMock.ad.findUnique = mock.fn(async ({ select }) =>
    select
      ? {
          id: VALID_AD_ID,
          status: 'approved',
          isActive: true,
          approvedBy: ADMIN_ID,
          approvedAt: recentApproved,
          updatedAt: recentApproved,
        }
      : { id: VALID_AD_ID, status: 'approved', isActive: true, approvedAt: recentApproved },
  );
  const resReplay = makeRes();
  await approveAd({ params: { adId: VALID_AD_ID }, user: { id: ADMIN_ID }, body: {} }, resReplay);
  assert.equal(resReplay.statusCode, 200);
  assert.equal(prismaMock.ad.updateMany.mock.callCount(), 0);
});

test('bulkCreateRewardQuestions rejects >1000-char text answers, __proto__ keys, and malformed numeric objects', async () => {
  prismaMock.rewardQuestion.createManyAndReturn.mock.resetCalls();

  const res = makeRes();
  await bulkCreateRewardQuestions(
    {
      user: { id: ADMIN_ID, role: 'MODERATOR' },
      body: {
        questions: [
          {
            text: 'Text question with overlong accepted answer?',
            type: 'text',
            correctAnswer: 'x'.repeat(1001),
          },
          {
            text: 'Question with dangerous option key?',
            options: JSON.parse('{"__proto__":"One","B":"Two"}'),
            correctAnswer: 'B',
          },
          {
            text: 'Question with malformed rewardAmount object?',
            options: ['A', 'B'],
            correctAnswer: 'A',
            rewardAmount: { toString: 42 },
          },
          {
            text: 'Question with malformed maxWinners object?',
            options: ['A', 'B'],
            correctAnswer: 'A',
            maxWinners: { toString: 42 },
          },
          {
            text: 'Valid sibling question survives?',
            options: ['North', 'South'],
            correctAnswer: 'North',
          },
        ],
      },
    },
    res,
  );

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.created, 1);
  assert.equal(res.body.failed, 4);
  assert.equal(res.body.errors.length, 4);
  assert.match(res.body.errors[0], /1,000 characters/i);
  assert.match(res.body.errors[1], /unsupported option key/i);
});

test('uploadQuestions rejects boolean choice arrays instead of saving empty arrays', async () => {
  prismaMock.uploadQuestion.createManyAndReturn.mock.resetCalls();

  const res = makeRes();
  await uploadQuestions(
    {
      user: { id: ADMIN_ID },
      body: {
        questions: [
          {
            text: 'Boolean options should be rejected?',
            type: 'single_choice',
            options: [true, false],
            correctAnswers: [true],
          },
          {
            text: 'Valid string options pass?',
            type: 'single_choice',
            options: ['True', 'False'],
            correctAnswers: ['True'],
          },
        ],
      },
    },
    res,
  );

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.count, 1);
  const inserted = prismaMock.uploadQuestion.createManyAndReturn.mock.calls[0].arguments[0].data;
  assert.equal(inserted[0].text, 'Valid string options pass?');
});

test('bulkCreateRewardQuestions rejects blank options and isolates malformed option/answer objects', async () => {
  prismaMock.rewardQuestion.createManyAndReturn.mock.resetCalls();

  const res = makeRes();
  await bulkCreateRewardQuestions(
    {
      user: { id: ADMIN_ID, role: 'MODERATOR' },
      body: {
        questions: [
          {
            text: 'Blank option question should fail?',
            options: ['one', '', 'three', 'four'],
            correctAnswer: 'C',
          },
          {
            text: 'Malformed option object should fail cleanly?',
            options: [{ toString: 42 }, 'Two'],
            correctAnswer: 'Two',
          },
          {
            text: 'Malformed answer object should fail cleanly?',
            options: ['One', 'Two'],
            correctAnswer: { toString: 42 },
          },
          {
            text: 'Valid sibling question should still insert?',
            options: ['Alpha', 'Beta'],
            correctAnswer: 'Beta',
          },
        ],
      },
    },
    res,
  );

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.created, 1);
  assert.equal(res.body.failed, 3);
  assert.equal(res.body.errors.length, 3);
  assert.match(res.body.errors[0], /without blanks/i);
  const inserted = prismaMock.rewardQuestion.createManyAndReturn.mock.calls[0].arguments[0].data;
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].correctAnswer, 'B');
});

test('uploadQuestions rejects rows with more than 20 options instead of truncating', async () => {
  prismaMock.uploadQuestion.createManyAndReturn.mock.resetCalls();

  const res = makeRes();
  await uploadQuestions(
    {
      user: { id: ADMIN_ID },
      body: {
        questions: [
          {
            text: 'Too many options question?',
            type: 'single_choice',
            options: Array.from({ length: 21 }, (_, i) => `Option ${i + 1}`),
            correctAnswers: ['Option 21'],
          },
          {
            text: 'Valid question within limit?',
            type: 'single_choice',
            options: ['Yes', 'No'],
            correctAnswers: ['Yes'],
          },
        ],
      },
    },
    res,
  );

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.count, 1);
  const inserted = prismaMock.uploadQuestion.createManyAndReturn.mock.calls[0].arguments[0].data;
  assert.equal(inserted[0].text, 'Valid question within limit?');
});

test('pauseAd and resumeAd block self-approval bypass on unapproved ads', async () => {
  prismaMock.ad.findUnique = mock.fn(async () => ({
    id: VALID_AD_ID, userId: ADMIN_ID, status: 'pending', approvedAt: null,
  }));
  const resPausePending = makeRes();
  await pauseAd({ params: { adId: VALID_AD_ID }, user: { id: ADMIN_ID } }, resPausePending);
  assert.equal(resPausePending.statusCode, 400);

  prismaMock.ad.findUnique = mock.fn(async () => ({
    id: VALID_AD_ID, userId: ADMIN_ID, status: 'paused', approvedAt: null,
  }));
  const resResumeUnapproved = makeRes();
  await resumeAd({ params: { adId: VALID_AD_ID }, user: { id: ADMIN_ID } }, resResumeUnapproved);
  assert.equal(resResumeUnapproved.statusCode, 400);

  const approvedAt = new Date();
  prismaMock.ad.updateMany = mock.fn(async () => ({ count: 1 }));
  prismaMock.ad.findUnique = mock.fn(async () => ({
    id: VALID_AD_ID, userId: ADMIN_ID, status: 'approved', isActive: false, approvedAt,
  }));
  const resResumeInactiveApproved = makeRes();
  await resumeAd({ params: { adId: VALID_AD_ID }, user: { id: ADMIN_ID } }, resResumeInactiveApproved);
  assert.equal(resResumeInactiveApproved.statusCode, 200);
});

test('createAd rejects foreign/unsafe R2 keys, bad priority/sizes, boolean budget, NaN budgets, and inverted dates', async () => {
  const baseBody = {
    title: 'Launch Campaign',
    description: 'High impact promotional ad campaign description.',
    imageUrl: 'https://cdn.example.com/banner.jpg',
    targetUrl: 'https://example.com',
    totalBudget: 10000,
    bidAmount: 500,
  };

  const resForeignKey = makeRes();
  await createAd(
    { user: { id: ADMIN_ID, role: 'MODERATOR' }, body: { ...baseBody, r2VideoKey: `videos/${OTHER_USER_ID}/secret.mp4` } },
    resForeignKey,
  );
  assert.equal(resForeignKey.statusCode, 403);

  const resTraversalKey = makeRes();
  await createAd(
    { user: { id: ADMIN_ID, role: 'MODERATOR' }, body: { ...baseBody, r2ImageKey: '../etc/passwd' } },
    resTraversalKey,
  );
  assert.equal(resTraversalKey.statusCode, 400);

  const resBadPriority = makeRes();
  await createAd(
    { user: { id: ADMIN_ID, role: 'MODERATOR' }, body: { ...baseBody, priority: 'abc' } },
    resBadPriority,
  );
  assert.equal(resBadPriority.statusCode, 400);

  const resBadSize = makeRes();
  await createAd(
    { user: { id: ADMIN_ID, role: 'MODERATOR' }, body: { ...baseBody, imageSizeBytes: 'not-a-number' } },
    resBadSize,
  );
  assert.equal(resBadSize.statusCode, 400);

  const resBoolBudget = makeRes();
  await createAd(
    { user: { id: ADMIN_ID, role: 'MODERATOR' }, body: { ...baseBody, totalBudget: false } },
    resBoolBudget,
  );
  assert.equal(resBoolBudget.statusCode, 400);

  const resNan = makeRes();
  await createAd(
    { user: { id: ADMIN_ID, role: 'MODERATOR' }, body: { ...baseBody, totalBudget: 'abc' } },
    resNan,
  );
  assert.equal(resNan.statusCode, 400);

  const resDates = makeRes();
  await createAd(
    {
      user: { id: ADMIN_ID, role: 'MODERATOR' },
      body: {
        ...baseBody,
        startDate: '2026-12-20T00:00:00.000Z',
        endDate: '2026-12-10T00:00:00.000Z',
      },
    },
    resDates,
  );
  assert.equal(resDates.statusCode, 400);
});
