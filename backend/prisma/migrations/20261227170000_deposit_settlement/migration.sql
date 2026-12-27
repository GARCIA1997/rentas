-- AlterEnum
ALTER TYPE "PaymentMethod" ADD VALUE 'DEPOSITO';

-- AlterTable
ALTER TABLE "PaymentTransaction" ADD COLUMN     "settlementId" TEXT;

-- AlterTable
ALTER TABLE "RentPayment" ADD COLUMN     "settlementId" TEXT;

-- CreateTable
CREATE TABLE "DepositSettlement" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "depositHeld" DECIMAL(12,2) NOT NULL,
    "appliedAmount" DECIMAL(12,2) NOT NULL,
    "refundAmount" DECIMAL(12,2) NOT NULL,
    "lines" JSONB NOT NULL,
    "refundedAt" TIMESTAMP(3),
    "refundMethod" "PaymentMethod",
    "refundNotes" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DepositSettlement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DepositSettlement_contractId_key" ON "DepositSettlement"("contractId");

-- CreateIndex
CREATE INDEX "PaymentTransaction_settlementId_idx" ON "PaymentTransaction"("settlementId");

-- CreateIndex
CREATE INDEX "RentPayment_settlementId_idx" ON "RentPayment"("settlementId");

-- AddForeignKey
ALTER TABLE "RentPayment" ADD CONSTRAINT "RentPayment_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "DepositSettlement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "DepositSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepositSettlement" ADD CONSTRAINT "DepositSettlement_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

