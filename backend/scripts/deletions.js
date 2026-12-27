import fs from 'node:fs';
import sharp from 'sharp';
import { prisma } from '../src/db/prisma.js';
import { uploadPath } from '../src/services/uploadStorage.js';
import { addMonths } from '../src/utils/contractTerm.js';
import { mexicoToday } from '../src/utils/mexicoDate.js';
import { deleteTestData } from './clean-up.js';

const isoDay = (date) => date.toISOString().slice(0, 10);

// Eliminar pagos, contratos e inquilinos con todo su historial, y el orden de las listas.
export const checkDeletions = async ({ api, check, token, base }) => {
  const suffix = String(Date.now()).slice(-8);
  const today = mexicoToday();
  const start = addMonths(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)), -2);
  const properties = [];
  const created = { tenantIds: [] };
  const get = (path) => api(path, { token });
  const post = (path, body = {}) => api(path, { token, method: 'POST', body });
  const remove = (path, confirmation) => api(path, { token, method: 'DELETE', ...(confirmation && { body: { confirmation } }) });
  const paymentsOf = (contractId, where) => prisma.rentPayment.findMany({ where: { contractId, ...where }, orderBy: { dueDate: 'asc' } });
  const statusOf = async (id) => (await prisma.property.findUnique({ where: { id } })).status;
  const upload = async (path, field, content, fields = {}, session = token) => {
    const form = new FormData();
    Object.entries(fields).forEach(([key, value]) => form.append(key, value));
    form.append(field, new Blob([content]), 'archivo');
    return fetch(`${base}${path}`, { method: 'POST', headers: { Authorization: `Bearer ${session}` }, body: form });
  };
  const createProperty = async (name) => {
    const { body } = await post('/api/properties', {
      name, address: 'Calle 5', city: 'Villa de Álvarez, Colima', postalCode: '28970', propertyType: 'HOUSE', rentalPrice: 5000,
    });
    properties.push(body.id);
    return body.id;
  };
  const createTenant = async (fullName, phone) => {
    const { body } = await post('/api/tenants', { fullName, ...(phone && { phone }) });
    created.tenantIds.push(body.id);
    return body.id;
  };
  const sign = async (tenantId, propertyId, terms = {}) => {
    const { body } = await post('/api/contracts', {
      tenantId, propertyId, startDate: isoDay(start), durationMonths: 12, paymentDay: 1, monthlyRent: 5000, depositAmount: 5000, ...terms,
    });
    const signed = await post(`/api/contracts/${body.id}/mark-signed`);
    if (signed.status !== 200) throw new Error(signed.raw);
    return body.id;
  };
  const closeReturn = async (contractId, photo) => {
    const { body } = await post(`/api/contracts/${contractId}/handovers`, { type: 'DEVOLUCION' });
    await upload(`/api/handovers/${body.id}/photos`, 'file', photo, { area: 'Sala' });
    await post(`/api/handovers/${body.id}/close`);
  };

  try {
    console.log('\n▶ orden alfabético');
    const ordered = [`Ángel ${suffix}`, `beatriz ${suffix}`, `Nuñez ${suffix}`, `Ñáñez ${suffix}`, `Ocampo ${suffix}`];
    for (const name of [3, 0, 4, 2, 1].map((i) => ordered[i])) {
      await createTenant(name);
      await createProperty(name);
    }
    const names = (list, key) => list.map((item) => item[key]).filter((name) => ordered.includes(name)).join();
    check('inquilinos en orden, con acentos y Ñ', names((await get('/api/tenants')).body, 'fullName') === ordered.join());
    check('propiedades en orden', names((await get('/api/properties')).body, 'name') === ordered.join());

    const photo = await sharp({ create: { width: 60, height: 60, channels: 3, background: '#357' } }).png().toBuffer();
    const [firstId, secondId, thirdId] = properties;
    const name = 'José Muñoz Prueba';
    const tenantId = await createTenant(name, `95${suffix}`);
    const invite = await post('/api/invites', { role: 'INQUILINO', tenantId });
    const account = await api(`/api/invites/${invite.body?.token}/accept`, { method: 'POST', body: { password: 'smoke-test-1' } });
    created.userId = account.body?.user?.id;
    const tenantToken = account.body?.accessToken;
    const contractId = await sign(tenantId, firstId);

    console.log('\n▶ eliminar pagos');
    const [rent, second] = await paymentsOf(contractId, { paymentType: 'RENT' });
    await prisma.contract.update({ where: { id: contractId }, data: { penaltyRules: { latePaymentPercentage: 5 } } });
    const fee = await post(`/api/rent-payments/${rent.id}/late-fee`);
    await upload(`/api/me/payments/${rent.id}/proofs`, 'file', photo, { amount: '100', paidAt: isoDay(today) }, tenantToken);
    const proof = await prisma.paymentProof.findFirst({ where: { paymentId: rent.id } });
    await post(`/api/payment-proofs/${proof.id}/approve`);
    await post(`/api/rent-payments/${fee.body.id}/mark-paid`, { paymentMethod: 'EFECTIVO' });

    const preview = await get(`/api/rent-payments/${rent.id}/deletion`);
    check('avisa cuánto dinero se borra', preview.body?.needsName && preview.body.collected === 100 + Number(fee.body.amountDue), preview.raw);
    check('no lo elimina sin el nombre', (await remove(`/api/rent-payments/${rent.id}`)).status === 400);
    const paymentRemoved = await remove(`/api/rent-payments/${rent.id}`, 'jose munoz prueba');
    check('elimina el pago con sus abonos', paymentRemoved.status === 204, paymentRemoved.raw);
    check('y su recargo', (await prisma.rentPayment.count({ where: { id: { in: [rent.id, fee.body.id] } } })) === 0);
    check('y el archivo del comprobante', !fs.existsSync(uploadPath('payment-proofs', proof.fileName)));
    check('uno sin abonos no pide el nombre', (await remove(`/api/rent-payments/${second.id}`)).status === 204);

    console.log('\n▶ eliminar contratos');
    const [deposit] = await paymentsOf(contractId, { paymentType: 'DEPOSIT' });
    await post(`/api/rent-payments/${deposit.id}/mark-paid`, { paymentMethod: 'EFECTIVO' });
    const moveDate = addMonths(start, 3);
    const { body: next } = await post('/api/contracts', {
      tenantId, propertyId: secondId, transferredFromId: contractId, startDate: isoDay(moveDate), durationMonths: 12, paymentDay: 1, monthlyRent: 5000, depositAmount: 5000,
    });
    const moved = await post(`/api/contracts/${next.id}/mark-signed`);
    check('firma el cambio de propiedad', moved.status === 200, moved.raw?.slice(0, 200));
    await upload(`/api/contracts/${contractId}/signed-copy`, 'files', '%PDF-1.4 uno');
    await closeReturn(contractId, photo);
    const settlementPath = `/api/contracts/${contractId}/deposit-settlement`;
    const { statement } = (await get(settlementPath)).body;
    for (const { paymentId } of statement.debts) await post(`/api/rent-payments/${paymentId}/mark-paid`, { paymentMethod: 'EFECTIVO' });
    const settled = await post(settlementPath, { deductions: [], expectedRefund: 0, transfersDeposit: true });
    check('traspasa el depósito', settled.status === 200 || settled.status === 201, settled.raw?.slice(0, 200));

    const settledDeposit = await remove(`/api/rent-payments/${deposit.id}`, name);
    check('no elimina un pago de la liquidación', settledDeposit.status === 409, settledDeposit.raw);
    const older = await remove(`/api/contracts/${contractId}`, name);
    check('primero va el contrato más nuevo', older.status === 409, older.raw);
    const linked = await remove(`/api/contracts/${next.id}`, name);
    check('no deja a medias un depósito traspasado', linked.status === 409 && linked.raw.includes('liquidación'), linked.raw);
    await api(settlementPath, { token, method: 'DELETE' });
    const contractPreview = (await get(`/api/contracts/${next.id}/deletion`)).body;
    check('dice qué propiedad queda libre y cuál no se reactiva', contractPreview.freedProperties.length === 1 && Boolean(contractPreview.endedProperty), JSON.stringify(contractPreview));
    const newest = await remove(`/api/contracts/${next.id}`, name);
    check('elimina el contrato firmado', newest.status === 204, newest.raw);
    check('libera su propiedad', (await statusOf(secondId)) === 'LIBRE');

    // Otro inquilino ya renta la propiedad: borrar el historial del anterior no la libera.
    const neighbor = 'Vecino Prueba';
    const neighborId = await createTenant(neighbor);
    await sign(neighborId, firstId, { startDate: isoDay(addMonths(start, 14)) });
    await prisma.property.update({ where: { id: firstId }, data: { status: 'OCUPADA' } });

    console.log('\n▶ eliminar inquilinos');
    const thirdContract = await sign(tenantId, thirdId);
    const [paid] = await paymentsOf(thirdContract, { paymentType: 'RENT' });
    await post(`/api/rent-payments/${paid.id}/mark-paid`, { paymentMethod: 'EFECTIVO' });
    const report = await api('/api/me/reports', { token: tenantToken, method: 'POST', body: { description: 'Fuga en la cocina' } });
    const { fileName: copy } = await prisma.signedCopy.findUnique({ where: { contractId } });
    const { fileName: picture } = await prisma.handoverPhoto.findFirst({ where: { handover: { contractId } } });
    const files = [uploadPath('signed-contracts', copy), uploadPath('handovers', picture), uploadPath('handovers', `thumb-${picture}`)];
    check('los archivos existen antes de eliminar', files.every((file) => fs.existsSync(file)));

    const tenantPreview = (await get(`/api/tenants/${tenantId}/deletion`)).body;
    check(
      'muestra todo lo que se va con el inquilino',
      tenantPreview.contracts === 2 && tenantPreview.activeContracts === 1 && tenantPreview.hasAccess && tenantPreview.reports === 1 && tenantPreview.handovers === 1,
      JSON.stringify(tenantPreview)
    );
    check('el inquilino no puede eliminarse ni ver esa cuenta', (await api(`/api/tenants/${tenantId}/deletion`, { token: tenantToken })).status === 403 && (await api(`/api/tenants/${tenantId}`, { token: tenantToken, method: 'DELETE', body: { confirmation: name } })).status === 403);
    check('rechaza otro nombre', (await remove(`/api/tenants/${tenantId}`, neighbor)).status === 400);
    const race = await Promise.all([remove(`/api/tenants/${tenantId}`, name), remove(`/api/tenants/${tenantId}`, name)]);
    check('dos toques lo eliminan una vez', race.map(({ status }) => status).sort().join() === '204,404', race.map(({ raw }) => raw).join(' | '));
    const left = await Promise.all([
      prisma.contract.count({ where: { tenantId } }),
      prisma.rentPayment.count({ where: { tenantId } }),
      prisma.maintenanceReport.count({ where: { id: report.body?.id } }),
      prisma.user.count({ where: { id: created.userId } }),
    ]);
    check('no queda nada suyo en la base', left.every((total) => total === 0), left.join());
    check('ni en los archivos', files.every((file) => !fs.existsSync(file)));
    check('su sesión abierta deja de servir', (await api('/api/me/tenant', { token: tenantToken })).status === 401);
    check('ni puede volver a entrar', (await api('/api/auth/login', { method: 'POST', body: { phone: `95${suffix}`, password: 'smoke-test-1' } })).status === 401);
    check('libera la propiedad que ocupaba', (await statusOf(thirdId)) === 'LIBRE');
    check('no libera la que renta otro inquilino', (await statusOf(firstId)) === 'OCUPADA');
    const log = await prisma.auditLog.findFirst({ where: { entityId: tenantId, action: 'DELETED' } });
    check('queda en la bitácora', log?.summary.includes(name) && log.summary.includes('2 contratos'), log?.summary);
  } finally {
    await prisma.paymentTransaction.deleteMany({ where: { payment: { propertyId: { in: properties } } } });
    for (const propertyId of properties) await deleteTestData({ propertyId });
    await deleteTestData(created);
  }
};
