// Verificaciones del smoke test sobre el historial de cobros: qué se puede borrar, qué
// contratos se pueden firmar y qué pasa con dos firmas simultáneas.
import { prisma } from '../src/index.js';

const HOUSE = {
  address: 'Calle 1',
  city: 'Villa de Álvarez, Colima',
  postalCode: '28970',
  propertyType: 'HOUSE',
  rentalPrice: 5000,
};

// Los pagos y contratos se borran primero: la base ya no los elimina en cascada.
const cleanUp = async ({ propertyId, tenantIds }) => {
  await prisma.rentPayment.deleteMany({ where: { propertyId } });
  await prisma.contract.deleteMany({ where: { propertyId } });
  await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
  await prisma.property.deleteMany({ where: { id: propertyId } });
};

export const checkHistoryProtection = async ({ api, check, token }) => {
  const post = (path, body = {}) => api(path, { token, method: 'POST', body });
  const remove = (path) => api(path, { token, method: 'DELETE' });
  const created = { propertyId: undefined, tenantIds: [] };

  const createTenant = async (fullName) => {
    const { body } = await post('/api/tenants', { fullName });
    created.tenantIds.push(body.id);
    return body.id;
  };
  const draft = async (tenantId, startDate, terms = {}) => {
    const { body } = await post('/api/contracts', {
      tenantId,
      propertyId: created.propertyId,
      startDate,
      durationMonths: 12,
      paymentDay: 1,
      monthlyRent: 5000,
      depositAmount: 5000,
      ...terms,
    });
    return body.id;
  };
  const sign = (id) => post(`/api/contracts/${id}/mark-signed`);

  try {
    created.propertyId = (await post('/api/properties', { ...HOUSE, name: `Historial ${Date.now()}` })).body.id;
    const first = await createTenant('Inquilino Uno');
    const second = await createTenant('Inquilino Dos');
    const year = new Date().getUTCFullYear();

    console.log('\n▶ firma de contratos');
    const contractId = await draft(first, `${year}-01-01`);
    const race = await Promise.all([sign(contractId), sign(contractId)]);
    const statuses = race.map((r) => r.status).sort().join(',');
    check('dos firmas simultáneas sólo cuentan una vez', statuses === '200,409', statuses);
    const payments = await prisma.rentPayment.groupBy({ by: ['paymentType'], where: { contractId }, _count: true });
    const countOf = (type) => payments.find((p) => p.paymentType === type)?._count;
    check('genera 12 rentas y un depósito', countOf('RENT') === 12 && countOf('DEPOSIT') === 1, JSON.stringify(payments));

    const overlapping = await draft(second, `${year}-06-01`);
    const rejected = await sign(overlapping);
    check('no firma dos contratos empalmados', rejected.status === 409, rejected.raw?.slice(0, 200));
    const next = await draft(second, `${year + 1}-02-01`);
    const nextSigned = await sign(next);
    check('sí firma uno que empieza después', nextSigned.status === 200, nextSigned.raw?.slice(0, 200));

    console.log('\n▶ borrados');
    const byProperty = await remove(`/api/properties/${created.propertyId}`);
    check('no borra una propiedad con contratos', byProperty.status === 409, `status ${byProperty.status}`);
    const byTenant = await remove(`/api/tenants/${first}`);
    check('no borra un inquilino con contratos', byTenant.status === 409, `status ${byTenant.status}`);
    const blocked = await prisma.property.delete({ where: { id: created.propertyId } }).catch((err) => err.code);
    check('la base también lo impide', blocked === 'P2003', String(blocked));

    await post(`/api/contracts/${contractId}/cancel`, { reason: 'Prueba' });
    const cancelled = await remove(`/api/contracts/${contractId}`);
    check('no borra un contrato cancelado', cancelled.status === 409, `status ${cancelled.status}`);
    const property = await api(`/api/properties/${created.propertyId}`, { token });
    check('la propiedad sigue ocupada si queda otro contrato', property.body?.status === 'OCUPADA', property.body?.status);

    const draftRemoved = await remove(`/api/contracts/${overlapping}`);
    check('sí borra un borrador', draftRemoved.status === 204, `status ${draftRemoved.status}`);
    const unused = await createTenant('Inquilino Sin Contrato');
    const unusedRemoved = await remove(`/api/tenants/${unused}`);
    check('sí borra un inquilino sin contratos', unusedRemoved.status === 204, `status ${unusedRemoved.status}`);
  } finally {
    await cleanUp(created);
  }
};
