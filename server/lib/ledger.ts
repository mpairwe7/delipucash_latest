import crypto from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { withSpan } from './telemetry.ts';

export const SYSTEM_ACCOUNTS = {
  TREASURY: 'SYSTEM:TREASURY',
  ESCROW_WITHDRAWAL: 'SYSTEM:ESCROW_WITHDRAWAL',
  BURN_REDEEMED: 'SYSTEM:BURN_REDEEMED',
} as const;

export type LedgerAccountTypeValue =
  | 'SYSTEM_TREASURY'
  | 'USER_POINTS'
  | 'ESCROW_WITHDRAWAL'
  | 'BURN_REDEEMED';

export type LedgerEntryTypeValue =
  | 'CREDIT_SURVEY'
  | 'CREDIT_QUESTION'
  | 'CREDIT_DAILY_REWARD'
  | 'CREDIT_REWARD_QUESTION'
  | 'CREDIT_REFERRAL'
  | 'CREDIT_ADMIN'
  | 'HOLD_WITHDRAWAL'
  | 'SETTLE_WITHDRAWAL'
  | 'RELEASE_WITHDRAWAL'
  | 'INSTANT_PAYOUT_RECORD'
  | 'ADJUSTMENT';

export type LedgerDirection = 'DEBIT' | 'CREDIT';

export interface LedgerLegInput {
  accountCode: string;
  accountType: LedgerAccountTypeValue;
  userId?: string | null;
  direction: LedgerDirection;
  amount: number;
}

export interface PostLedgerTransactionInput {
  idempotencyKey: string;
  entryType: LedgerEntryTypeValue;
  referenceType: string;
  referenceId: string;
  description?: string | null;
  metadata?: Prisma.InputJsonValue;
  entries: LedgerLegInput[];
}

export class LedgerInvariantError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LedgerInvariantError';
  }
}

export type LedgerTxClient = Pick<
  Prisma.TransactionClient,
  'ledgerAccount' | 'ledgerTransaction' | 'ledgerEntry'
>;

const MAX_PG_INT4 = 2_147_483_647;

export function userPointsAccountCode(userId: string): string {
  return `USER:${userId}:POINTS`;
}

function assertPositiveSafeInt(amount: number, context: string): void {
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_PG_INT4) {
    throw new LedgerInvariantError(
      `${context}: amount must be an integer between 1 and ${MAX_PG_INT4}, got ${amount}`,
    );
  }
}

export async function ensureAccount(
  tx: LedgerTxClient,
  params: { code: string; accountType: LedgerAccountTypeValue; userId?: string | null },
) {
  return tx.ledgerAccount.upsert({
    where: { code: params.code },
    update: {},
    create: {
      id: crypto.randomUUID(),
      code: params.code,
      accountType: params.accountType,
      userId: params.userId ?? null,
      currency: 'PTS',
    },
  });
}

export async function postLedgerTransaction(
  tx: LedgerTxClient,
  input: PostLedgerTransactionInput,
): Promise<{ id: string; idempotencyKey: string; replayed: boolean }> {
  if (!input.idempotencyKey || input.idempotencyKey.trim().length === 0) {
    throw new LedgerInvariantError('Ledger idempotencyKey is required');
  }
  if (input.entries.length < 2) {
    throw new LedgerInvariantError('Double-entry transaction requires at least 2 entries');
  }

  let debitTotal = 0n;
  let creditTotal = 0n;
  for (const leg of input.entries) {
    assertPositiveSafeInt(leg.amount, `ledger leg ${leg.accountCode}`);
    if (leg.direction === 'DEBIT') {
      debitTotal += BigInt(leg.amount);
    } else if (leg.direction === 'CREDIT') {
      creditTotal += BigInt(leg.amount);
    } else {
      throw new LedgerInvariantError(`Invalid ledger direction: ${String(leg.direction)}`);
    }
  }

  if (debitTotal !== creditTotal) {
    throw new LedgerInvariantError(
      `Unbalanced ledger transaction (${input.idempotencyKey}): debits=${debitTotal.toString()} !== credits=${creditTotal.toString()}`,
    );
  }

  return withSpan(
    'ledger.post',
    {
      'ledger.entry_type': input.entryType,
      'ledger.reference_type': input.referenceType,
      'ledger.amount': debitTotal.toString(),
    },
    async (span) => {
      const existing = await tx.ledgerTransaction.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        select: { id: true, idempotencyKey: true },
      });
      if (existing) {
        span.setAttribute('ledger.replayed', true);
        return { id: existing.id, idempotencyKey: existing.idempotencyKey, replayed: true };
      }

      const accountIds = new Map<string, string>();
      for (const leg of input.entries) {
        if (!accountIds.has(leg.accountCode)) {
          const acc = await ensureAccount(tx, {
            code: leg.accountCode,
            accountType: leg.accountType,
            userId: leg.userId ?? null,
          });
          accountIds.set(leg.accountCode, acc.id);
        }
      }

      const txId = crypto.randomUUID();
      const created = await tx.ledgerTransaction.create({
        data: {
          id: txId,
          idempotencyKey: input.idempotencyKey,
          entryType: input.entryType,
          referenceType: input.referenceType,
          referenceId: input.referenceId,
          description: input.description ?? null,
          ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
          entries: {
            create: input.entries.map((leg) => {
              const accountId = accountIds.get(leg.accountCode);
              if (!accountId) {
                throw new LedgerInvariantError(`Missing resolved account id for ${leg.accountCode}`);
              }
              return {
                id: crypto.randomUUID(),
                accountId,
                direction: leg.direction,
                amount: leg.amount,
              };
            }),
          },
        },
        select: { id: true, idempotencyKey: true },
      });
      return { id: created.id, idempotencyKey: created.idempotencyKey, replayed: false };
    },
  );
}

export async function recordPointsCredit(
  tx: LedgerTxClient,
  params: {
    userId: string;
    points: number;
    entryType: LedgerEntryTypeValue;
    referenceType: string;
    referenceId: string;
    idempotencyKey: string;
    description?: string | null;
    metadata?: Prisma.InputJsonValue;
  },
) {
  return postLedgerTransaction(tx, {
    idempotencyKey: params.idempotencyKey,
    entryType: params.entryType,
    referenceType: params.referenceType,
    referenceId: params.referenceId,
    description: params.description,
    metadata: params.metadata,
    entries: [
      {
        accountCode: SYSTEM_ACCOUNTS.TREASURY,
        accountType: 'SYSTEM_TREASURY',
        direction: 'DEBIT',
        amount: params.points,
      },
      {
        accountCode: userPointsAccountCode(params.userId),
        accountType: 'USER_POINTS',
        userId: params.userId,
        direction: 'CREDIT',
        amount: params.points,
      },
    ],
  });
}

export async function recordWithdrawalHold(
  tx: LedgerTxClient,
  params: {
    userId: string;
    points: number;
    redemptionId: string;
    idempotencyKey?: string;
    metadata?: Prisma.InputJsonValue;
  },
) {
  return postLedgerTransaction(tx, {
    idempotencyKey: params.idempotencyKey ?? `withdrawal:hold:${params.redemptionId}`,
    entryType: 'HOLD_WITHDRAWAL',
    referenceType: 'RewardRedemption',
    referenceId: params.redemptionId,
    description: 'Points held in escrow for withdrawal',
    metadata: params.metadata,
    entries: [
      {
        accountCode: userPointsAccountCode(params.userId),
        accountType: 'USER_POINTS',
        userId: params.userId,
        direction: 'DEBIT',
        amount: params.points,
      },
      {
        accountCode: SYSTEM_ACCOUNTS.ESCROW_WITHDRAWAL,
        accountType: 'ESCROW_WITHDRAWAL',
        direction: 'CREDIT',
        amount: params.points,
      },
    ],
  });
}

export async function recordWithdrawalSettlement(
  tx: LedgerTxClient,
  params: {
    userId: string;
    points: number;
    redemptionId: string;
    transactionRef?: string | null;
  },
) {
  return postLedgerTransaction(tx, {
    idempotencyKey: `withdrawal:settle:${params.redemptionId}`,
    entryType: 'SETTLE_WITHDRAWAL',
    referenceType: 'RewardRedemption',
    referenceId: params.redemptionId,
    description: 'Withdrawal payout settled',
    metadata: {
      userId: params.userId,
      ...(params.transactionRef ? { transactionRef: params.transactionRef } : {}),
    },
    entries: [
      {
        accountCode: SYSTEM_ACCOUNTS.ESCROW_WITHDRAWAL,
        accountType: 'ESCROW_WITHDRAWAL',
        direction: 'DEBIT',
        amount: params.points,
      },
      {
        accountCode: SYSTEM_ACCOUNTS.BURN_REDEEMED,
        accountType: 'BURN_REDEEMED',
        direction: 'CREDIT',
        amount: params.points,
      },
    ],
  });
}

export async function recordWithdrawalRelease(
  tx: LedgerTxClient,
  params: {
    userId: string;
    points: number;
    redemptionId: string;
    reason?: string;
  },
) {
  return postLedgerTransaction(tx, {
    idempotencyKey: `withdrawal:release:${params.redemptionId}`,
    entryType: 'RELEASE_WITHDRAWAL',
    referenceType: 'RewardRedemption',
    referenceId: params.redemptionId,
    description: params.reason ?? 'Withdrawal escrow released after failure',
    entries: [
      {
        accountCode: SYSTEM_ACCOUNTS.ESCROW_WITHDRAWAL,
        accountType: 'ESCROW_WITHDRAWAL',
        direction: 'DEBIT',
        amount: params.points,
      },
      {
        accountCode: userPointsAccountCode(params.userId),
        accountType: 'USER_POINTS',
        userId: params.userId,
        direction: 'CREDIT',
        amount: params.points,
      },
    ],
  });
}

export async function recordPointsAdjustment(
  tx: LedgerTxClient,
  params: {
    userId: string;
    deltaPoints: number;
    adminId: string;
    reason: string;
    idempotencyKey: string;
  },
) {
  if (!Number.isSafeInteger(params.deltaPoints) || params.deltaPoints === 0) {
    throw new LedgerInvariantError('deltaPoints must be a non-zero safe integer');
  }
  const amount = Math.abs(params.deltaPoints);
  const isCredit = params.deltaPoints > 0;
  return postLedgerTransaction(tx, {
    idempotencyKey: params.idempotencyKey,
    entryType: 'ADJUSTMENT',
    referenceType: 'AdminAdjustment',
    referenceId: `${params.adminId}:${params.userId}`,
    description: params.reason,
    metadata: { adminId: params.adminId, deltaPoints: params.deltaPoints },
    entries: isCredit
      ? [
          {
            accountCode: SYSTEM_ACCOUNTS.TREASURY,
            accountType: 'SYSTEM_TREASURY',
            direction: 'DEBIT',
            amount,
          },
          {
            accountCode: userPointsAccountCode(params.userId),
            accountType: 'USER_POINTS',
            userId: params.userId,
            direction: 'CREDIT',
            amount,
          },
        ]
      : [
          {
            accountCode: userPointsAccountCode(params.userId),
            accountType: 'USER_POINTS',
            userId: params.userId,
            direction: 'DEBIT',
            amount,
          },
          {
            accountCode: SYSTEM_ACCOUNTS.TREASURY,
            accountType: 'SYSTEM_TREASURY',
            direction: 'CREDIT',
            amount,
          },
        ],
  });
}

export interface LedgerDiscrepancy {
  userId: string;
  accountCode: string;
  ledgerBalance: number;
  cachedPoints: number;
  delta: number;
  negativeBalance?: boolean;
}

export interface LedgerReconciliationReport {
  balanced: boolean;
  globalBalanced: boolean;
  totalDebits: number;
  totalCredits: number;
  totalAccounts: number;
  accountsChecked: number;
  truncated: boolean;
  discrepancies: LedgerDiscrepancy[];
}

export async function reconcileLedger(
  prismaClient: Pick<PrismaClient, 'ledgerAccount' | 'ledgerEntry' | 'appUser'>,
  options: { userId?: string; sampleLimit?: number } = {},
): Promise<LedgerReconciliationReport> {
  const sampleLimit = Math.min(Math.max(1, options.sampleLimit ?? 500), 5000);
  const userWhere = {
    deletedAt: null,
    ...(options.userId ? { id: options.userId } : {}),
  };

  const [debitAgg, creditAgg, users, totalAccounts] = await Promise.all([
    prismaClient.ledgerEntry.aggregate({
      where: { direction: 'DEBIT' },
      _sum: { amount: true },
    }),
    prismaClient.ledgerEntry.aggregate({
      where: { direction: 'CREDIT' },
      _sum: { amount: true },
    }),
    prismaClient.appUser.findMany({
      where: userWhere,
      orderBy: { id: 'asc' },
      select: { id: true, points: true },
      take: sampleLimit,
    }),
    prismaClient.appUser.count({ where: userWhere }),
  ]);

  const totalDebits = debitAgg._sum.amount ?? 0;
  const totalCredits = creditAgg._sum.amount ?? 0;
  const globalBalanced = totalDebits === totalCredits;

  const userIds = users.map((u) => u.id);
  const accounts =
    userIds.length > 0
      ? await prismaClient.ledgerAccount.findMany({
          where: {
            accountType: 'USER_POINTS',
            userId: { in: userIds },
          },
          select: { id: true, code: true, userId: true },
        })
      : [];

  const accountByUserId = new Map<string, { id: string; code: string }>();
  for (const acc of accounts) {
    if (acc.userId) accountByUserId.set(acc.userId, { id: acc.id, code: acc.code });
  }

  const accountIds = accounts.map((a) => a.id);
  const grouped =
    accountIds.length > 0
      ? await prismaClient.ledgerEntry.groupBy({
          by: ['accountId', 'direction'],
          where: { accountId: { in: accountIds } },
          _sum: { amount: true },
        })
      : [];

  const balanceMap = new Map<string, bigint>();
  for (const row of grouped) {
    const prev = balanceMap.get(row.accountId) ?? 0n;
    const amt = BigInt(row._sum.amount ?? 0);
    balanceMap.set(row.accountId, row.direction === 'CREDIT' ? prev + amt : prev - amt);
  }

  const discrepancies: LedgerDiscrepancy[] = [];
  for (const user of users) {
    const account = accountByUserId.get(user.id);
    const ledgerBalanceBig = account ? (balanceMap.get(account.id) ?? 0n) : 0n;
    const ledgerBalance = Number(ledgerBalanceBig);
    const cachedPoints = user.points;
    const isNegative = ledgerBalanceBig < 0n;
    if (ledgerBalanceBig !== BigInt(cachedPoints) || isNegative) {
      discrepancies.push({
        userId: user.id,
        accountCode: account?.code ?? userPointsAccountCode(user.id),
        ledgerBalance,
        cachedPoints,
        delta: cachedPoints - ledgerBalance,
        ...(isNegative ? { negativeBalance: true } : {}),
      });
    }
  }

  return {
    balanced: globalBalanced && discrepancies.length === 0,
    globalBalanced,
    totalDebits,
    totalCredits,
    totalAccounts,
    accountsChecked: users.length,
    truncated: totalAccounts > users.length,
    discrepancies,
  };
}
