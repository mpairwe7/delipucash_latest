CREATE TABLE IF NOT EXISTS "SupportFaqRating" (
  "faqId" TEXT NOT NULL,
  "helpful" INTEGER NOT NULL DEFAULT 0,
  "notHelpful" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SupportFaqRating_pkey" PRIMARY KEY ("faqId"),
  CONSTRAINT "SupportFaqRating_helpful_non_negative" CHECK ("helpful" >= 0),
  CONSTRAINT "SupportFaqRating_notHelpful_non_negative" CHECK ("notHelpful" >= 0)
);

CREATE TABLE IF NOT EXISTS "SupportTicket" (
  "id" UUID NOT NULL,
  "userId" UUID,
  "idempotencyKey" TEXT,
  "subject" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "priority" TEXT NOT NULL DEFAULT 'medium',
  "status" TEXT NOT NULL DEFAULT 'open',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SupportTicket_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SupportTicket_userId_fkey" FOREIGN KEY ("userId") REFERENCES "AppUser"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "SupportTicket_idempotencyKey_key" ON "SupportTicket"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "SupportTicket_userId_createdAt_idx" ON "SupportTicket"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "SupportTicket_status_createdAt_idx" ON "SupportTicket"("status", "createdAt");

CREATE TABLE IF NOT EXISTS "SupportFeedback" (
  "id" UUID NOT NULL,
  "userId" UUID,
  "idempotencyKey" TEXT,
  "rating" INTEGER NOT NULL,
  "comment" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SupportFeedback_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SupportFeedback_userId_fkey" FOREIGN KEY ("userId") REFERENCES "AppUser"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "SupportFeedback_rating_range" CHECK ("rating" >= 1 AND "rating" <= 5)
);

CREATE UNIQUE INDEX IF NOT EXISTS "SupportFeedback_idempotencyKey_key" ON "SupportFeedback"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "SupportFeedback_userId_createdAt_idx" ON "SupportFeedback"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "SupportFeedback_category_createdAt_idx" ON "SupportFeedback"("category", "createdAt");
