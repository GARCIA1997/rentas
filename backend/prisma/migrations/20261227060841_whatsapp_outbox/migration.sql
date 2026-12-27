-- CreateEnum
CREATE TYPE "WhatsAppMessageKind" AS ENUM ('PAYMENT_UPCOMING', 'PAYMENT_OVERDUE', 'PAYMENT_RECEIPT', 'CONTRACT_SIGNED', 'CONTRACT_EXPIRING', 'REPORT_UPDATE', 'TEST');

-- CreateEnum
CREATE TYPE "WhatsAppMessageStatus" AS ENUM ('QUEUED', 'SENDING', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'UNCONFIRMED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "WhatsAppSessionStatus" AS ENUM ('UNLINKED', 'PAIRING', 'CONNECTING', 'CONNECTED', 'LOGGED_OUT', 'BLOCKED');

-- CreateEnum
CREATE TYPE "WhatsAppCommand" AS ENUM ('LINK', 'UNLINK');

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "whatsappOptInAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "WhatsAppMessage" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT,
    "kind" "WhatsAppMessageKind" NOT NULL,
    "body" TEXT NOT NULL,
    "referenceId" TEXT,
    "hasDocument" BOOLEAN NOT NULL DEFAULT false,
    "phone" TEXT,
    "dedupeKey" TEXT NOT NULL,
    "status" "WhatsAppMessageStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "providerMessageId" TEXT,
    "lastError" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppSession" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "status" "WhatsAppSessionStatus" NOT NULL DEFAULT 'UNLINKED',
    "phone" TEXT,
    "qr" TEXT,
    "pairingCode" TEXT,
    "lastError" TEXT,
    "command" "WhatsAppCommand",
    "commandPhone" TEXT,
    "workerId" TEXT,
    "heartbeatAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppMessage_dedupeKey_key" ON "WhatsAppMessage"("dedupeKey");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppMessage_providerMessageId_key" ON "WhatsAppMessage"("providerMessageId");

-- CreateIndex
CREATE INDEX "WhatsAppMessage_status_nextAttemptAt_idx" ON "WhatsAppMessage"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "WhatsAppMessage_tenantId_idx" ON "WhatsAppMessage"("tenantId");

-- CreateIndex
CREATE INDEX "WhatsAppMessage_createdAt_idx" ON "WhatsAppMessage"("createdAt");

-- AddForeignKey
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
