import { createHmac } from 'node:crypto';
import prisma from '../lib/prisma.mjs';
import { validateWebhookUrl, safeWebhookFetch } from '../lib/ssrf.ts';
import { isValidUuid } from '../lib/validation.ts';
import { logger } from '../lib/logger.ts';

const VALID_WEBHOOK_EVENTS = [
  'response.submitted',
  'response.deleted',
  'survey.updated',
  'survey.deleted',
  'survey.started',
  'survey.ended',
];

function serializeWebhook(webhook) {
  const { secret, ...rest } = webhook;
  return { ...rest, hasSecret: Boolean(secret) };
}

async function verifySurveyOwnership(surveyId, userId, res) {
  if (!isValidUuid(surveyId)) {
    res.status(400).json({ success: false, message: 'Invalid survey ID' });
    return null;
  }
  const survey = await prisma.survey.findUnique({
    where: { id: surveyId },
    select: { id: true, userId: true },
  });
  if (!survey) {
    res.status(404).json({ success: false, message: 'Survey not found' });
    return null;
  }
  if (survey.userId !== userId) {
    res.status(403).json({ success: false, message: 'Access denied. You do not own this survey.' });
    return null;
  }
  return survey;
}

export async function createWebhook(req, res) {
  const { surveyId } = req.params;
  const { url, events, secret } = req.body || {};
  const userId = req.user.id;

  if (!url || typeof url !== 'string') {
    return res.status(400).json({ success: false, message: 'A valid HTTP or HTTPS URL is required.' });
  }
  if (!Array.isArray(events) || events.length === 0) {
    return res.status(400).json({ success: false, message: 'At least one event type is required.' });
  }
  const invalidEvents = events.filter((e) => !VALID_WEBHOOK_EVENTS.includes(e));
  if (invalidEvents.length > 0) {
    return res.status(400).json({
      success: false,
      message: `Invalid event type(s): ${invalidEvents.join(', ')}`,
      validEvents: VALID_WEBHOOK_EVENTS,
    });
  }

  const urlCheck = await validateWebhookUrl(url);
  if (!urlCheck.valid) {
    return res.status(400).json({ success: false, message: urlCheck.reason });
  }

  const survey = await verifySurveyOwnership(surveyId, userId, res);
  if (!survey) return;

  const webhook = await prisma.surveyWebhook.create({
    data: {
      surveyId,
      url,
      events,
      secret: typeof secret === 'string' && secret.trim() ? secret.trim() : null,
    },
  });

  return res.status(201).json({
    success: true,
    message: 'Webhook created successfully.',
    data: serializeWebhook(webhook),
  });
}

export async function listWebhooks(req, res) {
  const { surveyId } = req.params;
  const survey = await verifySurveyOwnership(surveyId, req.user.id, res);
  if (!survey) return;

  const webhooks = await prisma.surveyWebhook.findMany({
    where: { surveyId },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

  return res.status(200).json({
    success: true,
    data: webhooks.map(serializeWebhook),
  });
}

export async function updateWebhook(req, res) {
  const { webhookId } = req.params;
  const { url, events, secret, isActive } = req.body || {};
  const userId = req.user.id;

  if (!isValidUuid(webhookId)) {
    return res.status(400).json({ success: false, message: 'Invalid webhook ID.' });
  }

  const webhook = await prisma.surveyWebhook.findUnique({
    where: { id: webhookId },
    include: { survey: { select: { userId: true } } },
  });
  if (!webhook) return res.status(404).json({ success: false, message: 'Webhook not found.' });
  if (webhook.survey.userId !== userId) {
    return res.status(403).json({ success: false, message: 'Access denied. You do not own this survey.' });
  }

  const updateData = {};
  if (url !== undefined) {
    const urlCheck = await validateWebhookUrl(url);
    if (!urlCheck.valid) {
      return res.status(400).json({ success: false, message: urlCheck.reason });
    }
    updateData.url = url;
  }
  if (events !== undefined) {
    if (!Array.isArray(events) || events.length === 0) {
      return res.status(400).json({ success: false, message: 'Events must be a non-empty array.' });
    }
    const invalidEvents = events.filter((e) => !VALID_WEBHOOK_EVENTS.includes(e));
    if (invalidEvents.length > 0) {
      return res.status(400).json({
        success: false,
        message: `Invalid event type(s): ${invalidEvents.join(', ')}`,
      });
    }
    updateData.events = events;
  }
  if (secret !== undefined) {
    updateData.secret = typeof secret === 'string' && secret.trim() ? secret.trim() : null;
  }
  if (isActive !== undefined) {
    updateData.isActive = Boolean(isActive);
    if (isActive === true) updateData.failCount = 0;
  }

  const updated = await prisma.surveyWebhook.update({
    where: { id: webhookId },
    data: updateData,
  });

  return res.status(200).json({
    success: true,
    message: 'Webhook updated successfully.',
    data: serializeWebhook(updated),
  });
}

export async function deleteWebhook(req, res) {
  const { webhookId } = req.params;
  if (!isValidUuid(webhookId)) {
    return res.status(400).json({ success: false, message: 'Invalid webhook ID.' });
  }

  const webhook = await prisma.surveyWebhook.findUnique({
    where: { id: webhookId },
    include: { survey: { select: { userId: true } } },
  });
  if (!webhook) return res.status(404).json({ success: false, message: 'Webhook not found.' });
  if (webhook.survey.userId !== req.user.id) {
    return res.status(403).json({ success: false, message: 'Access denied. You do not own this survey.' });
  }

  await prisma.surveyWebhook.delete({ where: { id: webhookId } });
  return res.status(200).json({ success: true, message: 'Webhook deleted successfully.' });
}

export async function testWebhook(req, res) {
  const { webhookId } = req.params;
  if (!isValidUuid(webhookId)) {
    return res.status(400).json({ success: false, message: 'Invalid webhook ID.' });
  }

  const webhook = await prisma.surveyWebhook.findUnique({
    where: { id: webhookId },
    include: { survey: { select: { userId: true } } },
  });
  if (!webhook) return res.status(404).json({ success: false, message: 'Webhook not found.' });
  if (webhook.survey.userId !== req.user.id) {
    return res.status(403).json({ success: false, message: 'Access denied. You do not own this survey.' });
  }

  const body = JSON.stringify({
    event: 'test',
    data: { message: 'Test webhook delivery' },
    timestamp: new Date().toISOString(),
    webhookId: webhook.id,
  });

  const headers = { 'Content-Type': 'application/json' };
  if (webhook.secret) {
    headers['X-Webhook-Signature'] = createHmac('sha256', webhook.secret).update(body).digest('hex');
  }

  try {
    const response = await safeWebhookFetch(webhook.url, { method: 'POST', headers, body });
    await response.body?.cancel?.();
    return res.status(200).json({
      success: response.ok,
      message: response.ok ? 'Test webhook delivered.' : `Webhook responded with HTTP ${response.status}`,
      statusCode: response.status,
      statusText: response.statusText,
    });
  } catch (err) {
    logger.warn({ webhookId, err: err.message }, 'webhook_test_failed');
    return res.status(400).json({
      success: false,
      message: err.message || 'Test webhook delivery failed',
    });
  }
}
