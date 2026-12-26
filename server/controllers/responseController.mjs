import prisma from '../lib/prisma.mjs';
import { publishEvent } from '../lib/eventBus.mjs';
import { isValidUuid } from '../lib/validation.ts';

export const likeResponse = async (req, res) => {
  const { responseId } = req.params;
  const userId = req.user.id;
  const isLiked = req.body?.isLiked === true;

  if (!isValidUuid(responseId)) {
    return res.status(400).json({ message: 'Invalid response ID' });
  }

  const response = await prisma.response.findUnique({
    where: { id: responseId },
    select: { id: true, userId: true, questionId: true },
  });
  if (!response) return res.status(404).json({ message: 'Response not found' });

  const { likeCount, dislikeCount, liked, disliked } = await prisma.$transaction(async (tx) => {
    if (isLiked) {
      await tx.responseLike.upsert({
        where: { userId_responseId: { userId, responseId } },
        create: { userId, responseId },
        update: {},
      });
      await tx.responseDislike.deleteMany({ where: { userId, responseId } });
    } else {
      await tx.responseLike.deleteMany({ where: { userId, responseId } });
    }

    const [lc, dc, ul, ud] = await Promise.all([
      tx.responseLike.count({ where: { responseId } }),
      tx.responseDislike.count({ where: { responseId } }),
      tx.responseLike.findUnique({ where: { userId_responseId: { userId, responseId } }, select: { id: true } }),
      tx.responseDislike.findUnique({ where: { userId_responseId: { userId, responseId } }, select: { id: true } }),
    ]);
    return { likeCount: lc, dislikeCount: dc, liked: Boolean(ul), disliked: Boolean(ud) };
  });

  if (isLiked && response.userId !== userId) {
    publishEvent(response.userId, 'response.like', {
      responseId,
      questionId: response.questionId,
      likeCount,
    }).catch(() => {});
  }

  return res.json({
    message: isLiked ? 'Response liked successfully' : 'Like removed successfully',
    likeCount,
    dislikeCount,
    isLiked: liked,
    isDisliked: disliked,
  });
};

export const dislikeResponse = async (req, res) => {
  const { responseId } = req.params;
  const userId = req.user.id;
  const isDisliked = req.body?.isDisliked === true;

  if (!isValidUuid(responseId)) {
    return res.status(400).json({ message: 'Invalid response ID' });
  }

  const response = await prisma.response.findUnique({
    where: { id: responseId },
    select: { id: true, userId: true, questionId: true },
  });
  if (!response) return res.status(404).json({ message: 'Response not found' });

  const { likeCount, dislikeCount, liked, disliked } = await prisma.$transaction(async (tx) => {
    if (isDisliked) {
      await tx.responseDislike.upsert({
        where: { userId_responseId: { userId, responseId } },
        create: { userId, responseId },
        update: {},
      });
      await tx.responseLike.deleteMany({ where: { userId, responseId } });
    } else {
      await tx.responseDislike.deleteMany({ where: { userId, responseId } });
    }

    const [lc, dc, ul, ud] = await Promise.all([
      tx.responseLike.count({ where: { responseId } }),
      tx.responseDislike.count({ where: { responseId } }),
      tx.responseLike.findUnique({ where: { userId_responseId: { userId, responseId } }, select: { id: true } }),
      tx.responseDislike.findUnique({ where: { userId_responseId: { userId, responseId } }, select: { id: true } }),
    ]);
    return { likeCount: lc, dislikeCount: dc, liked: Boolean(ul), disliked: Boolean(ud) };
  });

  if (isDisliked && response.userId !== userId) {
    publishEvent(response.userId, 'response.dislike', {
      responseId,
      questionId: response.questionId,
      dislikeCount,
    }).catch(() => {});
  }

  return res.json({
    message: isDisliked ? 'Response disliked successfully' : 'Dislike removed successfully',
    likeCount,
    dislikeCount,
    isLiked: liked,
    isDisliked: disliked,
  });
};

export const submitReply = async (req, res) => {
  const { responseId } = req.params;
  const userId = req.user.id;
  const replyText = typeof req.body?.replyText === 'string' ? req.body.replyText.trim() : '';

  if (!isValidUuid(responseId)) {
    return res.status(400).json({ message: 'Invalid response ID' });
  }
  if (!replyText || replyText.length > 2000) {
    return res.status(400).json({ message: 'Reply text must be between 1 and 2000 characters' });
  }

  const response = await prisma.response.findUnique({
    where: { id: responseId },
    select: { id: true, userId: true, questionId: true },
  });
  if (!response) return res.status(404).json({ message: 'Response not found' });

  const [reply, replyCount] = await prisma.$transaction(async (tx) => {
    const created = await tx.responseReply.create({
      data: { replyText, userId, responseId },
      include: { user: { select: { id: true, firstName: true, lastName: true } } },
    });
    const count = await tx.responseReply.count({ where: { responseId } });
    return [created, count];
  });

  if (response.userId !== userId) {
    publishEvent(response.userId, 'response.reply', {
      responseId,
      questionId: response.questionId,
      replyId: reply.id,
    }).catch(() => {});
  }

  return res.status(201).json({ message: 'Reply posted successfully', reply, replyCount });
};

export const getRepliesForResponse = async (req, res) => {
  const { responseId } = req.params;
  if (!isValidUuid(responseId)) {
    return res.status(400).json({ message: 'Invalid response ID' });
  }

  const page = Math.max(1, Math.trunc(Number(req.query.page) || 1));
  const limit = Math.min(100, Math.max(1, Math.trunc(Number(req.query.limit) || 20)));

  const response = await prisma.response.findUnique({ where: { id: responseId }, select: { id: true } });
  if (!response) return res.status(404).json({ message: 'Response not found' });

  const [replies, total] = await Promise.all([
    prisma.responseReply.findMany({
      where: { responseId },
      include: { user: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: { createdAt: 'asc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.responseReply.count({ where: { responseId } }),
  ]);

  return res.json({
    replies,
    count: replies.length,
    pagination: { page, limit, total, hasMore: page * limit < total },
  });
};

export const getResponseWithCounts = async (req, res) => {
  const { responseId } = req.params;
  const userId = req.user?.id || null;

  if (!isValidUuid(responseId)) {
    return res.status(400).json({ message: 'Invalid response ID' });
  }

  const response = await prisma.response.findUnique({
    where: { id: responseId },
    include: { user: { select: { id: true, firstName: true, lastName: true } } },
  });
  if (!response) return res.status(404).json({ message: 'Response not found' });

  const [likeCount, dislikeCount, replyCount, userLike, userDislike] = await Promise.all([
    prisma.responseLike.count({ where: { responseId } }),
    prisma.responseDislike.count({ where: { responseId } }),
    prisma.responseReply.count({ where: { responseId } }),
    userId ? prisma.responseLike.findUnique({ where: { userId_responseId: { userId, responseId } }, select: { id: true } }) : null,
    userId ? prisma.responseDislike.findUnique({ where: { userId_responseId: { userId, responseId } }, select: { id: true } }) : null,
  ]);

  return res.json({
    ...response,
    likeCount,
    dislikeCount,
    replyCount,
    isLiked: Boolean(userLike),
    isDisliked: Boolean(userDislike),
  });
};
