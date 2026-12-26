-- CreateEnum
CREATE TYPE "LedgerAccountType" AS ENUM ('SYSTEM_TREASURY', 'USER_POINTS', 'ESCROW_WITHDRAWAL', 'BURN_REDEEMED');

-- CreateEnum
CREATE TYPE "LedgerEntryType" AS ENUM (
  'CREDIT_SURVEY',
  'CREDIT_QUESTION',
  'CREDIT_DAILY_REWARD',
  'CREDIT_REWARD_QUESTION',
  'CREDIT_REFERRAL',
  'CREDIT_ADMIN',
  'HOLD_WITHDRAWAL',
  'SETTLE_WITHDRAWAL',
  'RELEASE_WITHDRAWAL',
  'INSTANT_PAYOUT_RECORD',
  'ADJUSTMENT'
);

-- CreateEnum
CREATE TYPE "PayoutJobKind" AS ENUM ('REDEMPTION', 'INSTANT_WINNER');

-- CreateEnum
CREATE TYPE "PayoutJobStatus" AS ENUM ('QUEUED', 'PROCESSING', 'COMPLETED', 'DEAD_LETTER');

-- AlterTable AppUser (Apple App Attest device key binding)
ALTER TABLE "AppUser"
  ADD COLUMN IF NOT EXISTS "appleAttestKeyId" TEXT,
  ADD COLUMN IF NOT EXISTS "appleAttestPublicKey" TEXT,
  ADD COLUMN IF NOT EXISTS "appleAttestSignCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "appleAttestVerifiedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "appleAttestEnvironment" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "AppUser_appleAttestKeyId_key" ON "AppUser"("appleAttestKeyId");

-- AlterTable RewardRedemption (exact pointsDebited, ledger link, durable queue metadata)
ALTER TABLE "RewardRedemption"
  ADD COLUMN IF NOT EXISTS "pointsDeducted" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "ledgerTxId" UUID,
  ADD COLUMN IF NOT EXISTS "attemptCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "nextRetryAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "lastAttemptAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "qstashMessageId" TEXT;

CREATE INDEX IF NOT EXISTS "RewardRedemption_status_nextRetryAt_idx" ON "RewardRedemption"("status", "nextRetryAt");

-- AlterTable InstantRewardWinner (durable queue metadata & ledger link)
ALTER TABLE "InstantRewardWinner"
  ADD COLUMN IF NOT EXISTS "attemptCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "nextRetryAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "lastAttemptAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "qstashMessageId" TEXT,
  ADD COLUMN IF NOT EXISTS "ledgerTxId" UUID;

CREATE INDEX IF NOT EXISTS "InstantRewardWinner_paymentStatus_nextRetryAt_idx" ON "InstantRewardWinner"("paymentStatus", "nextRetryAt");

-- CreateTable LedgerAccount
CREATE TABLE IF NOT EXISTS "LedgerAccount" (
  "id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "accountType" "LedgerAccountType" NOT NULL,
  "userId" UUID,
  "currency" TEXT NOT NULL DEFAULT 'PTS',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LedgerAccount_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LedgerAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "AppUser"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "LedgerAccount_code_key" ON "LedgerAccount"("code");
CREATE INDEX IF NOT EXISTS "LedgerAccount_userId_idx" ON "LedgerAccount"("userId");
CREATE INDEX IF NOT EXISTS "LedgerAccount_accountType_idx" ON "LedgerAccount"("accountType");

-- CreateTable LedgerTransaction
CREATE TABLE IF NOT EXISTS "LedgerTransaction" (
  "id" UUID NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "entryType" "LedgerEntryType" NOT NULL,
  "referenceType" TEXT NOT NULL,
  "referenceId" TEXT NOT NULL,
  "description" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LedgerTransaction_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "LedgerTransaction_idempotencyKey_key" ON "LedgerTransaction"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "LedgerTransaction_referenceType_referenceId_idx" ON "LedgerTransaction"("referenceType", "referenceId");
CREATE INDEX IF NOT EXISTS "LedgerTransaction_entryType_createdAt_idx" ON "LedgerTransaction"("entryType", "createdAt");

-- CreateTable LedgerEntry
CREATE TABLE IF NOT EXISTS "LedgerEntry" (
  "id" UUID NOT NULL,
  "transactionId" UUID NOT NULL,
  "accountId" UUID NOT NULL,
  "direction" TEXT NOT NULL,
  "amount" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LedgerEntry_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LedgerEntry_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "LedgerTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LedgerEntry_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "LedgerAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LedgerEntry_amount_positive" CHECK ("amount" > 0),
  CONSTRAINT "LedgerEntry_direction_valid" CHECK ("direction" IN ('DEBIT', 'CREDIT'))
);

CREATE INDEX IF NOT EXISTS "LedgerEntry_accountId_createdAt_idx" ON "LedgerEntry"("accountId", "createdAt");
CREATE INDEX IF NOT EXISTS "LedgerEntry_transactionId_idx" ON "LedgerEntry"("transactionId");

-- CreateTable PayoutJob
CREATE TABLE IF NOT EXISTS "PayoutJob" (
  "id" UUID NOT NULL,
  "kind" "PayoutJobKind" NOT NULL,
  "targetId" UUID NOT NULL,
  "status" "PayoutJobStatus" NOT NULL DEFAULT 'QUEUED',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 5,
  "scheduledFor" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastAttemptAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "lastError" TEXT,
  "qstashMessageId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PayoutJob_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PayoutJob_kind_targetId_key" ON "PayoutJob"("kind", "targetId");
CREATE INDEX IF NOT EXISTS "PayoutJob_status_scheduledFor_idx" ON "PayoutJob"("status", "scheduledFor");

-- Enforce strict append-only immutability on double-entry ledger tables
CREATE OR REPLACE FUNCTION prevent_ledger_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Ledger table % is append-only; % is prohibited', TG_TABLE_NAME, TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_ledger_tx_mutation ON "LedgerTransaction";
CREATE TRIGGER trg_prevent_ledger_tx_mutation
  BEFORE UPDATE OR DELETE ON "LedgerTransaction"
  FOR EACH ROW EXECUTE FUNCTION prevent_ledger_mutation();

DROP TRIGGER IF EXISTS trg_prevent_ledger_entry_mutation ON "LedgerEntry";
CREATE TRIGGER trg_prevent_ledger_entry_mutation
  BEFORE UPDATE OR DELETE ON "LedgerEntry"
  FOR EACH ROW EXECUTE FUNCTION prevent_ledger_mutation();

DROP TRIGGER IF EXISTS trg_prevent_ledger_tx_truncate ON "LedgerTransaction";
CREATE TRIGGER trg_prevent_ledger_tx_truncate
  BEFORE TRUNCATE ON "LedgerTransaction"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_ledger_mutation();

DROP TRIGGER IF EXISTS trg_prevent_ledger_entry_truncate ON "LedgerEntry";
CREATE TRIGGER trg_prevent_ledger_entry_truncate
  BEFORE TRUNCATE ON "LedgerEntry"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_ledger_mutation();
