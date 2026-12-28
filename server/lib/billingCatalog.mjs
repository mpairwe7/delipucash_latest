export const STORE_PROVIDERS = new Set(['GOOGLE_PLAY', 'APP_STORE']);
export const GOOGLE_PLAY_FEE_RATE = 0.15;

export function isStoreProvider(provider) {
  return typeof provider === 'string' && STORE_PROVIDERS.has(provider.toUpperCase());
}

export function mapStoreToProvider(store) {
  const normalized = typeof store === 'string' ? store.trim().toUpperCase() : '';
  if (normalized === 'APP_STORE' || normalized === 'MAC_APP_STORE') return 'APP_STORE';
  if (normalized === 'PLAY_STORE' || normalized === 'GOOGLE_PLAY') return 'GOOGLE_PLAY';
  return normalized || 'OTHER';
}

export const ENTITLEMENT_TO_FEATURES = Object.freeze({
  survey_creator: ['SURVEY'],
  video_premium: ['VIDEO'],
  premium: ['SURVEY', 'VIDEO'],
});

export const PRODUCT_CATALOG = Object.freeze({
  survey_subscription_daily: {
    featureType: 'SURVEY',
    subscriptionType: 'DAILY',
    durationDays: 1,
    priceField: 'subSurveyDailyPrice',
    fallbackPriceUGX: 500,
    isOneTime: false,
  },
  survey_subscription_weekly: {
    featureType: 'SURVEY',
    subscriptionType: 'WEEKLY',
    durationDays: 7,
    priceField: 'subSurveyWeeklyPrice',
    fallbackPriceUGX: 1500,
    isOneTime: false,
  },
  survey_subscription_monthly: {
    featureType: 'SURVEY',
    subscriptionType: 'MONTHLY',
    durationDays: 30,
    priceField: 'subSurveyMonthlyPrice',
    fallbackPriceUGX: 5000,
    isOneTime: false,
  },
  survey_subscription_quarterly: {
    featureType: 'SURVEY',
    subscriptionType: 'QUARTERLY',
    durationDays: 90,
    priceField: 'subSurveyQuarterlyPrice',
    fallbackPriceUGX: 12000,
    isOneTime: false,
  },
  survey_subscription_half_yearly: {
    featureType: 'SURVEY',
    subscriptionType: 'HALF_YEARLY',
    durationDays: 180,
    priceField: 'subSurveyHalfYearlyPrice',
    fallbackPriceUGX: 22000,
    isOneTime: false,
  },
  survey_subscription_yearly: {
    featureType: 'SURVEY',
    subscriptionType: 'YEARLY',
    durationDays: 365,
    priceField: 'subSurveyYearlyPrice',
    fallbackPriceUGX: 40000,
    isOneTime: false,
  },
  survey_single_access: {
    featureType: 'SURVEY',
    subscriptionType: 'ONCE',
    durationDays: 1,
    priceField: 'subSurveyOncePrice',
    fallbackPriceUGX: 500,
    isOneTime: true,
  },
  survey_lifetime_access: {
    featureType: 'SURVEY',
    subscriptionType: 'LIFETIME',
    durationDays: 36500,
    priceField: 'subSurveyLifetimePrice',
    fallbackPriceUGX: 100000,
    isOneTime: true,
  },
  video_premium_daily: {
    featureType: 'VIDEO',
    subscriptionType: 'DAILY',
    durationDays: 1,
    priceField: 'subVideoDailyPrice',
    fallbackPriceUGX: 500,
    isOneTime: false,
  },
  video_premium_weekly: {
    featureType: 'VIDEO',
    subscriptionType: 'WEEKLY',
    durationDays: 7,
    priceField: 'subVideoWeeklyPrice',
    fallbackPriceUGX: 1000,
    isOneTime: false,
  },
  video_premium_monthly: {
    featureType: 'VIDEO',
    subscriptionType: 'MONTHLY',
    durationDays: 30,
    priceField: 'subVideoMonthlyPrice',
    fallbackPriceUGX: 3500,
    isOneTime: false,
  },
  video_premium_quarterly: {
    featureType: 'VIDEO',
    subscriptionType: 'QUARTERLY',
    durationDays: 90,
    priceField: 'subVideoQuarterlyPrice',
    fallbackPriceUGX: 9000,
    isOneTime: false,
  },
  video_premium_half_yearly: {
    featureType: 'VIDEO',
    subscriptionType: 'HALF_YEARLY',
    durationDays: 180,
    priceField: 'subVideoHalfYearlyPrice',
    fallbackPriceUGX: 16000,
    isOneTime: false,
  },
  video_premium_yearly: {
    featureType: 'VIDEO',
    subscriptionType: 'YEARLY',
    durationDays: 365,
    priceField: 'subVideoYearlyPrice',
    fallbackPriceUGX: 28000,
    isOneTime: false,
  },
  video_upload_single: {
    featureType: 'VIDEO',
    subscriptionType: 'ONCE',
    durationDays: 1,
    priceField: 'subVideoDailyPrice',
    fallbackPriceUGX: 500,
    isOneTime: true,
  },
  video_livestream_extended: {
    featureType: 'VIDEO',
    subscriptionType: 'ONCE',
    durationDays: 1,
    priceField: 'subVideoDailyPrice',
    fallbackPriceUGX: 500,
    isOneTime: true,
  },
  video_premium_lifetime: {
    featureType: 'VIDEO',
    subscriptionType: 'LIFETIME',
    durationDays: 36500,
    priceField: 'subVideoLifetimePrice',
    fallbackPriceUGX: 70000,
    isOneTime: true,
  },
});

export function normalizeProductId(productId) {
  if (typeof productId !== 'string') return '';
  return productId.trim().split(':')[0];
}

export function resolveProductMeta(productId) {
  const key = normalizeProductId(productId);
  if (!key) return null;
  const entry = PRODUCT_CATALOG[key];
  return entry ? { productId: key, ...entry } : null;
}

export function resolveCatalogPriceUGX(meta, dbConfig = null) {
  if (!meta) return 0;
  const override = meta.priceField && dbConfig ? dbConfig[meta.priceField] : null;
  if (Number.isFinite(override) && override > 0) return Math.round(override);
  return meta.fallbackPriceUGX;
}
