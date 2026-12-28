import prisma from '../lib/prisma.mjs';
import { maskPhone } from '../lib/paymentLogger.mjs';
import { isStoreProvider } from '../lib/billingCatalog.mjs';

const VALID_TYPES = new Set(['reward', 'withdrawal', 'deposit', 'payment']);
const VALID_STATUSES = new Set(['PENDING', 'SUCCESSFUL', 'FAILED']);
const MAX_PAGE = 50;

function mapPaymentMethod(provider) {
  if (provider === 'MTN') return 'mtn_mobile_money';
  if (provider === 'AIRTEL') return 'airtel_money';
  if (provider === 'GOOGLE_PLAY') return 'google_play';
  if (provider === 'APP_STORE') return 'app_store';
  return provider?.toLowerCase() ?? null;
}

function mapReward(r) {
  const label = r.description
    ? r.description.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
    : 'Reward';
  return {
    id: `rwd_${r.id}`,
    type: 'reward',
    amount: r.points,
    unit: 'points',
    status: 'SUCCESSFUL',
    description: label,
    referenceId: null,
    paymentMethod: null,
    phoneNumber: null,
    source: 'Reward',
    sourceId: r.id,
    createdAt: (r.createdAt ?? new Date()).toISOString(),
    _sortKey: r.createdAt?.getTime() ?? 0,
  };
}

function mapRedemption(r) {
  return {
    id: `rdm_${r.id}`,
    type: 'withdrawal',
    amount: -r.cashValue,
    unit: 'UGX',
    status: r.status,
    description: `Withdrawal via ${r.provider}`,
    referenceId: r.transactionRef ?? null,
    paymentMethod: mapPaymentMethod(r.provider),
    phoneNumber: r.phoneNumber ? maskPhone(r.phoneNumber) : null,
    source: 'RewardRedemption',
    sourceId: r.id,
    createdAt: (r.requestedAt ?? new Date()).toISOString(),
    _sortKey: r.requestedAt?.getTime() ?? 0,
  };
}

function mapPayment(p) {
  const feature = p.featureType === 'VIDEO' ? 'Video' : 'Survey';
  const sub = p.subscriptionType
    ? p.subscriptionType.charAt(0) + p.subscriptionType.slice(1).toLowerCase()
    : '';
  return {
    id: `pay_${p.id}`,
    type: 'payment',
    amount: -p.amount,
    unit: 'UGX',
    status: p.status,
    description: `${feature} Premium${sub ? ` — ${sub}` : ''}`,
    referenceId: p.TransactionId ?? null,
    paymentMethod: mapPaymentMethod(p.provider),
    phoneNumber: isStoreProvider(p.provider) ? null : (p.phoneNumber ? maskPhone(p.phoneNumber) : null),
    source: 'Payment',
    sourceId: p.id,
    createdAt: (p.createdAt ?? new Date()).toISOString(),
    _sortKey: p.createdAt?.getTime() ?? 0,
  };
}

function mapInstantWinner(w) {
  return {
    id: `irw_${w.id}`,
    type: 'deposit',
    amount: w.amountAwarded,
    unit: 'UGX',
    status: w.paymentStatus,
    description: `Instant Reward Won — Position #${w.position}`,
    referenceId: w.paymentReference ?? null,
    paymentMethod: w.paymentProvider ? mapPaymentMethod(w.paymentProvider) : null,
    phoneNumber: w.phoneNumber ? maskPhone(w.phoneNumber) : null,
    source: 'InstantRewardWinner',
    sourceId: w.id,
    createdAt: (w.createdAt ?? new Date()).toISOString(),
    _sortKey: w.createdAt?.getTime() ?? 0,
  };
}

function stripSortKey({ _sortKey, ...rest }) {
  return rest;
}

export const getTransactions = async (req, res) => {
  const userId = req.user.id;
  const user = await prisma.appUser.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user) return res.status(404).json({ success: false, error: 'User not found.' });
  const userEmail = user.email;

  const page = Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), MAX_PAGE);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
  const typeFilter = VALID_TYPES.has(req.query.type) ? req.query.type : null;
  const statusFilter = VALID_STATUSES.has(req.query.status) ? req.query.status : null;

  const startDate = req.query.startDate ? new Date(req.query.startDate) : null;
  const endDate = req.query.endDate ? new Date(req.query.endDate) : null;
  if ((startDate && Number.isNaN(startDate.getTime())) || (endDate && Number.isNaN(endDate.getTime()))) {
    return res.status(400).json({ success: false, error: 'Invalid date format.' });
  }
  if (startDate && endDate && startDate > endDate) {
    return res.status(400).json({ success: false, error: 'startDate must be before or equal to endDate.' });
  }

  const dateWhere = {};
  if (startDate) dateWhere.gte = startDate;
  if (endDate) dateWhere.lte = endDate;
  const hasDateFilter = Boolean(startDate || endDate);

  const shouldQueryRewards = !typeFilter || typeFilter === 'reward';
  const shouldQueryRedemptions = !typeFilter || typeFilter === 'withdrawal';
  const shouldQueryPayments = !typeFilter || typeFilter === 'payment';
  const shouldQueryWinners = !typeFilter || typeFilter === 'deposit';
  const skipRewardsByStatus = Boolean(statusFilter && statusFilter !== 'SUCCESSFUL');
  const fetchLimit = page * limit;

  const [rewards, redemptions, payments, winners, rewardCount, redemptionCount, paymentCount, winnerCount] =
    await Promise.all([
      shouldQueryRewards && !skipRewardsByStatus
        ? prisma.reward.findMany({
            where: { userEmail, ...(hasDateFilter ? { createdAt: dateWhere } : {}) },
            orderBy: { createdAt: 'desc' },
            take: fetchLimit,
          })
        : [],
      shouldQueryRedemptions
        ? prisma.rewardRedemption.findMany({
            where: { userId, ...(statusFilter ? { status: statusFilter } : {}), ...(hasDateFilter ? { requestedAt: dateWhere } : {}) },
            orderBy: { requestedAt: 'desc' },
            take: fetchLimit,
          })
        : [],
      shouldQueryPayments
        ? prisma.payment.findMany({
            where: { userId, ...(statusFilter ? { status: statusFilter } : {}), ...(hasDateFilter ? { createdAt: dateWhere } : {}) },
            orderBy: { createdAt: 'desc' },
            take: fetchLimit,
          })
        : [],
      shouldQueryWinners
        ? prisma.instantRewardWinner.findMany({
            where: { userEmail, ...(statusFilter ? { paymentStatus: statusFilter } : {}), ...(hasDateFilter ? { createdAt: dateWhere } : {}) },
            orderBy: { createdAt: 'desc' },
            take: fetchLimit,
          })
        : [],
      shouldQueryRewards && !skipRewardsByStatus
        ? prisma.reward.count({ where: { userEmail, ...(hasDateFilter ? { createdAt: dateWhere } : {}) } })
        : 0,
      shouldQueryRedemptions
        ? prisma.rewardRedemption.count({ where: { userId, ...(statusFilter ? { status: statusFilter } : {}), ...(hasDateFilter ? { requestedAt: dateWhere } : {}) } })
        : 0,
      shouldQueryPayments
        ? prisma.payment.count({ where: { userId, ...(statusFilter ? { status: statusFilter } : {}), ...(hasDateFilter ? { createdAt: dateWhere } : {}) } })
        : 0,
      shouldQueryWinners
        ? prisma.instantRewardWinner.count({ where: { userEmail, ...(statusFilter ? { paymentStatus: statusFilter } : {}), ...(hasDateFilter ? { createdAt: dateWhere } : {}) } })
        : 0,
    ]);

  const total = rewardCount + redemptionCount + paymentCount + winnerCount;
  const unified = [
    ...rewards.map(mapReward),
    ...redemptions.map(mapRedemption),
    ...payments.map(mapPayment),
    ...winners.map(mapInstantWinner),
  ];
  unified.sort((a, b) => b._sortKey - a._sortKey);

  const skip = (page - 1) * limit;
  const paged = unified.slice(skip, skip + limit).map(stripSortKey);
  const totalPages = Math.min(Math.ceil(total / limit), MAX_PAGE);
  const summary = page === 1 ? await computeSummary(userId, userEmail) : null;

  return res.json({
    success: true,
    data: {
      transactions: paged,
      pagination: { page, limit, total, totalPages, hasMore: page < totalPages },
      ...(summary ? { summary } : {}),
    },
  });
};

export const getTransactionSummary = async (req, res) => {
  const userId = req.user.id;
  const user = await prisma.appUser.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user) return res.status(404).json({ success: false, error: 'User not found.' });
  const summary = await computeSummary(userId, user.email);
  return res.json({ success: true, data: summary });
};

async function computeSummary(userId, userEmail) {
  const [rewardSum, winnerSum, redemptionSum, pendingRedemptionSum, user] = await Promise.all([
    prisma.reward.aggregate({ where: { userEmail }, _sum: { points: true } }),
    prisma.instantRewardWinner.aggregate({ where: { userEmail, paymentStatus: 'SUCCESSFUL' }, _sum: { amountAwarded: true } }),
    prisma.rewardRedemption.aggregate({ where: { userId, status: 'SUCCESSFUL' }, _sum: { cashValue: true } }),
    prisma.rewardRedemption.aggregate({ where: { userId, status: 'PENDING' }, _sum: { cashValue: true } }),
    prisma.appUser.findUnique({ where: { id: userId }, select: { points: true } }),
  ]);

  return {
    totalEarned: rewardSum._sum.points ?? 0,
    totalCashWon: winnerSum._sum.amountAwarded ?? 0,
    totalWithdrawn: redemptionSum._sum.cashValue ?? 0,
    pendingWithdrawals: pendingRedemptionSum._sum.cashValue ?? 0,
    currentBalance: user?.points ?? 0,
  };
}
