import prisma from '../lib/prisma.mjs';
import { logger } from '../lib/logger.ts';

export async function requireSurveyCreatorAccess(req, res, next) {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, code: 'AUTH_REQUIRED', message: 'Authentication required' });
    }

    const user = await prisma.appUser.findUnique({
      where: { id: userId },
      select: {
        role: true,
        deletedAt: true,
        surveysubscriptionStatus: true,
        subscriptionStatus: true,
        currentSubscriptionId: true,
        updatedAt: true,
      },
    });

    if (!user || user.deletedAt) {
      return res.status(401).json({ success: false, code: 'AUTH_REQUIRED', message: 'Account not found' });
    }

    if (user.role === 'ADMIN' || user.role === 'MODERATOR') return next();

    const now = new Date();
    const activeMomoPayment = await prisma.payment.findFirst({
      where: {
        userId,
        status: 'SUCCESSFUL',
        featureType: 'SURVEY',
        startDate: { lte: now },
        endDate: { gt: now },
      },
      select: { id: true },
    });
    if (activeMomoPayment) return next();

    if (user.subscriptionStatus === 'ACTIVE') return next();

    if (user.surveysubscriptionStatus === 'ACTIVE') {
      const latestExpired = await prisma.payment.findFirst({
        where: { userId, status: 'SUCCESSFUL', featureType: 'SURVEY', endDate: { lt: now } },
        orderBy: { endDate: 'desc' },
        select: { id: true, endDate: true },
      });
      const belongsToExpiredMomo =
        latestExpired &&
        (user.currentSubscriptionId === latestExpired.id ||
          (user.updatedAt && new Date(user.updatedAt) <= new Date(latestExpired.endDate)));

      if (!belongsToExpiredMomo) return next();

      await prisma.appUser.update({
        where: { id: userId },
        data: { surveysubscriptionStatus: 'INACTIVE' },
      }).catch(() => {});
    }

    return res.status(403).json({
      success: false,
      code: 'SUBSCRIPTION_REQUIRED',
      message: 'An active survey subscription is required to create surveys.',
    });
  } catch (error) {
    logger.error({ err: error.message }, 'survey_access_check_failed');
    return res.status(500).json({ success: false, message: 'Failed to verify survey access' });
  }
}
