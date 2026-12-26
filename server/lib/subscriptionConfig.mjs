import prisma from './prisma.mjs';
import { redisEnabled, rGet, rSet, rDel } from './redis.mjs';
import { createLogger } from './logger.ts';

const log = createLogger('subscription-config');

let cachedConfig = null;
let cacheTimestamp = 0;
const CACHE_TTL_MS = 60_000;
const REDIS_KEY = 'cfg:subscription';

export const SUBSCRIPTION_PRICE_FIELDS = {
  subSurveyOncePrice: { feature: 'SURVEY', planType: 'ONCE' },
  subSurveyDailyPrice: { feature: 'SURVEY', planType: 'DAILY' },
  subSurveyWeeklyPrice: { feature: 'SURVEY', planType: 'WEEKLY' },
  subSurveyMonthlyPrice: { feature: 'SURVEY', planType: 'MONTHLY' },
  subSurveyQuarterlyPrice: { feature: 'SURVEY', planType: 'QUARTERLY' },
  subSurveyHalfYearlyPrice: { feature: 'SURVEY', planType: 'HALF_YEARLY' },
  subSurveyYearlyPrice: { feature: 'SURVEY', planType: 'YEARLY' },
  subSurveyLifetimePrice: { feature: 'SURVEY', planType: 'LIFETIME' },
  subVideoDailyPrice: { feature: 'VIDEO', planType: 'DAILY' },
  subVideoWeeklyPrice: { feature: 'VIDEO', planType: 'WEEKLY' },
  subVideoMonthlyPrice: { feature: 'VIDEO', planType: 'MONTHLY' },
  subVideoQuarterlyPrice: { feature: 'VIDEO', planType: 'QUARTERLY' },
  subVideoHalfYearlyPrice: { feature: 'VIDEO', planType: 'HALF_YEARLY' },
  subVideoYearlyPrice: { feature: 'VIDEO', planType: 'YEARLY' },
  subVideoLifetimePrice: { feature: 'VIDEO', planType: 'LIFETIME' },
};

const DEFAULTS = {
  subSurveyOncePrice: 500,
  subSurveyDailyPrice: 500,
  subSurveyWeeklyPrice: 1500,
  subSurveyMonthlyPrice: 5000,
  subSurveyQuarterlyPrice: 12000,
  subSurveyHalfYearlyPrice: 22000,
  subSurveyYearlyPrice: 40000,
  subSurveyLifetimePrice: 100000,
  subVideoDailyPrice: 500,
  subVideoWeeklyPrice: 1000,
  subVideoMonthlyPrice: 3500,
  subVideoQuarterlyPrice: 9000,
  subVideoHalfYearlyPrice: 16000,
  subVideoYearlyPrice: 28000,
  subVideoLifetimePrice: 70000,
};

function sanitizeConfig(row) {
  const config = {};
  for (const [field, fallback] of Object.entries(DEFAULTS)) {
    const val = row?.[field];
    config[field] = Number.isInteger(val) && val > 0 ? val : fallback;
  }
  return config;
}

const SELECT_FIELDS = Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, true]));

export async function getSubscriptionConfig() {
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
    const row = await prisma.appConfig.findUnique({
      where: { id: 'singleton' },
      select: SELECT_FIELDS,
    });
    cachedConfig = sanitizeConfig(row);
    cacheTimestamp = Date.now();
    if (redisEnabled) {
      void rSet(REDIS_KEY, cachedConfig, { ex: Math.floor(CACHE_TTL_MS / 1000) });
    }
  } catch (err) {
    log.error({ err: err.message }, 'DB read failed for subscriptionConfig — keeping last known good or defaults');
    if (!cachedConfig) {
      return { ...DEFAULTS };
    }
  }

  return { ...cachedConfig };
}

export async function invalidateSubscriptionConfigCache() {
  cachedConfig = null;
  cacheTimestamp = 0;
  if (redisEnabled) {
    await rDel(REDIS_KEY);
  }
}
