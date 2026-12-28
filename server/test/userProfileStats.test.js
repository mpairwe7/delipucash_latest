import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

const prismaMock = {
  appUser: {
    findUnique: mock.fn(async () => null),
    count: mock.fn(async () => 0),
  },
  reward: {
    aggregate: mock.fn(async () => ({ _sum: { points: 0 } })),
    count: mock.fn(async () => 0),
    findMany: mock.fn(async () => []),
  },
  surveyResponse: {
    count: mock.fn(async () => 0),
  },
  questionAttempt: {
    count: mock.fn(async () => 0),
  },
  videoEvent: {
    count: mock.fn(async () => 0),
  },
};

mock.module('../lib/prisma.mjs', { exports: { default: prismaMock } });
mock.module('../lib/achievementChecker.mjs', {
  exports: { checkAndUnlockAchievements: async () => {} },
});
mock.module('../lib/dataExport.mjs', {
  exports: { exportUserData: async () => {} },
});

const {
  getUserProfile,
  getReferralStats,
  getUserStats,
} = await import('../controllers/userController.mjs');

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
}

test('getUserProfile selects and returns referralCode', async () => {
  prismaMock.appUser.findUnique.mock.resetCalls();
  prismaMock.appUser.findUnique.mock.mockImplementationOnce(async (args) => {
    assert.equal(args.select.referralCode, true);
    return {
      id: 'u-1',
      email: 'grace@example.com',
      firstName: 'Grace',
      lastName: 'Hopper',
      referralCode: 'GRACE123',
      points: 500,
    };
  });

  const res = makeRes();
  await getUserProfile({ user: { id: 'u-1' } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.referralCode, 'GRACE123');
});

test('getReferralStats aggregates both referral_bonus and referral_qualified rewards', async () => {
  prismaMock.appUser.findUnique.mock.resetCalls();
  prismaMock.appUser.count.mock.resetCalls();
  prismaMock.reward.aggregate.mock.resetCalls();

  prismaMock.appUser.findUnique.mock.mockImplementationOnce(async () => ({
    email: 'grace@example.com',
  }));
  prismaMock.appUser.count.mock.mockImplementationOnce(async () => 3);
  prismaMock.reward.aggregate.mock.mockImplementationOnce(async (args) => {
    assert.deepEqual(args.where.description, { in: ['referral_bonus', 'referral_qualified'] });
    return { _sum: { points: 1180 } };
  });

  const res = makeRes();
  await getReferralStats({ user: { id: 'u-1' } }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    referralCount: 3,
    totalBonusEarned: 1180,
  });
});

test('getUserStats returns aggregated stats and streak', async () => {
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-06-15T12:00:00.000Z') });
  try {
    const today = new Date();
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);

    prismaMock.appUser.findUnique.mock.mockImplementationOnce(async () => ({
      email: 'grace@example.com',
      points: 500,
    }));
    prismaMock.surveyResponse.count.mock.mockImplementationOnce(async () => 2);
    prismaMock.questionAttempt.count.mock.mockImplementationOnce(async () => 9);
    prismaMock.reward.count.mock.mockImplementationOnce(async () => 12);
    prismaMock.reward.aggregate.mock.mockImplementation(async (args) => {
      if (args.where?.createdAt) return { _sum: { points: 120 } };
      return { _sum: { points: 1500 } };
    });
    prismaMock.videoEvent.count.mock.mockImplementationOnce(async () => 4);
    prismaMock.reward.findMany.mock.mockImplementationOnce(async () => [
      { createdAt: today },
      { createdAt: yesterday },
    ]);

    const res = makeRes();
    await getUserStats({ user: { id: 'u-1' } }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.deepEqual(res.body.data, {
      surveysCompleted: 2,
      questionsAnswered: 9,
      rewardsEarned: 12,
      totalEarnings: 1500,
      rewardsThisWeek: 120,
      totalRewards: 500,
      totalPoints: 500,
      totalAnswers: 9,
      totalSurveysCompleted: 2,
      totalVideosWatched: 4,
      currentStreak: 2,
    });
  } finally {
    mock.timers.reset();
  }
});
