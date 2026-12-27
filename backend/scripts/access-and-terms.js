// Verificaciones del smoke test sobre contraseñas, sesiones, archivado, bitácora y término de
// los contratos (vencimiento, prórroga automática y renovación).
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import path from 'path';
import { prisma } from '../src/index.js';
import { processContractTerms } from '../src/services/contractLifecycleService.js';
import { purgeExpiredInePhotos } from '../src/services/ineRetentionService.js';
import { addMonths } from '../src/utils/contractTerm.js';
import { addDays, mexicoToday } from '../src/utils/mexicoDate.js';
import { deleteTestData } from './clean-up.js';

const isoDay = (date) => new Date(date).toISOString().slice(0, 10);

export const checkAccessAndTerms = async ({ api, check, token }) => {
  const today = mexicoToday();
  const post = (route, body = {}, as = token) => api(route, { token: as, method: 'POST', body });
  const put = (route, body, as = token) => api(route, { token: as, method: 'PUT', body });
  const created = { tenantIds: [] };
  const phone = `98${String(Date.now()).slice(-8)}`;

  const createProperty = async () =>
    (
      await post('/api/properties', {
        name: 'Accesos', address: 'Calle 2', city: 'Villa de Álvarez, Colima', postalCode: '28970', propertyType: 'HOUSE', rentalPrice: 4000,
      })
    ).body.id;
  const createContract = async (terms = {}) =>
    (
      await post('/api/contracts', {
        tenantId: created.tenantIds[0], propertyId: created.propertyId, startDate: '2026-01-01',
        durationMonths: 12, paymentDay: 1, monthlyRent: 4000, depositAmount: 0, ...terms,
      })
    ).body;
  const rentsOf = (contractId) =>
    prisma.rentPayment.findMany({ where: { contractId, paymentType: 'RENT' }, orderBy: { dueDate: 'asc' } });
  const statusOf = async (id) => (await prisma.contract.findUnique({ where: { id } })).status;

  try {
    created.propertyId = await createProperty();
    const tenant = await post('/api/tenants', { fullName: 'Inquilina Accesos', phone });
    const tenantId = tenant.body.id;
    created.tenantIds.push(tenantId);
    const invite = await post('/api/invites', { role: 'INQUILINO', tenantId });
    const account = await post(`/api/invites/${invite.body.token}/accept`, { password: 'primera-1' }, null);
    created.userId = account.body.user.id;
    const login = (password) => post('/api/auth/login', { phone, password }, null);
    const isIn = async (session) => (await api('/api/me/settings', { token: session })).status === 200;

    console.log('\n▶ contraseñas y sesiones');
    let session = account.body.accessToken;
    const wrong = await put('/api/me/password', { currentPassword: 'otra-cosa', newPassword: 'segunda-2' }, session);
    check('exige la contraseña actual', wrong.status === 400 && wrong.body.field === 'currentPassword', wrong.raw);
    const changed = await put('/api/me/password', { currentPassword: 'primera-1', newPassword: 'segunda-2' }, session);
    check('cambiarla cierra las demás sesiones', changed.status === 200 && !(await isIn(session)), `status ${changed.status}`);
    session = changed.body.accessToken;
    check('y conserva la actual', await isIn(session));

    const stale = await post(`/api/tenants/${tenantId}/password-reset`);
    const reset = await post(`/api/tenants/${tenantId}/password-reset`);
    const tokenOf = (res) => new URL(res.body.link).searchParams.get('token');
    check('un enlace nuevo anula el anterior', (await api(`/api/password-resets/${tokenOf(stale)}`)).status === 410);
    const uses = await Promise.all(
      [1, 2].map(() => post(`/api/password-resets/${tokenOf(reset)}`, { password: 'tercera-3' }, null))
    );
    check('el enlace sirve una sola vez', uses.map((r) => r.status).sort().join() === '200,410', uses.map((r) => r.status).join());
    check('la contraseña nueva funciona', (await login('tercera-3')).status === 200);
    check('un inquilino no puede crear enlaces', (await post(`/api/tenants/${tenantId}/password-reset`, {}, uses.find((r) => r.status === 200).body.accessToken)).status === 403);

    session = (await login('tercera-3')).body.accessToken;
    await put(`/api/tenants/${tenantId}/access`, { enabled: false });
    check('quitar el acceso corta la sesión abierta', !(await isIn(session)));
    check('y no deja volver a entrar', (await login('tercera-3')).status === 403);
    await put(`/api/tenants/${tenantId}/access`, { enabled: true });
    check('devolver el acceso deja entrar', (await login('tercera-3')).status === 200);

    console.log('\n▶ término de los contratos');
    const edited = await createContract();
    check('12 meses desde el 1 de enero terminan el 31 de diciembre', isoDay(edited.endDate) === '2026-12-31', edited.endDate);
    await prisma.contract.update({ where: { id: edited.id }, data: { documentUrl: '/uploads/contracts/viejo.pdf' } });
    await put(`/api/contracts/${edited.id}`, { startDate: '2026-01-01', durationMonths: 12, paymentDay: 1, monthlyRent: 4500, depositAmount: 0 });
    check('editar un borrador descarta su PDF', (await api(`/api/contracts/${edited.id}/pdf`, { token })).status === 404);
    await api(`/api/contracts/${edited.id}`, { token, method: 'DELETE' });

    // Terminó ayer: el siguiente periodo empieza hoy.
    const startDate = isoDay(addMonths(today, -12));
    const automatic = await createContract({ startDate, autoRenewal: true, paymentDay: today.getUTCDate() });
    await post(`/api/contracts/${automatic.id}/mark-signed`);
    await processContractTerms(today);
    await processContractTerms(today);
    let rents = await rentsOf(automatic.id);
    check('la prórroga genera una sola renta más', rents.length === 13 && rents[12].paymentNumber === 13, `${rents.length} rentas`);
    check('sigue activo', (await statusOf(automatic.id)) === 'ACTIVE');
    const nextMonth = addMonths(today, 1);
    await processContractTerms(addDays(nextMonth, -3));
    rents = await rentsOf(automatic.id);
    check('la del mes siguiente se genera días antes', rents.length === 14, `${rents.length} rentas`);

    const renewal = await post(`/api/contracts/${automatic.id}/renew`, { monthlyRent: 4300, durationMonths: 12 });
    check('un contrato prorrogado se puede renovar', renewal.status === 201, renewal.raw?.slice(0, 200));
    const renewalSigned = await post(`/api/contracts/${renewal.body.id}/mark-signed`, { includeDeposit: false });
    check('y su renovación se puede firmar', renewalSigned.status === 200, renewalSigned.raw?.slice(0, 200));
    await processContractTerms(addMonths(today, 3));
    check('al empezar la renovación, el anterior se cierra', (await statusOf(automatic.id)) === 'EXPIRED');
    check('sin generar más rentas', (await rentsOf(automatic.id)).length === 14);

    await prisma.paymentTransaction.deleteMany({ where: { payment: { propertyId: created.propertyId } } });
    await prisma.rentPayment.deleteMany({ where: { propertyId: created.propertyId } });
    await prisma.contract.deleteMany({ where: { propertyId: created.propertyId } });

    const old = await createContract({ startDate: isoDay(addMonths(today, -18)), autoRenewal: true });
    await post(`/api/contracts/${old.id}/mark-signed`);
    // Como los firmados antes: prórrogas por periodos iguales al plazo original.
    await prisma.contract.update({ where: { id: old.id }, data: { renewalPeriodMonths: 12 } });
    await processContractTerms(today);
    const extension = (await rentsOf(old.id)).slice(12);
    check(
      'una prórroga atrasada no inventa deudas viejas',
      extension.length >= 5 && extension.every((p) => p.dueDate >= addDays(today, -7)),
      `${extension.length} rentas`
    );
    const stopped = await post(`/api/contracts/${old.id}/stop-renewal`);
    check('se puede detener la renovación', stopped.body?.autoRenewal === false, stopped.raw?.slice(0, 200));
    await processContractTerms(addMonths(today, 13));
    check('y entonces termina en su fecha', (await statusOf(old.id)) === 'EXPIRED');

    console.log('\n▶ fotos del INE');
    const dir = path.join(process.cwd(), 'uploads', 'tenants', tenantId);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'front.jpg'), 'prueba');
    await prisma.tenant.update({ where: { id: tenantId }, data: { ineFrontUrl: `/uploads/tenants/${tenantId}/front.jpg` } });
    const { endDate } = await prisma.contract.findUnique({ where: { id: old.id } });
    const afterTerm = addDays(addMonths(endDate, 12), 2);
    await purgeExpiredInePhotos(12, afterTerm);
    check('no se borran si queda un adeudo', existsSync(dir));
    await prisma.rentPayment.deleteMany({ where: { contractId: old.id } });
    await purgeExpiredInePhotos(NaN, afterTerm);
    await purgeExpiredInePhotos(12, addMonths(endDate, 11));
    check('ni sin plazo configurado o antes de cumplirse', existsSync(dir));
    await purgeExpiredInePhotos(12, afterTerm);
    check('se borran al cumplirse el plazo', !existsSync(dir));

    console.log('\n▶ archivar');
    const archived = await post(`/api/properties/${created.propertyId}/archive`);
    check('archiva una propiedad con historial', archived.status === 200, archived.raw?.slice(0, 200));
    const has = async (route) => (await api(route, { token })).body.some(({ id }) => id === created.propertyId);
    check('sale de la lista y aparece en archivadas', !(await has('/api/properties')) && (await has('/api/properties?archived=true')));
    const onArchived = await post('/api/contracts', {
      tenantId, propertyId: created.propertyId, startDate: '2027-01-01', durationMonths: 12, paymentDay: 1, monthlyRent: 1, depositAmount: 0,
    });
    check('no admite contratos nuevos', onArchived.status === 409, `status ${onArchived.status}`);

    console.log('\n▶ bitácora');
    const { items } = (await api('/api/audit', { token })).body;
    const actions = new Set(items.map(({ action }) => action));
    check(
      'anota las operaciones delicadas',
      ['ACCESS_REVOKED', 'SIGNED', 'DELETED', 'RENEWAL_STOPPED', 'ARCHIVED', 'INE_PHOTOS_PURGED'].every((a) => actions.has(a)),
      [...actions].join()
    );
    const actorOf = (action) => items.find((item) => item.action === action)?.actorName;
    check('distingue a la persona del sistema', actorOf('ARCHIVED') !== 'Sistema' && actorOf('INE_PHOTOS_PURGED') === 'Sistema');

    const disposable = (await post('/api/tenants', { fullName: 'Inquilino Fugaz', phone: `97${phone.slice(2)}` })).body.id;
    const link = await post('/api/invites', { role: 'INQUILINO', tenantId: disposable });
    const leaving = await post(`/api/invites/${link.body.token}/accept`, { password: 'primera-1' }, null);
    await api(`/api/tenants/${disposable}`, { token, method: 'DELETE', body: { confirmation: 'Inquilino Fugaz' } });
    check('eliminar a un inquilino elimina su cuenta', !(await isIn(leaving.body.accessToken)));
  } finally {
    await deleteTestData(created);
  }
};
