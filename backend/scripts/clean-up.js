import { prisma } from '../src/db/prisma.js';

// La base ya no borra el historial en cascada, así que los datos de prueba se quitan en orden.
export const deleteTestData = async ({ propertyId, tenantIds = [], userId }) => {
  if (propertyId) {
    await prisma.paymentTransaction.deleteMany({ where: { payment: { propertyId } } });
    await prisma.rentPayment.deleteMany({ where: { propertyId } });
    await prisma.depositSettlement.deleteMany({ where: { contract: { propertyId } } });
    await prisma.handover.deleteMany({ where: { contract: { propertyId } } });
    await prisma.signedCopy.deleteMany({ where: { contract: { propertyId } } });
    await prisma.contractSignature.deleteMany({ where: { contract: { propertyId } } });
    await prisma.contract.deleteMany({ where: { propertyId } });
    await prisma.expense.deleteMany({ where: { propertyId } });
  }
  await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
  if (propertyId) await prisma.property.deleteMany({ where: { id: propertyId } });
  if (userId) await prisma.user.deleteMany({ where: { id: userId } });
};
