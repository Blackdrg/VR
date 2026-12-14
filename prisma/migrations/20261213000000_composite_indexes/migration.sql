-- Additive composite indexes for high-scale 5,000-store query performance
CREATE INDEX IF NOT EXISTS "QuestionLog_shopId_shopifyProductId_createdAt_idx"
  ON "QuestionLog" ("shopId", "shopifyProductId", "createdAt");

CREATE INDEX IF NOT EXISTS "AtcEvent_shopId_shopifyProductId_createdAt_idx"
  ON "AtcEvent" ("shopId", "shopifyProductId", "createdAt");
