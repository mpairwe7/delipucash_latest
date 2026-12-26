import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LedgerInvariantError,
  SYSTEM_ACCOUNTS,
  postLedgerTransaction,
  recordPointsCredit,
  recordWithdrawalHold,
  recordWithdrawalSettlement,
  recordWithdrawalRelease,
  recordPointsAdjustment,
  reconcileLedger,
  userPointsAccountCode,
} from '../lib/ledger.ts';
import type { LedgerTxClient } from '../lib/ledger.ts';
import { backfillOpeningBalances } from '../scripts/backfill-ledger.ts';
import type { BackfillPrismaClient } from '../scripts/backfill-ledger.ts';

interface MemAccount {
  id: string;
  code: string;
  accountType: string;
  userId: string | null;
  currency: string;
}

interface MemTx {
  id: string;
  idempotencyKey: string;
  entryType: string;
  referenceType: string;
  referenceId: string;
  description: string | null;
}

interface MemEntry {
  id: string;
  transactionId: string;
  accountId: string;
  direction: 'DEBIT' | 'CREDIT';
  amount: number;
}

function createInMemoryLedger(userPoints: Record<string, number>) {
  const accounts = new Map<string, MemAccount>();
  const txs = new Map<string, MemTx>();
  const entries: MemEntry[] = [];
  const stats = { createCalls: 0 };

  const txClient = {
    ledgerAccount: {
      async upsert({ where, create }: { where: { code: string }; create: MemAccount }) {
        const existing = accounts.get(where.code);
        if (existing) return existing;
        accounts.set(where.code, create);
        return create;
      },
    },
    ledgerTransaction: {
      async create({
        data,
      }: {
        data: MemTx & { entries: { create: Array<{ id: string; accountId: string; direction: 'DEBIT' | 'CREDIT'; amount: number }> } };
      }) {
        stats.createCalls += 1;
        if (txs.has(data.idempotencyKey)) {
          const err = new Error('Unique violation') as Error & { code: string };
          err.code = 'P2002';
          throw err;
        }
        const row: MemTx = {
          id: data.id,
          idempotencyKey: data.idempotencyKey,
          entryType: data.entryType,
          referenceType: data.referenceType,
          referenceId: data.referenceId,
          description: data.description,
        };
        txs.set(data.idempotencyKey, row);
        for (const e of data.entries.create) {
          entries.push({ ...e, transactionId: data.id });
        }
        return { id: row.id, idempotencyKey: row.idempotencyKey };
      },
      async findUnique({ where }: { where: { idempotencyKey: string } }) {
        const row = txs.get(where.idempotencyKey);
        return row ? { id: row.id, idempotencyKey: row.idempotencyKey } : null;
      },
    },
    ledgerEntry: {
      async aggregate({ where }: { where: { direction: string } }) {
        const sum = entries
          .filter((e) => e.direction === where.direction)
          .reduce((acc, e) => acc + e.amount, 0);
        return { _sum: { amount: sum } };
      },
      async groupBy({ where }: { where: { accountId: { in: string[] } } }) {
        const idSet = new Set(where.accountId.in);
        const buckets = new Map<string, { accountId: string; direction: string; amount: number }>();
        for (const e of entries) {
          if (!idSet.has(e.accountId)) continue;
          const k = `${e.accountId}:${e.direction}`;
          const prev = buckets.get(k) ?? { accountId: e.accountId, direction: e.direction, amount: 0 };
          prev.amount += e.amount;
          buckets.set(k, prev);
        }
        return [...buckets.values()].map((b) => ({
          accountId: b.accountId,
          direction: b.direction,
          _sum: { amount: b.amount },
        }));
      },
    },
    appUser: {},
  };

  const reconClient = {
    ledgerAccount: {
      async findMany({ where }: { where: { userId?: { in: string[] } } }) {
        const allowed = where.userId ? new Set(where.userId.in) : null;
        return [...accounts.values()]
          .filter((a) => a.accountType === 'USER_POINTS' && (!allowed || (a.userId !== null && allowed.has(a.userId))))
          .map((a) => ({
            id: a.id,
            code: a.code,
            userId: a.userId,
          }));
      },
    },
    ledgerEntry: txClient.ledgerEntry,
    appUser: {
      async findMany({
        where,
        take,
      }: {
        where: { id?: string };
        take: number;
      }) {
        return Object.entries(userPoints)
          .filter(([id]) => !where.id || id === where.id)
          .sort(([a], [b]) => a.localeCompare(b))
          .slice(0, take)
          .map(([id, points]) => ({ id, points }));
      },
      async count({ where }: { where: { id?: string } }) {
        return Object.keys(userPoints).filter((id) => !where.id || id === where.id).length;
      },
    },
  };

  return {
    tx: txClient as unknown as LedgerTxClient,
    recon: reconClient as unknown as Parameters<typeof reconcileLedger>[0],
    entries,
    txs,
    accounts,
    stats,
  };
}

test('postLedgerTransaction rejects unbalanced entries, single-leg entries, and non-positive amounts', async () => {
  const { tx } = createInMemoryLedger({});
  await assert.rejects(
    postLedgerTransaction(tx, {
      idempotencyKey: 'unbal-1',
      entryType: 'CREDIT_ADMIN',
      referenceType: 'Test',
      referenceId: '1',
      entries: [
        { accountCode: SYSTEM_ACCOUNTS.TREASURY, accountType: 'SYSTEM_TREASURY', direction: 'DEBIT', amount: 100 },
        { accountCode: userPointsAccountCode('u1'), accountType: 'USER_POINTS', userId: 'u1', direction: 'CREDIT', amount: 99 },
      ],
    }),
    LedgerInvariantError,
  );

  await assert.rejects(
    postLedgerTransaction(tx, {
      idempotencyKey: 'one-leg',
      entryType: 'CREDIT_ADMIN',
      referenceType: 'Test',
      referenceId: '1',
      entries: [
        { accountCode: SYSTEM_ACCOUNTS.TREASURY, accountType: 'SYSTEM_TREASURY', direction: 'DEBIT', amount: 50 },
      ],
    }),
    LedgerInvariantError,
  );

  await assert.rejects(
    postLedgerTransaction(tx, {
      idempotencyKey: 'zero-amt',
      entryType: 'CREDIT_ADMIN',
      referenceType: 'Test',
      referenceId: '1',
      entries: [
        { accountCode: SYSTEM_ACCOUNTS.TREASURY, accountType: 'SYSTEM_TREASURY', direction: 'DEBIT', amount: 0 },
        { accountCode: userPointsAccountCode('u1'), accountType: 'USER_POINTS', userId: 'u1', direction: 'CREDIT', amount: 0 },
      ],
    }),
    LedgerInvariantError,
  );
});

test('double-entry lifecycle (credit -> hold -> settle, credit -> hold -> release, replay) reconciles cleanly', async () => {
  const userPoints: Record<string, number> = { u1: 120 };
  const { tx, recon, entries, txs } = createInMemoryLedger(userPoints);

  const c1 = await recordPointsCredit(tx, {
    userId: 'u1',
    points: 200,
    entryType: 'CREDIT_SURVEY',
    referenceType: 'SurveyResponse',
    referenceId: 'sr-1',
    idempotencyKey: 'credit:sr-1',
  });
  assert.equal(c1.replayed, false);

  const replay = await recordPointsCredit(tx, {
    userId: 'u1',
    points: 200,
    entryType: 'CREDIT_SURVEY',
    referenceType: 'SurveyResponse',
    referenceId: 'sr-1',
    idempotencyKey: 'credit:sr-1',
  });
  assert.equal(replay.replayed, true);
  assert.equal(replay.id, c1.id);
  assert.equal(txs.size, 1);

  await recordWithdrawalHold(tx, { userId: 'u1', points: 80, redemptionId: 'red-1' });
  await recordWithdrawalSettlement(tx, { userId: 'u1', points: 80, redemptionId: 'red-1', transactionRef: 'mtn-1' });

  await recordWithdrawalHold(tx, { userId: 'u1', points: 50, redemptionId: 'red-2' });
  await recordWithdrawalRelease(tx, { userId: 'u1', points: 50, redemptionId: 'red-2', reason: 'provider_failed' });

  assert.equal(entries.length, 10);

  const okReport = await reconcileLedger(recon);
  assert.equal(okReport.balanced, true);
  assert.equal(okReport.globalBalanced, true);
  assert.equal(okReport.totalDebits, 460);
  assert.equal(okReport.totalCredits, 460);
  assert.equal(okReport.discrepancies.length, 0);

  await recordPointsAdjustment(tx, {
    userId: 'u1',
    deltaPoints: -20,
    adminId: 'admin-1',
    reason: 'Clawback',
    idempotencyKey: 'adj:1',
  });

  const driftReport = await reconcileLedger(recon);
  assert.equal(driftReport.globalBalanced, true);
  assert.equal(driftReport.balanced, false);
  assert.equal(driftReport.totalAccounts, 1);
  assert.equal(driftReport.truncated, false);
  assert.equal(driftReport.discrepancies[0]?.ledgerBalance, 100);
  assert.equal(driftReport.discrepancies[0]?.cachedPoints, 120);
  assert.equal(driftReport.discrepancies[0]?.delta, 20);
});

test('postLedgerTransaction rejects INT4 overflow and checks findUnique before create on replay', async () => {
  const { tx, txs, stats } = createInMemoryLedger({});
  await assert.rejects(
    postLedgerTransaction(tx, {
      idempotencyKey: 'int4-overflow',
      entryType: 'CREDIT_ADMIN',
      referenceType: 'Test',
      referenceId: '1',
      entries: [
        { accountCode: SYSTEM_ACCOUNTS.TREASURY, accountType: 'SYSTEM_TREASURY', direction: 'DEBIT', amount: 2_147_483_648 },
        { accountCode: userPointsAccountCode('u1'), accountType: 'USER_POINTS', userId: 'u1', direction: 'CREDIT', amount: 2_147_483_648 },
      ],
    }),
    LedgerInvariantError,
  );

  const first = await recordPointsCredit(tx, {
    userId: 'u1',
    points: 50,
    entryType: 'CREDIT_ADMIN',
    referenceType: 'Test',
    referenceId: 'r1',
    idempotencyKey: 'precheck-1',
  });
  const second = await recordPointsCredit(tx, {
    userId: 'u1',
    points: 50,
    entryType: 'CREDIT_ADMIN',
    referenceType: 'Test',
    referenceId: 'r1',
    idempotencyKey: 'precheck-1',
  });
  assert.equal(first.replayed, false);
  assert.equal(second.replayed, true);
  assert.equal(stats.createCalls, 1);
  assert.equal(txs.size, 1);
});

test('reconcileLedger detects unmigrated users with points, truncation, and negative balances', async () => {
  const userPoints: Record<string, number> = {
    'u-neg': -10,
    'u-unmigrated': 75,
  };
  const { tx, recon } = createInMemoryLedger(userPoints);

  await recordWithdrawalHold(tx, { userId: 'u-neg', points: 10, redemptionId: 'red-neg' });

  const fullReport = await reconcileLedger(recon);
  assert.equal(fullReport.balanced, false);
  assert.equal(fullReport.totalAccounts, 2);
  assert.equal(fullReport.truncated, false);
  const negEntry = fullReport.discrepancies.find((d) => d.userId === 'u-neg');
  assert.equal(negEntry?.negativeBalance, true);
  const unmigrated = fullReport.discrepancies.find((d) => d.userId === 'u-unmigrated');
  assert.equal(unmigrated?.ledgerBalance, 0);
  assert.equal(unmigrated?.cachedPoints, 75);
  assert.equal(unmigrated?.delta, 75);

  const limitedReport = await reconcileLedger(recon, { sampleLimit: 1 });
  assert.equal(limitedReport.accountsChecked, 1);
  assert.equal(limitedReport.totalAccounts, 2);
  assert.equal(limitedReport.truncated, true);
});

test('backfillOpeningBalances brings unmigrated users into balance and is idempotent on rerun', async () => {
  const userPoints: Record<string, number> = { 'u-legacy': 150 };
  const { tx, recon } = createInMemoryLedger(userPoints);

  const backfillClient = {
    appUser: {
      async findMany({
        where,
        take,
        skip = 0,
      }: {
        where: { deletedAt?: null; points?: { gt: number } };
        take: number;
        skip?: number;
      }) {
        const rows = Object.entries(userPoints)
          .filter(([, pts]) => (where.points?.gt !== undefined ? pts > where.points.gt : true))
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([id, points]) => ({ id, points }));
        return rows.slice(skip, skip + take);
      },
      async count() {
        return Object.keys(userPoints).length;
      },
    },
    ledgerAccount: recon.ledgerAccount,
    ledgerEntry: recon.ledgerEntry,
    async $transaction<T>(fn: (client: LedgerTxClient) => Promise<T>): Promise<T> {
      return fn(tx);
    },
  };

  const first = await backfillOpeningBalances(backfillClient as unknown as BackfillPrismaClient);
  assert.equal(first.usersScanned, 1);
  assert.equal(first.backfilled, 1);
  assert.equal(first.replayed, 0);
  assert.equal(first.alreadyBalanced, 0);
  assert.equal(first.negativeDrift, 0);
  assert.equal(first.reconciliation.balanced, true);
  assert.equal(first.reconciliation.discrepancies.length, 0);

  const second = await backfillOpeningBalances(backfillClient as unknown as BackfillPrismaClient);
  assert.equal(second.usersScanned, 1);
  assert.equal(second.backfilled, 0);
  assert.equal(second.alreadyBalanced, 1);
  assert.equal(second.negativeDrift, 0);
  assert.equal(second.reconciliation.balanced, true);
});
