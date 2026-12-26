-- Security & Financial Integrity Hardening Migration
-- 1. Enforce non-negative point balances at the database level
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'app_user_points_non_negative'
  ) THEN
    ALTER TABLE "AppUser"
      ADD CONSTRAINT "app_user_points_non_negative" CHECK ("points" >= 0);
  END IF;
END $$;

-- 2. Enforce at most one active PENDING payment per (userId, featureType)
CREATE UNIQUE INDEX IF NOT EXISTS "payment_one_pending_per_user_feature_idx"
  ON "Payment" ("userId", "featureType")
  WHERE status = 'PENDING';

-- 3. Scope idempotency keys per user instead of globally
DROP INDEX IF EXISTS "Payment_idempotencyKey_key";
CREATE UNIQUE INDEX IF NOT EXISTS "Payment_userId_idempotencyKey_key"
  ON "Payment" ("userId", "idempotencyKey");

DROP INDEX IF EXISTS "RewardRedemption_idempotencyKey_key";
CREATE UNIQUE INDEX IF NOT EXISTS "RewardRedemption_userId_idempotencyKey_key"
  ON "RewardRedemption" ("userId", "idempotencyKey");

-- 4. Prevent duplicate responses per (userId, questionId)
CREATE UNIQUE INDEX IF NOT EXISTS "Response_userId_questionId_key"
  ON "Response" ("userId", "questionId");

-- 5. Add missing composite indexes for hot queries
CREATE INDEX IF NOT EXISTS "VideoEvent_userId_eventType_idx"
  ON "VideoEvent" ("userId", "eventType");

CREATE INDEX IF NOT EXISTS "Payment_userId_featureType_status_endDate_idx"
  ON "Payment" ("userId", "featureType", "status", "endDate");

-- 6. Link Livestream.userId to AppUser (if no orphaned rows exist)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Livestream_userId_fkey'
  ) THEN
    ALTER TABLE "Livestream"
      ADD CONSTRAINT "Livestream_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "AppUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

-- 7. Drop unused duplicate enum
DROP TYPE IF EXISTS "surveysubscriptionStatus";
