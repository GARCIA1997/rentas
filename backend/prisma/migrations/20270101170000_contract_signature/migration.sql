-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "WhatsAppMessageKind" ADD VALUE 'SIGNATURE_REQUEST';
ALTER TYPE "WhatsAppMessageKind" ADD VALUE 'SIGNATURE_CODE';

-- CreateTable
CREATE TABLE "ContractSignature" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fileName" TEXT NOT NULL,
    "documentHash" TEXT NOT NULL,
    "landlordName" TEXT NOT NULL,
    "landlordSignature" JSONB NOT NULL,
    "landlordUserId" TEXT NOT NULL,
    "landlordAccount" TEXT NOT NULL,
    "landlordIp" TEXT NOT NULL,
    "landlordDevice" TEXT NOT NULL,
    "includeDeposit" BOOLEAN NOT NULL,
    "rentCredit" DECIMAL(12,2),
    "tenantName" TEXT NOT NULL,
    "tenantPhone" TEXT NOT NULL,
    "documentOpenedAt" TIMESTAMP(3),
    "code" TEXT,
    "codeSentAt" TIMESTAMP(3),
    "codeExpiresAt" TIMESTAMP(3),
    "codeAttempts" INTEGER NOT NULL DEFAULT 0,
    "codesSent" INTEGER NOT NULL DEFAULT 0,
    "signedAt" TIMESTAMP(3),
    "tenantSignature" JSONB,
    "tenantIp" TEXT,
    "tenantDevice" TEXT,
    "consentText" TEXT,
    "signedHash" TEXT,

    CONSTRAINT "ContractSignature_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ContractSignature_contractId_key" ON "ContractSignature"("contractId");

-- CreateIndex
CREATE UNIQUE INDEX "ContractSignature_token_key" ON "ContractSignature"("token");

-- AddForeignKey
ALTER TABLE "ContractSignature" ADD CONSTRAINT "ContractSignature_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

