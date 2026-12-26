import prisma from './prisma.mjs';
import {
  uploadFile,
  generateObjectKey,
  getSignedDownloadUrl,
} from './r2.mjs';
import { sendEmail } from './emailService.mjs';
import { safeJsonStringify, escapeHtml } from './jsonSafe.ts';
import { createLogger } from './logger.ts';

const log = createLogger('data-export');

const EXPORT_TTL_SECONDS = 48 * 60 * 60;
const EXPORT_ROW_LIMIT = 5000;

async function assembleUserExport(userId) {
  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      phone: true,
      points: true,
      avatar: true,
      role: true,
      twoFactorEnabled: true,
      emailVerified: true,
      subscriptionStatus: true,
      surveysubscriptionStatus: true,
      videoSubscriptionStatus: true,
      privacySettings: true,
      referralCode: true,
      referredBy: true,
      verifiedMomoNumbers: true,
      followersCount: true,
      followingCount: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  const [sessions, notifications, questions, responses] = await Promise.all([
    prisma.loginSession.findMany({
      where: { userId },
      select: {
        id: true,
        deviceInfo: true,
        location: true,
        loginTime: true,
        lastActivity: true,
        logoutTime: true,
        isActive: true,
      },
      take: EXPORT_ROW_LIMIT,
    }),
    prisma.notification.findMany({ where: { userId }, take: EXPORT_ROW_LIMIT }),
    prisma.question.findMany({ where: { userId }, take: EXPORT_ROW_LIMIT }),
    prisma.response.findMany({ where: { userId }, take: EXPORT_ROW_LIMIT }),
  ]);

  const [surveys, surveyResponses, rewards, rewardRedemptions] = await Promise.all([
    prisma.survey.findMany({ where: { userId }, take: EXPORT_ROW_LIMIT }),
    prisma.surveyResponse.findMany({ where: { userId }, take: EXPORT_ROW_LIMIT }),
    prisma.reward.findMany({ where: { user: { id: userId } }, take: EXPORT_ROW_LIMIT }),
    prisma.rewardRedemption.findMany({ where: { userId }, take: EXPORT_ROW_LIMIT }),
  ]);

  const [rewardQuestionAttempts, questionAttempts, payments, videos] = await Promise.all([
    prisma.rewardQuestionAttempt.findMany({ where: { user: { id: userId } }, take: EXPORT_ROW_LIMIT }),
    prisma.questionAttempt.findMany({ where: { user: { id: userId } }, take: EXPORT_ROW_LIMIT }),
    prisma.payment.findMany({ where: { userId }, take: EXPORT_ROW_LIMIT }),
    prisma.video.findMany({ where: { userId }, take: EXPORT_ROW_LIMIT }),
  ]);

  const [videoLikes, videoBookmarks, videoComments, videoShares] = await Promise.all([
    prisma.videoLike.findMany({ where: { userId }, take: EXPORT_ROW_LIMIT }),
    prisma.videoBookmark.findMany({ where: { userId }, take: EXPORT_ROW_LIMIT }),
    prisma.comment.findMany({ where: { userId }, take: EXPORT_ROW_LIMIT }),
    prisma.videoShare.findMany({ where: { userId }, take: EXPORT_ROW_LIMIT }),
  ]);

  const [videoFeedback, ads, referralsMade, referralReceived] = await Promise.all([
    prisma.videoFeedback.findMany({ where: { userId }, take: EXPORT_ROW_LIMIT }),
    prisma.ad.findMany({ where: { userId }, take: EXPORT_ROW_LIMIT }),
    prisma.referral.findMany({ where: { inviterId: userId }, take: EXPORT_ROW_LIMIT }),
    prisma.referral.findUnique({ where: { inviteeId: userId } }),
  ]);

  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    notice: 'This file contains personal records tied to your DelipuCash account. Treat it as sensitive.',
    profile: user,
    sessions,
    notifications,
    questionsCreated: questions,
    questionResponsesGiven: responses,
    questionAttempts,
    rewardQuestionAttempts,
    surveysCreated: surveys,
    surveyResponsesGiven: surveyResponses,
    rewards,
    rewardRedemptions,
    payments,
    videosUploaded: videos,
    videoLikes,
    videoBookmarks,
    videoComments,
    videoShares,
    videoFeedback,
    adsCreated: ads,
    referrals: { sentByYou: referralsMade, receivedByYou: referralReceived },
  };
}

export async function exportUserData(userId, { email } = {}) {
  const snapshot = await assembleUserExport(userId);
  const json = safeJsonStringify(snapshot, 2);
  const buffer = Buffer.from(json, 'utf8');

  const key = generateObjectKey('exports', 'delipucash-export.json', userId);

  await uploadFile(
    buffer,
    key,
    'application/json',
    { 'export-user': userId, purpose: 'gdpr-export' },
    {
      cacheControl: 'private, no-store',
      contentDisposition: 'attachment; filename="delipucash-export.json"',
    },
  );

  const downloadUrl = await getSignedDownloadUrl(key, EXPORT_TTL_SECONDS, {
    responseContentDisposition: 'attachment; filename="delipucash-export.json"',
  });

  if (email) {
    const safeUrl = escapeHtml(downloadUrl);
    await sendEmail(
      email,
      'Your DelipuCash data export is ready',
      `Hi,\n\nYou requested a copy of your DelipuCash data. Download it within 48 hours:\n\n${downloadUrl}\n\nIf you didn't request this, reset your password immediately.\n\n— DelipuCash`,
      `<p>Hi,</p>
       <p>You requested a copy of your DelipuCash data. Download it within 48 hours from the link below:</p>
       <p><a href="${safeUrl}" style="display:inline-block;padding:12px 24px;background:#4D4DFF;color:#fff;border-radius:8px;text-decoration:none;font-weight:600;">Download my data</a></p>
       <p style="color:#6b7280;font-size:13px;">If the button doesn't work, copy this URL:<br/>${safeUrl}</p>
       <p style="color:#6b7280;font-size:13px;">If you didn't request this export, please reset your password immediately.</p>`,
    ).catch((err) => log.warn({ err: err.message }, 'Data export email failed'));
  }

  return { key, downloadUrl, expiresInSeconds: EXPORT_TTL_SECONDS, sizeBytes: buffer.length };
}
