import crypto from 'node:crypto';
import prisma from '../lib/prisma.mjs';
import { buildOptimizedQuery } from '../lib/queryStrategies.mjs';
import { publishEvent } from '../lib/eventBus.mjs';
import { getRewardConfig, ugxToPoints } from '../lib/rewardConfig.mjs';
import { createNotificationFromTemplateHelper } from './notificationController.mjs';
import { checkAndUnlockAchievements } from '../lib/achievementChecker.mjs';
import { createPaymentLogger, maskPhone } from '../lib/paymentLogger.mjs';
import { isValidUuid } from '../lib/validation.ts';
import { recordPointsCredit } from '../lib/ledger.ts';

const log = createPaymentLogger('instant-reward');
const PAYMENT_MAX_RETRIES = 3;
const PAYMENT_BASE_DELAY_MS = 1000;
const STALE_PENDING_THRESHOLD_MS = 5 * 60 * 1000;

function safeCompare(a, b) {
  const digestA = crypto.createHash('sha256').update(String(a)).digest();
  const digestB = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

function maskEmail(email) {
  if (!email) return '***';
  const [local, domain] = String(email).split('@');
  if (!domain) return '***';
  return `${local[0] || '*'}***@${domain}`;
}

function detectProviderFromPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  let local = digits;
  if (local.startsWith('256') && local.length >= 12) local = '0' + local.slice(3);
  if (/^07[678]/.test(local) || /^039/.test(local)) return 'MTN';
  if (/^07[05]/.test(local)) return 'AIRTEL';
  return null;
}

function formatRewardQuestionPublic(rq, { includeAnswer = false } = {}) {
  const formatted = {
    id: rq.id,
    text: rq.text,
    options: rq.options,
    rewardAmount: rq.rewardAmount,
    questionType: rq.questionType || 'multiple_choice',
    matchMode: rq.matchMode || 'case_insensitive',
    expiryTime: rq.expiryTime instanceof Date ? rq.expiryTime.toISOString() : (rq.expiryTime || null),
    isActive: rq.isActive,
    userId: rq.userId,
    isInstantReward: rq.isInstantReward,
    maxWinners: rq.maxWinners,
    winnersCount: rq.winnersCount,
    isCompleted: rq.isCompleted,
    createdAt: rq.createdAt instanceof Date ? rq.createdAt.getTime() : rq.createdAt,
    updatedAt: rq.updatedAt instanceof Date ? rq.updatedAt.getTime() : rq.updatedAt,
    user: rq.user
      ? {
          id: rq.user.id,
          firstName: rq.user.firstName || 'Anonymous',
          lastName: rq.user.lastName || '',
          avatar: rq.user.avatar,
        }
      : null,
  };
  if (includeAnswer) formatted.correctAnswer = rq.correctAnswer;
  if (rq.winners) {
    formatted.winners = rq.winners.map((w) => ({
      id: w.id,
      userEmail: maskEmail(w.userEmail),
      position: w.position,
      amountAwarded: w.amountAwarded,
      paymentStatus: w.paymentStatus,
      createdAt: w.createdAt instanceof Date ? w.createdAt.getTime() : w.createdAt,
    }));
  }
  return formatted;
}

function deduplicateById(records) {
  const seen = new Set();
  return records.filter((r) => {
    if (seen.has(r.id)) return false;
    seen.add(r.id);
    return true;
  });
}

export const createRewardQuestion = async (req, res) => {
  const {
    text,
    options,
    correctAnswer,
    rewardAmount,
    expiryTime,
    isInstantReward = false,
    maxWinners = 2,
    paymentProvider,
    phoneNumber,
    questionType = 'multiple_choice',
    matchMode: rawMatchMode = 'case_insensitive',
  } = req.body || {};

  const userId = req.user?.id;
  if (!userId) return res.status(401).json({ message: 'Authentication required' });

  if (!['multiple_choice', 'text_input'].includes(questionType)) {
    return res.status(400).json({ message: "questionType must be 'multiple_choice' or 'text_input'" });
  }
  const matchMode = questionType === 'text_input' ? rawMatchMode : 'exact';
  if (questionType === 'text_input' && !['exact', 'case_insensitive'].includes(matchMode)) {
    return res.status(400).json({ message: "matchMode must be 'exact' or 'case_insensitive'" });
  }

  if (!text || typeof text !== 'string' || !text.trim() || text.length > 2000) {
    return res.status(400).json({ message: 'Text must be a non-empty string up to 2000 characters' });
  }
  if (!correctAnswer || typeof correctAnswer !== 'string') {
    return res.status(400).json({ message: 'correctAnswer is required' });
  }

  let storedOptions;
  let storedCorrectAnswer;
  if (questionType === 'text_input') {
    const accepted = correctAnswer.split('|').map((a) => a.trim()).filter(Boolean);
    if (accepted.length < 1 || accepted.length > 20) {
      return res.status(400).json({ message: 'text_input must have 1 to 20 pipe-delimited accepted answers' });
    }
    if (options != null && (typeof options !== 'object' || Array.isArray(options))) {
      return res.status(400).json({ message: 'Options for text_input must be an object or null' });
    }
    storedOptions = options || {};
    storedCorrectAnswer = accepted.join('|');
  } else {
    if (!options || typeof options !== 'object' || Array.isArray(options)) {
      return res.status(400).json({ message: 'Options must be a non-null object for multiple_choice questions' });
    }
    const optionKeys = Object.keys(options);
    if (optionKeys.length < 2 || optionKeys.length > 10) {
      return res.status(400).json({ message: 'Options must have between 2 and 10 entries' });
    }
    for (const key of optionKeys) {
      if (typeof options[key] !== 'string' || !options[key].trim()) {
        return res.status(400).json({ message: `Option ${key} must be a non-empty string` });
      }
    }
    if (!optionKeys.includes(correctAnswer)) {
      return res.status(400).json({ message: 'correctAnswer must be one of the option keys' });
    }
    storedOptions = Object.fromEntries(Object.entries(options).map(([k, v]) => [k, v.trim()]));
    storedCorrectAnswer = correctAnswer;
  }

  let resolvedRewardAmount = rewardAmount;
  const isDefaultReward =
    rewardAmount === undefined ||
    rewardAmount === null ||
    rewardAmount === '' ||
    rewardAmount === 0;
  if (typeof rewardAmount === 'boolean' || Array.isArray(rewardAmount)) {
    return res.status(400).json({ message: 'Reward amount must be an integer between 1 and 1,000,000' });
  }
  if (isDefaultReward) {
    const config = await getRewardConfig();
    resolvedRewardAmount = isInstantReward ? config.defaultInstantRewardAmount : config.defaultRegularRewardAmount;
  }
  const parsedRewardAmount = Number(resolvedRewardAmount);
  if (
    !Number.isInteger(parsedRewardAmount) ||
    parsedRewardAmount <= 0 ||
    parsedRewardAmount > 1_000_000
  ) {
    return res.status(400).json({ message: 'Reward amount must be an integer between 1 and 1,000,000' });
  }

  const parsedMaxWinners = Number(maxWinners);
  if (!Number.isInteger(parsedMaxWinners) || parsedMaxWinners < 1 || parsedMaxWinners > 10) {
    return res.status(400).json({ message: 'Max winners must be an integer between 1 and 10' });
  }

  let parsedExpiry = null;
  if (expiryTime !== undefined && expiryTime !== null) {
    parsedExpiry = new Date(expiryTime);
    if (Number.isNaN(parsedExpiry.getTime()) || parsedExpiry <= new Date()) {
      return res.status(400).json({ message: 'expiryTime must be a valid future date' });
    }
  }

  if (isInstantReward) {
    if (!paymentProvider || !phoneNumber || !['MTN', 'AIRTEL'].includes(paymentProvider)) {
      return res.status(400).json({ message: 'Valid paymentProvider (MTN/AIRTEL) and phoneNumber are required for instant rewards' });
    }
  }

  const rewardQuestion = await prisma.rewardQuestion.create({
    data: {
      text: text.trim(),
      options: storedOptions,
      correctAnswer: storedCorrectAnswer,
      rewardAmount: parsedRewardAmount,
      questionType,
      matchMode,
      expiryTime: parsedExpiry,
      isActive: true,
      userId,
      isInstantReward: Boolean(isInstantReward),
      maxWinners: parsedMaxWinners,
      paymentProvider: isInstantReward ? paymentProvider : null,
      phoneNumber: isInstantReward ? String(phoneNumber).replace(/\D/g, '') : null,
    },
    include: {
      user: { select: { id: true, firstName: true, lastName: true, avatar: true } },
    },
  });

  return res.status(201).json({
    message: 'Reward question created successfully',
    rewardQuestion: formatRewardQuestionPublic(rewardQuestion),
  });
};

const MAX_BULK_QUESTIONS = 100;
const MAX_BULK_ERRORS = MAX_BULK_QUESTIONS;
const BULK_OPTION_KEYS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];

function toSafeTrimmedString(val) {
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  return null;
}

function normalizeBulkRewardQuestion(item, userId, defaultRewardAmount) {
  if (!item || typeof item !== 'object') {
    return { error: 'Entry must be an object' };
  }
  const text = typeof item.text === 'string' ? item.text.trim() : '';
  if (text.length < 5 || text.length > 2000) {
    return { error: 'Question text must be between 5 and 2000 characters' };
  }

  const isTextInput = item.questionType === 'text_input' || item.type === 'text';
  let storedOptions;
  let storedCorrectAnswer;
  let matchMode = 'exact';

  if (isTextInput) {
    const rawCorrect = item.correctAnswer ?? item.correctAnswers;
    let rawParts = [];
    if (Array.isArray(rawCorrect)) {
      for (const entry of rawCorrect) {
        const str = toSafeTrimmedString(entry);
        if (str === null) {
          return { error: 'Text answers must be non-empty strings' };
        }
        if (str) rawParts.push(str);
      }
    } else if (typeof rawCorrect === 'string') {
      rawParts = rawCorrect.split('|').map((a) => a.trim()).filter(Boolean);
    } else if (rawCorrect !== undefined && rawCorrect !== null) {
      const single = toSafeTrimmedString(rawCorrect);
      if (single === null) {
        return { error: 'Text answers must be non-empty strings' };
      }
      if (single) rawParts = [single];
    }
    if (rawParts.length < 1 || rawParts.length > 20) {
      return { error: 'Text questions must include 1 to 20 accepted answers' };
    }
    if (rawParts.some((part) => part.length > 1000)) {
      return { error: 'Each accepted answer must be 1,000 characters or fewer' };
    }
    const opts = item.options && typeof item.options === 'object' && !Array.isArray(item.options)
      ? item.options
      : {};
    storedOptions = {};
    if (typeof opts.placeholder === 'string' && opts.placeholder.trim()) {
      storedOptions.placeholder = opts.placeholder.trim().slice(0, 200);
    }
    if (typeof opts.hint === 'string' && opts.hint.trim()) {
      storedOptions.hint = opts.hint.trim().slice(0, 200);
    }
    if (opts.maxLength !== undefined && opts.maxLength !== null && opts.maxLength !== '') {
      const validMaxLength =
        typeof opts.maxLength === 'number'
          ? opts.maxLength
          : typeof opts.maxLength === 'string' && /^\d+$/.test(opts.maxLength.trim())
            ? Number(opts.maxLength.trim())
            : NaN;
      if (Number.isInteger(validMaxLength) && validMaxLength > 0) {
        storedOptions.maxLength = Math.min(1000, validMaxLength);
      }
    }
    storedCorrectAnswer = rawParts.join('|');
    matchMode = item.matchMode === 'exact' ? 'exact' : 'case_insensitive';
  } else {
    if (Array.isArray(item.options)) {
      if (item.options.length < 2 || item.options.length > BULK_OPTION_KEYS.length) {
        return { error: `Choice questions must have between 2 and ${BULK_OPTION_KEYS.length} options` };
      }
      const cleaned = [];
      for (const option of item.options) {
        const val = toSafeTrimmedString(option);
        if (val === null || !val) {
          return { error: 'Choice options must be non-empty strings without blanks' };
        }
        cleaned.push(val);
      }
      if (new Set(cleaned.map((o) => o.toLowerCase())).size !== cleaned.length) {
        return { error: 'Duplicate options are not allowed' };
      }
      storedOptions = Object.fromEntries(cleaned.map((val, idx) => [BULK_OPTION_KEYS[idx], val]));
    } else if (item.options && typeof item.options === 'object') {
      const entries = Object.entries(item.options);
      if (entries.length < 2 || entries.length > BULK_OPTION_KEYS.length) {
        return { error: `Choice questions must have between 2 and ${BULK_OPTION_KEYS.length} options` };
      }
      const validEntries = [];
      const seenKeys = new Set();
      const seenValues = new Set();
      for (const [k, v] of entries) {
        const key = String(k).trim();
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
          return { error: `Unsupported option key "${key}"` };
        }
        const val = toSafeTrimmedString(v);
        if (!key || val === null || !val) {
          return { error: `Option "${k}" must be a non-empty string` };
        }
        const keyLower = key.toLowerCase();
        if (seenKeys.has(keyLower)) {
          return { error: `Duplicate option key "${key}" is not allowed` };
        }
        const valLower = val.toLowerCase();
        if (seenValues.has(valLower)) {
          return { error: 'Duplicate options are not allowed' };
        }
        seenKeys.add(keyLower);
        seenValues.add(valLower);
        validEntries.push([key, val]);
      }
      storedOptions = Object.fromEntries(validEntries);
    } else {
      return { error: 'Options must be an array or object with at least 2 entries' };
    }

    const rawCorrect = item.correctAnswer ?? item.correctAnswers;
    let candidate = '';
    if (Array.isArray(rawCorrect)) {
      const nonEmpty = [];
      for (const entry of rawCorrect) {
        const str = toSafeTrimmedString(entry);
        if (str === null) {
          return { error: 'correctAnswer must be a string or option key' };
        }
        if (str) nonEmpty.push(str);
      }
      if (nonEmpty.length > 1) {
        return { error: 'Reward questions support one correct option key' };
      }
      candidate = nonEmpty[0] || '';
    } else if (rawCorrect !== undefined && rawCorrect !== null) {
      const str = toSafeTrimmedString(rawCorrect);
      if (str === null) {
        return { error: 'correctAnswer must be a string or option key' };
      }
      candidate = str;
    }
    if (!candidate) {
      return { error: 'correctAnswer is required for choice questions' };
    }

    const candidateLower = candidate.toLowerCase();
    const matchedByKey = Object.keys(storedOptions).find((k) => k.toLowerCase() === candidateLower);
    const matchedByValue = matchedByKey
      ? undefined
      : Object.entries(storedOptions).find(([, v]) => v.toLowerCase() === candidateLower)?.[0];
    const resolvedKey = matchedByKey || matchedByValue;
    if (!resolvedKey) {
      return { error: `correctAnswer "${candidate}" does not match any option` };
    }
    storedCorrectAnswer = resolvedKey;
  }

  let parsedRewardAmount = defaultRewardAmount;
  const rawReward = item.rewardAmount;
  if (rawReward !== undefined && rawReward !== null && rawReward !== '' && rawReward !== 0) {
    if (
      (typeof rawReward !== 'number' && typeof rawReward !== 'string') ||
      (typeof rawReward === 'string' && !rawReward.trim())
    ) {
      return { error: 'rewardAmount must be an integer between 1 and 1,000,000' };
    }
    const raw = Number(rawReward);
    if (!Number.isInteger(raw) || raw < 1 || raw > 1_000_000) {
      return { error: 'rewardAmount must be an integer between 1 and 1,000,000' };
    }
    parsedRewardAmount = raw;
  }

  let parsedMaxWinners = 2;
  if (item.maxWinners !== undefined && item.maxWinners !== null && item.maxWinners !== '') {
    if (
      (typeof item.maxWinners !== 'number' && typeof item.maxWinners !== 'string') ||
      (typeof item.maxWinners === 'string' && !item.maxWinners.trim())
    ) {
      return { error: 'maxWinners must be an integer between 1 and 10' };
    }
    const raw = Number(item.maxWinners);
    if (!Number.isInteger(raw) || raw < 1 || raw > 10) {
      return { error: 'maxWinners must be an integer between 1 and 10' };
    }
    parsedMaxWinners = raw;
  }

  return {
    data: {
      text,
      options: storedOptions,
      correctAnswer: storedCorrectAnswer,
      rewardAmount: parsedRewardAmount,
      questionType: isTextInput ? 'text_input' : 'multiple_choice',
      matchMode,
      expiryTime: null,
      isActive: true,
      userId,
      isInstantReward: false,
      maxWinners: parsedMaxWinners,
      paymentProvider: null,
      phoneNumber: null,
    },
  };
}

export const bulkCreateRewardQuestions = async (req, res) => {
  const userId = req.user?.id;
  if (!userId) return res.status(401).json({ success: false, message: 'Authentication required' });

  const { questions } = req.body || {};
  if (!Array.isArray(questions) || questions.length === 0 || questions.length > MAX_BULK_QUESTIONS) {
    return res.status(400).json({
      success: false,
      message: `questions must be a non-empty array of up to ${MAX_BULK_QUESTIONS} items`,
    });
  }

  const config = await getRewardConfig();
  const validPayloads = [];
  const errors = [];
  let failedCount = 0;

  for (let i = 0; i < questions.length; i += 1) {
    const result = normalizeBulkRewardQuestion(
      questions[i],
      userId,
      config.defaultRegularRewardAmount,
    );
    if (result.error) {
      failedCount += 1;
      if (errors.length < MAX_BULK_ERRORS) {
        errors.push(`Row ${i + 1}: ${result.error}`);
      }
    } else {
      validPayloads.push(result.data);
    }
  }

  if (validPayloads.length === 0) {
    return res.status(400).json({
      success: false,
      message: 'No valid questions to upload',
      created: 0,
      failed: failedCount,
      errors,
    });
  }

  const createdRows = await prisma.rewardQuestion.createManyAndReturn({
    data: validPayloads,
  });

  return res.status(201).json({
    success: true,
    message: `${createdRows.length} reward question${createdRows.length === 1 ? '' : 's'} uploaded successfully`,
    created: createdRows.length,
    failed: failedCount,
    errors,
    questions: createdRows.map((rq) => formatRewardQuestionPublic(rq)),
  });
};

export const getAllRewardQuestions = async (req, res) => {
  const currentTime = new Date();
  const page = Math.max(1, Math.trunc(Number(req.query.page) || 1));
  const limit = Math.min(50, Math.max(1, Math.trunc(Number(req.query.limit) || 20)));
  const skip = (page - 1) * limit;
  const typeFilter = req.query.type;

  const where = {
    isActive: true,
    ...(typeFilter === 'instant' ? { isInstantReward: true } : {}),
    ...(typeFilter === 'regular' ? { isInstantReward: false } : {}),
    OR: [{ expiryTime: null }, { expiryTime: { gt: currentTime } }],
  };

  const [rewardQuestions, totalCount] = await Promise.all([
    prisma.rewardQuestion.findMany(
      buildOptimizedQuery('RewardQuestion', {
        where,
        include: { user: { select: { id: true, firstName: true, lastName: true, avatar: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
      }),
    ),
    prisma.rewardQuestion.count({ where }),
  ]);

  const totalPages = Math.ceil(totalCount / limit);
  return res.json({
    message: 'All reward questions fetched successfully',
    rewardQuestions: deduplicateById(rewardQuestions).map((rq) => formatRewardQuestionPublic(rq)),
    pagination: { page, limit, totalCount, totalPages, hasMore: page < totalPages },
  });
};

async function fetchTypedQuestions(req, res, isInstantReward, responseKey) {
  const currentTime = new Date();
  const page = Math.max(1, Math.trunc(Number(req.query.page) || 1));
  const limit = Math.min(50, Math.max(1, Math.trunc(Number(req.query.limit) || 20)));
  const skip = (page - 1) * limit;

  let userEmail = null;
  if (req.user?.id) {
    const authUser = await prisma.appUser.findUnique({ where: { id: req.user.id }, select: { email: true } });
    userEmail = authUser?.email ?? null;
  }

  const where = {
    isActive: true,
    isInstantReward,
    ...(isInstantReward ? { isCompleted: false } : {}),
    OR: [{ expiryTime: null }, { expiryTime: { gt: currentTime } }],
  };

  const [rawQuestions, totalCount] = await Promise.all([
    prisma.rewardQuestion.findMany(
      buildOptimizedQuery('RewardQuestion', {
        where,
        include: {
          user: { select: { id: true, firstName: true, lastName: true, avatar: true } },
          winners: {
            select: { id: true, userEmail: true, position: true, amountAwarded: true, paymentStatus: true, createdAt: true },
            orderBy: { position: 'asc' },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
      }),
    ),
    prisma.rewardQuestion.count({ where }),
  ]);

  const questions = deduplicateById(rawQuestions);
  const userAttempts =
    userEmail && questions.length > 0
      ? await prisma.rewardQuestionAttempt.findMany({
          where: { userEmail, rewardQuestionId: { in: questions.map((q) => q.id) } },
          select: { rewardQuestionId: true, selectedAnswer: true, isCorrect: true, attemptedAt: true },
        })
      : [];

  return res.json({
    message: `${isInstantReward ? 'Instant' : 'Regular'} reward questions fetched successfully`,
    [responseKey]: questions.map((rq) => formatRewardQuestionPublic(rq)),
    userAttempts: userAttempts.map((a) => ({
      rewardQuestionId: a.rewardQuestionId,
      selectedAnswer: a.selectedAnswer,
      isCorrect: a.isCorrect,
      attemptedAt: a.attemptedAt instanceof Date ? a.attemptedAt.toISOString() : a.attemptedAt,
    })),
    pagination: {
      page,
      limit,
      totalCount,
      totalPages: Math.ceil(totalCount / limit),
      hasMore: skip + questions.length < totalCount,
    },
  });
}

export const getRegularRewardQuestions = (req, res) => fetchTypedQuestions(req, res, false, 'rewardQuestions');
export const getInstantRewardQuestions = (req, res) => fetchTypedQuestions(req, res, true, 'instantRewardQuestions');

export const getRewardQuestionById = async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) return res.status(400).json({ message: 'Invalid reward question ID' });

  const rewardQuestion = await prisma.rewardQuestion.findUnique({
    where: { id },
    include: {
      user: { select: { id: true, firstName: true, lastName: true, avatar: true } },
      winners: {
        select: { id: true, userEmail: true, position: true, amountAwarded: true, paymentStatus: true, createdAt: true },
        orderBy: { position: 'asc' },
      },
    },
  });
  if (!rewardQuestion) return res.status(404).json({ message: 'Reward question not found' });

  return res.json({
    message: 'Reward question fetched successfully',
    rewardQuestion: formatRewardQuestionPublic(rewardQuestion),
  });
};

export const getRewardQuestionsByUser = async (req, res) => {
  const { userId } = req.params;
  if (!isValidUuid(userId)) return res.status(400).json({ message: 'Invalid user ID' });
  if (req.user?.id !== userId && !['ADMIN', 'MODERATOR'].includes(req.user?.role)) {
    return res.status(403).json({ message: 'Forbidden: You can only view your own reward questions' });
  }

  const page = Math.max(1, Math.trunc(Number(req.query.page) || 1));
  const limit = Math.min(50, Math.max(1, Math.trunc(Number(req.query.limit) || 20)));

  const rewardQuestions = await prisma.rewardQuestion.findMany(
    buildOptimizedQuery('RewardQuestion', {
      where: { userId },
      include: { user: { select: { id: true, firstName: true, lastName: true, avatar: true } } },
      orderBy: [{ createdAt: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
  );

  return res.json({
    message: 'User reward questions fetched successfully',
    rewardQuestions: rewardQuestions.map((rq) => formatRewardQuestionPublic(rq)),
  });
};

export const updateRewardQuestion = async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) return res.status(400).json({ message: 'Invalid reward question ID' });

  const existing = await prisma.rewardQuestion.findUnique({
    where: { id },
    select: { userId: true },
  });
  if (!existing) return res.status(404).json({ message: 'Reward question not found' });
  if (existing.userId !== req.user?.id && req.user?.role !== 'ADMIN') {
    return res.status(403).json({ message: 'You can only update your own reward questions' });
  }

  const attemptCount = await prisma.rewardQuestionAttempt.count({ where: { rewardQuestionId: id } });
  const body = req.body || {};
  const sanitizedData = {};

  if (attemptCount === 0) {
    if (body.text !== undefined) {
      if (typeof body.text !== 'string' || !body.text.trim() || body.text.length > 2000) {
        return res.status(400).json({ message: 'Invalid text' });
      }
      sanitizedData.text = body.text.trim();
    }
    if (body.options !== undefined) {
      if (!body.options || typeof body.options !== 'object' || Array.isArray(body.options)) {
        return res.status(400).json({ message: 'Invalid options' });
      }
      sanitizedData.options = body.options;
    }
    if (body.rewardAmount !== undefined) {
      const amt = Number(body.rewardAmount);
      if (!Number.isInteger(amt) || amt <= 0 || amt > 1_000_000) {
        return res.status(400).json({ message: 'rewardAmount must be an integer between 1 and 1,000,000' });
      }
      sanitizedData.rewardAmount = amt;
    }
    if (body.maxWinners !== undefined) {
      const mw = Number(body.maxWinners);
      if (!Number.isInteger(mw) || mw < 1 || mw > 10) {
        return res.status(400).json({ message: 'maxWinners must be an integer between 1 and 10' });
      }
      sanitizedData.maxWinners = mw;
    }
  } else if (
    body.text !== undefined ||
    body.options !== undefined ||
    body.rewardAmount !== undefined ||
    body.maxWinners !== undefined
  ) {
    return res.status(409).json({
      message: 'Cannot modify question text, options, rewardAmount, or maxWinners after attempts exist',
    });
  }

  if (body.isActive !== undefined) {
    sanitizedData.isActive = Boolean(body.isActive);
  }
  if (body.expiryTime !== undefined) {
    if (body.expiryTime === null) {
      sanitizedData.expiryTime = null;
    } else {
      const parsed = new Date(body.expiryTime);
      if (Number.isNaN(parsed.getTime())) {
        return res.status(400).json({ message: 'Invalid expiryTime' });
      }
      sanitizedData.expiryTime = parsed;
    }
  }

  const updated = await prisma.rewardQuestion.update({
    where: { id },
    data: sanitizedData,
    include: { user: { select: { id: true, firstName: true, lastName: true, avatar: true } } },
  });

  return res.json({
    message: 'Reward question updated successfully',
    rewardQuestion: formatRewardQuestionPublic(updated),
  });
};

export const deleteRewardQuestion = async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) return res.status(400).json({ message: 'Invalid reward question ID' });

  const existing = await prisma.rewardQuestion.findUnique({ where: { id }, select: { userId: true } });
  if (!existing) return res.status(404).json({ message: 'Reward question not found' });
  if (existing.userId !== req.user?.id && req.user?.role !== 'ADMIN') {
    return res.status(403).json({ message: 'You can only delete your own reward questions' });
  }

  await prisma.rewardQuestion.delete({ where: { id } });
  return res.json({ message: 'Reward question deleted successfully' });
};

function validateAnswerSubmission(body, params) {
  const rewardQuestionId = body?.rewardQuestionId || params?.id;
  if (!isValidUuid(rewardQuestionId)) {
    return { valid: false, error: 'Valid reward question ID is required', code: 'MISSING_QUESTION_ID' };
  }
  const selectedAnswer = body?.selectedAnswer;
  if (!selectedAnswer || typeof selectedAnswer !== 'string') {
    return { valid: false, error: 'Selected answer is required and must be a string', code: 'MISSING_ANSWER' };
  }
  if (selectedAnswer.length > 1000) {
    return { valid: false, error: 'Answer must be at most 1,000 characters', code: 'ANSWER_TOO_LONG' };
  }
  return { valid: true, data: { rewardQuestionId, selectedAnswer: selectedAnswer.trim() } };
}

export const submitRewardQuestionAnswer = async (req, res) => {
  let rewardQuestionId;
  let authenticatedUser;
  try {
    const validation = validateAnswerSubmission(req.body, req.params);
    if (!validation.valid) {
      return res.status(400).json({ message: validation.error, code: validation.code });
    }
    const { selectedAnswer } = validation.data;
    rewardQuestionId = validation.data.rewardQuestionId;

    if (!req.user?.id) {
      return res.status(401).json({ message: 'Authentication required', code: 'AUTH_REQUIRED' });
    }

    authenticatedUser = await prisma.appUser.findUnique({
      where: { id: req.user.id },
      select: { id: true, email: true, phone: true, deletedAt: true },
    });
    if (!authenticatedUser?.email || authenticatedUser.deletedAt) {
      return res.status(404).json({ message: 'Authenticated user not found' });
    }

    const userEmail = authenticatedUser.email;
    const resolvedPhone = authenticatedUser.phone || null;

    const rewardQuestion = await prisma.rewardQuestion.findUnique({ where: { id: rewardQuestionId } });
    if (!rewardQuestion) {
      return res.status(404).json({ message: 'Reward question not found', code: 'QUESTION_NOT_FOUND' });
    }
    if (rewardQuestion.userId === authenticatedUser.id) {
      return res.status(403).json({
        message: 'You cannot answer your own reward question.',
        code: 'SELF_ANSWER_NOT_ALLOWED',
      });
    }

    const existingAttempt = await prisma.rewardQuestionAttempt.findFirst({
      where: { userEmail, rewardQuestionId },
    });
    if (existingAttempt) {
      return res.status(400).json({
        message: 'You have already attempted this question. Each question can only be answered once.',
        code: 'ALREADY_ATTEMPTED',
        isCorrect: existingAttempt.isCorrect,
        alreadyAttempted: true,
      });
    }
    if (!rewardQuestion.isActive) {
      return res.status(400).json({ message: 'This reward question is not active', code: 'QUESTION_INACTIVE' });
    }
    if (rewardQuestion.expiryTime && new Date() > rewardQuestion.expiryTime) {
      return res.status(400).json({ message: 'This reward question has expired', code: 'QUESTION_EXPIRED', isExpired: true });
    }
    if (rewardQuestion.isCompleted) {
      return res.status(400).json({ message: 'This question has already been completed.', code: 'QUESTION_COMPLETED', isCompleted: true });
    }

    const existingWinner = await prisma.instantRewardWinner.findUnique({
      where: { rewardQuestionId_userEmail: { rewardQuestionId, userEmail } },
    });
    if (existingWinner) {
      return res.status(400).json({ message: 'You have already won this question.' });
    }

    let isCorrect;
    if (rewardQuestion.questionType === 'text_input') {
      const accepted = rewardQuestion.correctAnswer.split('|').map((a) => a.trim());
      if ((rewardQuestion.matchMode || 'case_insensitive') === 'exact') {
        isCorrect = accepted.some((a) => safeCompare(selectedAnswer, a));
      } else {
        const lower = selectedAnswer.toLowerCase();
        isCorrect = accepted.some((a) => safeCompare(lower, a.toLowerCase()));
      }
    } else {
      isCorrect = safeCompare(selectedAnswer, rewardQuestion.correctAnswer);
    }

    const response = {
      message: isCorrect ? 'Correct answer! Points awarded.' : 'Incorrect answer. This question can only be attempted once.',
      isCorrect,
      ...(isCorrect ? { correctAnswer: rewardQuestion.correctAnswer } : {}),
      pointsAwarded: 0,
      rewardEarned: 0,
      isWinner: false,
      position: null,
      paymentStatus: null,
      remainingSpots: Math.max(rewardQuestion.maxWinners - rewardQuestion.winnersCount, 0),
    };

    if (!isCorrect) {
      await prisma.rewardQuestionAttempt.create({
        data: { userEmail, rewardQuestionId, selectedAnswer, isCorrect: false, attemptedAt: new Date() },
      });
      return res.json(response);
    }

    const rewardConfig = await getRewardConfig().catch(() => null);
    let rewardAmountUGX = rewardQuestion.rewardAmount;
    if (!rewardAmountUGX || rewardAmountUGX <= 0) {
      rewardAmountUGX = rewardConfig
        ? (rewardQuestion.isInstantReward ? rewardConfig.defaultInstantRewardAmount : rewardConfig.defaultRegularRewardAmount)
        : 500;
    }
    const rewardPoints = rewardConfig ? ugxToPoints(rewardAmountUGX, rewardConfig) : Math.max(1, Math.round(rewardAmountUGX / 40));

    if (rewardQuestion.isInstantReward) {
      const winnerResult = await prisma.$transaction(async (tx) => {
        await tx.rewardQuestionAttempt.create({
          data: { userEmail, rewardQuestionId, selectedAnswer, isCorrect: true, attemptedAt: new Date() },
        });

        const freshQuestion = await tx.rewardQuestion.findUnique({ where: { id: rewardQuestionId } });
        if (!freshQuestion || freshQuestion.winnersCount >= freshQuestion.maxWinners) {
          const rewardRow = await tx.reward.create({
            data: { userEmail, points: rewardPoints, description: `Reward question consolation: ${rewardQuestion.text.slice(0, 50)}` },
          });
          const credit = await recordPointsCredit(tx, {
            userId: authenticatedUser.id,
            points: rewardPoints,
            entryType: 'CREDIT_REWARD_QUESTION',
            referenceType: 'Reward',
            referenceId: rewardRow.id,
            idempotencyKey: `rewardq:consolation:${rewardQuestionId}:${authenticatedUser.id}`,
            description: rewardRow.description,
          });
          if (!credit.replayed) {
            await tx.appUser.update({ where: { email: userEmail }, data: { points: { increment: rewardPoints } } });
          }
          return { isWinner: false, reason: 'FULL' };
        }

        const position = freshQuestion.winnersCount + 1;
        const winnerPhone = resolvedPhone || null;
        const winnerProvider = winnerPhone ? detectProviderFromPhone(winnerPhone) : null;
        const canDisburse = Boolean(winnerPhone && winnerProvider);

        const winner = await tx.instantRewardWinner.create({
          data: {
            rewardQuestionId,
            userEmail,
            position,
            amountAwarded: rewardAmountUGX,
            paymentStatus: canDisburse ? 'PENDING' : 'FAILED',
            paymentProvider: winnerProvider,
            phoneNumber: winnerPhone,
            paymentReference: crypto.randomUUID(),
          },
        });

        const updated = await tx.rewardQuestion.updateMany({
          where: {
            id: rewardQuestionId,
            winnersCount: freshQuestion.winnersCount,
            isActive: true,
            isCompleted: false,
          },
          data: {
            winnersCount: { increment: 1 },
            isCompleted: position >= freshQuestion.maxWinners,
          },
        });
        if (updated.count !== 1) throw new Error('CONCURRENT_WINNER_CONFLICT');

        return { isWinner: true, winner, position, maxWinners: freshQuestion.maxWinners, canDisburse };
      }, { timeout: 10_000 });

      if (winnerResult.isWinner) {
        if (winnerResult.canDisburse) {
          await processInstantRewardPayment(winnerResult.winner).catch((err) => {
            log.error('Instant reward payout error', { winnerId: winnerResult.winner.id, message: err.message });
          });
        }
        const latestWinner = await prisma.instantRewardWinner.findUnique({ where: { id: winnerResult.winner.id } });
        const paymentStatus = latestWinner?.paymentStatus || winnerResult.winner.paymentStatus;

        publishEvent(authenticatedUser.id, 'transaction.new', {
          type: 'deposit',
          amount: rewardAmountUGX,
          description: `Instant Reward Won — Position #${winnerResult.position}`,
        }).catch(() => {});
        createNotificationFromTemplateHelper(authenticatedUser.id, 'REWARD_EARNED', { points: rewardAmountUGX }).catch(() => {});
        checkAndUnlockAchievements(authenticatedUser.id).catch(() => {});

        return res.json({
          ...response,
          message: `Congratulations! You are winner #${winnerResult.position}! Your ${rewardAmountUGX} UGX instant payout status: ${paymentStatus}.`,
          isCorrect: true,
          pointsAwarded: 0,
          rewardEarned: rewardAmountUGX,
          isWinner: true,
          position: winnerResult.position,
          paymentStatus,
          paymentReference: latestWinner?.paymentReference || winnerResult.winner.paymentReference,
          remainingSpots: Math.max(winnerResult.maxWinners - winnerResult.position, 0),
        });
      }

      return res.json({
        ...response,
        message: `Correct answer! All instant winner spots were filled, so you earned ${rewardPoints} consolation points.`,
        isCorrect: true,
        pointsAwarded: rewardPoints,
        rewardEarned: rewardAmountUGX,
        isWinner: false,
        position: null,
        paymentStatus: null,
        remainingSpots: 0,
        isCompleted: true,
      });
    }

    await prisma.$transaction(async (tx) => {
      await tx.rewardQuestionAttempt.create({
        data: { userEmail, rewardQuestionId, selectedAnswer, isCorrect: true, attemptedAt: new Date() },
      });
      const rewardRow = await tx.reward.create({
        data: {
          userEmail,
          points: rewardPoints,
          description: `Correct answer to reward question: ${rewardQuestion.text.slice(0, 50)}`,
        },
      });
      const credit = await recordPointsCredit(tx, {
        userId: authenticatedUser.id,
        points: rewardPoints,
        entryType: 'CREDIT_REWARD_QUESTION',
        referenceType: 'Reward',
        referenceId: rewardRow.id,
        idempotencyKey: `rewardq:regular:${rewardQuestionId}:${authenticatedUser.id}`,
        description: rewardRow.description,
      });
      if (!credit.replayed) {
        await tx.appUser.update({
          where: { email: userEmail },
          data: { points: { increment: rewardPoints } },
        });
      }
    });

    publishEvent(authenticatedUser.id, 'transaction.new', {
      type: 'reward',
      amount: rewardPoints,
      description: 'Reward Question Answered',
    }).catch(() => {});
    createNotificationFromTemplateHelper(authenticatedUser.id, 'REWARD_EARNED', { points: rewardPoints }).catch(() => {});
    checkAndUnlockAchievements(authenticatedUser.id).catch(() => {});

    return res.json({
      ...response,
      pointsAwarded: rewardPoints,
      rewardEarned: rewardAmountUGX,
      message: `Correct! You earned ${rewardPoints} points (${rewardAmountUGX} UGX value)!`,
    });
  } catch (error) {
    if (error.message === 'CONCURRENT_WINNER_CONFLICT') {
      log.warn('Concurrent winner race lost', { rewardQuestionId, userEmail: authenticatedUser?.email });
      return res.status(409).json({
        message: 'Another user claimed the last winner spot just before you. Please try again.',
        isCorrect: true,
        pointsAwarded: 0,
        rewardEarned: 0,
        isWinner: false,
        position: null,
        remainingSpots: 0,
      });
    }
    if (error.code === 'P2002') {
      return res.status(409).json({ message: 'You have already answered this question.' });
    }
    log.error('Error submitting reward question answer', { error: error.message });
    return res.status(500).json({ message: 'Something went wrong' });
  }
};

async function processInstantRewardPayment(winner, attempt = 1) {
  const {
    processMtnPayment,
    processAirtelPayment,
    checkMtnDisbursementStatus,
    checkAirtelDisbursementStatus,
  } = await import('./paymentController.mjs');

  const winnerUser =
    attempt === 1
      ? await prisma.appUser.findUnique({ where: { email: winner.userEmail }, select: { id: true } })
      : winner._resolvedUserId
        ? { id: winner._resolvedUserId }
        : null;
  if (winnerUser) winner._resolvedUserId = winnerUser.id;

  const emitSettlement = (status, reference) => {
    if (!winnerUser) return;
    publishEvent(winnerUser.id, 'transaction.statusUpdate', {
      type: 'instant_reward',
      status,
      amount: winner.amountAwarded,
      reference: reference || null,
      winnerId: winner.id,
    }).catch(() => {});
  };

  try {
    if (!winner.phoneNumber) {
      await prisma.instantRewardWinner.update({
        where: { id: winner.id },
        data: { paymentStatus: 'FAILED', updatedAt: new Date() },
      });
      emitSettlement('FAILED', null);
      return { status: 'FAILED', reference: null, reason: 'MISSING_PHONE' };
    }

    const provider = detectProviderFromPhone(winner.phoneNumber);
    if (!provider) {
      log.error('Cannot determine provider from winner phone', { winnerId: winner.id, phone: maskPhone(winner.phoneNumber) });
      await prisma.instantRewardWinner.update({
        where: { id: winner.id },
        data: { paymentStatus: 'FAILED', updatedAt: new Date() },
      });
      emitSettlement('FAILED', null);
      return { status: 'FAILED', reference: null, reason: 'UNKNOWN_PROVIDER' };
    }

    let referenceId = winner.paymentReference;
    if (!referenceId) {
      referenceId = crypto.randomUUID();
      await prisma.instantRewardWinner.update({
        where: { id: winner.id },
        data: { paymentReference: referenceId, paymentProvider: provider, updatedAt: new Date() },
      });
      winner.paymentReference = referenceId;
    } else {
      const providerStatus =
        provider === 'MTN'
          ? await checkMtnDisbursementStatus(referenceId)
          : await checkAirtelDisbursementStatus(referenceId);
      if (providerStatus === 'SUCCESSFUL') {
        await prisma.instantRewardWinner.update({
          where: { id: winner.id },
          data: { paymentStatus: 'SUCCESSFUL', paidAt: new Date(), updatedAt: new Date() },
        });
        emitSettlement('SUCCESSFUL', referenceId);
        return { status: 'SUCCESSFUL', reference: referenceId };
      }
      if (providerStatus === 'PENDING') {
        await prisma.instantRewardWinner.update({
          where: { id: winner.id },
          data: { paymentStatus: 'PENDING', updatedAt: new Date() },
        });
        return { status: 'PENDING', reference: referenceId };
      }
    }

    const paymentResult =
      provider === 'MTN'
        ? await processMtnPayment({
            amount: winner.amountAwarded,
            phoneNumber: winner.phoneNumber,
            userId: winner.userEmail,
            reason: `Instant reward payment - Question winner #${winner.position}`,
            referenceId,
          })
        : await processAirtelPayment({
            amount: winner.amountAwarded,
            phoneNumber: winner.phoneNumber,
            userId: winner.userEmail,
            reason: `Instant reward payment - Question winner #${winner.position}`,
            referenceId,
          });

    if (paymentResult?.success) {
      await prisma.instantRewardWinner.update({
        where: { id: winner.id },
        data: { paymentStatus: 'SUCCESSFUL', paymentReference: paymentResult.reference, paidAt: new Date(), updatedAt: new Date() },
      });
      emitSettlement('SUCCESSFUL', paymentResult.reference);
      return { status: 'SUCCESSFUL', reference: paymentResult.reference };
    }

    const canRetry = paymentResult?.retryable !== false && !paymentResult?.pending && attempt < PAYMENT_MAX_RETRIES;
    if (canRetry) {
      await new Promise((resolve) => setTimeout(resolve, PAYMENT_BASE_DELAY_MS * Math.pow(2, attempt - 1)));
      return processInstantRewardPayment(winner, attempt + 1);
    }

    const finalStatus = paymentResult?.pending ? 'PENDING' : 'FAILED';
    await prisma.instantRewardWinner.update({
      where: { id: winner.id },
      data: { paymentStatus: finalStatus, updatedAt: new Date() },
    });
    if (finalStatus === 'FAILED') emitSettlement('FAILED', null);
    return { status: finalStatus, reference: paymentResult?.reference || referenceId };
  } catch (error) {
    log.error('Instant reward payment error', { winnerId: winner.id, attempt, message: error.message });
    await prisma.instantRewardWinner.update({
      where: { id: winner.id },
      data: { paymentStatus: 'PENDING', updatedAt: new Date() },
    });
    return { status: 'PENDING', reference: winner.paymentReference || null };
  }
}

export const retryFailedDisbursements = async (_req, res) => {
  const candidates = await prisma.instantRewardWinner.findMany({
    where: { paymentStatus: 'FAILED', phoneNumber: { not: null } },
    orderBy: { createdAt: 'asc' },
    take: 10,
  });
  if (candidates.length === 0) {
    return res.json({ retried: 0, results: [], message: 'No failed disbursements to retry.' });
  }

  const results = [];
  for (const winner of candidates) {
    const claimed = await prisma.instantRewardWinner.updateMany({
      where: { id: winner.id, paymentStatus: 'FAILED' },
      data: { paymentStatus: 'PENDING', updatedAt: new Date() },
    });
    if (claimed.count !== 1) continue;

    try {
      const result = await processInstantRewardPayment(winner);
      results.push({ winnerId: winner.id, email: maskEmail(winner.userEmail), ...result });
    } catch (err) {
      results.push({ winnerId: winner.id, email: maskEmail(winner.userEmail), status: 'ERROR', reason: err.message });
    }
  }

  return res.json({ retried: results.length, results });
};

export const reconcileStaleDisbursements = async (_req, res) => {
  const { checkMtnDisbursementStatus, checkAirtelDisbursementStatus } = await import('./paymentController.mjs');
  const cutoff = new Date(Date.now() - STALE_PENDING_THRESHOLD_MS);

  const staleWinners = await prisma.instantRewardWinner.findMany({
    where: { paymentStatus: 'PENDING', updatedAt: { lt: cutoff } },
    orderBy: { createdAt: 'asc' },
    take: 10,
  });
  if (staleWinners.length === 0) {
    return res.json({ reconciled: 0, results: [], message: 'No stale PENDING disbursements found.' });
  }

  const results = [];
  for (const winner of staleWinners) {
    const claimed = await prisma.instantRewardWinner.updateMany({
      where: { id: winner.id, paymentStatus: 'PENDING', updatedAt: { lt: cutoff } },
      data: { updatedAt: new Date() },
    });
    if (claimed.count !== 1) continue;

    try {
      if (winner.paymentReference) {
        const provider = detectProviderFromPhone(winner.phoneNumber);
        const providerStatus =
          provider === 'MTN'
            ? await checkMtnDisbursementStatus(winner.paymentReference)
            : provider === 'AIRTEL'
              ? await checkAirtelDisbursementStatus(winner.paymentReference)
              : 'PENDING';

        if (providerStatus === 'SUCCESSFUL') {
          await prisma.instantRewardWinner.update({
            where: { id: winner.id },
            data: { paymentStatus: 'SUCCESSFUL', paidAt: new Date(), updatedAt: new Date() },
          });
          results.push({ winnerId: winner.id, action: 'CONFIRMED_SUCCESSFUL', reference: winner.paymentReference });
          continue;
        }
        if (providerStatus === 'PENDING') {
          results.push({ winnerId: winner.id, action: 'STILL_PENDING', reference: winner.paymentReference });
          continue;
        }
      }

      const result = await processInstantRewardPayment(winner);
      results.push({ winnerId: winner.id, action: 'RETRIED', ...result });
    } catch (err) {
      results.push({ winnerId: winner.id, action: 'ERROR', reason: err.message });
    }
  }

  return res.json({ reconciled: results.length, results });
};
