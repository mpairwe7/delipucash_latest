import 'dotenv/config';
import crypto from 'node:crypto';
import { redisEnabled, rSetNX, rGetDel } from './redis.mjs';
import { isProduction } from './env.ts';
import { createLogger } from './logger.ts';

const log = createLogger('play-integrity');

const PACKAGE_NAME = process.env.PLAY_INTEGRITY_PACKAGE_NAME || 'com.arolainc.DelipuCash';
const CREDENTIALS_JSON = process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON || '';

const seenNonces = new Map();
const MAX_LOCAL_NONCES = 10_000;
const NONCE_TTL_MS = 5 * 60 * 1000;
const NONCE_TTL_SEC = Math.floor(NONCE_TTL_MS / 1000);
const FETCH_TIMEOUT_MS = 10_000;

function purgeExpiredNonces() {
  const now = Date.now();
  for (const [nonce, expiry] of seenNonces.entries()) {
    if (expiry < now) seenNonces.delete(nonce);
  }
  while (seenNonces.size > MAX_LOCAL_NONCES) {
    const oldest = seenNonces.keys().next().value;
    if (oldest === undefined) break;
    seenNonces.delete(oldest);
  }
}

export async function generateIntegrityNonce() {
  purgeExpiredNonces();
  const nonce = crypto.randomBytes(24).toString('base64url');
  if (redisEnabled) {
    await rSetNX(`nonce:${nonce}`, '1', NONCE_TTL_SEC);
  }
  seenNonces.set(nonce, Date.now() + NONCE_TTL_MS);
  return nonce;
}

async function consumeNonce(nonce) {
  if (!nonce || typeof nonce !== 'string') return false;

  if (redisEnabled) {
    const r = await rGetDel(`nonce:${nonce}`);
    if (r.ok) {
      seenNonces.delete(nonce);
      return Boolean(r.value);
    }
    if (isProduction()) {
      log.error('Redis unavailable during Play Integrity nonce consumption in production — failing closed');
      return false;
    }
  }

  purgeExpiredNonces();
  const expiry = seenNonces.get(nonce);
  if (!expiry || expiry < Date.now()) return false;
  seenNonces.delete(nonce);
  return true;
}

let cachedAccessToken = { token: null, expiresAt: 0 };

async function getAccessToken() {
  if (!CREDENTIALS_JSON) return null;
  if (cachedAccessToken.token && cachedAccessToken.expiresAt > Date.now() + 5 * 60 * 1000) {
    return cachedAccessToken.token;
  }

  let creds;
  try {
    creds = JSON.parse(CREDENTIALS_JSON);
  } catch {
    log.warn('GOOGLE_APPLICATION_CREDENTIALS_JSON is not valid JSON');
    return null;
  }

  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: creds.client_email,
    scope: 'https://www.googleapis.com/auth/playintegrity',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  };
  const header = { alg: 'RS256', typ: 'JWT' };
  const enc = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const unsigned = `${enc(header)}.${enc(claims)}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  const signature = signer.sign(creds.private_key).toString('base64url');
  const assertion = `${unsigned}.${signature}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    log.warn({ status: res.status }, 'Play Integrity token mint failed');
    return null;
  }
  const data = await res.json();
  if (!data?.access_token) return null;
  cachedAccessToken = {
    token: data.access_token,
    expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
  };
  return cachedAccessToken.token;
}

export async function verifyIntegrityToken(token, { expectedNonce } = {}) {
  if (!token || typeof token !== 'string') {
    return { ok: false, reason: 'missing_token' };
  }

  if (expectedNonce !== undefined) {
    if (!expectedNonce || !(await consumeNonce(expectedNonce))) {
      return { ok: false, reason: 'replayed_or_unknown_nonce' };
    }
  } else if (process.env.NODE_ENV === 'production') {
    return { ok: false, reason: 'missing_nonce' };
  }

  if (!CREDENTIALS_JSON) {
    if (process.env.NODE_ENV === 'production') {
      log.error('GOOGLE_APPLICATION_CREDENTIALS_JSON not configured in production — failing closed');
      return { ok: false, reason: 'not_configured' };
    }
    return { ok: true, reason: 'not_configured', skipped: true };
  }

  let accessToken;
  try {
    accessToken = await getAccessToken();
  } catch (err) {
    log.warn({ err: err.message }, 'Failed to acquire Play Integrity access token');
    return { ok: false, reason: 'no_access_token' };
  }
  if (!accessToken) return { ok: false, reason: 'no_access_token' };

  const url = `https://playintegrity.googleapis.com/v1/${encodeURIComponent(PACKAGE_NAME)}:decodeIntegrityToken`;
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ integrityToken: token }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (err) {
    log.warn({ err: err.message }, 'Play Integrity decode request failed');
    return { ok: false, reason: 'decode_failed' };
  }

  if (!res.ok) {
    log.warn({ status: res.status }, 'Play Integrity decode failed');
    return { ok: false, reason: 'decode_failed' };
  }

  const verdict = await res.json();
  const tokenPayload = verdict.tokenPayloadExternal || {};
  const requestDetails = tokenPayload.requestDetails || {};
  const appIntegrity = tokenPayload.appIntegrity?.appRecognitionVerdict;
  const deviceIntegrity = tokenPayload.deviceIntegrity?.deviceRecognitionVerdict || [];

  if (requestDetails.requestPackageName !== PACKAGE_NAME) {
    return { ok: false, reason: 'package_mismatch', verdict: tokenPayload };
  }

  if (expectedNonce && requestDetails.nonce !== expectedNonce) {
    return { ok: false, reason: 'nonce_mismatch', verdict: tokenPayload };
  }

  const tsMs = Number(requestDetails.timestampMillis);
  if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > NONCE_TTL_MS) {
    return { ok: false, reason: 'token_expired', verdict: tokenPayload };
  }

  if (appIntegrity !== 'PLAY_RECOGNIZED') {
    return { ok: false, reason: 'app_not_recognized', verdict: tokenPayload };
  }

  if (!Array.isArray(deviceIntegrity) || !deviceIntegrity.includes('MEETS_DEVICE_INTEGRITY')) {
    return { ok: false, reason: 'device_integrity_failed', verdict: tokenPayload };
  }

  return { ok: true, verdict: tokenPayload };
}

export function requireIntegrity({
  skipOnIos = !isProduction() && process.env.ALLOW_UNVERIFIED_IOS_PAYOUTS === 'true',
} = {}) {
  return async (req, res, next) => {
    try {
      const platform = String(req.get('X-Client-Platform') || '').toLowerCase();
      if (!isProduction() && skipOnIos && platform.includes('ios')) {
        return next();
      }
      const token = req.get('X-Play-Integrity-Token');
      const nonce = req.get('X-Play-Integrity-Nonce');
      const result = await verifyIntegrityToken(token, { expectedNonce: nonce });
      if (!result.ok) {
        return res.status(403).json({
          success: false,
          error: 'INTEGRITY_FAILED',
          reason: result.reason,
          message: 'This action requires a verified device install. Please open the app from the official store.',
        });
      }
      req.integrityVerdict = result.verdict;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
