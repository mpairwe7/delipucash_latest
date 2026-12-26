import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { createLogger } from './logger.ts';

const log = createLogger('redis');

const url = process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.UPSTASH_REDIS_REST_TOKEN;
const isHttpsUrl = typeof url === 'string' && url.startsWith('https://');

export const redisEnabled = Boolean(isHttpsUrl && token);

export const INSTANCE_ID = randomUUID();

const DEFAULT_TIMEOUT_MS = 1000;
const TOKEN_TIMEOUT_MS = 800;
const TOKEN_LOCK_TTL_SEC = 20;
const TOKEN_POLL_ATTEMPTS = 4;
const TOKEN_POLL_INTERVAL_MS = 400;

let _disabled = !redisEnabled;
let _clientPromise = null;
const _warned = new Set();

async function getClient() {
  if (_disabled) return null;
  if (_clientPromise) return _clientPromise;
  _clientPromise = (async () => {
    try {
      const { Redis } = await import('@upstash/redis');
      return new Redis({ url, token, retry: { retries: 1, backoff: () => 50 } });
    } catch (err) {
      log.warn({ err: err.message }, '@upstash/redis unavailable — falling back to in-memory state');
      _disabled = true;
      return null;
    }
  })();
  return _clientPromise;
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('redis-timeout')), ms);
    timer.unref?.();
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Run a Redis operation returning `{ ok, value }`.
 * `ok: false` means Redis was unavailable/errored (fail-open).
 * @returns {Promise<{ ok: boolean, value: any }>}
 */
async function run(op, fn, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const c = await getClient();
  if (!c) return { ok: false, value: null };
  try {
    const value = await withTimeout(Promise.resolve(fn(c)), timeoutMs);
    return { ok: true, value };
  } catch (err) {
    if (!_warned.has(op)) {
      log.warn({ op, err: err.message }, 'Redis operation failed (fail-open)');
      _warned.add(op);
    }
    return { ok: false, value: null };
  }
}

export async function rGet(key, timeoutMs) {
  return (await run('get', (c) => c.get(key), timeoutMs)).value;
}

export async function rSet(key, value, opts, timeoutMs) {
  return (await run('set', (c) => c.set(key, value, opts), timeoutMs)).value;
}

export async function rIncr(key, timeoutMs) {
  return (await run('incr', (c) => c.incr(key), timeoutMs)).value;
}

export async function rExpire(key, seconds, timeoutMs) {
  return (await run('expire', (c) => c.expire(key, seconds), timeoutMs)).value;
}

/**
 * Atomic INCR + EXPIRE/PEXPIRE so rate-limit and failure-window counters
 * never leak permanently without a TTL.
 * @returns {Promise<{ ok: boolean, count: number | null, pttl: number | null }>}
 */
export async function rIncrWithPExpire(key, windowMs, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const script = [
    'local count = redis.call("INCR", KEYS[1])',
    'local pttl = redis.call("PTTL", KEYS[1])',
    'if pttl < 0 then',
    '  redis.call("PEXPIRE", KEYS[1], ARGV[1])',
    '  pttl = tonumber(ARGV[1])',
    'end',
    'return { count, pttl }',
  ].join('\n');

  const res = await run(
    'incrWithPExpire',
    async (c) => {
      const result = await c.eval(script, [key], [String(Math.max(1, Math.trunc(windowMs)))]);
      if (!Array.isArray(result) || result.length < 2) {
        throw new Error('unexpected incrWithPExpire response');
      }
      return { count: Number(result[0]), pttl: Number(result[1]) };
    },
    timeoutMs,
  );
  if (!res.ok || !res.value) return { ok: false, count: null, pttl: null };
  return { ok: true, count: res.value.count, pttl: res.value.pttl };
}

export async function rDel(keys, timeoutMs) {
  const arr = Array.isArray(keys) ? keys : [keys];
  if (arr.length === 0) return null;
  return (await run('del', (c) => c.del(...arr), timeoutMs)).value;
}

/** Release a distributed lock only if still owned by `ownerId`. */
export async function rReleaseLock(key, ownerId, timeoutMs = DEFAULT_TIMEOUT_MS) {
  return run(
    'releaseLock',
    async (c) => {
      const script =
        'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';
      return c.eval(script, [key], [ownerId]);
    },
    timeoutMs,
  );
}

/** SET key value NX EX ttl -> returns 'OK' if acquired, null if held/errored. */
export async function rSetNX(key, value, ttlSeconds, timeoutMs) {
  return (await run('setnx', (c) => c.set(key, value, { nx: true, ex: ttlSeconds }), timeoutMs)).value;
}

/** Discriminated SET NX so callers distinguish "held" from "Redis error". */
export async function rSetNXResult(key, value, ttlSeconds, timeoutMs) {
  return run('setnx', (c) => c.set(key, value, { nx: true, ex: ttlSeconds }), timeoutMs);
}

/** Discriminated atomic GET + DEL. */
export async function rGetDel(key, timeoutMs) {
  return run('getdel', (c) => c.getdel(key), timeoutMs);
}

/**
 * Coordinate an OAuth token refresh across serverless instances.
 * Fails open immediately if Redis errors (avoids multi-second outage penalties).
 */
export async function sharedTokenRefresh(cacheKey, fetchFn, useShared) {
  if (!redisEnabled) return fetchFn();

  const lockKey = `tok:${cacheKey}:lock`;
  const lockResult = await rSetNXResult(lockKey, INSTANCE_ID, TOKEN_LOCK_TTL_SEC, TOKEN_TIMEOUT_MS);

  if (!lockResult.ok) {
    return fetchFn();
  }

  if (lockResult.value === 'OK') {
    try {
      return await fetchFn();
    } finally {
      await rReleaseLock(lockKey, INSTANCE_ID, TOKEN_TIMEOUT_MS);
    }
  }

  for (let i = 0; i < TOKEN_POLL_ATTEMPTS; i++) {
    await new Promise((r) => setTimeout(r, TOKEN_POLL_INTERVAL_MS));
    const shared = await run('get', (c) => c.get(`tok:${cacheKey}`), TOKEN_TIMEOUT_MS);
    if (!shared.ok) return fetchFn();
    const tok = useShared(shared.value);
    if (tok) return tok;
  }

  return fetchFn();
}
