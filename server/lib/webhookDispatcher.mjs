import crypto from 'node:crypto';
import prisma from './prisma.mjs';
import { canonicalJsonStringify } from './jsonSafe.ts';
import { safeWebhookFetch } from './ssrf.ts';
import { createLogger } from './logger.ts';

const log = createLogger('webhook-dispatcher');

const MAX_WEBHOOKS_PER_EVENT = 20;
const MAX_FAILURES_BEFORE_DISABLE = 10;

export async function dispatchWebhooks(surveyId, eventType, payload) {
  let webhooks;

  try {
    webhooks = await prisma.surveyWebhook.findMany({
      where: {
        surveyId,
        isActive: true,
        events: { has: eventType },
      },
      take: MAX_WEBHOOKS_PER_EVENT,
    });
  } catch (error) {
    log.error({ surveyId, err: error.message }, 'Failed to query webhooks');
    return;
  }

  if (!webhooks || webhooks.length === 0) return;

  await Promise.allSettled(webhooks.map((webhook) => deliverWebhook(webhook, eventType, payload)));
}

async function deliverWebhook(webhook, eventType, payload) {
  const bodyObj = {
    data: payload,
    event: eventType,
    timestamp: new Date().toISOString(),
    webhookId: webhook.id,
  };
  const body = canonicalJsonStringify(bodyObj);

  const headers = {
    'Content-Type': 'application/json',
  };

  if (webhook.secret) {
    const signature = crypto
      .createHmac('sha256', webhook.secret)
      .update(body)
      .digest('hex');
    headers['X-Webhook-Signature'] = signature;
  }

  let statusCode;
  let succeeded = false;

  try {
    const response = await safeWebhookFetch(webhook.url, {
      method: 'POST',
      headers,
      body,
      timeoutMs: 5000,
    });
    statusCode = response.status;
    succeeded = response.ok;
    await response.body?.cancel().catch(() => {});
  } catch (error) {
    const isTimeout = error.name === 'TimeoutError' || error.name === 'AbortError';
    statusCode = isTimeout ? 408 : 0;
    log.warn({ webhookId: webhook.id, err: error.message, isTimeout }, 'Webhook delivery failed');
  }

  try {
    if (succeeded) {
      await prisma.surveyWebhook.update({
        where: { id: webhook.id },
        data: {
          lastFired: new Date(),
          lastStatus: statusCode,
          failCount: 0,
        },
      });
      return;
    }

    const updated = await prisma.surveyWebhook.update({
      where: { id: webhook.id },
      data: {
        lastFired: new Date(),
        lastStatus: statusCode,
        failCount: { increment: 1 },
      },
      select: { failCount: true },
    });

    if (updated.failCount >= MAX_FAILURES_BEFORE_DISABLE) {
      await prisma.surveyWebhook.update({
        where: { id: webhook.id },
        data: { isActive: false },
      });
      log.warn({ webhookId: webhook.id, failCount: updated.failCount }, 'Webhook deactivated after consecutive failures');
    }
  } catch (updateError) {
    log.error({ webhookId: webhook.id, err: updateError.message }, 'Failed to persist webhook delivery status');
  }
}
