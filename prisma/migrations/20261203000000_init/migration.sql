-- Enable pg_trgm for fuzzy FAQ cache matching
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "isOnline" BOOLEAN NOT NULL DEFAULT false,
    "scope" TEXT,
    "expires" TIMESTAMP(3),
    "accessToken" TEXT NOT NULL,
    "userId" BIGINT,
    "firstName" TEXT,
    "lastName" TEXT,
    "email" TEXT,
    "accountOwner" BOOLEAN NOT NULL DEFAULT false,
    "locale" TEXT,
    "collaborator" BOOLEAN DEFAULT false,
    "emailVerified" BOOLEAN DEFAULT false,
    "refreshToken" TEXT,
    "refreshTokenExpires" TIMESTAMP(3),

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shop" (
    "id" TEXT NOT NULL,
    "shopDomain" TEXT NOT NULL,
    "planTier" TEXT NOT NULL DEFAULT 'FREE',
    "monthlyQuestionCap" INTEGER NOT NULL DEFAULT 50,
    "monthlyQuestionsUsed" INTEGER NOT NULL DEFAULT 0,
    "billingCycleStart" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "supportEmail" TEXT,
    "reviewDismissed" BOOLEAN NOT NULL DEFAULT false,
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Shop_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WidgetConfig" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "headingText" TEXT NOT NULL DEFAULT 'Have a question about this product?',
    "placeholderText" TEXT NOT NULL DEFAULT 'Ask about sizing, shipping, returns...',
    "accentColor" TEXT NOT NULL DEFAULT '#111827',
    "borderRadiusPx" INTEGER NOT NULL DEFAULT 8,
    "quickChips" TEXT NOT NULL DEFAULT '["Shipping time?","Return policy?","Size & fit?"]',
    "customInstructions" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WidgetConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PolicyContext" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "shippingPolicy" TEXT,
    "refundPolicy" TEXT,
    "privacyPolicy" TEXT,
    "storePagesContext" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PolicyContext_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductContext" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "shopifyProductId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "descriptionText" TEXT NOT NULL,
    "variantsSummary" TEXT NOT NULL,
    "tags" TEXT,
    "metafieldsSummary" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductContext_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FaqCache" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "shopifyProductId" TEXT NOT NULL,
    "questionHash" TEXT NOT NULL,
    "originalQuestion" TEXT NOT NULL,
    "answerText" TEXT NOT NULL,
    "isMerchantEdited" BOOLEAN NOT NULL DEFAULT false,
    "hitCount" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FaqCache_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuestionLog" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "shopifyProductId" TEXT NOT NULL,
    "productTitle" TEXT,
    "questionText" TEXT NOT NULL,
    "answerText" TEXT NOT NULL,
    "wasCacheHit" BOOLEAN NOT NULL DEFAULT false,
    "wasFallback" BOOLEAN NOT NULL DEFAULT false,
    "helpfulVote" INTEGER,
    "latencyMs" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuestionLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AtcEvent" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "shopifyProductId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AtcEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Shop_shopDomain_key" ON "Shop"("shopDomain");

-- CreateIndex
CREATE UNIQUE INDEX "WidgetConfig_shopId_key" ON "WidgetConfig"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "PolicyContext_shopId_key" ON "PolicyContext"("shopId");

-- CreateIndex
CREATE INDEX "ProductContext_shopId_idx" ON "ProductContext"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductContext_shopId_shopifyProductId_key" ON "ProductContext"("shopId", "shopifyProductId");

-- CreateIndex
CREATE INDEX "FaqCache_shopId_shopifyProductId_idx" ON "FaqCache"("shopId", "shopifyProductId");

-- CreateIndex
CREATE UNIQUE INDEX "FaqCache_shopId_shopifyProductId_questionHash_key" ON "FaqCache"("shopId", "shopifyProductId", "questionHash");

-- CreateIndex
CREATE INDEX "FaqCache_originalQuestion_trgm_idx" ON "FaqCache" USING GIN (lower("originalQuestion") gin_trgm_ops);

-- CreateIndex
CREATE INDEX "QuestionLog_shopId_createdAt_idx" ON "QuestionLog"("shopId", "createdAt");

-- CreateIndex
CREATE INDEX "AtcEvent_shopId_createdAt_idx" ON "AtcEvent"("shopId", "createdAt");

-- AddForeignKey
ALTER TABLE "WidgetConfig" ADD CONSTRAINT "WidgetConfig_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyContext" ADD CONSTRAINT "PolicyContext_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductContext" ADD CONSTRAINT "ProductContext_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaqCache" ADD CONSTRAINT "FaqCache_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionLog" ADD CONSTRAINT "QuestionLog_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AtcEvent" ADD CONSTRAINT "AtcEvent_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;
