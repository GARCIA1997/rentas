-- AlterEnum
ALTER TYPE "WhatsAppMessageKind" ADD VALUE 'PAYMENT_DUE';

-- AlterTable
ALTER TABLE "RentPayment" ADD COLUMN     "dueReminderSentAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "whatsappOptOutAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "WhatsAppSession" ALTER COLUMN "enabled" SET DEFAULT true;

-- Los envíos quedan encendidos también donde la fila ya existía. Sólo alcanza a inquilinos que
-- autorizaron y cuyo contrato tiene su copia con firmas.
UPDATE "WhatsAppSession" SET "enabled" = true;
