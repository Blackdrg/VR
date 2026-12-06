-- AlterTable Tenant
ALTER TABLE "Tenant"
  ADD COLUMN IF NOT EXISTS "retentionDays" INTEGER NOT NULL DEFAULT 90,
  ADD COLUMN IF NOT EXISTS "hasTestedSandbox" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable KnowledgeChunk
CREATE TABLE IF NOT EXISTS "KnowledgeChunk" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "productId" TEXT,
  "source" TEXT NOT NULL,
  "sourceRef" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "KnowledgeChunk_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "KnowledgeChunk_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "KnowledgeChunk_tenantId_productId_source_idx"
  ON "KnowledgeChunk"("tenantId", "productId", "source");
