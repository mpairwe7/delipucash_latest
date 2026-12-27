import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import type { ClientRateLimitInfo, Store } from 'express-rate-limit';
import { redisEnabled, rIncrWithPExpire, rDel } from './redis.mjs';

const MAX_MEMORY_KEYS = 10_000;

interface LocalHitEntry {
  totalHits: number;
  resetTimeMs: number;
}

class HybridRateLimitStore implements Store {
  readonly prefix: string;
  readonly windowMs: number;
  readonly local = new Map<string, LocalHitEntry>();

  constructor(prefix: string, windowMs: number) {
    this.prefix = `rl:${prefix}:`;
    this.windowMs = windowMs;
  }

  async increment(key: string): Promise<ClientRateLimitInfo> {
    const namespaced = this.prefix + key;
    if (redisEnabled) {
      const r = await rIncrWithPExpire(namespaced, this.windowMs, 500);
      if (r.ok && r.count !== null && r.pttl !== null) {
        return {
          totalHits: r.count,
          resetTime: new Date(Date.now() + Math.max(r.pttl, 1000)),
        };
      }
    }

    const now = Date.now();
    const entry = this.local.get(namespaced);
    if (!entry || entry.resetTimeMs <= now) {
      if (this.local.size >= MAX_MEMORY_KEYS) {
        for (const [k, v] of this.local.entries()) {
          if (v.resetTimeMs <= now) this.local.delete(k);
        }
        if (this.local.size >= MAX_MEMORY_KEYS) {
          const oldest = this.local.keys().next().value;
          if (oldest !== undefined) this.local.delete(oldest);
        }
      }
      const next: LocalHitEntry = { totalHits: 1, resetTimeMs: now + this.windowMs };
      this.local.set(namespaced, next);
      return { totalHits: 1, resetTime: new Date(next.resetTimeMs) };
    }

    entry.totalHits += 1;
    return { totalHits: entry.totalHits, resetTime: new Date(entry.resetTimeMs) };
  }

  async decrement(key: string): Promise<void> {
    const namespaced = this.prefix + key;
    const entry = this.local.get(namespaced);
    if (entry && entry.totalHits > 0) entry.totalHits -= 1;
  }

  async resetKey(key: string): Promise<void> {
    const namespaced = this.prefix + key;
    this.local.delete(namespaced);
    if (redisEnabled) await rDel(namespaced, 500);
  }
}

export interface RateLimiterOptions {
  prefix: string;
  windowMs: number;
  limit: number;
  keyByUser?: boolean;
  message?: Record<string, unknown>;
}

export function createRateLimiter({
  prefix,
  windowMs,
  limit,
  keyByUser = false,
  message,
}: RateLimiterOptions) {
  const store = new HybridRateLimitStore(prefix, windowMs);
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    store,
    keyGenerator: (req) => {
      if (keyByUser && req.user?.id) {
        return `u:${req.user.id}`;
      }
      return `ip:${ipKeyGenerator(req.ip || 'unknown')}`;
    },
    message: message ?? {
      success: false,
      error: 'RATE_LIMITED',
      message: 'Too many requests. Please try again later.',
    },
  });
}

export const globalApiLimiter = createRateLimiter({
  prefix: 'global',
  windowMs: 60 * 1000,
  limit: 300,
});

export const authLimiter = createRateLimiter({
  prefix: 'auth',
  windowMs: 15 * 60 * 1000,
  limit: 10,
  message: {
    success: false,
    error: 'TOO_MANY_AUTH_ATTEMPTS',
    message: 'Too many authentication attempts. Please try again in 15 minutes.',
  },
});

export const refreshLimiter = createRateLimiter({
  prefix: 'refresh',
  windowMs: 15 * 60 * 1000,
  limit: 30,
});

export const paymentLimiter = createRateLimiter({
  prefix: 'payment',
  windowMs: 60 * 1000,
  limit: 5,
  keyByUser: true,
  message: { error: 'Too many payment requests. Please try again in a minute.' },
});

export const withdrawLimiter = createRateLimiter({
  prefix: 'withdraw',
  windowMs: 60 * 1000,
  limit: 3,
  keyByUser: true,
  message: { error: 'Too many withdrawal requests. Please try again in a minute.' },
});

export const callbackLimiter = createRateLimiter({
  prefix: 'callback',
  windowMs: 60 * 1000,
  limit: 30,
  message: { error: 'Too many callback requests.' },
});

export const otpSendLimiter = createRateLimiter({
  prefix: 'otp-send',
  windowMs: 60 * 1000,
  limit: 1,
  keyByUser: true,
  message: { error: 'Please wait a minute before requesting another code.' },
});

export const otpVerifyLimiter = createRateLimiter({
  prefix: 'otp-verify',
  windowMs: 15 * 60 * 1000,
  limit: 5,
  keyByUser: true,
  message: { error: 'Too many verification attempts. Please try again later.' },
});

export const exportDataLimiter = createRateLimiter({
  prefix: 'export-data',
  windowMs: 24 * 60 * 60 * 1000,
  limit: 1,
  keyByUser: true,
  message: {
    success: false,
    error: 'EXPORT_RATE_LIMITED',
    message: 'You can request one data export every 24 hours.',
  },
});

export const uploadLimiter = createRateLimiter({
  prefix: 'upload',
  windowMs: 15 * 60 * 1000,
  limit: 20,
  keyByUser: true,
  message: {
    success: false,
    error: 'UPLOAD_RATE_LIMITED',
    message: 'Too many upload requests. Please try again later.',
  },
});

export const aiGenerateLimiter = createRateLimiter({
  prefix: 'ai-generate',
  windowMs: 60 * 60 * 1000,
  limit: 15,
  keyByUser: true,
  message: {
    success: false,
    error: 'AI_RATE_LIMITED',
    message: 'Too many AI generation requests. Please try again later.',
  },
});

export const answerLimiter = createRateLimiter({
  prefix: 'reward-answer',
  windowMs: 60 * 1000,
  limit: 10,
  keyByUser: true,
  message: { error: 'Too many answer submissions. Please try again in a minute.' },
});

export const statusLimiter = createRateLimiter({
  prefix: 'payment-status',
  windowMs: 60 * 1000,
  limit: 30,
  keyByUser: true,
  message: { error: 'Too many status requests. Please slow down.' },
});

export const healthReadyLimiter = createRateLimiter({
  prefix: 'health-ready',
  windowMs: 60 * 1000,
  limit: 30,
});

export const supportWriteLimiter = createRateLimiter({
  prefix: 'support-write',
  windowMs: 15 * 60 * 1000,
  limit: 20,
  keyByUser: true,
});

export const supportFaqRateLimiter = createRateLimiter({
  prefix: 'support-faq-rate',
  windowMs: 15 * 60 * 1000,
  limit: 60,
  keyByUser: true,
});
