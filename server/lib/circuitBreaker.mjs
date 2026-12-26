import {
  redisEnabled,
  rGet,
  rSet,
  rIncrWithPExpire,
  rDel,
  rSetNXResult,
  rReleaseLock,
  INSTANCE_ID,
} from './redis.mjs';
import { createLogger } from './logger.ts';

const log = createLogger('circuit-breaker');

function resolveIsSandbox() {
  const target = process.env.X_TARGET_ENVIRONMENT;
  if (target) return target === 'sandbox';
  return process.env.NODE_ENV !== 'production';
}

const REDIS_READ_TIMEOUT_MS = 800;

const PRODUCTION_CONFIG = {
  failureThreshold: 5,
  resetTimeoutMs: 30_000,
  failureWindowMs: 60_000,
  successThreshold: 2,
};

const SANDBOX_CONFIG = {
  failureThreshold: 10,
  resetTimeoutMs: 15_000,
  failureWindowMs: 120_000,
  successThreshold: 1,
};

const STATE = {
  CLOSED: 'CLOSED',
  OPEN: 'OPEN',
  HALF_OPEN: 'HALF_OPEN',
};

function isNonBreakerClientError(error) {
  const status = error?.response?.status ?? error?.status;
  if (!status || typeof status !== 'number') return false;
  if (status === 408 || status === 429) return false;
  return status >= 400 && status < 500;
}

class CircuitBreaker {
  constructor(name, cfg = resolveIsSandbox() ? SANDBOX_CONFIG : PRODUCTION_CONFIG) {
    this.name = name;
    this.cfg = cfg;
    this.state = STATE.CLOSED;
    this.failures = [];
    this.halfOpenSuccesses = 0;
    this.openedAt = 0;
    this.halfOpenInFlight = false;
  }

  _pruneFailures() {
    const cutoff = Date.now() - this.cfg.failureWindowMs;
    this.failures = this.failures.filter((ts) => ts > cutoff);
  }

  _recordFailure() {
    this.failures.push(Date.now());
    this._pruneFailures();

    if (this.state === STATE.HALF_OPEN) {
      this._trip();
      return;
    }

    if (this.failures.length >= this.cfg.failureThreshold) {
      this._trip();
    }
  }

  _recordSuccess() {
    if (this.state === STATE.HALF_OPEN) {
      this.halfOpenSuccesses += 1;
      if (this.halfOpenSuccesses >= this.cfg.successThreshold) {
        this._close();
      }
      return;
    }
    this._pruneFailures();
  }

  _trip() {
    this.state = STATE.OPEN;
    this.openedAt = Date.now();
    this.halfOpenSuccesses = 0;
    this.halfOpenInFlight = false;
    log.warn(
      { breaker: this.name, failures: this.failures.length, resetTimeoutMs: this.cfg.resetTimeoutMs },
      'Circuit breaker OPENED',
    );
  }

  _close() {
    this.state = STATE.CLOSED;
    this.failures = [];
    this.halfOpenSuccesses = 0;
    this.halfOpenInFlight = false;
    log.info({ breaker: this.name }, 'Circuit breaker CLOSED');
  }

  async exec(fn) {
    if (this.state === STATE.OPEN) {
      const elapsed = Date.now() - this.openedAt;
      if (elapsed < this.cfg.resetTimeoutMs) {
        const err = new Error(
          `[CircuitBreaker:${this.name}] Circuit is OPEN — ${this.name.toUpperCase()} API is temporarily unavailable. Retry in ${Math.ceil((this.cfg.resetTimeoutMs - elapsed) / 1000)}s.`,
        );
        err.circuitOpen = true;
        err.retryAfterMs = this.cfg.resetTimeoutMs - elapsed;
        throw err;
      }
      this.state = STATE.HALF_OPEN;
      this.halfOpenSuccesses = 0;
      this.halfOpenInFlight = false;
      log.info({ breaker: this.name }, 'Circuit breaker HALF_OPEN — probing');
    }

    if (this.state === STATE.HALF_OPEN && this.halfOpenInFlight) {
      const err = new Error(
        `[CircuitBreaker:${this.name}] HALF_OPEN probe in progress — please retry shortly.`,
      );
      err.circuitOpen = true;
      err.retryAfterMs = 3000;
      throw err;
    }

    if (this.state === STATE.HALF_OPEN) {
      this.halfOpenInFlight = true;
    }

    let isFleetProbe = false;
    if (redisEnabled && this.state === STATE.CLOSED) {
      const openState = await rGet(`cb:${this.name}:open`, REDIS_READ_TIMEOUT_MS);
      const openUntil =
        typeof openState === 'object' && openState !== null
          ? Number(openState.openUntil)
          : Number(openState);

      if (Number.isFinite(openUntil) && Date.now() < openUntil) {
        const err = new Error(
          `[CircuitBreaker:${this.name}] Circuit is OPEN (fleet) — ${this.name.toUpperCase()} API is temporarily unavailable. Retry in ${Math.ceil((openUntil - Date.now()) / 1000)}s.`,
        );
        err.circuitOpen = true;
        err.retryAfterMs = openUntil - Date.now();
        throw err;
      }

      if (openState !== null && openState !== undefined) {
        const probeResult = await rSetNXResult(
          `cb:${this.name}:probe`,
          INSTANCE_ID,
          this._probeTtlSec(),
          REDIS_READ_TIMEOUT_MS,
        );
        if (probeResult.ok && probeResult.value !== 'OK') {
          const err = new Error(
            `[CircuitBreaker:${this.name}] Circuit is HALF_OPEN (fleet probe in progress) — please retry shortly.`,
          );
          err.circuitOpen = true;
          err.retryAfterMs = 3000;
          throw err;
        }
        if (probeResult.ok && probeResult.value === 'OK') {
          isFleetProbe = true;
        }
      }
    }

    try {
      const result = await fn();
      this._recordSuccess();
      if (isFleetProbe) {
        await this._redisClose();
      }
      return result;
    } catch (error) {
      if (!isNonBreakerClientError(error)) {
        this._recordFailure();
        if (redisEnabled) {
          if (isFleetProbe) {
            await this._redisReopen();
          } else {
            await this._redisRecordFailure();
          }
        }
      } else if (isFleetProbe) {
        await this._redisClose();
      }
      throw error;
    } finally {
      if (this.state === STATE.HALF_OPEN) {
        this.halfOpenInFlight = false;
      }
    }
  }

  _probeTtlSec() {
    return Math.max(20, Math.ceil(this.cfg.resetTimeoutMs / 1000));
  }

  async _redisRecordFailure() {
    const failKey = `cb:${this.name}:fails`;
    const r = await rIncrWithPExpire(failKey, this.cfg.failureWindowMs, REDIS_READ_TIMEOUT_MS);
    if (!r.ok || r.count === null) return;
    if (r.count >= this.cfg.failureThreshold) {
      const openUntil = Date.now() + this.cfg.resetTimeoutMs;
      const ttlSec = Math.max(1, Math.ceil((this.cfg.resetTimeoutMs * 2) / 1000));
      await rSet(`cb:${this.name}:open`, { openUntil }, { ex: ttlSec }, REDIS_READ_TIMEOUT_MS);
    }
  }

  async _redisReopen() {
    const openUntil = Date.now() + this.cfg.resetTimeoutMs;
    const ttlSec = Math.max(1, Math.ceil((this.cfg.resetTimeoutMs * 2) / 1000));
    await rSet(`cb:${this.name}:open`, { openUntil }, { ex: ttlSec }, REDIS_READ_TIMEOUT_MS);
    await rReleaseLock(`cb:${this.name}:probe`, INSTANCE_ID, REDIS_READ_TIMEOUT_MS);
  }

  async _redisClose() {
    await rDel([`cb:${this.name}:open`, `cb:${this.name}:fails`], REDIS_READ_TIMEOUT_MS);
    await rReleaseLock(`cb:${this.name}:probe`, INSTANCE_ID, REDIS_READ_TIMEOUT_MS);
  }

  getStatus() {
    this._pruneFailures();
    return {
      name: this.name,
      state: this.state,
      recentFailures: this.failures.length,
      failureThreshold: this.cfg.failureThreshold,
      ...(this.state === STATE.OPEN
        ? { opensFor: Date.now() - this.openedAt, resetTimeoutMs: this.cfg.resetTimeoutMs }
        : {}),
    };
  }
}

const breakers = new Map();

export const getBreaker = (name) => {
  if (!breakers.has(name)) {
    breakers.set(name, new CircuitBreaker(name));
  }
  return breakers.get(name);
};

export const getAllBreakerStatuses = () =>
  Array.from(breakers.values()).map((b) => b.getStatus());

export const resetBreaker = (name) => {
  const breaker = breakers.get(name);
  if (breaker) {
    breaker._close();
  }
};
