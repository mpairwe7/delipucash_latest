import type { RequestHandler } from 'express';
import prisma from '../lib/prisma.mjs';
import { reconcileLedger, userPointsAccountCode } from '../lib/ledger.ts';
import { isValidUuid } from '../lib/validation.ts';

interface LedgerEntryRow {
  id: string;
  direction: string;
  amount: number;
  createdAt: Date;
  transaction: {
    id: string;
    entryType: string;
    referenceType: string;
    referenceId: string;
    description: string | null;
  };
}

function parseBoundedInt(raw: unknown, fallback: number, min: number, max: number): number | null {
  if (raw === undefined || raw === '') return fallback;
  const str = typeof raw === 'string' ? raw.trim() : String(raw);
  if (!/^\d+$/.test(str)) return null;
  const num = Number(str);
  if (!Number.isSafeInteger(num) || num < min || num > max) return null;
  return num;
}

export const getMyLedgerEntries: RequestHandler = async (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ success: false, message: 'Authentication required' });
    return;
  }

  const page = parseBoundedInt(req.query.page, 1, 1, 1000);
  const limit = parseBoundedInt(req.query.limit, 25, 1, 100);
  if (page === null || limit === null) {
    res.status(400).json({ success: false, message: 'Invalid pagination parameters' });
    return;
  }

  const account = await prisma.ledgerAccount.findUnique({
    where: { code: userPointsAccountCode(userId) },
    select: { id: true, code: true, currency: true },
  });

  if (!account) {
    res.json({
      success: true,
      account: { code: userPointsAccountCode(userId), currency: 'PTS' },
      entries: [],
      pagination: { page, limit, total: 0, hasMore: false },
    });
    return;
  }

  const [entries, total] = await Promise.all([
    prisma.ledgerEntry.findMany({
      where: { accountId: account.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        direction: true,
        amount: true,
        createdAt: true,
        transaction: {
          select: {
            id: true,
            entryType: true,
            referenceType: true,
            referenceId: true,
            description: true,
          },
        },
      },
    }),
    prisma.ledgerEntry.count({ where: { accountId: account.id } }),
  ]);

  res.json({
    success: true,
    account: { code: account.code, currency: account.currency },
    entries: entries.map((e: LedgerEntryRow) => ({
      id: e.id,
      direction: e.direction,
      amount: e.amount,
      createdAt: e.createdAt.toISOString(),
      entryType: e.transaction.entryType,
      referenceType: e.transaction.referenceType,
      referenceId: e.transaction.referenceId,
      description: e.transaction.description,
      transactionId: e.transaction.id,
    })),
    pagination: { page, limit, total, hasMore: page * limit < total },
  });
};

export const getLedgerReconciliation: RequestHandler = async (req, res) => {
  const userIdParam = typeof req.query.userId === 'string' ? req.query.userId.trim() : undefined;
  if (userIdParam && !isValidUuid(userIdParam)) {
    res.status(400).json({ success: false, message: 'Invalid userId filter' });
    return;
  }

  const sampleLimit = parseBoundedInt(req.query.sampleLimit, 500, 1, 5000);
  if (sampleLimit === null) {
    res.status(400).json({ success: false, message: 'Invalid sampleLimit parameter' });
    return;
  }

  const report = await reconcileLedger(prisma, {
    ...(userIdParam ? { userId: userIdParam } : {}),
    sampleLimit,
  });

  res.json({
    success: true,
    ...report,
  });
};
