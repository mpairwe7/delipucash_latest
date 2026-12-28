import crypto from 'node:crypto';
import { createLogger } from './logger.ts';

const log = createLogger('google-play-billing');

const ANDROID_PUBLISHER_SCOPE = 'https://www.googleapis.com/auth/androidpublisher';
const ANDROID_PUBLISHER_BASE = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';
const GOOGLE_OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const REVENUECAT_API_BASE = 'https://api.revenuecat.com/v1';
const FETCH_TIMEOUT_MS = 10_000;
const CLOCK_SKEW_SEC = 30;
const HMAC_TOLERANCE_SEC = 300;
const MAX_JWKS_TTL_MS = 60 * 60 * 1000;

const VALID_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

let cachedAccessToken = { token: null, expiresAt: 0, credHash: null };
let cachedJwks = { keys: [], expiresAt: 0 };

export function resetBillingCachesForTests() {
  cachedAccessToken = { token: null, expiresAt: 0, credHash: null };
  cachedJwks = { keys: [], expiresAt: 0 };
}

export function getPlayPackageName() {
  return (
    process.env.GOOGLE_PLAY_PACKAGE_NAME?.trim() ||
    process.env.PLAY_INTEGRITY_PACKAGE_NAME?.trim() ||
    'com.arolainc.DelipuCash'
  );
}

export function getPlayCredentialsJson() {
  return (
    process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON?.trim() ||
    process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON?.trim() ||
    ''
  );
}

export function isGooglePlayConfigured() {
  return Boolean(getPlayCredentialsJson());
}

export function isRevenueCatConfigured() {
  return Boolean(process.env.REVENUECAT_SECRET_API_KEY?.trim());
}

export function hashPurchaseToken(purchaseToken) {
  const digest = crypto.createHash('sha256').update(String(purchaseToken)).digest('hex').slice(0, 48);
  return `gplay_token:${digest}`;
}

export function matchesExternalAccountId(obfuscatedId, userId) {
  if (typeof obfuscatedId !== 'string' || typeof userId !== 'string') return false;
  const candidate = obfuscatedId.trim();
  if (!candidate || !userId) return false;
  if (candidate === userId) return true;
  const sha256Hex = crypto.createHash('sha256').update(userId).digest('hex');
  return candidate.toLowerCase() === sha256Hex;
}

export function isPermanentBillingError(err) {
  if (!err) return false;
  if (err.permanent === true) return true;
  if (err.code === 'UNKNOWN_PRODUCT' || err.code === 'TOKEN_OWNED_BY_ANOTHER_USER') return true;
  return err.statusCode === 400 || err.statusCode === 404;
}

export function buildBillingError(statusCode, code, message, transient = false) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  err.transient = transient;
  return err;
}

function timingSafeStringEqual(a, b) {
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function getAndroidPublisherAccessToken(fetchImpl = fetch) {
  const rawCreds = getPlayCredentialsJson();
  if (!rawCreds) {
    throw buildBillingError(503, 'GOOGLE_PLAY_NOT_CONFIGURED', 'Google Play service account credentials are not configured');
  }

  const credHash = crypto.createHash('sha256').update(rawCreds).digest('hex').slice(0, 16);
  if (
    cachedAccessToken.token &&
    cachedAccessToken.credHash === credHash &&
    cachedAccessToken.expiresAt > Date.now() + 5 * 60 * 1000
  ) {
    return cachedAccessToken.token;
  }

  let creds;
  try {
    creds = JSON.parse(rawCreds);
  } catch {
    throw buildBillingError(503, 'INVALID_PLAY_CREDENTIALS', 'Google Play service account JSON is invalid');
  }

  if (!creds?.client_email || !creds?.private_key) {
    throw buildBillingError(503, 'INVALID_PLAY_CREDENTIALS', 'Google Play service account JSON is missing client_email or private_key');
  }

  const now = Math.floor(Date.now() / 1000);
  const enc = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const unsigned = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({
    iss: creds.client_email,
    scope: ANDROID_PUBLISHER_SCOPE,
    aud: GOOGLE_OAUTH_TOKEN_URL,
    iat: now,
    exp: now + 3600,
  })}`;

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  const assertion = `${unsigned}.${signer.sign(creds.private_key).toString('base64url')}`;

  const res = await fetchImpl(GOOGLE_OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!res.ok) {
    log.warn({ status: res.status }, 'Android Publisher token exchange failed');
    throw buildBillingError(502, 'GOOGLE_OAUTH_FAILED', 'Failed to authenticate with Google Play API', res.status >= 500 || res.status === 429);
  }

  const data = await res.json();
  if (!data?.access_token) {
    throw buildBillingError(502, 'GOOGLE_OAUTH_FAILED', 'Google OAuth response missing access_token', true);
  }

  cachedAccessToken = {
    token: data.access_token,
    expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    credHash,
  };
  return cachedAccessToken.token;
}

export async function verifyPlaySubscriptionV2(purchaseToken, packageName = getPlayPackageName(), fetchImpl = fetch) {
  const accessToken = await getAndroidPublisherAccessToken(fetchImpl);
  const url = `${ANDROID_PUBLISHER_BASE}/${encodeURIComponent(packageName)}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`;
  const res = await fetchImpl(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!res.ok) {
    const transient = res.status >= 500 || res.status === 429;
    const status = res.status === 404 || res.status === 400 ? 400 : 502;
    throw buildBillingError(status, 'PLAY_VERIFY_FAILED', `Google Play subscription verification failed (${res.status})`, transient);
  }

  const body = await res.json();
  const lineItem = Array.isArray(body?.lineItems) ? body.lineItems[0] : null;
  const expiryTime = lineItem?.expiryTime ? new Date(lineItem.expiryTime) : null;
  const startTime = body?.startTime ? new Date(body.startTime) : new Date();

  return {
    raw: body,
    subscriptionState: body?.subscriptionState || 'SUBSCRIPTION_STATE_UNSPECIFIED',
    latestOrderId: body?.latestOrderId || null,
    acknowledgementState: body?.acknowledgementState || 'ACKNOWLEDGEMENT_STATE_UNSPECIFIED',
    obfuscatedExternalAccountId: body?.externalAccountIdentifiers?.obfuscatedExternalAccountId || null,
    productId: lineItem?.productId || null,
    startTime: Number.isNaN(startTime.getTime()) ? new Date() : startTime,
    expiryTime: expiryTime && !Number.isNaN(expiryTime.getTime()) ? expiryTime : null,
    autoRenewEnabled: Boolean(lineItem?.autoRenewingPlan?.autoRenewEnabled),
  };
}

export async function verifyPlayProductPurchase(productId, purchaseToken, packageName = getPlayPackageName(), fetchImpl = fetch) {
  const accessToken = await getAndroidPublisherAccessToken(fetchImpl);
  const url = `${ANDROID_PUBLISHER_BASE}/${encodeURIComponent(packageName)}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}`;
  const res = await fetchImpl(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!res.ok) {
    const transient = res.status >= 500 || res.status === 429;
    const status = res.status === 404 || res.status === 400 ? 400 : 502;
    throw buildBillingError(status, 'PLAY_VERIFY_FAILED', `Google Play product verification failed (${res.status})`, transient);
  }

  const body = await res.json();
  const purchaseTimeMs = Number(body?.purchaseTimeMillis);
  return {
    raw: body,
    productId,
    purchaseState: typeof body?.purchaseState === 'number' ? body.purchaseState : -1,
    acknowledgementState: typeof body?.acknowledgementState === 'number' ? body.acknowledgementState : -1,
    consumptionState: typeof body?.consumptionState === 'number' ? body.consumptionState : -1,
    orderId: body?.orderId || null,
    purchaseTime: Number.isFinite(purchaseTimeMs) && purchaseTimeMs > 0 ? new Date(purchaseTimeMs) : new Date(),
    obfuscatedExternalAccountId: body?.obfuscatedExternalAccountId || null,
  };
}

export async function acknowledgePlaySubscription(subscriptionId, purchaseToken, packageName = getPlayPackageName(), fetchImpl = fetch) {
  const accessToken = await getAndroidPublisherAccessToken(fetchImpl);
  const url = `${ANDROID_PUBLISHER_BASE}/${encodeURIComponent(packageName)}/purchases/subscriptions/${encodeURIComponent(subscriptionId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: '{}',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    log.warn({ status: res.status, subscriptionId }, 'Google Play subscription acknowledge failed');
    return false;
  }
  return true;
}

export async function acknowledgePlayProduct(productId, purchaseToken, packageName = getPlayPackageName(), fetchImpl = fetch) {
  const accessToken = await getAndroidPublisherAccessToken(fetchImpl);
  const url = `${ANDROID_PUBLISHER_BASE}/${encodeURIComponent(packageName)}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: '{}',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    log.warn({ status: res.status, productId }, 'Google Play product acknowledge failed');
    return false;
  }
  return true;
}

function parseMaxAgeMs(cacheControl) {
  if (typeof cacheControl !== 'string') return MAX_JWKS_TTL_MS;
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return MAX_JWKS_TTL_MS;
  const parsedMs = Number(match[1]) * 1000;
  if (!Number.isFinite(parsedMs) || parsedMs <= 0) return MAX_JWKS_TTL_MS;
  return Math.min(parsedMs, MAX_JWKS_TTL_MS);
}

async function getGoogleJwks(forceRefresh = false, fetchImpl = fetch) {
  if (!forceRefresh && cachedJwks.keys.length > 0 && cachedJwks.expiresAt > Date.now()) {
    return cachedJwks.keys;
  }

  const res = await fetchImpl(GOOGLE_JWKS_URL, {
    method: 'GET',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw buildBillingError(502, 'JWKS_FETCH_FAILED', `Failed to fetch Google OIDC JWKS (${res.status})`, true);
  }
  const data = await res.json();
  const keys = Array.isArray(data?.keys) ? data.keys : [];
  cachedJwks = {
    keys,
    expiresAt: Date.now() + parseMaxAgeMs(res.headers?.get?.('cache-control')),
  };
  return keys;
}

function decodeBase64UrlJson(segment) {
  return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
}

export async function verifyPubSubOidcJwt(req, fetchImpl = fetch) {
  const expectedAudience = process.env.GOOGLE_PLAY_PUBSUB_AUDIENCE?.trim() || '';
  const expectedEmail = process.env.GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT_EMAIL?.trim() || '';

  if (!expectedAudience || !expectedEmail) {
    return { ok: false, status: 503, reason: 'pubsub_not_configured' };
  }

  const authHeader = req.headers?.authorization;
  if (!authHeader || typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return { ok: false, status: 401, reason: 'missing_bearer_token' };
  }

  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) {
    return { ok: false, status: 401, reason: 'malformed_jwt' };
  }

  let header;
  let payload;
  try {
    header = decodeBase64UrlJson(parts[0]);
    payload = decodeBase64UrlJson(parts[1]);
  } catch {
    return { ok: false, status: 401, reason: 'invalid_jwt_encoding' };
  }

  if (header?.alg !== 'RS256' || typeof header?.kid !== 'string' || !header.kid) {
    return { ok: false, status: 401, reason: 'unsupported_jwt_header' };
  }

  let jwks;
  try {
    jwks = await getGoogleJwks(false, fetchImpl);
  } catch {
    return { ok: false, status: 503, reason: 'jwks_unavailable' };
  }

  let jwk = jwks.find((k) => k.kid === header.kid);
  if (!jwk) {
    try {
      jwks = await getGoogleJwks(true, fetchImpl);
    } catch {
      return { ok: false, status: 503, reason: 'jwks_unavailable' };
    }
    jwk = jwks.find((k) => k.kid === header.kid);
  }

  if (!jwk) {
    return { ok: false, status: 401, reason: 'unknown_kid' };
  }

  let validSignature;
  try {
    const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    validSignature = crypto.verify(
      'RSA-SHA256',
      Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8'),
      publicKey,
      Buffer.from(parts[2], 'base64url'),
    );
  } catch {
    validSignature = false;
  }

  if (!validSignature) {
    return { ok: false, status: 401, reason: 'invalid_signature' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!VALID_ISSUERS.has(payload?.iss)) {
    return { ok: false, status: 401, reason: 'invalid_issuer' };
  }
  if (payload?.aud !== expectedAudience) {
    return { ok: false, status: 401, reason: 'invalid_audience' };
  }
  if (typeof payload?.exp !== 'number' || payload.exp <= nowSec - CLOCK_SKEW_SEC) {
    return { ok: false, status: 401, reason: 'token_expired' };
  }
  if (typeof payload?.nbf === 'number' && payload.nbf > nowSec + CLOCK_SKEW_SEC) {
    return { ok: false, status: 401, reason: 'token_not_yet_valid' };
  }
  if (payload?.email_verified !== true) {
    return { ok: false, status: 401, reason: 'email_not_verified' };
  }
  if (payload?.email !== expectedEmail) {
    return { ok: false, status: 401, reason: 'invalid_service_account' };
  }

  return { ok: true, payload };
}

export async function fetchRevenueCatSubscriber(appUserId, fetchImpl = fetch) {
  const apiKey = process.env.REVENUECAT_SECRET_API_KEY?.trim() || '';
  if (!apiKey) {
    throw buildBillingError(503, 'REVENUECAT_NOT_CONFIGURED', 'RevenueCat secret API key is not configured');
  }

  const url = `${REVENUECAT_API_BASE}/subscribers/${encodeURIComponent(appUserId)}`;
  const res = await fetchImpl(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (res.status === 404) {
    return null;
  }

  if (!res.ok) {
    const transient = res.status >= 500 || res.status === 429;
    throw buildBillingError(502, 'REVENUECAT_FETCH_FAILED', `RevenueCat subscriber lookup failed (${res.status})`, transient);
  }

  const body = await res.json();
  return body?.subscriber || null;
}

function verifyHmacSignature(rawBody, signatureHeader, secret) {
  if (!signatureHeader || typeof signatureHeader !== 'string' || !Buffer.isBuffer(rawBody)) {
    return false;
  }
  const buf = rawBody;

  const trimmed = signatureHeader.trim();
  if (trimmed.includes('t=') && trimmed.includes('v1=')) {
    const fields = Object.fromEntries(
      trimmed
        .split(',')
        .map((pair) => pair.trim().split('=', 2))
        .filter(([k, v]) => k && v),
    );
    const ts = Number(fields.t);
    const provided = fields.v1;
    if (!Number.isFinite(ts) || !provided) return false;
    const nowSec = Math.floor(Date.now() / 1000);
    if (Math.abs(nowSec - ts) > HMAC_TOLERANCE_SEC) return false;

    const signedPayload = Buffer.concat([Buffer.from(`${ts}.`, 'utf8'), buf]);
    const expected = crypto.createHmac('sha256', secret).update(signedPayload).digest('hex');
    return timingSafeStringEqual(expected, provided);
  }

  const expected = crypto.createHmac('sha256', secret).update(buf).digest('hex');
  return timingSafeStringEqual(expected, trimmed);
}

export function verifyRevenueCatWebhookAuth(req) {
  const hmacSecret = process.env.REVENUECAT_WEBHOOK_SECRET?.trim() || '';
  const authToken = process.env.REVENUECAT_WEBHOOK_AUTH_TOKEN?.trim() || '';

  if (!hmacSecret && !authToken) {
    return { ok: false, status: 503, reason: 'webhook_not_configured' };
  }

  if (hmacSecret) {
    const sig = req.headers?.['x-revenuecat-webhook-signature'];
    if (sig) {
      return verifyHmacSignature(req.rawBody, sig, hmacSecret)
        ? { ok: true, method: 'hmac' }
        : { ok: false, status: 401, reason: 'invalid_signature' };
    }
    if (!authToken) {
      return { ok: false, status: 401, reason: 'invalid_signature' };
    }
  }

  if (authToken) {
    const header = req.headers?.authorization;
    if (typeof header === 'string') {
      const candidate = header.startsWith('Bearer ') ? header.slice(7).trim() : header.trim();
      if (candidate && timingSafeStringEqual(candidate, authToken)) {
        return { ok: true, method: 'bearer' };
      }
    }
  }

  return { ok: false, status: 401, reason: 'unauthorized' };
}
