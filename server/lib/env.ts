import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().optional(),
  DIRECT_DATABASE_URL: z.string().optional(),
  JWT_SECRET: z.string().optional(),
  ACCESS_TOKEN_EXPIRES_IN: z.string().default('15m'),
  REFRESH_TOKEN_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  CALLBACK_SECRET: z.string().optional(),
  SENTRY_DSN: z.string().optional(),
  SERVER_URL: z.string().optional(),
  FRONTEND_URL: z.string().optional(),
  NETLIFY_URL: z.string().optional(),
  X_TARGET_ENVIRONMENT: z.string().optional(),
  ALLOW_UNVERIFIED_IOS_PAYOUTS: z.string().optional(),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
  QSTASH_TOKEN: z.string().optional(),
  QSTASH_CURRENT_SIGNING_KEY: z.string().optional(),
  QSTASH_NEXT_SIGNING_KEY: z.string().optional(),
  CRON_SECRET: z.string().optional(),
  PAYOUT_QUEUE_MODE: z.enum(['inline', 'qstash']).optional(),
  APPLE_TEAM_ID: z.string().optional(),
  APPLE_BUNDLE_ID: z.string().optional(),
  APPLE_APP_ATTEST_ENV: z.enum(['production', 'development', 'both']).optional(),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().optional(),
  OTEL_SERVICE_NAME: z.string().optional(),
  OTEL_EXPORTER_OTLP_HEADERS: z.string().optional(),
  ENABLE_OPENAPI_SPEC: z.string().optional(),
  REVENUECAT_SECRET_API_KEY: z.string().optional(),
  REVENUECAT_WEBHOOK_AUTH_TOKEN: z.string().optional(),
  REVENUECAT_WEBHOOK_SECRET: z.string().optional(),
  GOOGLE_PLAY_PACKAGE_NAME: z.string().optional(),
  GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: z.string().optional(),
  GOOGLE_PLAY_PUBSUB_AUDIENCE: z.string().optional(),
  GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT_EMAIL: z.string().optional(),
});

export type ValidatedEnv = z.infer<typeof envSchema>;

export function isProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}

export function isTest(): boolean {
  return process.env.NODE_ENV === 'test';
}

export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret || secret.length === 0) {
    throw new Error('JWT_SECRET environment variable is required.');
  }
  if (isProduction() && secret.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters in production.');
  }
  return secret;
}

export function getServerBaseUrl(): string {
  const raw = process.env.SERVER_URL?.trim() || 'https://delipucash-latest.vercel.app';
  return raw.replace(/\/+$/, '');
}

export function validateEnv(): { env: ValidatedEnv; warnings: string[] } {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const env = parsed.data;
  const warnings: string[] = [];

  if (env.NODE_ENV === 'production') {
    if (!env.DATABASE_URL && !env.DIRECT_DATABASE_URL) {
      throw new Error('DATABASE_URL (or DIRECT_DATABASE_URL) is required in production.');
    }
    if (!env.JWT_SECRET || env.JWT_SECRET.trim().length < 32) {
      throw new Error('JWT_SECRET must be set and at least 32 characters in production.');
    }
    if (!env.CALLBACK_SECRET) {
      warnings.push('CALLBACK_SECRET is not set — payment webhook callbacks will be rejected.');
    }
    if (!env.SENTRY_DSN) {
      warnings.push('SENTRY_DSN is not set — crash reporting is disabled.');
    }
    if (!env.X_TARGET_ENVIRONMENT) {
      warnings.push('X_TARGET_ENVIRONMENT is not set — defaulting MTN target away from sandbox.');
    }
    if (!env.QSTASH_TOKEN || !env.QSTASH_CURRENT_SIGNING_KEY) {
      warnings.push('QStash keys not configured — payouts fall back to inline mode.');
    }
    if (!env.OTEL_EXPORTER_OTLP_ENDPOINT) {
      warnings.push('OTEL_EXPORTER_OTLP_ENDPOINT is not set — OpenTelemetry tracing is disabled.');
    }
    if (env.APPLE_APP_ATTEST_ENV && env.APPLE_APP_ATTEST_ENV !== 'production') {
      warnings.push(`APPLE_APP_ATTEST_ENV=${env.APPLE_APP_ATTEST_ENV} in production allows non-production App Attest keys.`);
    }
    if (env.ENABLE_OPENAPI_SPEC === 'true') {
      warnings.push('ENABLE_OPENAPI_SPEC=true exposes the OpenAPI contract publicly in production.');
    }
    if (env.ALLOW_UNVERIFIED_IOS_PAYOUTS === 'true') {
      warnings.push('ALLOW_UNVERIFIED_IOS_PAYOUTS=true is ignored in production; App Attest stays enforced.');
    }
    if (!env.REVENUECAT_WEBHOOK_AUTH_TOKEN && !env.REVENUECAT_WEBHOOK_SECRET) {
      warnings.push('REVENUECAT_WEBHOOK_AUTH_TOKEN/SECRET not set — RevenueCat webhooks will return 503.');
    }
    if (!env.GOOGLE_PLAY_PUBSUB_AUDIENCE || !env.GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT_EMAIL) {
      warnings.push('GOOGLE_PLAY_PUBSUB_AUDIENCE/SERVICE_ACCOUNT_EMAIL not fully set — Google Play RTDN Pub/Sub webhooks will return 503.');
    }
    if (!env.REVENUECAT_SECRET_API_KEY && !env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON) {
      warnings.push('Neither REVENUECAT_SECRET_API_KEY nor GOOGLE_PLAY_SERVICE_ACCOUNT_JSON is set — billing sync cannot verify store purchases.');
    }
  }

  return { env, warnings };
}
