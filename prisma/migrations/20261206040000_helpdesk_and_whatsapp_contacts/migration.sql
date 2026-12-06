-- AlterTable Conversation
ALTER TABLE "Conversation"
  ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN IF NOT EXISTS "externalTicketId" TEXT;

-- CreateTable HelpdeskConnection
CREATE TABLE IF NOT EXISTS "HelpdeskConnection" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "baseUrl" TEXT NOT NULL,
  "encryptedCredentials" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HelpdeskConnection_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "HelpdeskConnection_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "HelpdeskConnection_tenantId_key" ON "HelpdeskConnection"("tenantId");

-- CreateTable WhatsAppContact
CREATE TABLE IF NOT EXISTS "WhatsAppContact" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "waId" TEXT NOT NULL,
  "optedOut" BOOLEAN NOT NULL DEFAULT false,
  "lastInboundAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WhatsAppContact_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WhatsAppContact_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "WhatsAppContact_tenantId_waId_key" ON "WhatsAppContact"("tenantId", "waId");
