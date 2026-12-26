import prisma from '../lib/prisma.mjs';
import { getStore, cached } from '../lib/memoryCache.mjs';

const exploreCache = getStore('explore', 10);
const EXPLORE_TTL_MS = 5 * 60 * 1000;

export const getExploreItems = async (_req, res) => {
  try {
    const now = new Date();
    const items = await cached(exploreCache, 'explore:items', EXPLORE_TTL_MS, async () => {
      const [userCount, surveyCount, videoCount, topUser, topSurvey] = await Promise.all([
        prisma.appUser.count({ where: { deletedAt: null } }),
        prisma.survey.count({ where: { startDate: { lte: now }, endDate: { gt: now } } }),
        prisma.video.count(),
        prisma.appUser.findFirst({
          where: { deletedAt: null },
          orderBy: { points: 'desc' },
          select: { firstName: true, lastName: true },
        }),
        prisma.survey.findFirst({
          where: { startDate: { lte: now }, endDate: { gt: now } },
          orderBy: { createdAt: 'desc' },
          select: { id: true, title: true },
        }),
      ]);

      return [
        {
          id: 'discover',
          icon: 'compass',
          text: 'Discover',
          colors: ['rgba(0, 123, 85, 0.8)', 'rgba(0, 123, 85, 0.6)'],
          route: '/discover',
          description: `Join ${userCount} users and explore new content.`,
        },
        {
          id: 'community',
          icon: 'account-group',
          text: 'Community',
          colors: ['rgba(0, 123, 85, 0.7)', 'rgba(0, 123, 85, 0.5)'],
          route: '/community',
          description: `Active surveys: ${surveyCount}`,
        },
        {
          id: 'trends',
          icon: 'chart-line',
          text: 'Trends',
          colors: ['rgba(0, 123, 85, 0.6)', 'rgba(0, 123, 85, 0.4)'],
          route: '/trends',
          description: `Trending videos: ${videoCount}`,
        },
        {
          id: 'leaderboard',
          icon: 'trophy',
          text: 'Leaderboard',
          colors: ['rgba(0, 123, 85, 0.5)', 'rgba(0, 123, 85, 0.3)'],
          route: '/leaderboard',
          description: topUser ? `Top user: ${topUser.firstName} ${topUser.lastName}`.trim() : 'Be the first on the leaderboard',
        },
        {
          id: 'latest-survey',
          icon: 'clipboard-text',
          text: 'Latest Survey',
          colors: ['#2196F3', '#1976D2'],
          route: topSurvey ? `/SurveyAttempt?surveyId=${topSurvey.id}` : '/Survey',
          description: topSurvey ? topSurvey.title : 'No active surveys right now',
        },
      ];
    });

    return res.json(items);
  } catch (error) {
    console.error('Error in getExploreItems:', error);
    return res.status(500).json({ error: 'Failed to fetch explore items' });
  }
};
