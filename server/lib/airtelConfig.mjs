import 'dotenv/config';
import axios from 'axios';
import { isSandbox, tokenCache, EXPIRY_BUFFER_MS } from './mtnConfig.mjs';
import { createPaymentLogger } from './paymentLogger.mjs';
import { getBreaker } from './circuitBreaker.mjs';
import { redisEnabled, rGet, rSet, sharedTokenRefresh } from './redis.mjs';

const log = createPaymentLogger('airtel');
const breaker = getBreaker('airtel');

export const AIRTEL_BASE_URL =
  process.env.AIRTEL_BASE_URL ||
  (isSandbox ? 'https://openapiuat.airtel.africa' : 'https://openapi.airtel.africa');

export const AIRTEL_COUNTRY = process.env.AIRTEL_COUNTRY || 'UG';
export const AIRTEL_CURRENCY = process.env.AIRTEL_CURRENCY || 'UGX';
export const AIRTEL_MSISDN_FORMAT = process.env.AIRTEL_MSISDN_FORMAT || 'E164_NO_PLUS';

const validateAirtelEnv = () => {
  const missing = ['AIRTEL_CLIENT_ID', 'AIRTEL_CLIENT_SECRET'].filter((v) => !process.env[v]);
  if (missing.length > 0 && process.env.NODE_ENV !== 'test') {
    log.warn('Missing env vars — Airtel payments will fail', { missing });
  }
};
validateAirtelEnv();

const inflightRequests = {};

export const getAirtelToken = async () => {
  const cacheKey = 'airtel';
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
    const clientId = process.env.AIRTEL_CLIENT_ID;
    const clientSecret = process.env.AIRTEL_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      throw new Error('Missing Airtel credentials (AIRTEL_CLIENT_ID / AIRTEL_CLIENT_SECRET)');
    }

    try {
      const response = await breaker.exec(() =>
        axios.post(
          `${AIRTEL_BASE_URL}/auth/oauth2/token`,
          {
            client_id: clientId,
            client_secret: clientSecret,
            grant_type: 'client_credentials',
          },
          {
            headers: { 'Content-Type': 'application/json', Accept: '*/*' },
            timeout: 15_000,
          },
        ),
      );

      const payload = response.data?.data || response.data || {};
      const accessToken = payload.access_token || payload.accessToken || payload.token;
      const rawExpiresIn = Number(payload.expires_in ?? payload.expiresIn);

      if (typeof accessToken !== 'string' || !accessToken) {
        throw new Error('Airtel token response missing access token');
      }

      const expiresIn = Number.isFinite(rawExpiresIn) && rawExpiresIn > 0 ? rawExpiresIn : 3600;
      const ttl = expiresIn * 1000;
      const MIN_CACHE_MS = 30_000;
      const expiresAt = Date.now() + Math.max(ttl - Math.min(EXPIRY_BUFFER_MS, ttl / 2), MIN_CACHE_MS);

      tokenCache[cacheKey] = { token: accessToken, expiresAt };
      if (redisEnabled) {
        const ttlSec = Math.max(30, Math.floor((expiresAt - Date.now()) / 1000));
        await rSet(`tok:${cacheKey}`, { token: accessToken, expiresAt }, { ex: ttlSec }, 800);
      }
      log.info('Fresh Airtel token acquired', { expiresIn });
      return accessToken;
    } catch (error) {
      if (error.circuitOpen) {
        log.warn('Circuit open — skipping token request', { retryAfterMs: error.retryAfterMs });
        throw error;
      }
      log.error('Airtel token error', {
        status: error.response?.status,
        message: error.message,
      });
      throw new Error(`Airtel API Error: ${error.response?.data?.message || error.message}`, {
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

export const formatAirtelPhone = (phone) => {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) {
    throw new Error('Invalid Airtel phone number: empty input');
  }

  let formatted;
  if (AIRTEL_MSISDN_FORMAT === 'LOCAL') {
    if (digits.startsWith('256') && digits.length === 12) formatted = digits.slice(3);
    else if (digits.startsWith('0') && digits.length === 10) formatted = digits.slice(1);
    else formatted = digits;

    if (!/^7\d{8}$/.test(formatted)) {
      throw new Error('Invalid Airtel Uganda phone number (LOCAL format)');
    }
  } else {
    if (digits.startsWith('256') && digits.length === 12) formatted = digits;
    else if (digits.startsWith('0') && digits.length === 10) formatted = `256${digits.slice(1)}`;
    else if (/^7\d{8}$/.test(digits)) formatted = `256${digits}`;
    else formatted = digits;

    if (!/^2567\d{8}$/.test(formatted)) {
      throw new Error('Invalid Airtel Uganda phone number (E164 format)');
    }
  }

  return formatted;
};

export const getAirtelHeaders = (token) => ({
  Authorization: `Bearer ${token}`,
  'X-Country': AIRTEL_COUNTRY,
  'X-Currency': AIRTEL_CURRENCY,
  Accept: 'application/json',
  'Content-Type': 'application/json',
});

const toUpper = (value) => (typeof value === 'string' ? value.trim().toUpperCase() : null);

const AIRTEL_SUCCESS_TRANSACTION_STATUSES = new Set(['SUCCESSFUL', 'SUCCESS', 'COMPLETED', 'TS']);
const AIRTEL_PENDING_TRANSACTION_STATUSES = new Set([
  'PENDING',
  'PROCESSING',
  'IN_PROGRESS',
  'INPROGRESS',
  'INITIATED',
  'TIP',
]);
const AIRTEL_FAILURE_TRANSACTION_STATUSES = new Set([
  'FAILED',
  'FAILURE',
  'REJECTED',
  'CANCELLED',
  'ERROR',
  'TIMEOUT',
  'TF',
  'TE',
]);
const AIRTEL_SUCCESS_RESPONSE_CODES = new Set(['DP00800001001']);
const AIRTEL_PENDING_RESPONSE_CODES = new Set(['200', '201', '202', 'DP00800001000']);
const AIRTEL_FAILURE_RESPONSE_CODES = new Set(['400', '401', '403', '404', '409', '422', '500']);

export const extractAirtelStatusFields = (payload = {}) => {
  const statusObject = payload?.status && typeof payload.status === 'object' ? payload.status : {};
  const dataStatus = payload?.data?.status;

  let rawTxStatus = payload?.data?.transaction?.status ?? payload?.transaction?.status;
  if (!rawTxStatus && typeof dataStatus === 'string') rawTxStatus = dataStatus;
  if (!rawTxStatus && typeof payload?.status === 'string') rawTxStatus = payload.status;

  return {
    responseCode: toUpper(
      statusObject.response_code ||
        statusObject.responseCode ||
        statusObject.result_code ||
        statusObject.code ||
        payload?.response_code ||
        payload?.responseCode,
    ),
    responseSuccess: typeof statusObject.success === 'boolean' ? statusObject.success : undefined,
    transactionStatus: toUpper(rawTxStatus),
    transactionId:
      payload?.data?.transaction?.id ||
      payload?.transaction?.id ||
      payload?.data?.id ||
      payload?.id ||
      null,
  };
};

export const classifyAirtelStatus = (payload = {}) => {
  const meta = extractAirtelStatusFields(payload);
  const { responseCode, responseSuccess, transactionStatus } = meta;

  if (responseSuccess === false) return { state: 'FAILED', meta };
  if (AIRTEL_FAILURE_TRANSACTION_STATUSES.has(transactionStatus)) return { state: 'FAILED', meta };
  if (AIRTEL_SUCCESS_TRANSACTION_STATUSES.has(transactionStatus)) return { state: 'SUCCESSFUL', meta };
  if (AIRTEL_FAILURE_RESPONSE_CODES.has(responseCode)) return { state: 'FAILED', meta };
  if (AIRTEL_SUCCESS_RESPONSE_CODES.has(responseCode)) return { state: 'SUCCESSFUL', meta };
  if (AIRTEL_PENDING_TRANSACTION_STATUSES.has(transactionStatus)) return { state: 'PENDING', meta };
  if (AIRTEL_PENDING_RESPONSE_CODES.has(responseCode)) return { state: 'PENDING', meta };

  return { state: 'PENDING', meta };
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const pollAirtelStatus = async ({
  token,
  referenceId,
  operationType = 'collection',
  maxAttempts = 6,
  delayMs = 2500,
  backoff = true,
  maxTotalMs = 25_000,
}) => {
  const safeRef = encodeURIComponent(String(referenceId || ''));
  const endpoint =
    operationType === 'disbursement'
      ? `${AIRTEL_BASE_URL}/standard/v1/disbursements/${safeRef}`
      : `${AIRTEL_BASE_URL}/standard/v1/payments/${safeRef}`;

  const deadline = Date.now() + maxTotalMs;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining < 1000) break;

    try {
      const activeToken = token || (await getAirtelToken());
      const response = await breaker.exec(() =>
        axios.get(endpoint, {
          headers: getAirtelHeaders(activeToken),
          timeout: Math.min(10_000, remaining),
        }),
      );
      const parsed = classifyAirtelStatus(response.data);

      log.info(`${operationType} poll attempt ${attempt}/${maxAttempts}`, {
        state: parsed.state,
        responseCode: parsed.meta.responseCode,
        transactionStatus: parsed.meta.transactionStatus,
      });

      if (parsed.state === 'SUCCESSFUL' || parsed.state === 'FAILED') {
        return parsed;
      }
    } catch (error) {
      log.error(`${operationType} poll attempt ${attempt} failed`, { message: error.message });
    }

    if (attempt < maxAttempts) {
      const delay = backoff ? Math.min(delayMs * Math.pow(1.3, attempt - 1), 8000) : delayMs;
      if (Date.now() + delay >= deadline) break;
      await wait(delay);
    }
  }

  return { state: 'PENDING', meta: { transactionId: referenceId } };
};
