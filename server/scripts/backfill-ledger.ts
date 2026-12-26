import { pathToFileURL } from 'node:url';
import type { PrismaClient } from '@prisma/client';
import { recordPointsCredit, reconcileLedger } from '../lib/ledger.ts';
import type { LedgerReconciliationReport, LedgerTxClient } from '../lib/ledger.ts';

const MAX_PG_INT4 = 2_147_483_647n;

export interface BackfillPrismaClient {
  appUser: Pick<PrismaClient['appUser'], 'findMany' | 'count'>;
  ledgerAccount: Pick<PrismaClient['ledgerAccount'], 'findMany'>;
  ledgerEntry: Pick<PrismaClient['ledgerEntry'], 'aggregate' | 'groupBy'>;
  $transaction: <T>(fn: (tx: LedgerTxClient) => Promise<T>, options?: { timeout?: number }) => Promise<T>;
}

export interface BackfillResult {
  usersScanned: number;
  backfilled: number;
  replayed: number;
  alreadyBalanced: number;
  negativeDrift: number;
  reconciliation: LedgerReconciliationReport;
}

export async function backfillOpeningBalances(
  prismaClient: BackfillPrismaClient,
  options: { batchSize?: number; dryRun?: boolean } = {},
): Promise<BackfillResult> {
  const batchSize = Math.min(Math.max(1, Math.trunc(options.batchSize ?? 200)), 1000);
  const dryRun = options.dryRun ?? false;

  let usersScanned = 0;
  let backfilled = 0;
  let replayed = 0;
  let alreadyBalanced = 0;
  let negativeDrift = 0;
  let cursorId: string | undefined;

  for (;;) {
    const users = await prismaClient.appUser.findMany({
      where: {
        deletedAt: null,
        points: { gt: 0 },
      },
      orderBy: { id: 'asc' },
      select: { id: true, points: true },
      take: batchSize,
      ...(cursorId ? { skip: 1, cursor: { id: cursorId } } : {}),
    });

    if (users.length === 0) break;
    usersScanned += users.length;
    cursorId = users[users.length - 1]?.id;

    const userIds = users.map((u) => u.id);
    const accounts = await prismaClient.ledgerAccount.findMany({
      where: {
        accountType: 'USER_POINTS',
        userId: { in: userIds },
      },
      select: { id: true, userId: true },
    });

    const accountIdByUserId = new Map<string, string>();
    for (const acc of accounts) {
      if (acc.userId) accountIdByUserId.set(acc.userId, acc.id);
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

    const balanceByAccountId = new Map<string, bigint>();
    for (const row of grouped) {
      const prev = balanceByAccountId.get(row.accountId) ?? 0n;
      const amt = BigInt(row._sum.amount ?? 0);
      balanceByAccountId.set(row.accountId, row.direction === 'CREDIT' ? prev + amt : prev - amt);
    }

    for (const user of users) {
      const accountId = accountIdByUserId.get(user.id);
      const currentLedgerBalance = accountId ? (balanceByAccountId.get(accountId) ?? 0n) : 0n;
      const delta = BigInt(user.points) - currentLedgerBalance;

      if (delta === 0n) {
        alreadyBalanced += 1;
        continue;
      }

      if (delta < 0n) {
        negativeDrift += 1;
        continue;
      }

      if (delta > MAX_PG_INT4) {
        throw new Error(`Opening balance delta exceeds PostgreSQL INT4 max: ${delta.toString()}`);
      }

      if (dryRun) {
        backfilled += 1;
        continue;
      }

      const credit = await prismaClient.$transaction(
        async (tx) =>
          recordPointsCredit(tx, {
            userId: user.id,
            points: Number(delta),
            entryType: 'ADJUSTMENT',
            referenceType: 'OpeningBalance',
            referenceId: user.id,
            idempotencyKey: `ledger:opening-balance:${user.id}`,
            description: 'Opening balance ledger backfill',
          }),
        { timeout: 30_000 },
      );

      if (credit.replayed) {
        replayed += 1;
      } else {
        backfilled += 1;
      }
    }

    if (users.length < batchSize) break;
  }

  const reconciliation = await reconcileLedger(
    prismaClient as unknown as Parameters<typeof reconcileLedger>[0],
    { sampleLimit: 5000 },
  );

  return {
    usersScanned,
    backfilled,
    replayed,
    alreadyBalanced,
    negativeDrift,
    reconciliation,
  };
}

async function runCli(): Promise<void> {
  await import('dotenv/config');
  const { default: prisma, disconnectPrisma } = await import('../lib/prisma.mjs');
  const dryRun = process.argv.includes('--dry-run');

  try {
    const result = await backfillOpeningBalances(prisma, { dryRun });
    console.log(
      JSON.stringify({
        dryRun,
        usersScanned: result.usersScanned,
        backfilled: result.backfilled,
        replayed: result.replayed,
        alreadyBalanced: result.alreadyBalanced,
        negativeDrift: result.negativeDrift,
        reconciliation: {
          balanced: result.reconciliation.balanced,
          globalBalanced: result.reconciliation.globalBalanced,
          totalDebits: result.reconciliation.totalDebits,
          totalCredits: result.reconciliation.totalCredits,
          totalAccounts: result.reconciliation.totalAccounts,
          accountsChecked: result.reconciliation.accountsChecked,
          truncated: result.reconciliation.truncated,
          discrepanciesCount: result.reconciliation.discrepancies.length,
        },
      }),
    );

    if (result.negativeDrift > 0) {
      process.exitCode = 1;
    } else if (!dryRun && !result.reconciliation.balanced) {
      process.exitCode = 1;
    }
  } finally {
    await disconnectPrisma();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
