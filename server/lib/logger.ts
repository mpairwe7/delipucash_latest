import crypto from 'node:crypto';
import pino from 'pino';
import { trace } from '@opentelemetry/api';
import type { RequestHandler } from 'express';
import { ZERO_TRACE_ID } from './telemetry.ts';

const isProd = process.env.NODE_ENV === 'production';
const defaultLevel = isProd ? 'info' : process.env.NODE_ENV === 'test' ? 'silent' : 'debug';

const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-play-integrity-token"]',
  'req.headers["x-play-integrity-nonce"]',
  'req.headers["x-apple-attest-assertion"]',
  'req.headers["x-apple-attest-key-id"]',
  'req.headers["x-apple-attest-client-data"]',
  'req.headers["x-apple-attest-challenge"]',
  'req.headers["upstash-signature"]',
  'req.headers["ocp-apim-subscription-key"]',
  'req.headers["x-webhook-signature"]',
  'req.headers["x-callback-signature"]',
  '*.password',
  '*.currentPassword',
  '*.newPassword',
  '*.token',
  '*.accessToken',
  '*.access_token',
  '*.refreshToken',
  '*.refreshTokenHash',
  '*.code',
  '*.pin',
  '*.secret',
  '*.apiKey',
  '*.client_secret',
  '*.phoneNumber',
  '*.phone',
  '*.msisdn',
  '*.twoFactorCode',
  '*.passwordResetToken',
  '*.magicLinkToken',
  '*.sessionToken',
];

export const logger = pino({
  level: process.env.LOG_LEVEL || defaultLevel,
  redact: {
    paths: REDACT_PATHS,
    censor: '[REDACTED]',
  },
  base: {
    service: process.env.OTEL_SERVICE_NAME || 'delipucash-server',
    env: process.env.NODE_ENV || 'development',
  },
  mixin() {
    const spanContext = trace.getActiveSpan()?.spanContext();
    if (!spanContext || spanContext.traceId === ZERO_TRACE_ID) {
      return {};
    }
    return {
      traceId: spanContext.traceId,
      spanId: spanContext.spanId,
    };
  },
});

export function createLogger(component: string) {
  return logger.child({ component });
}

const REQUEST_ID_RE = /^[a-zA-Z0-9._-]{1,64}$/;

export const requestLoggerMiddleware: RequestHandler = (req, res, next) => {
  const incomingId = req.headers['x-request-id'];
  const requestId =
    typeof incomingId === 'string' && REQUEST_ID_RE.test(incomingId)
      ? incomingId
      : crypto.randomUUID();

  req.id = requestId;
  res.setHeader('X-Request-Id', requestId);

  const startedAt = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    const status = res.statusCode;
    const level = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info';
    logger[level](
      {
        requestId,
        method: req.method,
        path: req.path,
        statusCode: status,
        durationMs: Math.round(durationMs * 100) / 100,
      },
      'http_request',
    );
  });

  next();
};

export default logger;
