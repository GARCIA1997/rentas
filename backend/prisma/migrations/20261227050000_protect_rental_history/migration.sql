-- El historial de cobros deja de borrarse en cascada.
ALTER TABLE "Contract" DROP CONSTRAINT "Contract_tenantId_fkey";
ALTER TABLE "Contract" DROP CONSTRAINT "Contract_propertyId_fkey";
ALTER TABLE "RentPayment" DROP CONSTRAINT "RentPayment_contractId_fkey";
ALTER TABLE "RentPayment" DROP CONSTRAINT "RentPayment_tenantId_fkey";
ALTER TABLE "RentPayment" DROP CONSTRAINT "RentPayment_propertyId_fkey";

ALTER TABLE "Contract" ADD CONSTRAINT "Contract_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RentPayment" ADD CONSTRAINT "RentPayment_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RentPayment" ADD CONSTRAINT "RentPayment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RentPayment" ADD CONSTRAINT "RentPayment_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Cobros que ya se duplicaron al firmar dos veces. No se borra ninguno: el original (el que
-- tiene dinero recibido o, si no, el más antiguo) conserva su número; los demás lo pierden y
-- quedan anotados para que el administrador los revise. Sin esto, el índice único fallaría.
WITH "ranked" AS (
  SELECT "id", ROW_NUMBER() OVER (
    PARTITION BY "contractId", "paymentType", "paymentNumber"
    ORDER BY ("amountPaid" > 0) DESC, "createdAt", "id"
  ) AS "position"
  FROM "RentPayment"
  WHERE "paymentNumber" IS NOT NULL
)
UPDATE "RentPayment" AS "payment"
SET "notes" = CONCAT_WS(E'\n', "payment"."notes", 'Posible cobro duplicado del pago ' || "payment"."paymentNumber" || ': revisar.'),
    "paymentNumber" = NULL
FROM "ranked"
WHERE "ranked"."id" = "payment"."id" AND "ranked"."position" > 1;

CREATE UNIQUE INDEX "RentPayment_contractId_paymentType_paymentNumber_key" ON "RentPayment"("contractId", "paymentType", "paymentNumber");
