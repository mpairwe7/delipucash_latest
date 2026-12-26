import prisma from '../lib/prisma.mjs';
import { publishEvent } from '../lib/eventBus.mjs';
import { isValidUuid } from '../lib/validation.ts';

export const followCreator = async (req, res) => {
  const userId = req.user.id;
  const { creatorId } = req.params;
  if (!isValidUuid(creatorId)) return res.status(400).json({ message: 'Invalid creator ID' });
  if (userId === creatorId) return res.status(400).json({ message: 'Cannot follow yourself' });

  const creator = await prisma.appUser.findUnique({
    where: { id: creatorId },
    select: { id: true, deletedAt: true },
  });
  if (!creator || creator.deletedAt) return res.status(404).json({ message: 'Creator not found' });

  const block = await prisma.userBlock.findFirst({
    where: {
      OR: [
        { blockerId: userId, blockedId: creatorId },
        { blockerId: creatorId, blockedId: userId },
      ],
    },
    select: { id: true },
  });
  if (block) return res.status(403).json({ message: 'Cannot follow a blocked user' });

  try {
    const follow = await prisma.$transaction(async (tx) => {
      const created = await tx.creatorFollow.create({
        data: { followerId: userId, followingId: creatorId },
      });
      await tx.appUser.update({ where: { id: userId }, data: { followingCount: { increment: 1 } } });
      await tx.appUser.update({ where: { id: creatorId }, data: { followersCount: { increment: 1 } } });
      return created;
    });

    publishEvent(creatorId, 'creator.new_follower', { followerId: userId, followId: follow.id }).catch(() => {});
    return res.status(201).json({
      success: true,
      message: 'Followed successfully',
      data: { isFollowing: true, followId: follow.id },
    });
  } catch (err) {
    if (err.code === 'P2002') {
      return res.status(200).json({ success: true, message: 'Already following', data: { isFollowing: true } });
    }
    throw err;
  }
};

export const unfollowCreator = async (req, res) => {
  const userId = req.user.id;
  const { creatorId } = req.params;
  if (!isValidUuid(creatorId)) return res.status(400).json({ message: 'Invalid creator ID' });

  const removed = await prisma.$transaction(async (tx) => {
    const del = await tx.creatorFollow.deleteMany({
      where: { followerId: userId, followingId: creatorId },
    });
    if (del.count === 0) return false;
    await tx.appUser.updateMany({
      where: { id: userId, followingCount: { gt: 0 } },
      data: { followingCount: { decrement: 1 } },
    });
    await tx.appUser.updateMany({
      where: { id: creatorId, followersCount: { gt: 0 } },
      data: { followersCount: { decrement: 1 } },
    });
    return true;
  });

  return res.json({
    success: true,
    message: removed ? 'Unfollowed successfully' : 'Not following',
    data: { isFollowing: false },
  });
};

export const getFollowStatus = async (req, res) => {
  const { creatorId } = req.params;
  if (!isValidUuid(creatorId)) return res.status(400).json({ message: 'Invalid creator ID' });

  const follow = await prisma.creatorFollow.findUnique({
    where: { followerId_followingId: { followerId: req.user.id, followingId: creatorId } },
  });
  return res.json({
    success: true,
    data: { isFollowing: Boolean(follow), notificationsEnabled: follow?.notificationsEnabled ?? false },
  });
};

export const getFollowCounts = async (req, res) => {
  const { userId } = req.params;
  if (!isValidUuid(userId)) return res.status(400).json({ message: 'Invalid user ID' });

  const user = await prisma.appUser.findUnique({
    where: { id: userId },
    select: { followersCount: true, followingCount: true },
  });
  if (!user) return res.status(404).json({ message: 'User not found' });

  return res.json({
    success: true,
    data: { followersCount: user.followersCount, followingCount: user.followingCount },
  });
};

export const getFollowers = async (req, res) => {
  const { userId } = req.params;
  if (!isValidUuid(userId)) return res.status(400).json({ message: 'Invalid user ID' });
  const page = Math.max(1, Math.trunc(Number(req.query.page) || 1));
  const limit = Math.min(50, Math.max(1, Math.trunc(Number(req.query.limit) || 20)));
  const skip = (page - 1) * limit;
  const authUserId = req.user?.id;

  const [followers, total] = await Promise.all([
    prisma.creatorFollow.findMany({
      where: { followingId: userId },
      include: { follower: { select: { id: true, firstName: true, lastName: true, avatar: true } } },
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
    }),
    prisma.creatorFollow.count({ where: { followingId: userId } }),
  ]);

  let followingSet = new Set();
  if (authUserId && followers.length > 0) {
    const myFollowing = await prisma.creatorFollow.findMany({
      where: { followerId: authUserId, followingId: { in: followers.map((f) => f.followerId) } },
      select: { followingId: true },
    });
    followingSet = new Set(myFollowing.map((f) => f.followingId));
  }

  const totalPages = Math.ceil(total / limit);
  return res.json({
    success: true,
    data: followers.map((f) => ({
      id: f.follower.id,
      firstName: f.follower.firstName,
      lastName: f.follower.lastName,
      avatar: f.follower.avatar,
      isFollowing: followingSet.has(f.followerId),
      followedAt: f.createdAt.toISOString(),
    })),
    pagination: { page, limit, total, totalPages, hasMore: page < totalPages },
  });
};

export const getFollowing = async (req, res) => {
  const { userId } = req.params;
  if (!isValidUuid(userId)) return res.status(400).json({ message: 'Invalid user ID' });
  const page = Math.max(1, Math.trunc(Number(req.query.page) || 1));
  const limit = Math.min(50, Math.max(1, Math.trunc(Number(req.query.limit) || 20)));
  const skip = (page - 1) * limit;
  const authUserId = req.user?.id;

  const [following, total] = await Promise.all([
    prisma.creatorFollow.findMany({
      where: { followerId: userId },
      include: { following: { select: { id: true, firstName: true, lastName: true, avatar: true } } },
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
    }),
    prisma.creatorFollow.count({ where: { followerId: userId } }),
  ]);

  let followingSet = new Set();
  if (authUserId && following.length > 0) {
    const myFollowing = await prisma.creatorFollow.findMany({
      where: { followerId: authUserId, followingId: { in: following.map((f) => f.followingId) } },
      select: { followingId: true },
    });
    followingSet = new Set(myFollowing.map((f) => f.followingId));
  }

  const totalPages = Math.ceil(total / limit);
  return res.json({
    success: true,
    data: following.map((f) => ({
      id: f.following.id,
      firstName: f.following.firstName,
      lastName: f.following.lastName,
      avatar: f.following.avatar,
      isFollowing: authUserId === userId ? true : followingSet.has(f.followingId),
      followedAt: f.createdAt.toISOString(),
    })),
    pagination: { page, limit, total, totalPages, hasMore: page < totalPages },
  });
};

export const blockUser = async (req, res) => {
  const blockerId = req.user.id;
  const { userId: blockedId } = req.params;
  if (!isValidUuid(blockedId)) return res.status(400).json({ message: 'Invalid user ID' });
  if (blockerId === blockedId) return res.status(400).json({ message: 'Cannot block yourself' });

  const target = await prisma.appUser.findUnique({ where: { id: blockedId }, select: { id: true, deletedAt: true } });
  if (!target || target.deletedAt) return res.status(404).json({ message: 'User not found' });

  try {
    await prisma.$transaction(async (tx) => {
      await tx.userBlock.create({ data: { blockerId, blockedId } });

      const delA = await tx.creatorFollow.deleteMany({
        where: { followerId: blockerId, followingId: blockedId },
      });
      if (delA.count > 0) {
        await tx.appUser.updateMany({
          where: { id: blockerId, followingCount: { gt: 0 } },
          data: { followingCount: { decrement: 1 } },
        });
        await tx.appUser.updateMany({
          where: { id: blockedId, followersCount: { gt: 0 } },
          data: { followersCount: { decrement: 1 } },
        });
      }

      const delB = await tx.creatorFollow.deleteMany({
        where: { followerId: blockedId, followingId: blockerId },
      });
      if (delB.count > 0) {
        await tx.appUser.updateMany({
          where: { id: blockedId, followingCount: { gt: 0 } },
          data: { followingCount: { decrement: 1 } },
        });
        await tx.appUser.updateMany({
          where: { id: blockerId, followersCount: { gt: 0 } },
          data: { followersCount: { decrement: 1 } },
        });
      }
    });
  } catch (err) {
    if (err.code === 'P2002') {
      return res.status(200).json({ success: true, message: 'Already blocked' });
    }
    throw err;
  }

  return res.json({ success: true, message: 'User blocked' });
};

export const unblockUser = async (req, res) => {
  const blockerId = req.user.id;
  const { userId: blockedId } = req.params;
  if (!isValidUuid(blockedId)) return res.status(400).json({ message: 'Invalid user ID' });

  const del = await prisma.userBlock.deleteMany({ where: { blockerId, blockedId } });
  return res.json({ success: true, message: del.count > 0 ? 'User unblocked' : 'Not blocked' });
};

export const getBlockedUsers = async (req, res) => {
  const userId = req.user.id;
  const page = Math.max(1, Math.trunc(Number(req.query.page) || 1));
  const limit = Math.min(50, Math.max(1, Math.trunc(Number(req.query.limit) || 20)));
  const skip = (page - 1) * limit;

  const [blocks, total] = await Promise.all([
    prisma.userBlock.findMany({
      where: { blockerId: userId },
      include: { blocked: { select: { id: true, firstName: true, lastName: true, avatar: true } } },
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
    }),
    prisma.userBlock.count({ where: { blockerId: userId } }),
  ]);

  const totalPages = Math.ceil(total / limit);
  return res.json({
    success: true,
    data: blocks.map((b) => ({
      id: b.blocked.id,
      firstName: b.blocked.firstName,
      lastName: b.blocked.lastName,
      avatar: b.blocked.avatar,
      blockedAt: b.createdAt.toISOString(),
    })),
    pagination: { page, limit, total, totalPages, hasMore: page < totalPages },
  });
};
