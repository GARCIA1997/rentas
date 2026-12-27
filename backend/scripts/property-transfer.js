import sharp from 'sharp';
import { prisma } from '../src/db/prisma.js';
import { processContractTerms } from '../src/services/contractLifecycleService.js';
import { addMonths } from '../src/utils/contractTerm.js';
import { addDays, mexicoToday } from '../src/utils/mexicoDate.js';
import { deleteTestData } from './clean-up.js';

const isoDay = (date) => date.toISOString().slice(0, 10);

// Un inquilino se cambia de propiedad: contrato anterior, renta del mes y traspaso del depósito.
export const checkPropertyTransfer = async ({ api, check, token, base }) => {
  console.log('\n▶ cambio de propiedad');
  const suffix = String(Date.now()).slice(-8);
  const today = mexicoToday();
  const properties = [];
  const created = {};
  const post = (path, body = {}) => api(path, { token, method: 'POST', body });

  const closeReturn = async (contractId, date, deduction) => {
    const { body } = await post(`/api/contracts/${contractId}/handovers`, { type: 'DEVOLUCION' });
    const path = `/api/handovers/${body?.id}`;
    await api(path, { token, method: 'PUT', body: { date: isoDay(date), items: [], ...deduction } });
    const form = new FormData();
    form.append('area', 'Sala');
    form.append('file', new Blob([await sharp({ create: { width: 60, height: 60, channels: 3, background: '#357' } }).png().toBuffer()]), 'foto');
    await fetch(`${base}${path}/photos`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
    return post(`${path}/close`);
  };

  try {
    for (const name of ['Origen', 'Destino', 'Tercera']) {
      const { body } = await post('/api/properties', {
        name: `${name} ${suffix}`, address: 'Calle 4', city: 'Villa de Álvarez, Colima', postalCode: '28970', propertyType: 'HOUSE', rentalPrice: 5000,
      });
      properties.push(body.id);
    }
    const [fromId, toId, thirdId] = properties;
    const tenant = await post('/api/tenants', { fullName: 'Inquilino Cambio', phone: `96${suffix}` });
    created.tenantId = tenant.body?.id;
    const invite = await post('/api/invites', { role: 'INQUILINO', tenantId: created.tenantId });
    const account = await api(`/api/invites/${invite.body?.token}/accept`, { method: 'POST', body: { password: 'smoke-test-1' } });
    created.userId = account.body?.user?.id;
    const tenantToken = account.body?.accessToken;

    const start = addMonths(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)), -2);
    const terms = { tenantId: created.tenantId, paymentDay: 1, durationMonths: 12, monthlyRent: 6000, depositAmount: 6000 };
    const old = await post('/api/contracts', { ...terms, propertyId: fromId, startDate: isoDay(start) });
    const oldId = old.body?.id;
    await post(`/api/contracts/${oldId}/mark-signed`);
    const paymentsOf = (contractId, where) => prisma.rentPayment.findMany({ where: { contractId, ...where }, orderBy: { dueDate: 'asc' } });
    const oldRents = await paymentsOf(oldId, { paymentType: 'RENT' });
    const [deposit] = await paymentsOf(oldId, { paymentType: 'DEPOSIT' });
    for (const { id } of [...oldRents.slice(0, 2), deposit]) await post(`/api/rent-payments/${id}/mark-paid`, { paymentMethod: 'EFECTIVO' });

    // Se cambia el 16 del mes que entra: esa renta se cobra completa y parte se descuenta.
    const moveDate = addDays(addMonths(start, 3), 15);
    const next = { ...terms, propertyId: toId, monthlyRent: 5000, depositAmount: 8000, startDate: isoDay(moveDate), transferredFromId: oldId };
    check('rechaza la misma propiedad', (await post('/api/contracts', { ...next, propertyId: fromId })).status === 400);
    check('rechaza una fecha previa al contrato anterior', (await post('/api/contracts', { ...next, startDate: isoDay(start) })).status === 400);
    const twice = await Promise.all([post('/api/contracts', next), post('/api/contracts', { ...next, propertyId: thirdId })]);
    check('sólo admite un cambio a la vez', twice.map(({ status }) => status).sort().join() === '201,409', twice.map((r) => r.raw?.slice(0, 200)).join(' | '));
    const draft = twice.find(({ status }) => status === 201).body;
    const newId = draft.id;
    const newPropertyId = draft.propertyId;
    const untouched = await prisma.contract.findUnique({ where: { id: oldId } });
    check('el borrador no toca el contrato anterior', untouched.status === 'ACTIVE' && +untouched.endDate === +new Date(old.body.endDate));

    const april = addMonths(start, 3);
    const days = (addMonths(april, 1) - april) / 86400000;
    const credit = Math.round((600000 * (days - 15)) / days) / 100;
    const preview = await api(`/api/contracts/${newId}/transfer`, { token });
    check('calcula los días ya cobrados y las rentas que sobran', preview.body?.suggestedCredit === credit && preview.body.voidedRents === 8, preview.raw);
    check('el inquilino no ve esa cuenta', (await api(`/api/contracts/${newId}/transfer`, { token: tenantToken })).status === 403);

    const future = oldRents[5];
    await post(`/api/rent-payments/${future.id}/transactions`, { amount: 100, method: 'EFECTIVO' });
    check('no firma si una renta por eliminar tiene dinero', (await post(`/api/contracts/${newId}/mark-signed`)).status === 409);
    await api(`/api/rent-payments/${future.id}/transactions`, { token, method: 'DELETE' });

    const signs = await Promise.all([1, 2].map(() => post(`/api/contracts/${newId}/mark-signed`, { rentCredit: credit })));
    check('dos toques firman una sola vez', signs.map(({ status }) => status).sort().join() === '200,409', signs.map((r) => r.raw?.slice(0, 200)).join(' | '));
    const closed = await prisma.contract.findUnique({ where: { id: oldId }, include: { property: true } });
    check('el anterior termina el día previo y su propiedad sigue ocupada', +closed.endDate === +addDays(moveDate, -1) && closed.status === 'ACTIVE' && closed.property.status === 'OCUPADA');
    const kept = await paymentsOf(oldId, { paymentType: 'RENT' });
    check('conserva las rentas hasta el cambio y quita las demás', kept.length === 4 && kept.filter(({ status }) => status !== 'PAID').length === 2, `${kept.length}`);
    const newRents = await paymentsOf(newId, { paymentType: 'RENT' });
    check('descuenta la primera renta', newRents.length === 12 && Number(newRents[0].amountDue) === Math.round((5000 - credit) * 100) / 100 && Number(newRents[1].amountDue) === 5000);
    check('el depósito nuevo espera a la liquidación', (await paymentsOf(newId, { paymentType: 'DEPOSIT' })).length === 0);
    const portal = await api('/api/me/tenant', { token: tenantToken });
    check('el inquilino sigue en la propiedad anterior hasta el cambio', portal.body?.currentProperty?.id === fromId, portal.raw?.slice(0, 200));
    check('no se ofrece renovar el anterior', !(await api('/api/contracts/renewal-alerts', { token })).body.some(({ id }) => id === oldId));

    await processContractTerms(moveDate);
    check('al llegar la fecha el anterior se da por terminado', (await prisma.contract.findUnique({ where: { id: oldId } })).status === 'EXPIRED');

    console.log('\n▶ traspaso del depósito');
    await closeReturn(oldId, today, { depositDeduction: 500, deductionReason: 'Pintura' });
    const path = `/api/contracts/${oldId}/deposit-settlement`;
    const statement = (await api(path, { token })).body?.statement;
    check('ofrece pasar el depósito y cobra la renta hasta el cambio', statement?.transfer?.pending === 8000 && statement.debts.length === 2, JSON.stringify(statement));
    for (const { paymentId } of statement.debts) await post(`/api/rent-payments/${paymentId}/mark-paid`, { paymentMethod: 'EFECTIVO' });

    const deductions = statement.suggestedDeductions;
    const transfer = { deductions, expectedRefund: 0, transfersDeposit: true };
    const settled = await post(path, transfer);
    check('pasa lo que sobra tras los descuentos', Number(settled.body?.settlement?.transferredAmount) === 5500 && Number(settled.body.settlement.refundAmount) === 0, settled.raw?.slice(0, 300));
    const newDeposit = async () => (await paymentsOf(newId, { paymentType: 'DEPOSIT' }))[0];
    const funded = await newDeposit();
    check('sólo queda por cobrar la diferencia', Number(funded.amountDue) === 8000 && Number(funded.amountPaid) === 5500 && funded.status !== 'PAID');
    check('libera la propiedad anterior', (await prisma.property.findUnique({ where: { id: fromId } })).status === 'LIBRE');
    const pdf = await fetch(`${base}${path}/pdf`, { headers: { Authorization: `Bearer ${token}` } });
    check('genera el PDF de la liquidación', pdf.status === 200);

    check('se puede deshacer', (await api(path, { token, method: 'DELETE' })).status === 204);
    check('al deshacer, el depósito nuevo queda completo por cobrar', Number((await newDeposit()).amountPaid) === 0);
    const refunded = await post(path, { deductions, expectedRefund: 5500 });
    check('también se puede devolver y cobrar el nuevo completo', Number(refunded.body?.settlement?.refundAmount) === 5500 && Number((await newDeposit()).amountDue) === 8000);
    await api(path, { token, method: 'DELETE' });

    // Un depósito nuevo más chico: sobra dinero después de cubrirlo.
    await api(`/api/rent-payments/${funded.id}`, { token, method: 'PUT', body: { amountDue: 4000 } });
    const surplus = await post(path, { ...transfer, expectedRefund: 1500 });
    check('si el depósito nuevo es menor, devuelve la diferencia', Number(surplus.body?.settlement?.transferredAmount) === 4000 && Number(surplus.body.settlement.refundAmount) === 1500, surplus.raw?.slice(0, 300));
    check('el traspaso no se revierte por separado', (await api(`/api/rent-payments/${funded.id}/transactions`, { token, method: 'DELETE' })).status === 409);

    await closeReturn(newId, today, {});
    const newPath = `/api/contracts/${newId}/deposit-settlement`;
    const last = (await api(newPath, { token })).body?.statement;
    check('el depósito traspasado cuenta como recibido al salir', last?.depositHeld === 4000 && last.debts.length === 0, JSON.stringify(last));
    await post(newPath, { deductions: [], expectedRefund: 4000 });
    check('no deshace un traspaso que ya se liquidó', (await api(path, { token, method: 'DELETE' })).status === 409);
    const audited = await prisma.auditLog.count({ where: { entityId: oldId, action: 'TRANSFERRED' } });
    check('queda en la bitácora', audited === 1 && Boolean(newPropertyId));
  } finally {
    // El depósito traspasado liga pagos de una propiedad con la liquidación de otra.
    await prisma.paymentTransaction.deleteMany({ where: { payment: { propertyId: { in: properties } } } });
    for (const propertyId of properties) await deleteTestData({ propertyId });
    await deleteTestData({ tenantIds: [created.tenantId].filter(Boolean), userId: created.userId });
  }
};
