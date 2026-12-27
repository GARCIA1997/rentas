-- AlterTable
ALTER TABLE "Contract" ADD COLUMN     "transferredFromId" TEXT;

-- AlterTable
ALTER TABLE "DepositSettlement" ADD COLUMN     "transferredAmount" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "Contract_transferredFromId_idx" ON "Contract"("transferredFromId");

-- AddForeignKey
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_transferredFromId_fkey" FOREIGN KEY ("transferredFromId") REFERENCES "Contract"("id") ON DELETE SET NULL ON UPDATE CASCADE;

