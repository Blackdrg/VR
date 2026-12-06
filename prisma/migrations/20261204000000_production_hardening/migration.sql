-- AlterTable
ALTER TABLE "Shop" ADD COLUMN "syncStatus" TEXT NOT NULL DEFAULT 'IDLE',
ADD COLUMN "policiesSyncedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ProductContext" ADD COLUMN "variantsJson" TEXT;

-- AlterTable
ALTER TABLE "QuestionLog" ADD COLUMN "inputTokens" INTEGER,
ADD COLUMN "outputTokens" INTEGER,
ADD COLUMN "model" TEXT;

-- CreateTable
CREATE TABLE "ProcessedWebhook" (
    "id" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "shopDomain" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProcessedWebhook_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProcessedWebhook_createdAt_idx" ON "ProcessedWebhook"("createdAt");
