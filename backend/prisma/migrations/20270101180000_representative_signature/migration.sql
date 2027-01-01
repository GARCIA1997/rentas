-- AlterTable
ALTER TABLE "ContractSignature" ADD COLUMN     "isLandlordSignatureSaved" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Representative" ADD COLUMN     "signature" JSONB;

