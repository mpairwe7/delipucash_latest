import crypto from 'node:crypto';
import prisma from '../lib/prisma.mjs';
import { processMtnPayment, processAirtelPayment } from './paymentController.mjs';
import { publishEvent } from '../lib/eventBus.mjs';
import { validateDisbursementAmount } from '../lib/amountLimits.mjs';
import { isValidUuid } from '../lib/validation.ts';
import { logger } from '../lib/logger.ts';
import { recordPointsCredit } from '../lib/ledger.ts';

const MAX_POINTS_PER_SESSION = 500;
const MAX_QUIZ_LIMIT = 50;

function safeCompare(a, b) {
  const digestA = crypto.createHash('sha256').update(String(a)).digest();
  const digestB = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

function getQuestionType(options) {
  if (!options) return 'text';
  const optionArray = Array.isArray(options) ? options : Object.values(options);
  if (optionArray.length === 2) {
    const normalized = optionArray.map((o) => String(o).toLowerCase());
    if (
      (normalized.includes('true') && normalized.includes('false')) ||
      (normalized.includes('yes') && normalized.includes('no'))
    ) {
      return 'boolean';
    }
  }
  return 'single_choice';
}

function shuffleInPlace(items) {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

export const getUploadedQuestions = async (req, res) => {
  const rawLimit = Number(req.query.limit ?? 10);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(1, Math.trunc(rawLimit)), MAX_QUIZ_LIMIT)
    : 10;
  const shouldShuffle = req.query.shuffle !== 'false';

  const questions = await prisma.rewardQuestion.findMany({
    where: {
      isActive: true,
      isInstantReward: false,
      OR: [{ expiryTime: null }, { expiryTime: { gt: new Date() } }],
    },
    take: Math.min(limit * 2, 100),
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      text: true,
      options: true,
      rewardAmount: true,
      questionType: true,
      createdAt: true,
    },
  });

  if (shouldShuffle) shuffleInPlace(questions);
  const sliced = questions.slice(0, limit);

  const quizQuestions = sliced.map((q) => ({
    id: q.id,
    text: q.text,
    options: q.options,
    category: 'General',
    difficulty: 'medium',
    pointValue: Math.min(Math.max(1, q.rewardAmount || 10), 50),
    timeLimit: 90,
    type: q.questionType === 'text_input' ? 'text' : getQuestionType(q.options),
  }));

  return res.json({
    questions: quizQuestions,
    total: quizQuestions.length,
    source: 'database',
  });
};

export const getUserPoints = async (req, res) => {
  const { userId } = req.params;
  if (!isValidUuid(userId)) {
    return res.status(400).json({ message: 'Invalid user ID' });
  }

  const isPrivileged = ['ADMIN', 'MODERATOR'].includes(req.user?.role);
  if (userId !== req.user?.id && !isPrivileged) {
    return res.status(403).json({ message: 'Access denied' });
  }

  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: { id: true, email: true, points: true },
  });

  if (!user) {
    return res.status(404).json({ message: 'User not found' });
  }

  const [redemptionsAgg, pendingAgg] = await Promise.all([
    prisma.reward.aggregate({
      where: {
        userEmail: user.email,
        description: { contains: 'Redeemed' },
      },
      _sum: { points: true },
    }),
    prisma.rewardRedemption.aggregate({
      where: { userId: user.id, status: 'PENDING' },
      _sum: { cashValue: true },
    }),
  ]);

  const redeemedPoints = Math.abs(redemptionsAgg._sum.points || 0);

  return res.json({
    userId: user.id,
    totalPoints: user.points + redeemedPoints,
    availablePoints: user.points,
    redeemedPoints,
    pendingRedemption: pendingAgg._sum.cashValue || 0,
  });
};

export const updateUserPoints = async (req, res) => {
  const { userId: targetUserId, points, sessionId, source = 'admin_adjustment' } = req.body || {};
  const userId = targetUserId && isValidUuid(targetUserId) ? targetUserId : req.user.id;

  const numPoints = Number(points);
  if (!Number.isInteger(numPoints) || numPoints < 0 || numPoints > MAX_POINTS_PER_SESSION) {
    return res.status(400).json({
      message: `points must be an integer between 0 and ${MAX_POINTS_PER_SESSION}`,
    });
  }

  const updatedUser = await prisma.$transaction(async (tx) => {
    if (numPoints === 0) {
      return tx.appUser.findUnique({
        where: { id: userId },
        select: { id: true, points: true, email: true },
      });
    }

    const rewardId = crypto.randomUUID();
    const normalizedSession = sessionId ? String(sessionId).slice(0, 64) : null;
    const idempotencyKey = normalizedSession
      ? `quiz:admin:${userId}:${normalizedSession}`
      : `quiz:admin:${rewardId}`;
    const credit = await recordPointsCredit(tx, {
      userId,
      points: numPoints,
      entryType: 'CREDIT_ADMIN',
      referenceType: 'Reward',
      referenceId: rewardId,
      idempotencyKey,
      description: `Quiz session points: ${String(source).slice(0, 64)} (${normalizedSession || 'manual'})`,
    });

    if (credit.replayed) {
      return tx.appUser.findUnique({
        where: { id: userId },
        select: { id: true, points: true, email: true },
      });
    }

    const user = await tx.appUser.update({
      where: { id: userId },
      data: { points: { increment: numPoints } },
      select: { id: true, points: true, email: true },
    });

    await tx.reward.create({
      data: {
        id: rewardId,
        userEmail: user.email,
        points: numPoints,
        description: `Quiz session points: ${String(source).slice(0, 64)} (${normalizedSession || 'manual'})`,
      },
    });
    return user;
  });

  if (!updatedUser) {
    return res.status(404).json({ message: 'User not found' });
  }

  publishEvent(userId, 'transaction.new', {
    type: 'reward',
    amount: numPoints,
    description: `Quiz session: ${String(source).slice(0, 64)}`,
    balance: updatedUser.points,
  }).catch(() => {});

  return res.json({
    userId: updatedUser.id,
    totalPoints: updatedUser.points,
    availablePoints: updatedUser.points,
    redeemedPoints: 0,
    pendingRedemption: 0,
  });
};

export const saveQuizSession = async (req, res) => {
  const userId = req.user.id;
  const { answers = [], startedAt, completedAt } = req.body || {};

  if (!Array.isArray(answers) || answers.length > MAX_QUIZ_LIMIT) {
    return res.status(400).json({
      message: `answers must be an array with at most ${MAX_QUIZ_LIMIT} entries`,
    });
  }

  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: { id: true, email: true },
  });
  if (!user) {
    return res.status(404).json({ message: 'User not found' });
  }

  const questionIds = [
    ...new Set(
      answers
        .map((a) => a?.questionId)
        .filter((id) => isValidUuid(id)),
    ),
  ];

  const dbQuestions = questionIds.length
    ? await prisma.rewardQuestion.findMany({
        where: { id: { in: questionIds }, isActive: true, isInstantReward: false },
        select: {
          id: true,
          correctAnswer: true,
          questionType: true,
          matchMode: true,
          rewardAmount: true,
        },
      })
    : [];

  const questionById = new Map(dbQuestions.map((q) => [q.id, q]));

  let correctCount = 0;
  let incorrectCount = 0;
  let maxStreak = 0;
  let currentStreak = 0;
  let rawAwardedPoints = 0;
  let totalTimeTaken = 0;
  let timedAnswers = 0;
  const seenQuestionIds = new Set();

  for (const entry of answers) {
    const qId = entry?.questionId;
    if (!isValidUuid(qId) || seenQuestionIds.has(qId)) continue;
    const question = questionById.get(qId);
    if (!question) continue;
    seenQuestionIds.add(qId);

    const selected = typeof entry?.selectedAnswer === 'string' ? entry.selectedAnswer.trim() : '';
    let isCorrect = false;
    if (selected) {
      if (question.questionType === 'text_input') {
        const accepted = question.correctAnswer.split('|').map((a) => a.trim());
        if ((question.matchMode || 'case_insensitive') === 'exact') {
          isCorrect = accepted.some((a) => safeCompare(selected, a));
        } else {
          const lower = selected.toLowerCase();
          isCorrect = accepted.some((a) => safeCompare(lower, a.toLowerCase()));
        }
      } else {
        isCorrect = safeCompare(selected, question.correctAnswer);
      }
    }

    if (isCorrect) {
      correctCount += 1;
      currentStreak += 1;
      if (currentStreak > maxStreak) maxStreak = currentStreak;
      rawAwardedPoints += 10;
    } else {
      incorrectCount += 1;
      currentStreak = 0;
    }

    const t = Number(entry?.timeTaken);
    if (Number.isFinite(t) && t >= 0) {
      totalTimeTaken += t;
      timedAnswers += 1;
    }
  }

  const awardedPoints = Math.min(rawAwardedPoints, MAX_POINTS_PER_SESSION);
  const sessionId = `quiz_${crypto.randomUUID()}`;

  if (awardedPoints > 0) {
    await prisma.$transaction(async (tx) => {
      const credit = await recordPointsCredit(tx, {
        userId,
        points: awardedPoints,
        entryType: 'CREDIT_REWARD_QUESTION',
        referenceType: 'QuizSession',
        referenceId: sessionId,
        idempotencyKey: `quiz:session:${sessionId}`,
        description: `Quiz session (${sessionId})`,
      });
      if (!credit.replayed) {
        await tx.appUser.update({
          where: { id: userId },
          data: { points: { increment: awardedPoints } },
        });
        await tx.reward.create({
          data: {
            userEmail: user.email,
            points: awardedPoints,
            description: `Quiz session (${sessionId})`,
          },
        });
      }
    });

    publishEvent(userId, 'quiz.completed', {
      sessionId,
      pointsEarned: awardedPoints,
      correctCount,
      incorrectCount,
      maxStreak,
    }).catch(() => {});
  }

  return res.json({
    id: sessionId,
    userId,
    totalPoints: awardedPoints,
    correctCount,
    incorrectCount,
    maxStreak,
    currentStreak,
    averageTimePerQuestion: timedAnswers > 0 ? totalTimeTaken / timedAnswers : 0,
    startedAt: startedAt || null,
    completedAt: completedAt || new Date().toISOString(),
  });
};

export const initiateDisbursement = async (req, res) => {
  const userId = req.user.id;
  const { amount, phoneNumber, provider, reason } = req.body || {};

  if (!amount || !phoneNumber || !provider) {
    return res.status(400).json({ message: 'Missing required fields: amount, phoneNumber, provider' });
  }
  if (!['MTN', 'AIRTEL'].includes(provider)) {
    return res.status(400).json({ message: 'Invalid provider' });
  }

  const numericAmount = Number(amount);
  try {
    validateDisbursementAmount(numericAmount, provider);
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }

  const referenceId = crypto.randomUUID();
  try {
    const paymentResult =
      provider === 'MTN'
        ? await processMtnPayment({
            amount: numericAmount,
            phoneNumber,
            userId,
            reason: String(reason || 'Reward disbursement').slice(0, 120),
            referenceId,
          })
        : await processAirtelPayment({
            amount: numericAmount,
            phoneNumber,
            userId,
            reason: String(reason || 'Reward disbursement').slice(0, 120),
            referenceId,
          });

    return res.json({
      success: Boolean(paymentResult?.success),
      reference: paymentResult?.reference || null,
      status: paymentResult?.success ? 'SUCCESSFUL' : paymentResult?.pending ? 'PENDING' : 'FAILED',
    });
  } catch (error) {
    logger.error({ userId, provider, err: error.message }, 'quiz_disbursement_failed');
    return res.status(500).json({
      success: false,
      reference: null,
      status: 'FAILED',
      message: 'Disbursement failed',
    });
  }
};
