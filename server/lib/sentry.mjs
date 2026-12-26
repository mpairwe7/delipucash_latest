import 'dotenv/config';
import * as Sentry from '@sentry/node';
import { createLogger } from './logger.ts';

const log = createLogger('sentry');

const DSN = process.env.SENTRY_DSN || '';
const SENSITIVE_HEADERS = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'x-play-integrity-token',
  'x-play-integrity-nonce',
  'x-apple-attest-assertion',
  'x-apple-attest-key-id',
  'x-apple-attest-client-data',
  'x-apple-attest-challenge',
  'upstash-signature',
  'ocp-apim-subscription-key',
  'x-webhook-signature',
  'x-callback-signature',
]);
const SENSITIVE_KEYS = new Set([
  'password',
  'currentpassword',
  'newpassword',
  'refreshtoken',
  'accesstoken',
  'access_token',
  'code',
  'otp',
  'token',
  'phonenumber',
  'phone',
  'msisdn',
  'email',
  'pin',
  'secret',
  'apikey',
  'client_secret',
  'privatekey',
  'twofactorcode',
  'passwordresettoken',
  'magiclinktoken',
]);

function scrubDeep(value, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value !== 'object') return value;
  if (seen.has(value)) return '[Circular]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => scrubDeep(item, seen));
  }

  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (SENSITIVE_KEYS.has(k.toLowerCase())) {
      out[k] = '[redacted]';
    } else if (v && typeof v === 'object') {
      out[k] = scrubDeep(v, seen);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function scrubQueryString(qs) {
  if (typeof qs === 'string') {
    const params = new URLSearchParams(qs);
    for (const key of Array.from(params.keys())) {
      if (SENSITIVE_KEYS.has(key.toLowerCase())) {
        params.set(key, '[redacted]');
      }
    }
    return params.toString();
  }
  if (qs && typeof qs === 'object') {
    return scrubDeep(qs);
  }
  return qs;
}

function parseSampleRate(raw, fallback) {
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) return fallback;
  return parsed;
}

if (DSN) {
  Sentry.init({
    dsn: DSN,
    environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'development',
    release: process.env.SENTRY_RELEASE || process.env.VERCEL_GIT_COMMIT_SHA || undefined,
    tracesSampleRate: parseSampleRate(process.env.SENTRY_TRACES_SAMPLE_RATE, 0.1),
    sendDefaultPii: false,
    beforeSend(event) {
      if (event.request?.headers) {
        for (const key of Object.keys(event.request.headers)) {
          if (SENSITIVE_HEADERS.has(key.toLowerCase())) {
            delete event.request.headers[key];
          }
        }
      }

      if (event.request?.query_string) {
        event.request.query_string = scrubQueryString(event.request.query_string);
      }

      if (event.request?.data !== undefined) {
        if (typeof event.request.data === 'string') {
          try {
            const parsed = JSON.parse(event.request.data);
            event.request.data = JSON.stringify(scrubDeep(parsed));
          } catch {
            event.request.data = '[redacted]';
          }
        } else if (typeof event.request.data === 'object') {
          event.request.data = scrubDeep(event.request.data);
        }
      }
      return event;
    },
  });
  log.info({ env: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'development' }, 'Sentry initialized');
} else if (process.env.NODE_ENV === 'production') {
  log.warn('SENTRY_DSN not set in production — crash reporting disabled');
}

export { Sentry };
