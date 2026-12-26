/**
 * Achievement Checker — Reactive milestone detection.
 *
 * Evaluates user stats against predefined milestones and creates
 * ACHIEVEMENT notifications for newly crossed thresholds.
 * Deduplicates via Notification.type + metadata.achievementKey —
 * no separate Achievement model needed.
 *
 * Called fire-and-forget after key user actions (survey completion,
 * reward earned, redemption, stats fetch).
 */

import prisma from './prisma.mjs';
import { createNotificationFromTemplateHelper } from '../controllers/notificationController.mjs';

// ---------------------------------------------------------------------------
// Milestone definitions
// ---------------------------------------------------------------------------

const MILESTONES = [
  { key: 'first_survey',     name: 'Survey Pioneer',     field: 'surveysCompleted',   threshold: 1 },
  { key: 'surveys_5',        name: 'Survey Enthusiast',   field: 'surveysCompleted',   threshold: 5 },
  { key: 'surveys_25',       name: 'Survey Master',       field: 'surveysCompleted',   threshold: 25 },
  { key: 'first_question',   name: 'Curious Mind',        field: 'questionsAnswered',  threshold: 1 },
  { key: 'questions_25',     name: 'Knowledge Seeker',    field: 'questionsAnswered',  threshold: 25 },
  { key: 'streak_7',         name: 'Week Warrior',        field: 'currentStreak',      threshold: 7 },
  { key: 'streak_30',        name: 'Monthly Champion',    field: 'currentStreak',      threshold: 30 },
  { key: 'earnings_5000',    name: 'Rising Earner',       field: 'totalEarnings',      threshold: 5000 },
  { key: 'earnings_50000',   name: 'Top Earner',          field: 'totalEarnings',      threshold: 50000 },
  { key: 'first_withdrawal', name: 'First Cashout',       field: 'redemptionsCount',   threshold: 1 },
  { key: 'videos_50',        name: 'Video Explorer',      field: 'videosWatched',      threshold: 50 },
];

// ---------------------------------------------------------------------------
// Stats fetcher (lightweight — skips streak calculation by default)
// ---------------------------------------------------------------------------

async function fetchAchievementStats(userId, opts = {}) {
  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: { email: true, deletedAt: true },
  });
  if (!user || user.deletedAt) return null;

  const [
    surveysCompleted,
    questionsAnswered,
    totalEarningsAgg,
    redemptionsCount,
    videosWatched,
  ] = await Promise.all([
    prisma.surveyResponse.count({ where: { userId } }),
    prisma.questionAttempt.count({ where: { userEmail: user.email } }),
    prisma.reward.aggregate({ where: { userEmail: user.email }, _sum: { points: true } }),
    prisma.rewardRedemption.count({ where: { userId } }),
    prisma.videoEvent.count({ where: { userId, eventType: 'play_3s' } }),
  ]);

  return {
    surveysCompleted,
    questionsAnswered,
    totalEarnings: totalEarningsAgg._sum.points || 0,
    redemptionsCount,
    videosWatched,
    currentStreak: opts.currentStreak ?? 0,
  };
}

export async function checkAndUnlockAchievements(userId, opts = {}) {
  const stats = await fetchAchievementStats(userId, opts);
  if (!stats) return [];

  const eligible = MILESTONES.filter((m) => (stats[m.field] ?? 0) >= m.threshold);
  if (eligible.length === 0) return [];

  const existingNotifications = await prisma.notification.findMany({
    where: {
      userId,
      type: 'ACHIEVEMENT',
    },
    select: { metadata: true },
  });

  const existingKeys = new Set(
    existingNotifications
      .map((n) => n.metadata?.achievementKey)
      .filter(Boolean),
  );

  const newlyUnlocked = [];
  for (const milestone of eligible) {
    if (existingKeys.has(milestone.key)) continue;

    try {
      const created = await createNotificationFromTemplateHelper(userId, 'ACHIEVEMENT', {
        achievement: milestone.name,
        achievementKey: milestone.key,
      });
      if (created) {
        existingKeys.add(milestone.key);
        newlyUnlocked.push(milestone.key);
      }
    } catch {
      // Do not record achievement as unlocked when notification write fails.
    }
  }

  return newlyUnlocked;
}
