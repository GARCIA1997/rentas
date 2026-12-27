/**
 * Candado que comparten la firma, la prórroga y la liquidación: bloquea la propiedad del contrato
 * y, en un cambio de propiedad, también la otra. Siempre en el mismo orden, para que dos
 * operaciones cruzadas no se bloqueen entre sí.
 */
export const lockProperties = (tx, contractId) => tx.$queryRaw`
  SELECT "id" FROM "Property"
  WHERE "id" IN (
    SELECT "propertyId" FROM "Contract"
    WHERE "id" = ${contractId}
      OR "transferredFromId" = ${contractId}
      OR "id" = (SELECT "transferredFromId" FROM "Contract" WHERE "id" = ${contractId})
  )
  ORDER BY "id"
  FOR UPDATE`;
