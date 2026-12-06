-- AlterTable Tenant for Billing/Dunning state machine
ALTER TABLE "Tenant"
  ADD COLUMN IF NOT EXISTS "graceEndsAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "overageEnabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable DeadLetterJob
CREATE TABLE IF NOT EXISTS "DeadLetterJob" (
  "id" TEXT NOT NULL,
  "queueName" TEXT NOT NULL,
  "taskName" TEXT NOT NULL,
  "tenantId" TEXT,
  "payload" JSONB NOT NULL,
  "error" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL,
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DeadLetterJob_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "DeadLetterJob_taskName_key" ON "DeadLetterJob"("taskName");
CREATE INDEX IF NOT EXISTS "DeadLetterJob_resolvedAt_createdAt_idx" ON "DeadLetterJob"("resolvedAt", "createdAt");
