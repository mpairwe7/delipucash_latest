import prisma from './prisma.mjs';
import { redisEnabled, rGet, rSet, rDel } from './redis.mjs';
import { createLogger } from './logger.ts';

const log = createLogger('reward-config');

let cachedConfig = null;
let cacheTimestamp = 0;
const CACHE_TTL_MS = 60_000;
const REDIS_KEY = 'cfg:reward';

const DEFAULTS = {
  surveyCompletionPoints: 10,
  pointsToCashNumerator: 2000,
  pointsToCashDenominator: 50,
  minWithdrawalPoints: 50,
  defaultRegularRewardAmount: 200,
  defaultInstantRewardAmount: 500,
  referralBonusPoints: 60,
};

function sanitizeConfig(row) {
  if (!row) return { ...DEFAULTS };
  return {
    surveyCompletionPoints:
      Number.isInteger(row.surveyCompletionPoints) && row.surveyCompletionPoints > 0
        ? row.surveyCompletionPoints
        : DEFAULTS.surveyCompletionPoints,
    pointsToCashNumerator:
      Number.isInteger(row.pointsToCashNumerator) && row.pointsToCashNumerator > 0
        ? row.pointsToCashNumerator
        : DEFAULTS.pointsToCashNumerator,
    pointsToCashDenominator:
      Number.isInteger(row.pointsToCashDenominator) && row.pointsToCashDenominator > 0
        ? row.pointsToCashDenominator
        : DEFAULTS.pointsToCashDenominator,
    minWithdrawalPoints:
      Number.isInteger(row.minWithdrawalPoints) && row.minWithdrawalPoints > 0
        ? row.minWithdrawalPoints
        : DEFAULTS.minWithdrawalPoints,
    defaultRegularRewardAmount:
      Number.isInteger(row.defaultRegularRewardAmount) && row.defaultRegularRewardAmount > 0
        ? row.defaultRegularRewardAmount
        : DEFAULTS.defaultRegularRewardAmount,
    defaultInstantRewardAmount:
      Number.isInteger(row.defaultInstantRewardAmount) && row.defaultInstantRewardAmount > 0
        ? row.defaultInstantRewardAmount
        : DEFAULTS.defaultInstantRewardAmount,
    referralBonusPoints:
      Number.isInteger(row.referralBonusPoints) && row.referralBonusPoints > 0
        ? row.referralBonusPoints
        : DEFAULTS.referralBonusPoints,
  };
}

export async function getRewardConfig() {
  if (cachedConfig && Date.now() - cacheTimestamp < CACHE_TTL_MS) {
    return { ...cachedConfig };
  }

  if (redisEnabled) {
    const shared = await rGet(REDIS_KEY, 500);
    if (shared && typeof shared === 'object') {
      cachedConfig = sanitizeConfig(shared);
      cacheTimestamp = Date.now();
      return { ...cachedConfig };
    }
  }

  try {
    const row = await prisma.appConfig.findUnique({ where: { id: 'singleton' } });
    cachedConfig = sanitizeConfig(row);
    cacheTimestamp = Date.now();
    if (redisEnabled) {
      void rSet(REDIS_KEY, cachedConfig, { ex: Math.floor(CACHE_TTL_MS / 1000) });
    }
  } catch (err) {
    log.error({ err: err.message }, 'DB read failed for rewardConfig — keeping last known good or defaults');
    if (!cachedConfig) {
      return { ...DEFAULTS };
    }
  }

  return { ...cachedConfig };
}

export async function invalidateRewardConfigCache() {
  cachedConfig = null;
  cacheTimestamp = 0;
  if (redisEnabled) {
    await rDel(REDIS_KEY);
  }
}

export function pointsToUgx(points, config) {
  const p = Number(points);
  const num = Number(config?.pointsToCashNumerator);
  const den = Number(config?.pointsToCashDenominator);
  if (!Number.isFinite(p) || p <= 0 || !Number.isFinite(num) || num <= 0 || !Number.isFinite(den) || den <= 0) {
    return 0;
  }
  return Math.floor((p * num) / den);
}

export function ugxToPoints(ugx, config) {
  const u = Number(ugx);
  const num = Number(config?.pointsToCashNumerator);
  const den = Number(config?.pointsToCashDenominator);
  if (!Number.isFinite(u) || u <= 0 || !Number.isFinite(num) || num <= 0 || !Number.isFinite(den) || den <= 0) {
    return 0;
  }
  return Math.ceil((u * den) / num);
}
