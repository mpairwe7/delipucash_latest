import crypto from 'node:crypto';
import axios from 'axios';
import prisma from '../lib/prisma.mjs';
import { publishEvent } from '../lib/eventBus.mjs';
import { createNotificationFromTemplateHelper } from './notificationController.mjs';
import { createPaymentLogger, maskPhone } from '../lib/paymentLogger.mjs';
import { validateCollectionAmount, validateDisbursementAmount } from '../lib/amountLimits.mjs';
import { getSubscriptionConfig } from '../lib/subscriptionConfig.mjs';
import { isProduction } from '../lib/env.ts';
import { isValidUuid } from '../lib/validation.ts';
import {
  getMtnToken,
  MTN_BASE_URL,
  MTN_CURRENCY,
  convertAmount,
  formatMtnPhone,
  getMtnHeaders,
} from '../lib/mtnConfig.mjs';
import {
  getAirtelToken,
  AIRTEL_BASE_URL,
  formatAirtelPhone,
  getAirtelHeaders,
  classifyAirtelStatus,
  pollAirtelStatus,
} from '../lib/airtelConfig.mjs';
import { getBreaker } from '../lib/circuitBreaker.mjs';

const log = createPaymentLogger('payment');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const PROVIDER_TIMEOUT_MS = 20_000;
const TERMINAL_FAILURE_STATUSES = new Set(['FAILED', 'REJECTED', 'TIMEOUT']);
const DEFINITE_REJECT_HTTP_STATUSES = new Set([400, 401, 403, 404, 422]);
const ALLOWED_STATUSES = new Set(['PENDING', 'SUCCESSFUL', 'FAILED']);
const LEGACY_PLAN_MAP = {
  WEEKLY: { field: 'subVideoWeeklyPrice', days: 7, featureType: 'VIDEO' },
  MONTHLY: { field: 'subVideoMonthlyPrice', days: 30, featureType: 'VIDEO' },
};

const initiateMtnCollection = async (token, amount, phoneNumber, referenceId) => {
  const apiAmount = convertAmount(amount);
  const response = await axios.post(
    `${MTN_BASE_URL}/collection/v1_0/requesttopay`,
    {
      amount: apiAmount.toString(),
      currency: MTN_CURRENCY,
      externalId: referenceId,
      payer: { partyIdType: 'MSISDN', partyId: phoneNumber },
      payerMessage: 'Payment for DelipuCash subscription',
      payeeNote: 'Thank you for your payment',
    },
    { headers: getMtnHeaders(token, referenceId, 'collection'), timeout: PROVIDER_TIMEOUT_MS },
  );
  return response.data;
};

const initiateAirtelCollection = async (token, amount, phoneNumber, referenceId) => {
  const formattedPhone = formatAirtelPhone(phoneNumber);
  const body = {
    reference: referenceId,
    subscriber: { country: 'UG', currency: 'UGX', msisdn: formattedPhone },
    transaction: { amount: String(amount), country: 'UG', currency: 'UGX', id: referenceId },
  };
  if (process.env.AIRTEL_CALLBACK_URL) {
    body.transaction.callback_url = process.env.AIRTEL_CALLBACK_URL;
  }
  const response = await axios.post(
    `${AIRTEL_BASE_URL}/merchant/v1/payments/`,
    body,
    { headers: getAirtelHeaders(token), timeout: PROVIDER_TIMEOUT_MS },
  );
  return response.data;
};

const initiateAirtelDisbursement = async (token, amount, phoneNumber, referenceId) => {
  if (!process.env.AIRTEL_PIN) {
    throw new Error('AIRTEL_PIN environment variable is required for disbursements');
  }
  const formattedPhone = formatAirtelPhone(phoneNumber);
  const response = await getBreaker('airtel').exec(() =>
    axios.post(
      `${AIRTEL_BASE_URL}/standard/v1/disbursements/`,
      {
        payee: { msisdn: formattedPhone, country: 'UG', currency: 'UGX' },
        reference: referenceId,
        pin: process.env.AIRTEL_PIN,
        transaction: { amount: String(amount), country: 'UG', currency: 'UGX', id: referenceId },
      },
      { headers: getAirtelHeaders(token), timeout: PROVIDER_TIMEOUT_MS },
    ),
  );
  return response.data;
};

export const processMtnPayment = async ({ amount, phoneNumber, userId, reason, referenceId: externalRef }) => {
  const referenceId = externalRef || crypto.randomUUID();
  let requestDispatched = false;
  try {
    validateDisbursementAmount(amount, 'MTN');
    const token = await getMtnToken('disbursement');
    const formattedPhone = formatMtnPhone(phoneNumber);
    const apiAmount = convertAmount(amount);

    await getBreaker('mtn').exec(() => {
      requestDispatched = true;
      return axios.post(
        `${MTN_BASE_URL}/disbursement/v1_0/transfer`,
        {
          amount: apiAmount.toString(),
          currency: MTN_CURRENCY,
          externalId: referenceId,
          payee: { partyIdType: 'MSISDN', partyId: formattedPhone },
          payerMessage: reason || 'DelipuCash reward payment',
          payeeNote: 'Your reward from DelipuCash',
        },
        { headers: getMtnHeaders(token, referenceId, 'disbursement'), timeout: PROVIDER_TIMEOUT_MS },
      );
    });

    log.info('MTN disbursement initiated', { referenceId, userId, phone: maskPhone(formattedPhone) });
    await wait(2000);

    for (let attempt = 1; attempt <= 6; attempt += 1) {
      try {
        const statusResponse = await axios.get(
          `${MTN_BASE_URL}/disbursement/v1_0/transfer/${encodeURIComponent(referenceId)}`,
          { headers: getMtnHeaders(token, null, 'disbursement'), timeout: PROVIDER_TIMEOUT_MS },
        );
        const status = statusResponse.data?.status;
        if (status === 'SUCCESSFUL') return { success: true, reference: referenceId };
        if (TERMINAL_FAILURE_STATUSES.has(status)) {
          return { success: false, pending: false, reference: referenceId, retryable: false };
        }
      } catch (err) {
        log.warn('MTN disbursement poll error', { attempt, message: err.message });
      }
      if (attempt < 6) await wait(2500);
    }

    return { success: false, reference: referenceId, pending: true };
  } catch (error) {
    const status = error.response?.status;
    const definiteReject = !requestDispatched || (status !== undefined && DEFINITE_REJECT_HTTP_STATUSES.has(status));
    log.error('MTN disbursement error', { status, requestDispatched, definiteReject, message: error.message });
    if (definiteReject) {
      return { success: false, pending: false, reference: externalRef || null, retryable: false };
    }
    return { success: false, pending: true, reference: referenceId, retryable: true };
  }
};

export const processAirtelPayment = async ({ amount, phoneNumber, userId, referenceId: externalRef }) => {
  const referenceId = externalRef || crypto.randomUUID();
  let requestDispatched = false;
  try {
    validateDisbursementAmount(amount, 'AIRTEL');
    const token = await getAirtelToken();
    log.info('Initiating Airtel disbursement', { referenceId, userId, phone: maskPhone(phoneNumber) });

    requestDispatched = true;
    await initiateAirtelDisbursement(token, amount, phoneNumber, referenceId);
    await wait(2000);

    const result = await pollAirtelStatus({
      token,
      referenceId,
      operationType: 'disbursement',
      maxAttempts: 6,
      delayMs: 2500,
      maxTotalMs: 25_000,
    });

    if (result.state === 'SUCCESSFUL') return { success: true, reference: referenceId };
    if (result.state === 'FAILED') return { success: false, pending: false, reference: referenceId, retryable: false };
    return { success: false, reference: referenceId, pending: true };
  } catch (error) {
    const status = error.response?.status;
    const definiteReject =
      !requestDispatched ||
      error.circuitOpen === true ||
      (status !== undefined && DEFINITE_REJECT_HTTP_STATUSES.has(status));
    log.error('Airtel disbursement error', { status, requestDispatched, definiteReject, message: error.message });
    if (definiteReject) {
      return { success: false, pending: false, reference: externalRef || null, retryable: false };
    }
    return { success: false, pending: true, reference: referenceId, retryable: true };
  }
};

export const processMtnCollection = async ({ amount, phoneNumber, referenceId }) => {
  try {
    validateCollectionAmount(amount, 'MTN');
    const formattedPhone = formatMtnPhone(phoneNumber);
    const refId = referenceId || crypto.randomUUID();
    const token = await getMtnToken('collection');

    await getBreaker('mtn').exec(() => initiateMtnCollection(token, amount, formattedPhone, refId));
    await wait(2000);

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      try {
        const statusResponse = await axios.get(
          `${MTN_BASE_URL}/collection/v1_0/requesttopay/${encodeURIComponent(refId)}`,
          { headers: getMtnHeaders(token, null, 'collection'), timeout: PROVIDER_TIMEOUT_MS },
        );
        const status = statusResponse.data?.status;
        if (status === 'SUCCESSFUL') return { success: true, referenceId: refId };
        if (TERMINAL_FAILURE_STATUSES.has(status)) {
          return { success: false, referenceId: refId, retryable: false };
        }
      } catch (err) {
        log.warn('MTN collection poll error', { attempt, message: err.message });
      }
      if (attempt < 5) await wait(2500);
    }

    return { success: false, pending: true, referenceId: refId };
  } catch (error) {
    const isClientError = error.response?.status >= 400 && error.response?.status < 500;
    log.error('MTN collection error', { message: error.message });
    return { success: false, referenceId: referenceId || null, retryable: !isClientError && !error.circuitOpen };
  }
};

export const processAirtelCollection = async ({ amount, phoneNumber, referenceId }) => {
  try {
    validateCollectionAmount(amount, 'AIRTEL');
    const formattedPhone = formatAirtelPhone(phoneNumber);
    const refId = referenceId || crypto.randomUUID();
    const token = await getAirtelToken();

    await getBreaker('airtel').exec(() => initiateAirtelCollection(token, amount, formattedPhone, refId));
    await wait(2000);

    const result = await pollAirtelStatus({
      token,
      referenceId: refId,
      operationType: 'collection',
      maxAttempts: 6,
      delayMs: 2500,
      maxTotalMs: 25_000,
    });

    if (result.state === 'SUCCESSFUL') return { success: true, referenceId: refId };
    if (result.state === 'FAILED') return { success: false, referenceId: refId, retryable: false };
    return { success: false, pending: true, referenceId: refId };
  } catch (error) {
    const isClientError = error.response?.status >= 400 && error.response?.status < 500;
    log.error('Airtel collection error', { message: error.message });
    return { success: false, referenceId: referenceId || null, retryable: !isClientError && !error.circuitOpen };
  }
};

export const checkMtnCollectionStatus = async (referenceId, { throwOnError = false } = {}) => {
  try {
    const token = await getMtnToken('collection');
    const response = await axios.get(
      `${MTN_BASE_URL}/collection/v1_0/requesttopay/${encodeURIComponent(referenceId)}`,
      { headers: getMtnHeaders(token, null, 'collection'), timeout: PROVIDER_TIMEOUT_MS },
    );
    const status = response.data?.status;
    if (status === 'SUCCESSFUL') return 'SUCCESSFUL';
    if (TERMINAL_FAILURE_STATUSES.has(status)) return 'FAILED';
    return 'PENDING';
  } catch (error) {
    log.error('MTN collection status check error', { message: error.message });
    if (throwOnError) throw error;
    return 'PENDING';
  }
};

export const checkAirtelCollectionStatus = async (referenceId, { throwOnError = false } = {}) => {
  try {
    const token = await getAirtelToken();
    const response = await axios.get(
      `${AIRTEL_BASE_URL}/standard/v1/payments/${encodeURIComponent(referenceId)}`,
      { headers: getAirtelHeaders(token), timeout: PROVIDER_TIMEOUT_MS },
    );
    const parsed = classifyAirtelStatus(response.data);
    if (parsed.state === 'SUCCESSFUL') return 'SUCCESSFUL';
    if (parsed.state === 'FAILED') return 'FAILED';
    return 'PENDING';
  } catch (error) {
    log.error('Airtel collection status check error', { message: error.message });
    if (throwOnError) throw error;
    return 'PENDING';
  }
};

export const checkMtnDisbursementStatus = async (referenceId) => {
  try {
    const token = await getMtnToken('disbursement');
    const response = await axios.get(
      `${MTN_BASE_URL}/disbursement/v1_0/transfer/${encodeURIComponent(referenceId)}`,
      { headers: getMtnHeaders(token, null, 'disbursement'), timeout: PROVIDER_TIMEOUT_MS },
    );
    const status = response.data?.status;
    if (status === 'SUCCESSFUL') return 'SUCCESSFUL';
    if (TERMINAL_FAILURE_STATUSES.has(status)) return 'FAILED';
    return 'PENDING';
  } catch (error) {
    if (error.response?.status === 404) return 'NOT_FOUND';
    log.error('MTN disbursement status check error', { message: error.message });
    return 'PENDING';
  }
};

export const checkAirtelDisbursementStatus = async (referenceId) => {
  try {
    const token = await getAirtelToken();
    const response = await axios.get(
      `${AIRTEL_BASE_URL}/standard/v1/disbursements/${encodeURIComponent(referenceId)}`,
      { headers: getAirtelHeaders(token), timeout: PROVIDER_TIMEOUT_MS },
    );
    const parsed = classifyAirtelStatus(response.data);
    if (parsed.state === 'SUCCESSFUL') return 'SUCCESSFUL';
    if (parsed.state === 'FAILED') return 'FAILED';
    return 'PENDING';
  } catch (error) {
    if (error.response?.status === 404) return 'NOT_FOUND';
    log.error('Airtel disbursement status check error', { message: error.message });
    return 'PENDING';
  }
};

export const initiatePayment = async (req, res) => {
  const { phoneNumber, provider, subscriptionType } = req.body || {};
  const userId = req.user?.id;

  if (!userId) return res.status(401).json({ message: 'Authentication required' });
  if (!phoneNumber || !provider || !subscriptionType) {
    return res.status(400).json({ message: 'Missing required fields: phoneNumber, provider, subscriptionType' });
  }
  if (!['MTN', 'AIRTEL'].includes(provider)) {
    return res.status(400).json({ message: 'Invalid payment provider' });
  }

  const plan = LEGACY_PLAN_MAP[subscriptionType];
  if (!plan) {
    return res.status(400).json({ message: 'Invalid subscriptionType. Allowed: WEEKLY, MONTHLY' });
  }

  const cleanPhone = String(phoneNumber).replace(/\D/g, '');
  if (cleanPhone.length < 9 || cleanPhone.length > 13) {
    return res.status(400).json({ message: 'Invalid phone number format' });
  }

  const subConfig = await getSubscriptionConfig();
  const serverAmount = subConfig[plan.field];
  try {
    validateCollectionAmount(serverAmount, provider);
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }

  const referenceId = crypto.randomUUID();
  const startDate = new Date();
  const endDate = new Date(startDate);
  endDate.setDate(startDate.getDate() + plan.days);

  const payment = await prisma.payment.create({
    data: {
      phoneNumber: cleanPhone,
      amount: serverAmount,
      status: 'PENDING',
      provider,
      TransactionId: referenceId,
      subscriptionType,
      featureType: plan.featureType,
      startDate,
      endDate,
      userId,
    },
  });

  const result =
    provider === 'MTN'
      ? await processMtnCollection({ amount: serverAmount, phoneNumber: cleanPhone, referenceId })
      : await processAirtelCollection({ amount: serverAmount, phoneNumber: cleanPhone, referenceId });

  if (result.success) {
    const updated = await prisma.$transaction(async (tx) => {
      const p = await tx.payment.updateMany({
        where: { id: payment.id, status: 'PENDING' },
        data: { status: 'SUCCESSFUL' },
      });
      if (p.count === 1) {
        await tx.appUser.update({
          where: { id: userId },
          data: { videoSubscriptionStatus: 'ACTIVE', currentSubscriptionId: payment.id },
        });
      }
      return tx.payment.findUnique({ where: { id: payment.id } });
    });

    publishEvent(userId, 'payment.status', {
      paymentId: payment.id,
      status: 'SUCCESSFUL',
      amount: serverAmount,
      provider,
    }).catch(() => {});

    return res.status(200).json({
      message: 'Payment initiated and saved successfully',
      payment: updated ? { ...updated, phoneNumber: maskPhone(updated.phoneNumber) } : null,
    });
  }

  if (result.pending) {
    return res.status(202).json({
      message: 'Payment still pending',
      referenceId,
      paymentId: payment.id,
    });
  }

  await prisma.payment.updateMany({
    where: { id: payment.id, status: 'PENDING' },
    data: { status: 'FAILED' },
  });

  return res.status(400).json({ message: 'Payment failed', referenceId });
};

export const verifyCallbackSignature = (req) => {
  const callbackSecret = process.env.CALLBACK_SECRET || '';
  if (!callbackSecret) {
    if (isProduction()) {
      log.error('CALLBACK_SECRET not configured in production — rejecting callback');
      return false;
    }
    log.warn('CALLBACK_SECRET not configured — rejecting unsigned callback');
    return false;
  }

  const signature = req.headers?.['x-callback-signature'];
  const timestamp = req.headers?.['x-callback-timestamp'];
  if (typeof signature !== 'string' || typeof timestamp !== 'string') return false;
  if (!/^[a-fA-F0-9]{64}$/.test(signature)) return false;

  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 5 * 60 * 1000) return false;

  const rawBody = Buffer.isBuffer(req.rawBody)
    ? req.rawBody
    : Buffer.from(JSON.stringify(req.body ?? {}), 'utf8');

  const expected = crypto
    .createHmac('sha256', callbackSecret)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest('hex');

  return crypto.timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expected, 'hex'));
};

export const handleCallback = async (req, res) => {
  if (!verifyCallbackSignature(req)) {
    log.warn('Callback rejected — invalid or missing signature');
    return res.status(401).json({ error: 'Invalid callback signature' });
  }

  const { transactionId, status } = req.body || {};
  if (typeof transactionId !== 'string' || !transactionId.trim()) {
    return res.status(400).json({ error: 'transactionId is required' });
  }
  if (!ALLOWED_STATUSES.has(status)) {
    return res.status(400).json({ error: 'Invalid payment status' });
  }

  const existing = await prisma.payment.findUnique({ where: { TransactionId: transactionId } });
  if (!existing) {
    return res.status(404).json({ error: 'Payment not found' });
  }

  if (existing.status === 'SUCCESSFUL' || existing.status === 'FAILED') {
    return res.status(200).json({
      message: 'Already resolved',
      payment: { ...existing, phoneNumber: maskPhone(existing.phoneNumber) },
    });
  }

  let verifiedStatus;
  try {
    if (existing.provider === 'MTN') {
      verifiedStatus = await checkMtnCollectionStatus(existing.TransactionId, { throwOnError: true });
    } else if (existing.provider === 'AIRTEL') {
      verifiedStatus = await checkAirtelCollectionStatus(existing.TransactionId, { throwOnError: true });
    } else {
      return res.status(400).json({ error: 'Unsupported payment provider on record' });
    }
  } catch (err) {
    log.error('Provider re-query failed — failing closed', { paymentId: existing.id, message: err.message });
    return res.status(503).json({ error: 'Unable to verify payment status with provider' });
  }

  if (verifiedStatus === 'PENDING') {
    return res.status(202).json({
      message: 'Payment still pending at provider',
      payment: { ...existing, phoneNumber: maskPhone(existing.phoneNumber) },
    });
  }

  const statusField = existing.featureType === 'VIDEO'
    ? 'videoSubscriptionStatus'
    : 'surveysubscriptionStatus';

  const result = await prisma.$transaction(async (tx) => {
    const guarded = await tx.payment.updateMany({
      where: { id: existing.id, status: 'PENDING' },
      data: { status: verifiedStatus },
    });
    if (guarded.count === 0) {
      return { changed: false, payment: await tx.payment.findUnique({ where: { id: existing.id } }) };
    }
    if (verifiedStatus === 'SUCCESSFUL') {
      await tx.appUser.update({
        where: { id: existing.userId },
        data: { [statusField]: 'ACTIVE', currentSubscriptionId: existing.id },
      });
    }
    return { changed: true, payment: await tx.payment.findUnique({ where: { id: existing.id } }) };
  });

  if (result.changed && existing.userId) {
    publishEvent(existing.userId, 'payment.status', {
      paymentId: existing.id,
      status: verifiedStatus,
      amount: existing.amount,
      provider: existing.provider,
    }).catch(() => {});

    if (verifiedStatus === 'SUCCESSFUL') {
      const subscriptionType = existing.featureType === 'VIDEO' ? 'Video Premium' : 'Survey Premium';
      createNotificationFromTemplateHelper(existing.userId, 'SUBSCRIPTION_ACTIVE', { subscriptionType }).catch(() => {});
    } else {
      createNotificationFromTemplateHelper(existing.userId, 'PAYMENT_FAILED', { amount: existing.amount }).catch(() => {});
    }
  }

  return res.status(200).json({
    message: 'Callback handled',
    payment: result.payment ? { ...result.payment, phoneNumber: maskPhone(result.payment.phoneNumber) } : null,
  });
};

export const initiateDisbursement = async (req, res) => {
  const { amount, phoneNumber, provider, reason } = req.body || {};
  const adminId = req.user?.id;
  if (!adminId) return res.status(401).json({ message: 'Authentication required' });
  if (!amount || !phoneNumber || !provider) {
    return res.status(400).json({ message: 'Missing required fields: amount, phoneNumber, provider' });
  }
  if (!['MTN', 'AIRTEL'].includes(provider)) {
    return res.status(400).json({ message: 'Invalid payment provider' });
  }

  const numericAmount = Number(amount);
  try {
    validateDisbursementAmount(numericAmount, provider);
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }

  const idempotencyKey = typeof req.headers['x-idempotency-key'] === 'string'
    ? req.headers['x-idempotency-key'].trim()
    : typeof req.body?.idempotencyKey === 'string'
      ? req.body.idempotencyKey.trim()
      : undefined;
  if (idempotencyKey !== undefined && idempotencyKey !== '' && !isValidUuid(idempotencyKey)) {
    return res.status(400).json({ message: 'X-Idempotency-Key must be a valid UUID' });
  }
  const referenceId = idempotencyKey ? idempotencyKey : crypto.randomUUID();

  log.info('Admin initiating disbursement', {
    adminId,
    provider,
    amount: numericAmount,
    phone: maskPhone(String(phoneNumber)),
    referenceId,
  });

  const result =
    provider === 'MTN'
      ? await processMtnPayment({
          amount: numericAmount,
          phoneNumber,
          userId: adminId,
          reason: String(reason || 'Admin disbursement').slice(0, 120),
          referenceId,
        })
      : await processAirtelPayment({
          amount: numericAmount,
          phoneNumber,
          userId: adminId,
          reason: String(reason || 'Admin disbursement').slice(0, 120),
          referenceId,
        });

  return res.status(result.success ? 200 : result.pending ? 202 : 502).json({
    message: result.success
      ? `${provider} disbursement initiated successfully`
      : result.pending
        ? `${provider} disbursement is pending confirmation`
        : `${provider} disbursement failed`,
    result,
  });
};

export const getPaymentHistory = async (req, res) => {
  const { userId } = req.params;
  if (!isValidUuid(userId)) {
    return res.status(400).json({ message: 'Invalid user ID' });
  }

  const isPrivileged = ['ADMIN', 'MODERATOR'].includes(req.user?.role);
  if (userId !== req.user?.id && !isPrivileged) {
    return res.status(403).json({ message: 'Access denied' });
  }

  const rawPage = Number(req.query.page ?? 1);
  const rawLimit = Number(req.query.limit ?? 20);
  const page = Number.isFinite(rawPage) ? Math.min(Math.max(1, Math.trunc(rawPage)), 100) : 1;
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(1, Math.trunc(rawLimit)), 100) : 20;

  const [payments, total] = await Promise.all([
    prisma.payment.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.payment.count({ where: { userId } }),
  ]);

  return res.json({
    payments: payments.map((p) => ({ ...p, phoneNumber: maskPhone(p.phoneNumber) })),
    pagination: { page, limit, total, hasMore: page * limit < total },
  });
};

export const updatePaymentStatus = async (req, res) => {
  const { paymentId } = req.params;
  const { status } = req.body || {};

  if (!isValidUuid(paymentId)) {
    return res.status(400).json({ message: 'Invalid payment ID.' });
  }
  if (!ALLOWED_STATUSES.has(status)) {
    return res.status(400).json({ message: 'Invalid payment status. Allowed: PENDING, SUCCESSFUL, FAILED' });
  }

  const existing = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!existing) {
    return res.status(404).json({ message: 'Payment not found.' });
  }

  if (existing.status === status) {
    return res.json({
      message: `Payment is already ${status}.`,
      payment: { ...existing, phoneNumber: maskPhone(existing.phoneNumber) },
    });
  }

  if (existing.status !== 'PENDING') {
    return res.status(409).json({ message: `Cannot transition payment from ${existing.status} to ${status}.` });
  }

  const statusField = existing.featureType === 'VIDEO'
    ? 'videoSubscriptionStatus'
    : 'surveysubscriptionStatus';

  const updatedPayment = await prisma.$transaction(async (tx) => {
    const guarded = await tx.payment.updateMany({
      where: { id: paymentId, status: 'PENDING' },
      data: { status },
    });
    if (guarded.count !== 1) return null;
    if (status === 'SUCCESSFUL') {
      await tx.appUser.update({
        where: { id: existing.userId },
        data: { [statusField]: 'ACTIVE' },
      });
    }
    return tx.payment.findUnique({ where: { id: paymentId } });
  });

  if (!updatedPayment) {
    return res.status(409).json({ message: 'Payment was modified concurrently.' });
  }

  log.info('Admin updated payment status', { adminId: req.user?.id, paymentId, status });
  return res.json({
    message: `Payment status updated to ${status}!`,
    payment: { ...updatedPayment, phoneNumber: maskPhone(updatedPayment.phoneNumber) },
  });
};
