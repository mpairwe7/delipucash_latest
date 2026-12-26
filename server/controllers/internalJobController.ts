import crypto from 'node:crypto';
import type { Prisma } from '@prisma/client';
import type { RequestHandler } from 'express';
import prisma from '../lib/prisma.mjs';
import {
  recordWithdrawalSettlement,
  recordWithdrawalRelease,
} from '../lib/ledger.ts';
import {
  enqueueReconciliationCheck,
  verifyInternalJobAuth,
} from '../lib/payoutQueue.ts';
import type { PayoutJobKindValue } from '../lib/payoutQueue.ts';
import {
  processMtnPayment,
  processAirtelPayment,
  checkMtnDisbursementStatus,
  checkAirtelDisbursementStatus,
  checkMtnCollectionStatus,
  checkAirtelCollectionStatus,
} from './paymentController.mjs';
import { createNotificationFromTemplateHelper } from './notificationController.mjs';
import { checkAndUnlockAchievements } from '../lib/achievementChecker.mjs';
import { qualifyReferralOnFirstRedemption } from './rewardController.mjs';
import { maskPhone } from '../lib/paymentLogger.mjs';
import { publishEvent } from '../lib/eventBus.mjs';
import { createLogger } from '../lib/logger.ts';
import { jobPayloadSchema } from '../lib/validation.ts';

const log = createLogger('internal-jobs');

const BACKOFF_SECONDS = [60, 300, 900, 1800, 3600] as const;
const STALE_PENDING_MS = 5 * 60 * 1000;
const JOB_LEASE_MS = 2 * 60 * 1000;

function nextBackoffDelay(attemptCount: number): number {
  const idx = Math.min(Math.max(0, attemptCount - 1), BACKOFF_SECONDS.length - 1);
  return BACKOFF_SECONDS[idx] ?? 900;
}

function detectProvider(phone: string | null): 'MTN' | 'AIRTEL' | null {
  const digits = String(phone || '').replace(/\D/g, '');
  let local = digits;
  if (local.startsWith('256') && local.length === 12) local = '0' + local.slice(3);
  else if (local.length === 9 && /^[37]/.test(local)) local = '0' + local;
  if (!/^0(7[05678]|39)\d{7}$/.test(local)) return null;
  if (/^0(7[678]|39)/.test(local)) return 'MTN';
  if (/^07[05]/.test(local)) return 'AIRTEL';
  return null;
}

async function checkDisbursement(provider: 'MTN' | 'AIRTEL', referenceId: string) {
  return provider === 'MTN'
    ? checkMtnDisbursementStatus(referenceId)
    : checkAirtelDisbursementStatus(referenceId);
}

interface SettlementOutcome {
  status: 'SUCCESSFUL' | 'FAILED' | 'PENDING' | 'SKIPPED';
  reference?: string | null;
  missingTarget?: boolean;
}

async function claimPayoutJobLease(kind: PayoutJobKindValue, targetId: string): Promise<
  | { claimed: true; attempts: number; maxAttempts: number }
  | { claimed: false; status: string }
> {
  const now = new Date();
  await prisma.payoutJob.upsert({
    where: { kind_targetId: { kind, targetId } },
    update: {},
    create: {
      id: crypto.randomUUID(),
      kind,
      targetId,
      status: 'QUEUED',
      attempts: 0,
      maxAttempts: 5,
      scheduledFor: now,
    },
  });

  const leaseCutoff = new Date(now.getTime() - JOB_LEASE_MS);
  const res = await prisma.payoutJob.updateMany({
    where: {
      kind,
      targetId,
      OR: [
        { status: 'QUEUED' },
        { status: 'PROCESSING', lastAttemptAt: { lt: leaseCutoff } },
      ],
    },
    data: {
      status: 'PROCESSING',
      attempts: { increment: 1 },
      lastAttemptAt: now,
    },
  });

  const current = await prisma.payoutJob.findUnique({
    where: { kind_targetId: { kind, targetId } },
    select: { status: true, attempts: true, maxAttempts: true },
  });

  if (res.count !== 1) {
    return { claimed: false, status: current?.status ?? 'PROCESSING' };
  }

  return {
    claimed: true,
    attempts: current?.attempts ?? 1,
    maxAttempts: current?.maxAttempts ?? 5,
  };
}

async function canEnqueueMoreReconciliation(kind: PayoutJobKindValue, targetId: string): Promise<boolean> {
  const job = await prisma.payoutJob.findUnique({
    where: { kind_targetId: { kind, targetId } },
    select: { attempts: true, maxAttempts: true },
  });
  if (!job) return true;
  return job.attempts < job.maxAttempts;
}

async function executeRedemptionJob(targetId: string, reconcileOnly: boolean): Promise<SettlementOutcome> {
  const redemption = await prisma.rewardRedemption.findUnique({ where: { id: targetId } });
  if (!redemption) return { status: 'SKIPPED', missingTarget: true };
  if (redemption.status !== 'PENDING') {
    return { status: 'SKIPPED', reference: redemption.transactionRef };
  }

  const heldPoints = redemption.pointsDeducted || 0;
  const provider = redemption.provider === 'MTN' || redemption.provider === 'AIRTEL'
    ? redemption.provider
    : detectProvider(redemption.phoneNumber);
  if (!provider) {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const guarded = await tx.rewardRedemption.updateMany({
        where: { id: redemption.id, status: 'PENDING' },
        data: {
          status: 'FAILED',
          errorMessage: 'Invalid or unsupported payout provider.',
          lastAttemptAt: new Date(),
          nextRetryAt: null,
        },
      });
      if (guarded.count === 1 && heldPoints > 0) {
        await tx.appUser.update({
          where: { id: redemption.userId },
          data: { points: { increment: heldPoints } },
        });
        await recordWithdrawalRelease(tx, {
          userId: redemption.userId,
          points: heldPoints,
          redemptionId: redemption.id,
          reason: 'Invalid or unsupported payout provider',
        });
      }
    });
    publishEvent(redemption.userId, 'transaction.statusUpdate', {
      transactionId: redemption.id,
      status: 'FAILED',
      amount: redemption.cashValue,
    }).catch(() => {});
    return { status: 'FAILED', reference: redemption.transactionRef };
  }

  let referenceId = redemption.transactionRef;
  if (!referenceId) {
    const candidateRef = crypto.randomUUID();
    const claimedRef = await prisma.rewardRedemption.updateMany({
      where: { id: redemption.id, transactionRef: null },
      data: { transactionRef: candidateRef },
    });
    if (claimedRef.count === 1) {
      referenceId = candidateRef;
    } else {
      const refreshed = await prisma.rewardRedemption.findUnique({
        where: { id: redemption.id },
        select: { transactionRef: true },
      });
      referenceId = refreshed?.transactionRef ?? candidateRef;
    }
  }

  const existingStatus = await checkDisbursement(provider, referenceId);
  let finalStatus: 'SUCCESSFUL' | 'FAILED' | 'PENDING';
  let errorMessage: string | null = null;

  if (existingStatus === 'SUCCESSFUL') {
    finalStatus = 'SUCCESSFUL';
  } else if (existingStatus === 'PENDING') {
    finalStatus = 'PENDING';
    errorMessage = 'Payment is being processed by the provider.';
  } else if (existingStatus === 'FAILED') {
    finalStatus = 'FAILED';
    errorMessage = 'Payment provider confirmed failure.';
  } else if (reconcileOnly && existingStatus === 'NOT_FOUND') {
    finalStatus = 'PENDING';
    errorMessage = 'Transfer not yet visible at provider.';
  } else {
    const paymentResult =
      provider === 'MTN'
        ? await processMtnPayment({
            amount: redemption.cashValue,
            phoneNumber: redemption.phoneNumber,
            userId: redemption.userId,
            reason: 'DelipuCash reward redemption',
            referenceId,
          })
        : await processAirtelPayment({
            amount: redemption.cashValue,
            phoneNumber: redemption.phoneNumber,
            userId: redemption.userId,
            referenceId,
          });

    if (paymentResult?.success) {
      finalStatus = 'SUCCESSFUL';
    } else if (paymentResult?.pending) {
      finalStatus = 'PENDING';
      errorMessage = 'Payment is being processed by the provider.';
    } else {
      finalStatus = 'FAILED';
      errorMessage = 'Payment provider returned definite failure.';
    }
  }

  const nextAttemptCount = (redemption.attemptCount || 0) + 1;

  if (finalStatus === 'PENDING') {
    const delaySec = nextBackoffDelay(nextAttemptCount);
    await prisma.rewardRedemption.updateMany({
      where: { id: redemption.id, status: 'PENDING' },
      data: {
        attemptCount: nextAttemptCount,
        lastAttemptAt: new Date(),
        nextRetryAt: new Date(Date.now() + delaySec * 1000),
        errorMessage,
      },
    });
    if (await canEnqueueMoreReconciliation('REDEMPTION', redemption.id)) {
      await enqueueReconciliationCheck('REDEMPTION', redemption.id, delaySec);
    }
    return { status: 'PENDING', reference: referenceId };
  }

  let settled = false;
  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const guarded = await tx.rewardRedemption.updateMany({
      where: { id: redemption.id, status: 'PENDING' },
      data: {
        status: finalStatus,
        transactionRef: referenceId,
        attemptCount: nextAttemptCount,
        lastAttemptAt: new Date(),
        nextRetryAt: null,
        errorMessage: finalStatus === 'SUCCESSFUL' ? null : errorMessage,
        completedAt: finalStatus === 'SUCCESSFUL' ? new Date() : null,
      },
    });
    if (guarded.count !== 1) return;
    settled = true;

    if (finalStatus === 'SUCCESSFUL' && heldPoints > 0) {
      await recordWithdrawalSettlement(tx, {
        userId: redemption.userId,
        points: heldPoints,
        redemptionId: redemption.id,
        transactionRef: referenceId,
      });
    } else if (finalStatus === 'FAILED' && heldPoints > 0) {
      await tx.appUser.update({
        where: { id: redemption.userId },
        data: { points: { increment: heldPoints } },
      });
      await recordWithdrawalRelease(tx, {
        userId: redemption.userId,
        points: heldPoints,
        redemptionId: redemption.id,
        reason: errorMessage ?? 'Payment failed',
      });
    }
  });

  if (settled) {
    publishEvent(redemption.userId, 'transaction.statusUpdate', {
      transactionId: redemption.id,
      status: finalStatus,
      amount: redemption.cashValue,
    }).catch(() => {});

    if (finalStatus === 'SUCCESSFUL') {
      createNotificationFromTemplateHelper(redemption.userId, 'REWARD_REDEEMED', {
        amount: redemption.cashValue.toLocaleString(),
        phoneNumber: maskPhone(redemption.phoneNumber),
      }).catch(() => {});
      checkAndUnlockAchievements(redemption.userId).catch(() => {});
      qualifyReferralOnFirstRedemption(redemption.userId, redemption.id).catch((err: unknown) => {
        log.warn({ userId: redemption.userId, err: err instanceof Error ? err.message : String(err) }, 'referral_qualification_skipped');
      });
    }
  }

  return { status: finalStatus, reference: referenceId };
}

async function executeInstantWinnerJob(targetId: string, reconcileOnly: boolean): Promise<SettlementOutcome> {
  const winner = await prisma.instantRewardWinner.findUnique({ where: { id: targetId } });
  if (!winner) return { status: 'SKIPPED', missingTarget: true };
  if (winner.paymentStatus !== 'PENDING') {
    return { status: 'SKIPPED', reference: winner.paymentReference };
  }

  const winnerUser = await prisma.appUser.findUnique({
    where: { email: winner.userEmail },
    select: { id: true },
  });
  const logUserId = winnerUser?.id;

  const provider = winner.paymentProvider === 'MTN' || winner.paymentProvider === 'AIRTEL'
    ? winner.paymentProvider
    : detectProvider(winner.phoneNumber);
  if (!provider || !winner.phoneNumber) {
    await prisma.instantRewardWinner.updateMany({
      where: { id: winner.id, paymentStatus: 'PENDING' },
      data: { paymentStatus: 'FAILED', updatedAt: new Date() },
    });
    if (logUserId) {
      publishEvent(logUserId, 'transaction.statusUpdate', {
        type: 'instant_reward',
        status: 'FAILED',
        amount: winner.amountAwarded,
        reference: winner.paymentReference || null,
        winnerId: winner.id,
      }).catch(() => {});
    }
    return { status: 'FAILED', reference: winner.paymentReference };
  }

  let referenceId = winner.paymentReference;
  if (!referenceId) {
    const candidateRef = crypto.randomUUID();
    const claimedRef = await prisma.instantRewardWinner.updateMany({
      where: { id: winner.id, paymentReference: null },
      data: { paymentReference: candidateRef, paymentProvider: provider },
    });
    if (claimedRef.count === 1) {
      referenceId = candidateRef;
    } else {
      const refreshed = await prisma.instantRewardWinner.findUnique({
        where: { id: winner.id },
        select: { paymentReference: true },
      });
      referenceId = refreshed?.paymentReference ?? candidateRef;
    }
  }

  const existingStatus = await checkDisbursement(provider, referenceId);
  let finalStatus: 'SUCCESSFUL' | 'FAILED' | 'PENDING';

  if (existingStatus === 'SUCCESSFUL') {
    finalStatus = 'SUCCESSFUL';
  } else if (existingStatus === 'PENDING') {
    finalStatus = 'PENDING';
  } else if (existingStatus === 'FAILED') {
    finalStatus = 'FAILED';
  } else if (reconcileOnly && existingStatus === 'NOT_FOUND') {
    finalStatus = 'PENDING';
  } else {
    const paymentResult =
      provider === 'MTN'
        ? await processMtnPayment({
            amount: winner.amountAwarded,
            phoneNumber: winner.phoneNumber,
            userId: logUserId ?? null,
            reason: `Instant reward payment - Winner #${winner.position}`,
            referenceId,
          })
        : await processAirtelPayment({
            amount: winner.amountAwarded,
            phoneNumber: winner.phoneNumber,
            userId: logUserId ?? null,
            referenceId,
          });
    finalStatus = paymentResult?.success ? 'SUCCESSFUL' : paymentResult?.pending ? 'PENDING' : 'FAILED';
  }

  const nextAttemptCount = (winner.attemptCount || 0) + 1;
  if (finalStatus === 'PENDING') {
    const delaySec = nextBackoffDelay(nextAttemptCount);
    await prisma.instantRewardWinner.updateMany({
      where: { id: winner.id, paymentStatus: 'PENDING' },
      data: {
        attemptCount: nextAttemptCount,
        lastAttemptAt: new Date(),
        nextRetryAt: new Date(Date.now() + delaySec * 1000),
      },
    });
    if (await canEnqueueMoreReconciliation('INSTANT_WINNER', winner.id)) {
      await enqueueReconciliationCheck('INSTANT_WINNER', winner.id, delaySec);
    }
    return { status: 'PENDING', reference: referenceId };
  }

  const updated = await prisma.instantRewardWinner.updateMany({
    where: { id: winner.id, paymentStatus: 'PENDING' },
    data: {
      paymentStatus: finalStatus,
      paymentReference: referenceId,
      attemptCount: nextAttemptCount,
      lastAttemptAt: new Date(),
      nextRetryAt: null,
      ...(finalStatus === 'SUCCESSFUL' ? { paidAt: new Date() } : {}),
    },
  });

  if (updated.count === 1 && logUserId) {
    publishEvent(logUserId, 'transaction.statusUpdate', {
      type: 'instant_reward',
      status: finalStatus,
      amount: winner.amountAwarded,
      reference: referenceId,
      winnerId: winner.id,
    }).catch(() => {});
  }

  return { status: finalStatus, reference: referenceId };
}

async function markPayoutJobResult(
  kind: PayoutJobKindValue,
  targetId: string,
  outcome: SettlementOutcome,
) {
  const existing = await prisma.payoutJob.findUnique({
    where: { kind_targetId: { kind, targetId } },
    select: { attempts: true, maxAttempts: true },
  });
  if (!existing) return;

  if (outcome.status === 'PENDING') {
    const isDead = existing.attempts >= existing.maxAttempts;
    await prisma.payoutJob.update({
      where: { kind_targetId: { kind, targetId } },
      data: {
        status: isDead ? 'DEAD_LETTER' : 'QUEUED',
        scheduledFor: new Date(Date.now() + nextBackoffDelay(existing.attempts) * 1000),
        lastError: isDead ? 'Exceeded max reconciliation attempts' : 'Awaiting provider settlement',
      },
    });
    return;
  }

  if (outcome.status === 'SKIPPED' && outcome.missingTarget) {
    await prisma.payoutJob.update({
      where: { kind_targetId: { kind, targetId } },
      data: {
        status: 'DEAD_LETTER',
        lastError: 'Target record not found',
      },
    });
    return;
  }

  await prisma.payoutJob.update({
    where: { kind_targetId: { kind, targetId } },
    data: {
      status: 'COMPLETED',
      completedAt: new Date(),
      lastError: outcome.status === 'FAILED' ? 'Provider returned definite failure' : null,
    },
  });
}

async function markJobFailure(kind: PayoutJobKindValue, targetId: string, msg: string) {
  const existing = await prisma.payoutJob.findUnique({
    where: { kind_targetId: { kind, targetId } },
    select: { attempts: true, maxAttempts: true },
  }).catch(() => null);
  const isDead = existing ? existing.attempts >= existing.maxAttempts : false;
  await prisma.payoutJob.update({
    where: { kind_targetId: { kind, targetId } },
    data: {
      status: isDead ? 'DEAD_LETTER' : 'QUEUED',
      lastError: msg.slice(0, 500),
    },
  }).catch(() => {});
}

export const requireInternalJobAuth: RequestHandler = async (req, res, next) => {
  const verdict = await verifyInternalJobAuth(req);
  if (!verdict.ok) {
    res.status(401).json({ success: false, error: 'UNAUTHORIZED_JOB', reason: verdict.reason });
    return;
  }
  next();
};

export const handlePayoutJob: RequestHandler = async (req, res) => {
  const parsed = jobPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: 'INVALID_JOB_PAYLOAD', issues: parsed.error.issues });
    return;
  }

  const { kind, targetId } = parsed.data;
  const lease = await claimPayoutJobLease(kind, targetId);
  if (!lease.claimed) {
    res.json({ success: true, skipped: true, status: lease.status });
    return;
  }

  try {
    const outcome = kind === 'REDEMPTION'
      ? await executeRedemptionJob(targetId, false)
      : await executeInstantWinnerJob(targetId, false);
    await markPayoutJobResult(kind, targetId, outcome);
    res.status(200).json({ success: true, kind, targetId, ...outcome });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log.error({ kind, targetId, err: msg }, 'payout_job_execution_error');
    await markJobFailure(kind, targetId, msg);
    res.status(500).json({ success: false, error: 'JOB_EXECUTION_FAILED' });
  }
};

export const handleReconcileOneJob: RequestHandler = async (req, res) => {
  const parsed = jobPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: 'INVALID_JOB_PAYLOAD', issues: parsed.error.issues });
    return;
  }

  const { kind, targetId } = parsed.data;
  const lease = await claimPayoutJobLease(kind, targetId);
  if (!lease.claimed) {
    res.json({ success: true, skipped: true, status: lease.status });
    return;
  }

  try {
    const outcome = kind === 'REDEMPTION'
      ? await executeRedemptionJob(targetId, true)
      : await executeInstantWinnerJob(targetId, true);
    await markPayoutJobResult(kind, targetId, outcome);
    res.json({ success: true, kind, targetId, ...outcome });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log.error({ kind, targetId, err: msg }, 'reconcile_job_execution_error');
    await markJobFailure(kind, targetId, msg);
    res.status(500).json({ success: false, error: 'JOB_EXECUTION_FAILED' });
  }
};

export const handleReconcileSweep: RequestHandler = async (_req, res) => {
  const cutoff = new Date(Date.now() - STALE_PENDING_MS);

  const [staleRedemptions, staleWinners, stalePayments] = await Promise.all([
    prisma.rewardRedemption.findMany({
      where: { status: 'PENDING', requestedAt: { lt: cutoff } },
      orderBy: [{ nextRetryAt: 'asc' }, { requestedAt: 'asc' }],
      take: 20,
      select: { id: true },
    }),
    prisma.instantRewardWinner.findMany({
      where: { paymentStatus: 'PENDING', updatedAt: { lt: cutoff } },
      orderBy: [{ nextRetryAt: 'asc' }, { updatedAt: 'asc' }],
      take: 20,
      select: { id: true },
    }),
    prisma.payment.findMany({
      where: { status: 'PENDING', createdAt: { lt: cutoff } },
      orderBy: { createdAt: 'asc' },
      take: 20,
      select: { id: true, TransactionId: true, provider: true, userId: true, featureType: true, endDate: true },
    }),
  ]);

  let errors = 0;
  const redemptionResults: Array<{ id: string } & SettlementOutcome> = [];
  for (const row of staleRedemptions) {
    try {
      const outcome = await executeRedemptionJob(row.id, true);
      await markPayoutJobResult('REDEMPTION', row.id, outcome);
      redemptionResults.push({ id: row.id, ...outcome });
    } catch (err) {
      errors += 1;
      log.error({ id: row.id, err: err instanceof Error ? err.message : String(err) }, 'sweep_redemption_error');
    }
  }

  const winnerResults: Array<{ id: string } & SettlementOutcome> = [];
  for (const row of staleWinners) {
    try {
      const outcome = await executeInstantWinnerJob(row.id, true);
      await markPayoutJobResult('INSTANT_WINNER', row.id, outcome);
      winnerResults.push({ id: row.id, ...outcome });
    } catch (err) {
      errors += 1;
      log.error({ id: row.id, err: err instanceof Error ? err.message : String(err) }, 'sweep_winner_error');
    }
  }

  let paymentsConfirmed = 0;
  let paymentsFailed = 0;
  for (const payment of stalePayments) {
    try {
      if (payment.provider !== 'MTN' && payment.provider !== 'AIRTEL') {
        log.warn({ paymentId: payment.id, provider: payment.provider }, 'sweep_unknown_payment_provider');
        continue;
      }
      const liveStatus = payment.provider === 'MTN'
        ? await checkMtnCollectionStatus(payment.TransactionId)
        : await checkAirtelCollectionStatus(payment.TransactionId);
      if (liveStatus === 'PENDING') continue;

      const statusField = payment.featureType === 'VIDEO' ? 'videoSubscriptionStatus' : 'surveysubscriptionStatus';
      let transitioned = false;
      await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const guarded = await tx.payment.updateMany({
          where: { id: payment.id, status: 'PENDING' },
          data: { status: liveStatus },
        });
        if (guarded.count !== 1) return;
        transitioned = true;
        if (liveStatus === 'SUCCESSFUL' && (!payment.endDate || payment.endDate > new Date())) {
          await tx.appUser.update({
            where: { id: payment.userId },
            data: { [statusField]: 'ACTIVE', currentSubscriptionId: payment.id },
          });
        }
      });
      if (transitioned) {
        publishEvent(payment.userId, 'payment.status', {
          paymentId: payment.id,
          status: liveStatus,
          featureType: payment.featureType,
        }).catch(() => {});
        if (liveStatus === 'SUCCESSFUL') paymentsConfirmed += 1;
        else paymentsFailed += 1;
      }
    } catch (err) {
      errors += 1;
      log.error({ paymentId: payment.id, err: err instanceof Error ? err.message : String(err) }, 'sweep_payment_error');
    }
  }

  res.json({
    success: true,
    redemptionsChecked: redemptionResults.length,
    winnersChecked: winnerResults.length,
    paymentsConfirmed,
    paymentsFailed,
    errors,
  });
};
