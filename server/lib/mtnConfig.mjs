import 'dotenv/config';
import axios from 'axios';
import { createPaymentLogger } from './paymentLogger.mjs';
import { getBreaker } from './circuitBreaker.mjs';
import { redisEnabled, rGet, rSet, rDel, sharedTokenRefresh } from './redis.mjs';

const log = createPaymentLogger('mtn');
const breaker = getBreaker('mtn');

const VALID_PRODUCTS = new Set(['collection', 'disbursement']);

export const MTN_TARGET_ENV =
  process.env.X_TARGET_ENVIRONMENT ||
  (process.env.NODE_ENV === 'production' ? 'mtnuganda' : 'sandbox');

export const isSandbox = MTN_TARGET_ENV === 'sandbox';

if (process.env.NODE_ENV === 'production' && !process.env.X_TARGET_ENVIRONMENT) {
  log.error('X_TARGET_ENVIRONMENT is unset in production — defaulting to mtnuganda (never sandbox)');
}

export const MTN_BASE_URL =
  process.env.MTN_BASE_URL ||
  (isSandbox
    ? 'https://sandbox.momodeveloper.mtn.com'
    : 'https://proxy.momoapi.mtn.com');

export const MTN_CURRENCY = isSandbox ? 'EUR' : 'UGX';

const SANDBOX_EUR_RATE = 4000;
const MIN_CACHE_MS = 30_000;

export const tokenCache = {};
const inflightRequests = {};
export const EXPIRY_BUFFER_MS = 600_000;

const validateMtnEnv = () => {
  const missing = ['MTN_USER_ID', 'MTN_API_KEY', 'MTN_PRIMARY_KEY'].filter((v) => !process.env[v]);
  if (missing.length > 0 && process.env.NODE_ENV !== 'test') {
    log.warn('Missing env vars — MTN payments will fail', { missing });
  }
};
validateMtnEnv();

export const getMtnToken = async (product = 'collection') => {
  if (!VALID_PRODUCTS.has(product)) {
    throw new Error(`Invalid MTN product: ${String(product)}`);
  }

  const cacheKey = `mtn:${product}`;
  const cached = tokenCache[cacheKey];
  if (cached && Date.now() < cached.expiresAt) {
    return cached.token;
  }

  if (redisEnabled) {
    const shared = await rGet(`tok:${cacheKey}`, 800);
    if (shared && shared.token && Date.now() < shared.expiresAt) {
      tokenCache[cacheKey] = shared;
      return shared.token;
    }
  }

  if (inflightRequests[cacheKey]) {
    return inflightRequests[cacheKey];
  }

  const fetchToken = async () => {
    const userId = process.env.MTN_USER_ID;
    const apiKey = process.env.MTN_API_KEY;
    const subscriptionKey =
      product === 'disbursement'
        ? process.env.MTN_DISBURSEMENT_KEY || process.env.MTN_PRIMARY_KEY
        : process.env.MTN_PRIMARY_KEY;

    if (!userId || !apiKey || !subscriptionKey) {
      throw new Error(`Missing MTN credentials for ${product}`);
    }

    try {
      const credentials = Buffer.from(`${userId}:${apiKey}`).toString('base64');
      const response = await breaker.exec(() =>
        axios.post(
          `${MTN_BASE_URL}/${product}/token/`,
          {},
          {
            headers: {
              Authorization: `Basic ${credentials}`,
              'Ocp-Apim-Subscription-Key': subscriptionKey,
            },
            timeout: 15_000,
          },
        ),
      );

      const accessToken = response.data?.access_token;
      const expiresIn = Number(response.data?.expires_in);
      if (typeof accessToken !== 'string' || !accessToken) {
        throw new Error(`MTN ${product} token response missing access_token`);
      }
      const validExpiresIn = Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600;
      const expiresAt = Date.now() + Math.max(validExpiresIn * 1000 - EXPIRY_BUFFER_MS, MIN_CACHE_MS);

      tokenCache[cacheKey] = { token: accessToken, expiresAt };
      if (redisEnabled) {
        const ttlSec = Math.max(30, Math.floor((expiresAt - Date.now()) / 1000));
        await rSet(`tok:${cacheKey}`, { token: accessToken, expiresAt }, { ex: ttlSec }, 800);
      }
      log.info(`Fresh ${product} token acquired`, { expiresIn: validExpiresIn });
      return accessToken;
    } catch (error) {
      if (error.circuitOpen) {
        log.warn('Circuit open — skipping token request', { product, retryAfterMs: error.retryAfterMs });
        throw error;
      }
      log.error(`MTN ${product} token error`, {
        status: error.response?.status,
        message: error.message,
      });
      throw new Error(`MTN API Error (${product}): ${error.response?.data?.message || error.message}`, {
        cause: error,
      });
    }
  };

  inflightRequests[cacheKey] = sharedTokenRefresh(cacheKey, fetchToken, (shared) => {
    if (shared && shared.token && Date.now() < shared.expiresAt) {
      tokenCache[cacheKey] = shared;
      return shared.token;
    }
    return null;
  }).finally(() => {
    delete inflightRequests[cacheKey];
  });

  return inflightRequests[cacheKey];
};

export const invalidateTokenCache = () => {
  for (const key of Object.keys(tokenCache)) {
    delete tokenCache[key];
  }
  if (redisEnabled) {
    void rDel(['tok:mtn:collection', 'tok:mtn:disbursement', 'tok:airtel']);
  }
  log.info('Token cache cleared');
};

export const convertAmount = (ugxAmount) => {
  if (!isSandbox) return ugxAmount;
  return Math.max(1, Math.round(ugxAmount / SANDBOX_EUR_RATE));
};

export const formatMtnPhone = (phone) => {
  let formatted = String(phone || '').replace(/\D/g, '');
  if (formatted.startsWith('0') && formatted.length === 10) {
    formatted = `256${formatted.slice(1)}`;
  } else if (/^(7\d{8}|39\d{7})$/.test(formatted)) {
    formatted = `256${formatted}`;
  } else if (!formatted.startsWith('256')) {
    formatted = `256${formatted}`;
  }

  if (!/^256(7\d{8}|39\d{7})$/.test(formatted)) {
    throw new Error('Invalid MTN Uganda phone number format');
  }

  return formatted;
};

const rawCallbackUrl = process.env.MTN_CALLBACK_URL || '';
export const MTN_CALLBACK_URL = rawCallbackUrl.startsWith('https://') ? rawCallbackUrl : '';

export const getMtnHeaders = (token, referenceId, product = 'collection') => {
  const subscriptionKey =
    product === 'disbursement'
      ? process.env.MTN_DISBURSEMENT_KEY || process.env.MTN_PRIMARY_KEY
      : process.env.MTN_PRIMARY_KEY;

  const headers = {
    Authorization: `Bearer ${token}`,
    'X-Target-Environment': MTN_TARGET_ENV,
    'Ocp-Apim-Subscription-Key': subscriptionKey,
    'Content-Type': 'application/json',
  };

  if (referenceId) {
    headers['X-Reference-Id'] = referenceId;
  }

  if (MTN_CALLBACK_URL && !isSandbox) {
    headers['X-Callback-Url'] = MTN_CALLBACK_URL;
  }

  return headers;
};
