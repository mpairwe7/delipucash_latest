import crypto from 'node:crypto';
import { Client, Receiver } from '@upstash/qstash';
import type { Request } from 'express';
import prisma from './prisma.mjs';
import { getServerBaseUrl } from './env.ts';
import { createLogger } from './logger.ts';
import { getActiveTraceContext, withSpan } from './telemetry.ts';

const log = createLogger('payout-queue');

export type PayoutJobKindValue = 'REDEMPTION' | 'INSTANT_WINNER';

export function isQueueEnabled(): boolean {
  if (process.env.PAYOUT_QUEUE_MODE === 'inline') return false;
  return Boolean(
    process.env.QSTASH_TOKEN?.trim() &&
      process.env.QSTASH_CURRENT_SIGNING_KEY?.trim(),
  );
}

function getQStashClient(): Client | null {
  const token = process.env.QSTASH_TOKEN?.trim();
  if (!token) return null;
  return new Client({ token });
}

function getTraceHeaders(): Record<string, string> {
  const ctx = getActiveTraceContext();
  return ctx ? { traceparent: ctx.traceparent } : {};
}

function sha256Equal(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a).digest();
  const digestB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export async function enqueuePayoutJob(
  kind: PayoutJobKindValue,
  targetId: string,
  options: { delaySeconds?: number; deduplicationId?: string; maxAttempts?: number } = {},
): Promise<{ queued: boolean; messageId: string | null }> {
  const now = new Date();
  const delaySeconds = Math.max(0, Math.trunc(options.delaySeconds ?? 0));
  const scheduledFor = new Date(now.getTime() + delaySeconds * 1000);

  await prisma.payoutJob.upsert({
    where: { kind_targetId: { kind, targetId } },
    update: {
      status: 'QUEUED',
      scheduledFor,
      lastError: null,
    },
    create: {
      id: crypto.randomUUID(),
      kind,
      targetId,
      status: 'QUEUED',
      maxAttempts: options.maxAttempts ?? 5,
      scheduledFor,
    },
  });

  if (!isQueueEnabled()) {
    return { queued: false, messageId: null };
  }

  const client = getQStashClient();
  if (!client) {
    return { queued: false, messageId: null };
  }

  return withSpan(
    'queue.publish.payout',
    { 'payout.kind': kind, 'payout.target_id': targetId },
    async () => {
      try {
        const targetUrl = `${getServerBaseUrl()}/api/internal/jobs/payout`;
        const result = await client.publishJSON({
          url: targetUrl,
          body: { kind, targetId },
          retries: 5,
          deduplicationId: options.deduplicationId ?? `payout-${kind.toLowerCase()}-${targetId}`,
          ...(delaySeconds > 0 ? { delay: delaySeconds } : {}),
          headers: getTraceHeaders(),
        });
        const messageId = 'messageId' in result && typeof result.messageId === 'string'
          ? result.messageId
          : null;

        await prisma.payoutJob.update({
          where: { kind_targetId: { kind, targetId } },
          data: { qstashMessageId: messageId },
        });

        return { queued: true, messageId };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        log.error({ kind, targetId, err: msg }, 'qstash_publish_failed');
        await prisma.payoutJob.update({
          where: { kind_targetId: { kind, targetId } },
          data: { lastError: msg.slice(0, 500) },
        }).catch(() => {});
        return { queued: false, messageId: null };
      }
    },
  );
}

export function enqueueRedemptionPayout(
  redemptionId: string,
  options?: { delaySeconds?: number; deduplicationId?: string },
) {
  return enqueuePayoutJob('REDEMPTION', redemptionId, options);
}

export function enqueueInstantWinnerPayout(
  winnerId: string,
  options?: { delaySeconds?: number; deduplicationId?: string },
) {
  return enqueuePayoutJob('INSTANT_WINNER', winnerId, options);
}

export async function enqueueReconciliationCheck(
  kind: PayoutJobKindValue,
  targetId: string,
  delaySeconds = 60,
): Promise<{ queued: boolean; messageId: string | null }> {
  if (!isQueueEnabled()) return { queued: false, messageId: null };
  const client = getQStashClient();
  if (!client) return { queued: false, messageId: null };

  try {
    const targetUrl = `${getServerBaseUrl()}/api/internal/jobs/reconcile-one`;
    const result = await client.publishJSON({
      url: targetUrl,
      body: { kind, targetId },
      retries: 3,
      delay: Math.max(10, Math.trunc(delaySeconds)),
      deduplicationId: `reconcile-${kind.toLowerCase()}-${targetId}-${Math.floor(Date.now() / 30_000)}`,
      headers: getTraceHeaders(),
    });
    const messageId = 'messageId' in result && typeof result.messageId === 'string'
      ? result.messageId
      : null;
    return { queued: true, messageId };
  } catch (err) {
    log.warn({ kind, targetId, err: err instanceof Error ? err.message : String(err) }, 'qstash_reconcile_publish_failed');
    return { queued: false, messageId: null };
  }
}

export async function verifyInternalJobAuth(
  req: Pick<Request, 'headers' | 'rawBody' | 'originalUrl' | 'path'> & {
    method?: string;
    baseUrl?: string;
    body?: unknown;
  },
): Promise<{ ok: boolean; source?: 'qstash' | 'cron'; reason?: string }> {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (!cronSecret) {
      return { ok: false, reason: 'cron_secret_not_configured' };
    }
    if (token && sha256Equal(token, cronSecret)) {
      return { ok: true, source: 'cron' };
    }
    return { ok: false, reason: 'invalid_cron_secret' };
  }

  const signature = req.headers['upstash-signature'];
  const currentSigningKey = process.env.QSTASH_CURRENT_SIGNING_KEY?.trim();
  if (typeof signature === 'string' && signature.length > 0) {
    if (!currentSigningKey) {
      return { ok: false, reason: 'qstash_signing_key_not_configured' };
    }
    const nextSigningKey = process.env.QSTASH_NEXT_SIGNING_KEY?.trim() || currentSigningKey;
    const method = (req.method ?? 'POST').toUpperCase();
    let rawBody: string;
    if (method === 'GET' || method === 'HEAD') {
      rawBody = '';
    } else if (Buffer.isBuffer(req.rawBody)) {
      rawBody = req.rawBody.toString('utf8');
    } else {
      return { ok: false, reason: 'missing_raw_body' };
    }

    const rawPath = (req.originalUrl ?? `${req.baseUrl ?? ''}${req.path ?? ''}`).split('?')[0] || '';
    const callbackPath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
    const expectedUrl = `${getServerBaseUrl()}${callbackPath}`;

    try {
      const receiver = new Receiver({ currentSigningKey, nextSigningKey, devMode: false });
      const valid = await receiver.verify({ signature, body: rawBody, url: expectedUrl });
      return valid ? { ok: true, source: 'qstash' } : { ok: false, reason: 'invalid_qstash_signature' };
    } catch {
      return { ok: false, reason: 'invalid_qstash_signature' };
    }
  }

  return { ok: false, reason: 'missing_auth' };
}
