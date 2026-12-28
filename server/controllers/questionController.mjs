import prisma from '../lib/prisma.mjs';
import { buildOptimizedQuery } from '../lib/queryStrategies.mjs';
import { publishEvent } from '../lib/eventBus.mjs';
import { isValidUuid } from '../lib/validation.ts';
import { recordPointsCredit } from '../lib/ledger.ts';

// ============================================================================
// Resilient Question Select — gracefully handles missing schema fields
// ============================================================================

/**
 * Base select fields that exist in the original schema.
 * Extended fields (category, rewardAmount, isInstantReward, viewCount)
 * are merged in so that both old and new deployments work.
 */
const QUESTION_BASE_SELECT = {
  id: true,
  text: true,
  userId: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { responses: true, votes: true } },
  user: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      avatar: true,
      points: true,
    },
  },
};

const QUESTION_EXTENDED_SELECT = {
  ...QUESTION_BASE_SELECT,
  category: true,
  rewardAmount: true,
  isInstantReward: true,
  viewCount: true,
  description: true,
  tags: true,
};

/**
 * Format a raw Prisma question row into a consistent API shape.
 * Falls back safely when optional fields are absent.
 */
function formatQuestion(q) {
  return {
    id: q.id,
    text: q.text,
    userId: q.userId,
    category: q.category ?? 'General',
    rewardAmount: q.rewardAmount ?? 0,
    isInstantReward: q.isInstantReward ?? false,
    viewCount: q.viewCount ?? 0,
    createdAt: q.createdAt,
    updatedAt: q.updatedAt,
    totalAnswers: q._count?.responses ?? 0,
    totalVotes: q._count?.votes ?? 0,
    upvotes: q._upvotes ?? 0,
    downvotes: q._downvotes ?? 0,
    user: q.user
      ? {
          id: q.user.id,
          firstName: q.user.firstName,
          lastName: q.user.lastName,
          avatar: q.user.avatar,
          points: q.user.points,
        }
      : null,
  };
}

/**
 * Attempt query with extended fields, automatically retry with base fields
 * if extended columns don't exist yet (handles migration lag on deploy).
 */
async function resilientQuestionFindMany(queryOptions) {
  try {
    return await prisma.question.findMany(queryOptions);
  } catch (err) {
    if (err?.message?.includes('Unknown field')) {
      // Fallback: remove extended fields and retry
      const fallback = { ...queryOptions, select: QUESTION_BASE_SELECT };
      return await prisma.question.findMany(fallback);
    }
    throw err;
  }
}

// Create a Question
export const createQuestion = async (req, res) => {
  const userId = req.user?.id;
  if (!userId) return res.status(401).json({ message: 'Authentication required' });
  const isPrivileged = req.user?.role === 'ADMIN' || req.user?.role === 'MODERATOR';
  const {
    text,
    category = 'General',
    rewardAmount = 0,
    isInstantReward = false,
    description = null,
    tags = [],
  } = req.body || {};

  if (!text || typeof text !== 'string' || !text.trim() || text.length > 2000) {
    return res.status(400).json({ message: 'Question text must be a non-empty string up to 2000 characters' });
  }
  const parsedReward = Number(rewardAmount);
  if (isPrivileged && (!Number.isSafeInteger(parsedReward) || parsedReward < 0 || parsedReward > 1_000_000)) {
    return res.status(400).json({ message: 'rewardAmount must be an integer between 0 and 1,000,000' });
  }
  const safeRewardAmount = isPrivileged ? parsedReward : 0;
  const safeInstantReward = isPrivileged ? Boolean(isInstantReward) : false;

  try {
    // Check if the user exists
    console.log('Checking if user exists:', userId);
    const userExists = await prisma.appUser.findUnique({
      where: { id: userId },
    });

    if (!userExists) {
      console.error('User not found:', userId);
      return res.status(404).json({ message: "User not found" });
    }

    console.log('User found:', userExists);

    // Create the question with explicit relation
    console.log('Creating question with text:', text);
    const question = await prisma.question.create({
      data: {
        text,
        description:
          typeof description === 'string' && description.trim()
            ? description.trim()
            : null,
        tags: Array.isArray(tags)
          ? tags.filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim())
          : [],
        category: category || 'General',
        rewardAmount: safeRewardAmount,
        isInstantReward: safeInstantReward,
        user: {
          connect: { id: userId }, // Explicitly connect the user
        },
      },
    });

    console.log('Question created successfully:', question);

    // SSE: Notify question author (for feed refresh)
    publishEvent(userId, 'question.new', {
      questionId: question.id,
      text: question.text,
      category: category || 'General',
    }).catch(() => {});

    res.status(201).json({ message: 'Question created successfully', question });
  } catch (error) {
    console.error('Error creating question:', error);
    res.status(500).json({ message: 'Error creating question' });
  }
};

export const getQuestions = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const skip = (page - 1) * limit;
    const tab = req.query.tab || 'for-you';
    const userId = req.user?.id || null;
    const includeStats = page === 1;

    if (tab === 'my-activity' && !userId) {
      return res.json({
        success: true,
        data: [],
        pagination: {
          page,
          limit,
          total: 0,
          totalPages: 0,
          hasMore: false,
        },
        stats: includeStats
          ? {
              totalQuestions: 0,
              unansweredCount: 0,
              rewardsCount: 0,
            }
          : undefined,
      });
    }

    // Build where clause based on tab
    let whereClause = {};
    if (tab === 'unanswered') {
      whereClause = { responses: { none: {} } };
    } else if (tab === 'rewards') {
      whereClause = { isInstantReward: true, rewardAmount: { gt: 0 } };
    } else if (tab === 'my-activity') {
      whereClause = { OR: [{ userId }, { responses: { some: { userId } } }] };
    }

    // Optional server-side search (text or category) and category filter — applied across the
    // whole table, not just a loaded page. Combine with the tab clause via AND.
    const andFilters = [];
    const search = req.query.search ? String(req.query.search).trim() : '';
    if (search) {
      andFilters.push({
        OR: [
          { text: { contains: search, mode: 'insensitive' } },
          { category: { contains: search, mode: 'insensitive' } },
        ],
      });
    }
    const category = req.query.category ? String(req.query.category).trim() : '';
    if (category && category.toLowerCase() !== 'all') {
      andFilters.push({ category });
    }
    if (andFilters.length > 0) {
      whereClause = Object.keys(whereClause).length
        ? { AND: [whereClause, ...andFilters] }
        : { AND: andFilters };
    }

    // Build order based on tab
    let orderBy = [{ createdAt: 'desc' }];
    if (tab === 'latest') {
      orderBy = [{ createdAt: 'desc' }];
    }

    const queryOptions = buildOptimizedQuery('Question', {
      select: QUESTION_EXTENDED_SELECT,
      where: whereClause,
      orderBy,
      skip,
      take: limit,
    });

    const [questions, total, unansweredCount, rewardsCount] = await Promise.all([
      resilientQuestionFindMany(queryOptions),
      includeStats ? prisma.question.count({ where: whereClause }) : Promise.resolve(0),
      includeStats ? prisma.question.count({ where: { responses: { none: {} } } }) : Promise.resolve(0),
      includeStats
        ? prisma.question.count({ where: { isInstantReward: true, rewardAmount: { gt: 0 } } })
        : Promise.resolve(0),
    ]);

    // Batch fetch vote counts for all questions in one query
    const questionIds = questions.map(q => q.id);
    const voteCounts = questionIds.length > 0
      ? await prisma.questionVote.groupBy({
          by: ['questionId', 'type'],
          where: { questionId: { in: questionIds } },
          _count: { id: true },
        })
      : [];

    // Build vote count maps
    const upvoteMap = new Map();
    const downvoteMap = new Map();
    for (const vc of voteCounts) {
      if (vc.type === 'up') upvoteMap.set(vc.questionId, vc._count.id);
      else if (vc.type === 'down') downvoteMap.set(vc.questionId, vc._count.id);
    }

    // Seed the requesting user's own vote per question so the client can render/toggle it.
    const userVoteMap = new Map();
    if (userId && questionIds.length > 0) {
      const userVotes = await prisma.questionVote.findMany({
        where: { questionId: { in: questionIds }, userId },
        select: { questionId: true, type: true },
      });
      for (const v of userVotes) userVoteMap.set(v.questionId, v.type);
    }

    // Seed whether the requesting user has already responded to each question, so the
    // feed can show an "answered" state up front (mirrors userHasVoted seeding) instead
    // of the client only discovering it via a 409 after submitting.
    const userRespondedSet = new Set();
    if (userId && questionIds.length > 0) {
      const userResponses = await prisma.response.findMany({
        where: { questionId: { in: questionIds }, userId },
        select: { questionId: true },
        distinct: ['questionId'],
      });
      for (const r of userResponses) userRespondedSet.add(r.questionId);
    }

    const formattedQuestions = questions.map(q => {
      const formatted = formatQuestion(q);
      formatted.upvotes = upvoteMap.get(q.id) || 0;
      formatted.downvotes = downvoteMap.get(q.id) || 0;
      // 'up' | 'down' | null — matches the client's userHasVoted contract.
      formatted.userHasVoted = userVoteMap.get(q.id) || null;
      formatted.userHasResponded = userRespondedSet.has(q.id);
      return formatted;
    });

    res.json({
      success: true,
      data: formattedQuestions,
      pagination: {
        page,
        limit,
        total,
        totalPages: includeStats ? Math.ceil(total / limit) : undefined,
        hasMore: includeStats ? page * limit < total : undefined,
      },
      stats: includeStats
        ? {
            totalQuestions: total,
            unansweredCount,
            rewardsCount,
          }
        : undefined,
    });
  } catch (error) {
    console.error('Error retrieving questions:', error);
    res.status(500).json({ message: 'Failed to retrieve questions' });
  }
};

export const getQuestionById = async (req, res) => {
  const { questionId } = req.params;
  const userId = req.user?.id || null;

  let question;
  try {
    question = await prisma.question.findUnique({
      where: { id: questionId },
      include: {
        _count: { select: { responses: true, votes: true } },
        responses: {
          include: {
            user: {
              select: { id: true, firstName: true, lastName: true, avatar: true, points: true },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
        user: {
          select: { id: true, firstName: true, lastName: true, avatar: true, points: true },
        },
      },
    });
  } catch (err) {
    console.error('Error fetching question by ID:', err);
    return res.status(500).json({ success: false, message: 'Failed to fetch question', error: err.message });
  }

  if (!question) {
    return res.status(404).json({ success: false, message: 'Question not found' });
  }

  let voteCounts;
  let userVote;
  let userResponse;
  try {
    [voteCounts, userVote, userResponse] = await Promise.all([
      prisma.questionVote.groupBy({
        by: ['type'],
        where: { questionId },
        _count: { id: true },
      }),
      userId
        ? prisma.questionVote.findFirst({
            where: { questionId, userId },
            select: { type: true },
          })
        : Promise.resolve(null),
      userId
        ? prisma.response.findFirst({
            where: { questionId, userId },
            select: { id: true },
          })
        : Promise.resolve(null),
    ]);
  } catch (err) {
    console.error('Error fetching question metadata:', err);
    return res.status(500).json({ success: false, message: 'Failed to fetch question', error: err.message });
  }

  let upvotes = 0;
  let downvotes = 0;
  for (const vc of voteCounts) {
    if (vc.type === 'up') upvotes = vc._count.id;
    else if (vc.type === 'down') downvotes = vc._count.id;
  }

  const formatted = formatQuestion(question);
  formatted.totalAnswers = question._count?.responses ?? question.responses?.length ?? 0;
  formatted.upvotes = upvotes;
  formatted.downvotes = downvotes;
  formatted.userHasVoted = userVote?.type || null;
  formatted.userHasResponded = Boolean(userResponse);
  formatted.responses = question.responses || [];

  res.json({ success: true, data: formatted });
};

// Create a Response for a Question
export const createResponse = async (req, res) => {
  const { questionId } = req.params;
  const userId = req.user?.id;
  const { responseText } = req.body || {};

  if (!userId) {
    return res.status(401).json({ success: false, message: 'Authentication required' });
  }
  if (!isValidUuid(questionId)) {
    return res.status(400).json({ success: false, message: 'Invalid question ID' });
  }
  if (!responseText || typeof responseText !== 'string' || !responseText.trim() || responseText.length > 5000) {
    return res.status(400).json({ success: false, message: 'Response text must be between 1 and 5000 characters' });
  }

  try {
    const question = await prisma.question.findUnique({
      where: { id: questionId },
      select: { id: true, rewardAmount: true, isInstantReward: true, userId: true },
    });
    if (!question) {
      return res.status(404).json({ success: false, message: 'Question not found' });
    }

    const rewardAmount = question.rewardAmount ?? 0;
    const rewardEarned = rewardAmount > 0 && question.userId !== userId ? rewardAmount : 0;

    const response = await prisma.$transaction(async (tx) => {
      const created = await tx.response.create({
        data: { questionId, responseText: responseText.trim(), userId },
        include: { user: { select: { id: true, firstName: true, lastName: true, avatar: true } } },
      });
      if (rewardEarned > 0) {
        const credit = await recordPointsCredit(tx, {
          userId,
          points: rewardEarned,
          entryType: 'CREDIT_QUESTION',
          referenceType: 'Response',
          referenceId: created.id,
          idempotencyKey: `question:response:${created.id}`,
          description: 'Question response reward',
          metadata: { questionId },
        });
        if (!credit.replayed) {
          await tx.appUser.update({
            where: { id: userId },
            data: { points: { increment: rewardEarned } },
          });
        }
      }
      return created;
    });

    if (question.userId && question.userId !== userId) {
      publishEvent(question.userId, 'question.response', {
        questionId,
        responseId: response.id,
        userId,
      }).catch(() => {});
    }

    return res.status(201).json({
      success: true,
      message: 'Response created successfully',
      response: {
        ...response,
        createdAt: response.createdAt.toISOString(),
        updatedAt: response.updatedAt.toISOString(),
      },
      rewardEarned,
    });
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(409).json({
        success: false,
        message: 'You have already responded to this question',
        code: 'ALREADY_RESPONDED',
      });
    }
    console.error('Error creating response:', error);
    return res.status(500).json({ success: false, message: 'Failed to create response' });
  }
};

// Get All Responses for a Question
export const getResponsesForQuestion = async (req, res) => {
  const { questionId } = req.params;
  const userId = req.user?.id || null;
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));

  try {
    // Fetch responses with counts in a single query (avoids N+1)
    const skip = (Number(page) - 1) * Number(limit);

    // Build include clause conditionally based on whether userId is provided
    const likesInclude = userId
      ? { where: { userId: String(userId) }, select: { id: true } }
      : false;
    const dislikesInclude = userId
      ? { where: { userId: String(userId) }, select: { id: true } }
      : false;

    const responses = await prisma.response.findMany(
      buildOptimizedQuery('Response', {
        where: { questionId },
        select: {
          id: true,
          responseText: true,
          createdAt: true,
          updatedAt: true,
          userId: true,
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              avatar: true,
            },
          },
          _count: {
            select: {
              likes: true,
              dislikes: true,
              replies: true,
            },
          },
          ...(likesInclude && { likes: likesInclude }),
          ...(dislikesInclude && { dislikes: dislikesInclude }),
        },
        orderBy: [{ createdAt: 'asc' }],
        skip,
        take: Number(limit),
      }),
    );

    // Map to expected format using aggregated counts (no extra queries)
    const enhancedResponses = responses.map((response) => ({
      ...response,
      likeCount: response._count?.likes || 0,
      dislikeCount: response._count?.dislikes || 0,
      replyCount: response._count?.replies || 0,
      isLiked: userId ? (response.likes?.length || 0) > 0 : false,
      isDisliked: userId ? (response.dislikes?.length || 0) > 0 : false,
      _count: undefined,
      likes: undefined,
      dislikes: undefined,
    }));

    // Send the enhanced responses as a JSON response
    const total = await prisma.response.count({ where: { questionId } });

    res.status(200).json({
      success: true,
      data: enhancedResponses.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      })),
      pagination: {
        page: Number(page),
        limit: Number(limit),
        total,
        totalPages: Math.ceil(total / Number(limit)),
      },
    });
  } catch (error) {
    // Log any errors that occur during the process
    console.error('Error fetching responses:', error);

    // Send an error response to the client
    res.status(500).json({ message: 'Failed to fetch responses' });
  }
};

export const uploadQuestions = async (req, res) => {
  const userId = req.user?.id;
  const { questions } = req.body || {};
  if (!userId) return res.status(401).json({ message: 'Authentication required' });
  if (!Array.isArray(questions) || questions.length === 0 || questions.length > 200) {
    return res.status(400).json({ message: 'questions must be a non-empty array of up to 200 items' });
  }

  const userExists = await prisma.appUser.findUnique({
    where: { id: userId },
    select: { id: true },
  });

  if (!userExists) {
    return res.status(404).json({ message: 'User not found' });
  }

  try {
    const formattedQuestions = [];
    for (const q of questions) {
      if (!q || typeof q !== 'object') continue;
      const text = typeof q.text === 'string' ? q.text.trim() : '';
      if (!text || text.length > 2000) continue;

      const type = typeof q.type === 'string' && q.type.trim()
        ? q.type.trim().slice(0, 64)
        : 'single_choice';

      const toSafeTrimmed = (val) => {
        if (typeof val === 'string') return val.trim();
        if (typeof val === 'number' && Number.isFinite(val)) return String(val);
        return null;
      };

      const rawOptions = Array.isArray(q.options)
        ? q.options
        : q.options && typeof q.options === 'object'
          ? Object.values(q.options)
          : [];
      if (rawOptions.length > 20) continue;
      const options = [];
      let invalidOption = false;
      for (const option of rawOptions) {
        const normalized = toSafeTrimmed(option);
        if (normalized === null || !normalized) {
          invalidOption = true;
          break;
        }
        options.push(normalized);
      }
      if (invalidOption) continue;

      const rawAnswers = q.correctAnswers !== undefined ? q.correctAnswers : q.correctAnswer;
      let correctAnswers = [];
      if (Array.isArray(rawAnswers)) {
        let invalidAnswer = false;
        for (const answer of rawAnswers) {
          const normalized = toSafeTrimmed(answer);
          if (normalized === null || !normalized) {
            invalidAnswer = true;
            break;
          }
          correctAnswers.push(normalized);
        }
        if (invalidAnswer) continue;
      } else if (rawAnswers !== undefined && rawAnswers !== null && rawAnswers !== '') {
        const single = toSafeTrimmed(rawAnswers);
        if (single === null) continue;
        if (single) correctAnswers = [single];
      }

      const placeholder = typeof q.placeholder === 'string'
        ? q.placeholder.trim().slice(0, 300)
        : '';

      const parseOptionalInt = (val) => {
        if (val === undefined || val === null || val === '') return null;
        if (typeof val === 'boolean' || Array.isArray(val)) return null;
        const n = Number(val);
        return Number.isSafeInteger(n) ? n : null;
      };

      const minValue = parseOptionalInt(q.minValue);
      const maxValue = parseOptionalInt(q.maxValue);
      if (minValue !== null && maxValue !== null && minValue > maxValue) continue;

      formattedQuestions.push({
        text,
        type,
        options,
        correctAnswers,
        placeholder,
        minValue,
        maxValue,
        userId,
      });
    }

    if (formattedQuestions.length === 0) {
      return res.status(400).json({ message: 'No valid questions provided' });
    }

    const uploadedQuestions = await prisma.uploadQuestion.createManyAndReturn({
      data: formattedQuestions,
    });

    return res.status(201).json({
      message: 'Questions uploaded successfully.',
      count: uploadedQuestions.length,
      questions: uploadedQuestions,
    });
  } catch (error) {
    console.error('Error uploading questions:', error);
    return res.status(500).json({ message: 'Error uploading questions' });
  }
};

// Get All Uploaded Questions
export const getUploadedQuestions = async (_req, res) => {
  try {
    const uploadedQuestions = await prisma.uploadQuestion.findMany(
      buildOptimizedQuery('UploadQuestion', {
        select: {
          id: true,
          text: true,
          type: true,
          options: true,
          placeholder: true,
          createdAt: true,
          updatedAt: true,
          minValue: true,
          maxValue: true,
        },
        orderBy: [{ createdAt: 'desc' }],
      }),
    );
    res.status(200).json(uploadedQuestions);
  } catch (error) {
    console.error('Error retrieving uploaded questions:', error);
    res.status(500).json({ message: 'Failed to retrieve uploaded questions' });
  }
};







// Vote on a question (upvote / downvote toggle)
export const voteQuestion = async (req, res) => {
  const { questionId } = req.params;
  const userId = req.user?.id;
  const { type } = req.body || {};
  if (!type || !['up', 'down'].includes(type)) {
    return res.status(400).json({ message: 'Invalid vote type. Must be "up" or "down".' });
  }
  if (!userId) {
    return res.status(401).json({ message: 'Authentication required.' });
  }

  try {
    const question = await prisma.question.findUnique({ where: { id: questionId } });
    if (!question) {
      return res.status(404).json({ message: 'Question not found.' });
    }

    // Check for existing vote by this user on this question
    const existingVote = await prisma.questionVote.findUnique({
      where: { userId_questionId: { userId, questionId } },
    });

    if (existingVote) {
      if (existingVote.type === type) {
        // Toggle off: user clicks same vote type again
        await prisma.questionVote.delete({
          where: { id: existingVote.id },
        });
      } else {
        // Switch vote type
        await prisma.questionVote.update({
          where: { id: existingVote.id },
          data: { type },
        });
      }
    } else {
      // New vote
      await prisma.questionVote.create({
        data: { userId, questionId, type },
      });
    }

    // Return current counts
    const [upvotes, downvotes] = await Promise.all([
      prisma.questionVote.count({ where: { questionId, type: 'up' } }),
      prisma.questionVote.count({ where: { questionId, type: 'down' } }),
    ]);

    // SSE: Notify question owner of vote change
    if (question.userId && question.userId !== userId) {
      publishEvent(question.userId, 'question.vote', {
        questionId,
        type,
        totalVotes: upvotes + downvotes,
      }).catch(() => {});
    }

    res.json({ success: true, upvotes, downvotes });
  } catch (error) {
    console.error('Error voting on question:', error);
    res.status(500).json({ message: 'Failed to vote' });
  }
};

// ============================================================================
// Questions Leaderboard — top earners/answerers
// ============================================================================

/**
 * Period leaderboard: rank by activity (responses + question attempts) since
 * the window start. Uses the [userId, createdAt] / [userEmail, attemptedAt]
 * indexes; the merge happens in memory over only period-active users.
 */
async function getPeriodLeaderboard(res, { limit, userId, period }) {
  try {
    const since =
      period === 'today'
        ? new Date(new Date().setHours(0, 0, 0, 0))
        : new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const [responseGroups, attemptGroups] = await Promise.all([
      prisma.response.groupBy({
        by: ['userId'],
        where: { createdAt: { gte: since } },
        _count: { _all: true },
      }),
      prisma.questionAttempt.groupBy({
        by: ['userEmail'],
        where: { attemptedAt: { gte: since } },
        _count: { _all: true },
      }),
    ]);

    if (responseGroups.length === 0 && attemptGroups.length === 0) {
      return res.json({
        success: true,
        data: { users: [], currentUserRank: 0, totalUsers: 0 },
      });
    }

    // Resolve the active users (responses key by id, attempts by email)
    const activeUsers = await prisma.appUser.findMany({
      where: {
        OR: [
          { id: { in: responseGroups.map((g) => g.userId) } },
          { email: { in: attemptGroups.map((g) => g.userEmail) } },
        ],
      },
      select: { id: true, email: true, firstName: true, lastName: true, avatar: true, points: true },
    });

    const responsesByUserId = new Map(responseGroups.map((g) => [g.userId, g._count._all]));
    const attemptsByEmail = new Map(attemptGroups.map((g) => [g.userEmail, g._count._all]));

    const ranked = activeUsers
      .map((u) => ({
        id: u.id,
        name: `${u.firstName} ${u.lastName}`.trim(),
        avatar: u.avatar,
        points: u.points,
        answersCount: (responsesByUserId.get(u.id) || 0) + (attemptsByEmail.get(u.email) || 0),
      }))
      .sort((a, b) => b.answersCount - a.answersCount || b.points - a.points)
      .map((u, index) => ({ ...u, rank: index + 1 }));

    const currentUserRank = userId
      ? ranked.find((u) => u.id === userId)?.rank || 0
      : 0;

    res.json({
      success: true,
      data: {
        users: ranked.slice(0, limit),
        currentUserRank,
        totalUsers: ranked.length,
      },
    });
  } catch (error) {
    console.error('Error fetching period leaderboard:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch leaderboard', error: error.message });
  }
}

/**
 * GET /api/questions/leaderboard?limit=10&period=all|weekly|today
 * Returns top users. `all` (default) ranks by cumulative points; `weekly`
 * (last 7 days) and `today` rank by activity in the window — responses +
 * question attempts — since points are cumulative and can't be time-sliced.
 * Public endpoint — no auth required.
 */
export const getLeaderboard = async (req, res) => {
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit) || 10));
  const userId = req.query.userId || null;
  const period = ['all', 'weekly', 'today'].includes(req.query.period) ? req.query.period : 'all';

  if (period !== 'all') {
    return getPeriodLeaderboard(res, { limit, userId, period });
  }

  try {
    // Get top users by points (points represent earnings/activity)
    const topUsers = await prisma.appUser.findMany({
      select: {
        id: true,
        firstName: true,
        lastName: true,
        avatar: true,
        points: true,
        _count: {
          select: {
            Response: true,
            attempts: true,
          },
        },
      },
      orderBy: { points: 'desc' },
      take: limit,
    });

    const users = topUsers.map((u, index) => ({
      id: u.id,
      name: `${u.firstName} ${u.lastName}`.trim(),
      avatar: u.avatar,
      points: u.points,
      rank: index + 1,
      answersCount: (u._count?.Response || 0) + (u._count?.attempts || 0),
    }));

    // Get current user rank if userId provided
    let currentUserRank = 0;
    if (userId) {
      const currentUser = await prisma.appUser.findUnique({
        where: { id: userId },
        select: { points: true },
      });
      if (currentUser) {
        currentUserRank = await prisma.appUser.count({
          where: { points: { gt: currentUser.points } },
        }) + 1;
      }
    }

    const totalUsers = await prisma.appUser.count();

    res.json({
      success: true,
      data: {
        users,
        currentUserRank,
        totalUsers,
      },
    });
  } catch (error) {
    console.error('Error fetching leaderboard:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch leaderboard' });
  }
};

// ============================================================================
// User Question Stats — real stats from database
// ============================================================================

/**
 * GET /api/questions/user-stats?userId=xxx
 * Returns real user stats: answers, earnings, streak, daily progress.
 * Falls back gracefully when tables are empty.
 */
export const getUserQuestionStats = async (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ success: false, message: 'Authentication required' });
  }

  try {
    const user = await prisma.appUser.findUnique({
      where: { id: userId },
      select: { points: true, email: true },
    });

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    // All stats fetched in a single parallel batch (no N+1)
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    thirtyDaysAgo.setHours(0, 0, 0, 0);

    const [
      totalResponses,
      totalAttempts,
      todayResponses,
      todayAttempts,
      rewardSum,
      // Daily activity counts for streak + weekly progress (single query)
      dailyActivity,
    ] = await Promise.all([
      prisma.response.count({ where: { userId } }),
      prisma.questionAttempt.count({ where: { userEmail: user.email } }),
      prisma.response.count({
        where: { userId, createdAt: { gte: today } },
      }),
      prisma.questionAttempt.count({
        where: { userEmail: user.email, attemptedAt: { gte: today } },
      }),
      prisma.reward.aggregate({
        where: { userEmail: user.email },
        _sum: { points: true },
      }),
      // One query for all 30 days of activity — replaces N+1 streak loop
      prisma.$queryRaw`
        SELECT DATE(r."createdAt") AS day, COUNT(*)::int AS count
        FROM "Response" r
        WHERE r."userId" = ${userId}::uuid
          AND r."createdAt" >= ${thirtyDaysAgo}
        GROUP BY DATE(r."createdAt")
        ORDER BY day DESC
      `,
    ]);

    // Build a Set of active day strings for O(1) lookup
    const activeDays = new Set(
      dailyActivity.map(r => r.day instanceof Date ? r.day.toISOString().slice(0, 10) : String(r.day))
    );

    // Weekly progress (last 7 days) from the same aggregated data
    const weeklyProgress = Array.from({ length: 7 }, (_, i) => {
      const dayStr = new Date(Date.now() - (6 - i) * 24 * 60 * 60 * 1000)
        .toISOString().slice(0, 10);
      const match = dailyActivity.find(r => {
        const d = r.day instanceof Date ? r.day.toISOString().slice(0, 10) : String(r.day);
        return d === dayStr;
      });
      return match?.count || 0;
    });

    // Streak: consecutive days with activity going backwards
    const questionsAnsweredToday = todayResponses + todayAttempts;
    let currentStreak = questionsAnsweredToday > 0 ? 1 : 0;

    for (let i = 1; i <= 30; i++) {
      const dayStr = new Date(Date.now() - i * 24 * 60 * 60 * 1000)
        .toISOString().slice(0, 10);
      if (activeDays.has(dayStr)) {
        currentStreak++;
      } else {
        break;
      }
    }

    const totalAnswered = totalResponses + totalAttempts;
    const totalEarnings = rewardSum._sum?.points || 0;

    res.json({
      success: true,
      data: {
        totalAnswered,
        totalEarnings,
        currentStreak,
        questionsAnsweredToday,
        dailyTarget: 10,
        weeklyProgress,
      },
    });
  } catch (error) {
    console.error('Error fetching user question stats:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch stats' });
  }
};
