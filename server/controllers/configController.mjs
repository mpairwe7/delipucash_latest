import prisma from '../lib/prisma.mjs';
import { isProduction } from '../lib/env.ts';
import {
  getRewardConfig as getCachedConfig,
  invalidateRewardConfigCache,
} from '../lib/rewardConfig.mjs';
import {
  getSubscriptionConfig as getCachedSubscriptionConfig,
  invalidateSubscriptionConfigCache,
  SUBSCRIPTION_PRICE_FIELDS,
} from '../lib/subscriptionConfig.mjs';

const MAX_UGX_PER_POINT_RATIO = 5_000;
const REWARD_BOUNDS = {
  surveyCompletionPoints: [1, 10_000],
  pointsToCashNumerator: [1, 1_000_000],
  pointsToCashDenominator: [1, 100_000],
  minWithdrawalPoints: [1, 100_000],
  defaultRegularRewardAmount: [1, 1_000_000],
  defaultInstantRewardAmount: [1, 1_000_000],
  referralBonusPoints: [1, 10_000],
};

export const getRewardConfig = async (_req, res) => {
  const config = await getCachedConfig();
  res.json({
    surveyCompletionPoints: config.surveyCompletionPoints,
    pointsToCashNumerator: config.pointsToCashNumerator,
    pointsToCashDenominator: config.pointsToCashDenominator,
    minWithdrawalPoints: config.minWithdrawalPoints,
    defaultRegularRewardAmount: config.defaultRegularRewardAmount,
    defaultInstantRewardAmount: config.defaultInstantRewardAmount,
    referralBonusPoints: config.referralBonusPoints,
  });
};

export const updateRewardConfig = async (req, res) => {
  const updates = {};

  for (const [field, [min, max]] of Object.entries(REWARD_BOUNDS)) {
    if (req.body?.[field] !== undefined) {
      const raw = req.body[field];
      if (typeof raw === 'boolean' || raw === null || raw === '') {
        return res.status(400).json({
          error: `${field} must be an integer between ${min.toLocaleString()} and ${max.toLocaleString()}.`,
        });
      }
      const v = Number(raw);
      if (!Number.isInteger(v) || v < min || v > max) {
        return res.status(400).json({
          error: `${field} must be an integer between ${min.toLocaleString()} and ${max.toLocaleString()}.`,
        });
      }
      updates[field] = v;
    }
  }

  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ error: 'No valid fields provided to update.' });
  }

  updates.updatedBy = req.user.id;

  let txResult;
  try {
    txResult = await prisma.$transaction(
      async (tx) => {
        const current = await tx.appConfig.findUnique({ where: { id: 'singleton' } });
        const nextNumerator = updates.pointsToCashNumerator ?? current?.pointsToCashNumerator ?? 2000;
        const nextDenominator = updates.pointsToCashDenominator ?? current?.pointsToCashDenominator ?? 50;
        if (nextNumerator / nextDenominator > MAX_UGX_PER_POINT_RATIO) {
          return { ratioError: `Exchange rate cannot exceed ${MAX_UGX_PER_POINT_RATIO} UGX per point.` };
        }
        const config = await tx.appConfig.upsert({
          where: { id: 'singleton' },
          update: updates,
          create: { id: 'singleton', ...updates },
        });
        return { config };
      },
      { isolationLevel: 'Serializable' },
    );
  } catch (err) {
    if (err?.code === 'P2034') {
      return res.status(409).json({
        error: 'Configuration was updated concurrently. Please retry.',
      });
    }
    throw err;
  }

  if (txResult.ratioError) {
    return res.status(400).json({ error: txResult.ratioError });
  }

  const { config } = txResult;
  await invalidateRewardConfigCache();

  return res.json({
    success: true,
    data: {
      surveyCompletionPoints: config.surveyCompletionPoints,
      pointsToCashNumerator: config.pointsToCashNumerator,
      pointsToCashDenominator: config.pointsToCashDenominator,
      minWithdrawalPoints: config.minWithdrawalPoints,
      defaultRegularRewardAmount: config.defaultRegularRewardAmount,
      defaultInstantRewardAmount: config.defaultInstantRewardAmount,
      referralBonusPoints: config.referralBonusPoints,
    },
  });
};

export const getSubscriptionPriceConfig = async (_req, res) => {
  const config = await getCachedSubscriptionConfig();
  res.json(config);
};

export const updateSubscriptionPriceConfig = async (req, res) => {
  const subPriceMin = isProduction() ? 500 : 100;
  const subPriceMax = 5_000_000;
  const updates = {};
  const validFields = Object.keys(SUBSCRIPTION_PRICE_FIELDS);

  for (const field of validFields) {
    if (req.body?.[field] !== undefined) {
      const raw = req.body[field];
      if (typeof raw === 'boolean' || raw === null || raw === '') {
        return res.status(400).json({
          error: `${field} must be an integer between ${subPriceMin.toLocaleString()} and ${subPriceMax.toLocaleString()}.`,
        });
      }
      const v = Number(raw);
      if (!Number.isInteger(v) || v < subPriceMin || v > subPriceMax) {
        return res.status(400).json({
          error: `${field} must be an integer between ${subPriceMin.toLocaleString()} and ${subPriceMax.toLocaleString()}.`,
        });
      }
      updates[field] = v;
    }
  }

  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ error: 'No valid fields provided to update.' });
  }

  updates.updatedBy = req.user.id;

  const config = await prisma.appConfig.upsert({
    where: { id: 'singleton' },
    update: updates,
    create: { id: 'singleton', ...updates },
  });

  await invalidateSubscriptionConfigCache();

  const result = {};
  for (const field of validFields) {
    result[field] = config[field];
  }

  return res.json({ success: true, data: result });
};
