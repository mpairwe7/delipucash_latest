import crypto from 'node:crypto';
import prisma from '../lib/prisma.mjs';
import { buildOptimizedQuery } from '../lib/queryStrategies.mjs';
import { publishEvent } from '../lib/eventBus.mjs';
import { isValidUuid } from '../lib/validation.ts';

function safeCompare(a, b) {
  const digestA = crypto.createHash('sha256').update(String(a)).digest();
  const digestB = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export const recordAttempt = async (req, res) => {
  const userId = req.user?.id;
  if (!userId) return res.status(401).json({ message: 'Authentication required' });

  const { questionId, selectedAnswer } = req.body || {};
  if (!isValidUuid(questionId) || typeof selectedAnswer !== 'string' || !selectedAnswer.trim()) {
    return res.status(400).json({ message: 'Valid questionId and selectedAnswer are required' });
  }

  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: { id: true, email: true, deletedAt: true },
  });
  if (!user || user.deletedAt) {
    return res.status(404).json({ message: 'User not found' });
  }

  const rewardQuestion = await prisma.rewardQuestion.findUnique({
    where: { id: questionId },
    select: { id: true, userId: true, correctAnswer: true, questionType: true, matchMode: true, isActive: true },
  });
  if (!rewardQuestion || !rewardQuestion.isActive) {
    return res.status(404).json({ message: 'Reward question not found' });
  }
  if (rewardQuestion.userId === user.id) {
    return res.status(403).json({ message: 'You cannot answer your own reward question.' });
  }

  const trimmed = selectedAnswer.trim();
  let isCorrect;
  if (rewardQuestion.questionType === 'text_input') {
    const accepted = rewardQuestion.correctAnswer.split('|').map((a) => a.trim());
    isCorrect = (rewardQuestion.matchMode || 'case_insensitive') === 'exact'
      ? accepted.some((a) => safeCompare(trimmed, a))
      : accepted.some((a) => safeCompare(trimmed.toLowerCase(), a.toLowerCase()));
  } else {
    isCorrect = safeCompare(trimmed, rewardQuestion.correctAnswer);
  }

  const attempt = await prisma.rewardQuestionAttempt.create({
    data: {
      userEmail: user.email,
      rewardQuestionId: rewardQuestion.id,
      selectedAnswer: trimmed.slice(0, 1000),
      isCorrect,
    },
  });

  publishEvent(user.id, 'question.attempt', {
    attemptId: attempt.id,
    questionId: rewardQuestion.id,
    isCorrect,
  }).catch(() => {});

  return res.status(201).json({ message: 'Attempt recorded', attempt });
};

export const getAttemptsByUser = async (req, res) => {
  const { phoneNumber } = req.params;
  const user = await prisma.appUser.findFirst({
    where: { phone: phoneNumber, deletedAt: null },
    select: { id: true, email: true },
  });
  if (!user) return res.status(404).json({ message: 'User not found' });

  const isPrivileged = ['ADMIN', 'MODERATOR'].includes(req.user?.role);
  if (user.id !== req.user?.id && !isPrivileged) {
    return res.status(403).json({ message: 'Access denied' });
  }

  const page = Math.max(1, Math.trunc(Number(req.query.page) || 1));
  const limit = Math.min(100, Math.max(1, Math.trunc(Number(req.query.limit) || 50)));

  const attempts = await prisma.rewardQuestionAttempt.findMany(
    buildOptimizedQuery('RewardQuestionAttempt', {
      where: { userEmail: user.email },
      orderBy: [{ attemptedAt: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
  );

  return res.json(attempts.map(({ userEmail: _e, ...rest }) => rest));
};
