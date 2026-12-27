-- Casa amueblada: el contrato guarda si incluye mobiliario y qué parte de la renta le toca.
ALTER TABLE "Contract" ADD COLUMN "isFurnished" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "furnitureRent" DECIMAL(12,2);

ALTER TABLE "ContractTemplate" ADD COLUMN "isFurnished" BOOLEAN NOT NULL DEFAULT false;

-- Responsable de los datos personales que publica el aviso de privacidad. Una sola fila.
CREATE TABLE "LegalProfile" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "responsibleName" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LegalProfile_pkey" PRIMARY KEY ("id")
);
