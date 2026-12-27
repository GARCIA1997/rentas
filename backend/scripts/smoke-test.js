// Smoke test de integración: levanta el servidor contra una base real ya migrada y
// sembrada, y recorre el flujo crítico end-to-end. Corre en CI después de
// `prisma migrate deploy` + `db:seed`.
//
//   npm run test:smoke
//
// A diferencia de las pruebas unitarias, esto sí toca Postgres: verifica que el esquema,
// las migraciones, el seed y las rutas encajen entre sí.
import fs from 'node:fs';
import sharp from 'sharp';
import { app, prisma } from '../src/index.js';
import { processContractTerms } from '../src/services/contractLifecycleService.js';
import { addDays, mexicoToday } from '../src/utils/mexicoDate.js';
import { checkAccessAndTerms } from './access-and-terms.js';
import { deleteTestData } from './clean-up.js';
import { checkDeletions } from './deletions.js';
import { checkDepositSettlement } from './deposit-settlement.js';
import { checkHistoryProtection } from './history-protection.js';
import { checkPropertyTransfer } from './property-transfer.js';

const PORT = Number(process.env.SMOKE_PORT || 4599);
const BASE = `http://127.0.0.1:${PORT}`;

// Credenciales del admin sembrado. Deben coincidir con las que usó el seed; en CI ambas
// salen de las mismas variables de entorno.
const ADMIN = {
  phone: process.env.SEED_ADMIN_PHONE || '5550000000',
  password: process.env.SEED_ADMIN_PASSWORD || 'changeme-dev-only',
};

let passed = 0;
const failures = [];

const check = (name, condition, detail = '') => {
  if (condition) {
    passed += 1;
    console.log(`  ✔ ${name}`);
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.error(`  ✘ ${name}${detail ? ` — ${detail}` : ''}`);
  }
};

const api = async (path, { token, method = 'GET', body } = {}) => {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* respuesta no-JSON: se reporta con el status */
  }
  return { status: res.status, body: json, raw: text };
};

const isoDay = (date) => date.toISOString().slice(0, 10);

// Copia firmada y actas de entrega/devolución.
const checkContractRecords = async (token, tenantToken, contractId, propertyId) => {
  const upload = async (path, field, files, fields = {}) => {
    const form = new FormData();
    Object.entries(fields).forEach(([key, value]) => form.append(key, value));
    files.forEach((content) => form.append(field, new Blob([content]), 'archivo'));
    const res = await fetch(`${BASE}${path}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const photo = await sharp({ create: { width: 60, height: 90, channels: 3, background: '#357' } }).png().toBuffer();
  const handoverApi = (id, suffix = '', options = {}) => api(`/api/handovers/${id}${suffix}`, { token, ...options });

  console.log('\n▶ copia firmada');
  const copyPath = `/api/contracts/${contractId}/signed-copy`;
  check('rechaza un archivo que no es foto ni PDF', (await upload(copyPath, 'files', ['hola'])).status === 400);
  check('no mezcla PDF con fotos', (await upload(copyPath, 'files', ['%PDF-1.4', photo])).status === 400);
  check('guarda el PDF firmado', (await upload(copyPath, 'files', ['%PDF-1.4 uno'])).status === 201);
  check('lo reemplaza', (await upload(copyPath, 'files', ['%PDF-1.4 dos'])).status === 201);
  const mine = await api(`/api/me/contracts/${contractId}/signed-copy`, { token: tenantToken });
  check('el inquilino descarga su copia vigente', mine.raw === '%PDF-1.4 dos', mine.raw?.slice(0, 80));

  console.log('\n▶ entrega y devolución');
  const create = (id, type) => api(`/api/contracts/${id}/handovers`, { token, method: 'POST', body: { type } });
  const delivery = await create(contractId, 'ENTREGA');
  const id = delivery.body?.id;
  check('abre el acta de entrega', delivery.status === 201, delivery.raw?.slice(0, 200));
  check('sólo admite un acta de entrega', (await create(contractId, 'ENTREGA')).status === 400);
  check('no hay devolución con la entrega abierta', (await create(contractId, 'DEVOLUCION')).status === 400);
  const items = [{ name: 'Estufa <4 quemadores>', condition: 'GOOD', notes: '' }];
  const draft = { date: isoDay(mexicoToday()), keysCount: 2, items };
  const future = await handoverApi(id, '', { method: 'PUT', body: { ...draft, date: isoDay(addDays(mexicoToday(), 1)) } });
  check('rechaza una fecha futura', future.status === 400, `status ${future.status}`);
  const saved = await handoverApi(id, '', { method: 'PUT', body: draft });
  check('guarda el borrador', saved.body?.keysCount === 2 && saved.body?.items?.length === 1, saved.raw?.slice(0, 200));
  check('no se cierra sin fotos', (await handoverApi(id, '/close', { method: 'POST' })).status === 400);
  const added = await upload(`/api/handovers/${id}/photos`, 'file', [photo], { area: 'Cocina' });
  check('agrega una foto', added.status === 201, JSON.stringify(added.body));
  check('el inquilino no ve un borrador', (await api(`/api/me/handovers/${id}/pdf`, { token: tenantToken })).status === 404);
  check('se cierra', Boolean((await handoverApi(id, '/close', { method: 'POST' })).body?.closedAt));
  const frozen = await Promise.all([
    handoverApi(id, '', { method: 'PUT', body: draft }),
    handoverApi(id, '', { method: 'DELETE' }),
    handoverApi('photos', `/${added.body?.id}`, { method: 'DELETE' }),
    upload(`/api/handovers/${id}/photos`, 'file', [photo], { area: 'Cocina' }),
  ]);
  check('cerrada ya no cambia', frozen.every((r) => r.status === 400), frozen.map((r) => r.status).join(','));

  const forbidden = await api(`/api/handovers/${id}`, { token: tenantToken });
  check('el inquilino no entra por la ruta de administrador', forbidden.status === 403, `status ${forbidden.status}`);
  const giveBack = await create(contractId, 'DEVOLUCION');
  const compared = await handoverApi(giveBack.body?.id);
  check(
    'la devolución parte de lo entregado',
    compared.body?.items?.[0]?.name === items[0].name && compared.body.items[0].condition === null && compared.body.delivery?.photos?.length === 1,
    compared.raw?.slice(0, 200)
  );
  check('un borrador sí se elimina', (await handoverApi(giveBack.body?.id, '', { method: 'DELETE' })).status === 204);

  // Una renovación ya firmada hereda la entrega y es la que recibe la devolución.
  const source = await prisma.contract.findUnique({ where: { id: contractId } });
  const renewal = await prisma.contract.create({
    data: {
      tenantId: source.tenantId,
      propertyId,
      previousContractId: contractId,
      startDate: source.endDate,
      durationMonths: 12,
      paymentDay: 1,
      monthlyRent: 5000,
      depositAmount: 5000,
      templateUsed: source.templateUsed,
      signedAt: new Date(),
    },
  });
  const records = await api(`/api/contracts/${renewal.id}/records`, { token });
  check('la renovación hereda el acta de entrega', records.body?.delivery?.id === id, records.raw?.slice(0, 200));
  check('la devolución va en el contrato vigente', (await create(contractId, 'DEVOLUCION')).status === 400);
  check('la renovación acepta la devolución', (await create(renewal.id, 'DEVOLUCION')).status === 201);
};

// Cobranza completa sobre datos propios, que se borran al final aunque algo falle.
const checkCollections = async (token) => {
  const today = mexicoToday();
  const suffix = String(Date.now()).slice(-8);
  const phone = `99${suffix}`;
  const created = {};

  try {
    const property = await api('/api/properties', {
      token,
      method: 'POST',
      body: { name: `Smoke ${suffix}`, address: 'Calle 1', city: 'Villa de Álvarez, Colima', postalCode: '28970', propertyType: 'HOUSE', rentalPrice: 5000 },
    });
    created.propertyId = property.body?.id;
    const tenant = await api('/api/tenants', { token, method: 'POST', body: { fullName: 'Inquilino Smoke', phone } });
    created.tenantId = tenant.body?.id;

    const invite = await api('/api/invites', { token, method: 'POST', body: { role: 'INQUILINO', tenantId: created.tenantId } });
    const account = await api(`/api/invites/${invite.body?.token}/accept`, { method: 'POST', body: { password: 'smoke-test-1' } });
    created.userId = account.body?.user?.id;
    const tenantToken = account.body?.accessToken;
    check('el inquilino acepta su invitación', Boolean(tenantToken), account.raw?.slice(0, 200));

    const startDate = addDays(today, -40);
    const contract = await api('/api/contracts', {
      token,
      method: 'POST',
      body: {
        tenantId: created.tenantId,
        propertyId: created.propertyId,
        startDate: isoDay(startDate),
        durationMonths: 12,
        paymentDay: 1,
        monthlyRent: 5000,
        depositAmount: 5000,
        penaltyRules: { latePaymentPercentage: 5 },
      },
    });
    const contractId = contract.body?.id;
    const signed = await api(`/api/contracts/${contractId}/mark-signed`, { token, method: 'POST', body: {} });
    check('firmar genera el calendario de pagos', signed.status === 200, signed.raw?.slice(0, 200));

    const mine = async () => (await api('/api/me/payments', { token: tenantToken })).body ?? [];
    const rent = (await mine()).find((p) => p.paymentNumber === 1);
    const path = `/api/rent-payments/${rent?.id}`;

    console.log('\n▶ abonos');
    const partial = await api(`${path}/transactions`, { token, method: 'POST', body: { amount: 2000, method: 'EFECTIVO' } });
    check('un abono parcial no liquida', partial.body?.status === 'OVERDUE' && partial.body?.paidDate === null, partial.raw?.slice(0, 200));
    if (process.env.PUPPETEER_EXECUTABLE_PATH) {
      const receipt = await api(`/api/me/payments/${rent?.id}/receipt`, { token: tenantToken });
      check('el inquilino descarga el recibo de su abono', receipt.status === 200 && receipt.raw.startsWith('%PDF-'), receipt.raw?.slice(0, 200));
    }
    const unpaid = (await mine()).find((p) => Number(p.amountPaid) === 0);
    check('sin abonos no hay recibo', (await api(`/api/rent-payments/${unpaid?.id}/receipt`, { token })).status === 400);
    const over = await api(`${path}/transactions`, { token, method: 'POST', body: { amount: 3000.01, method: 'EFECTIVO' } });
    check('rechaza un abono mayor al saldo', over.status === 400, `status ${over.status}`);
    const legacy = await api(path, { token, method: 'PUT', body: { amountPaid: 5000 } });
    check('no se puede escribir amountPaid directo', legacy.status === 422, `status ${legacy.status}`);

    const race = await Promise.all(
      [1, 2].map(() => api(`${path}/transactions`, { token, method: 'POST', body: { amount: 2000, method: 'EFECTIVO' } }))
    );
    check('dos abonos simultáneos no rebasan el saldo', race.filter((r) => r.status === 201).length === 1);

    console.log('\n▶ comprobantes');
    const sendProof = async (content, type) => {
      const form = new FormData();
      form.append('amount', '1000');
      form.append('paidAt', isoDay(today));
      form.append('file', new Blob([content], { type }), 'comprobante');
      const res = await fetch(`${BASE}/api/me/payments/${rent.id}/proofs`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tenantToken}` },
        body: form,
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    };
    const fake = await sendProof('<script>alert(1)</script>', 'image/png');
    check('rechaza un archivo que no es imagen ni PDF', fake.status === 400, `status ${fake.status}`);
    const proof = await sendProof('%PDF-1.4 smoke', 'application/pdf');
    check('el inquilino envía su comprobante', proof.status === 201, JSON.stringify(proof.body));
    check('no admite dos comprobantes en revisión', (await sendProof('%PDF-1.4 smoke', 'application/pdf')).status === 400);
    const forbidden = await api(`/api/payment-proofs/${proof.body?.id}/approve`, { token: tenantToken, method: 'POST' });
    check('el inquilino no puede aprobarse', forbidden.status === 403, `status ${forbidden.status}`);
    const approved = await api(`/api/payment-proofs/${proof.body?.id}/approve`, { token, method: 'POST' });
    check('aprobar liquida el saldo', approved.body?.status === 'PAID' && Number(approved.body?.amountPaid) === 5000, approved.raw?.slice(0, 200));
    const again = await api(`/api/payment-proofs/${proof.body?.id}/approve`, { token, method: 'POST' });
    check('un comprobante no se aprueba dos veces', again.status === 400, `status ${again.status}`);

    console.log('\n▶ recargo por mora');
    const detail = await api(path, { token });
    check('sugiere el recargo por el retraso', Number(detail.body?.suggestedLateFee?.amount) === 500, JSON.stringify(detail.body?.suggestedLateFee));
    const fee = await api(`${path}/late-fee`, { token, method: 'POST', body: {} });
    check('genera el cobro aparte', fee.status === 201 && fee.body?.paymentType === 'EXTRA', fee.raw?.slice(0, 200));
    check('no cobra el recargo dos veces', (await api(`${path}/late-fee`, { token, method: 'POST', body: {} })).status === 400);

    console.log('\n▶ gastos');
    const expense = await api('/api/expenses', {
      token,
      method: 'POST',
      body: { propertyId: created.propertyId, category: 'MANTENIMIENTO', amount: 850.5, date: isoDay(today) },
    });
    check('registra un gasto', expense.status === 201, expense.raw?.slice(0, 200));
    const expenses = await api(`/api/expenses?propertyId=${created.propertyId}`, { token });
    check('lista los gastos de la propiedad', expenses.body?.length === 1 && Number(expenses.body[0].amount) === 850.5);
    check('el inquilino no ve los gastos', (await api('/api/expenses', { token: tenantToken })).status === 403);

    await checkContractRecords(token, tenantToken, contractId, created.propertyId);

    console.log('\n▶ contratos vencidos');
    await prisma.contract.update({ where: { id: contractId }, data: { endDate: today } });
    await processContractTerms();
    const lastDay = await api(`/api/contracts/${contractId}`, { token });
    check('sigue activo su último día', lastDay.body?.status === 'ACTIVE', lastDay.body?.status);
    await processContractTerms(addDays(today, 1));
    const ended = await api(`/api/contracts/${contractId}`, { token });
    check('expira al día siguiente', ended.body?.status === 'EXPIRED', ended.body?.status);
  } finally {
    await deleteTestData({ ...created, tenantIds: [created.tenantId].filter(Boolean) });
  }
};

const checkFurnishedContract = async (token) => {
  console.log('\n▶ casa amueblada');
  const suffix = String(Date.now()).slice(-8);
  const created = {};

  try {
    const property = await api('/api/properties', {
      token,
      method: 'POST',
      body: { name: `Amueblada ${suffix}`, address: 'Calle 2', city: 'Coahuayana de Hidalgo', postalCode: '60800', propertyType: 'HOUSE', rentalPrice: 9000 },
    });
    created.propertyId = property.body?.id;
    const tenant = await api('/api/tenants', { token, method: 'POST', body: { fullName: 'Inquilino Amueblada', phone: `98${suffix}` } });
    created.tenantId = tenant.body?.id;

    const terms = {
      startDate: isoDay(mexicoToday()),
      durationMonths: 12,
      paymentDay: 1,
      monthlyRent: 9000,
      depositAmount: 9000,
      isFurnished: true,
    };
    const parties = { tenantId: created.tenantId, propertyId: created.propertyId };
    const inventory = [{ name: 'Cama', quantity: 2, condition: 'Bueno', value: 4000 }];

    const warned = await api('/api/contracts/legal-check', { token, method: 'POST', body: { ...parties, ...terms } });
    check('avisa que falta separar la renta de los muebles', warned.body?.legalWarnings?.length === 1, warned.raw?.slice(0, 200));

    const noItems = await api('/api/contracts', { token, method: 'POST', body: { ...parties, ...terms } });
    check('exige inventario', noItems.status === 400 && noItems.body?.field === 'inventory', noItems.raw?.slice(0, 200));
    const wrongTemplate = await api('/api/contracts', {
      token,
      method: 'POST',
      body: { ...parties, ...terms, inventory, templateId: 'seed-template-casa' },
    });
    check('rechaza la plantilla sin muebles', wrongTemplate.body?.field === 'templateId', wrongTemplate.raw?.slice(0, 200));

    const contract = await api('/api/contracts', { token, method: 'POST', body: { ...parties, ...terms, inventory, furnitureRent: 1500 } });
    const path = `/api/contracts/${contract.body?.id}`;
    check('elige sola la plantilla amueblada', contract.body?.templateUsed === 'seed-template-amueblada', contract.raw?.slice(0, 200));

    const emptied = await api(path, { token, method: 'PUT', body: { ...terms, isFurnished: false, inventory: [] } });
    check(
      'quitar los muebles cambia la plantilla y borra el inventario',
      emptied.body?.templateUsed === 'seed-template-casa' && emptied.body?.inventory === null && emptied.body?.furnitureRent === null,
      emptied.raw?.slice(0, 200)
    );
    const refurnished = await api(path, { token, method: 'PUT', body: { ...terms, inventory, furnitureRent: 1500 } });
    check('se puede volver a amueblar', refurnished.body?.isFurnished === true, refurnished.raw?.slice(0, 200));

    // Sin Chromium: un archivo cualquiera hace de PDF firmado y no debe tocarse.
    const file = `uploads/contracts/${contract.body?.id}.pdf`;
    fs.mkdirSync('uploads/contracts', { recursive: true });
    fs.writeFileSync(file, 'firmado');
    await prisma.contract.update({ where: { id: contract.body?.id }, data: { documentUrl: `/${file}` } });
    await api(`${path}/mark-signed`, { token, method: 'POST', body: {} });
    const regenerated = await api(`${path}/generate-pdf`, { token, method: 'POST', body: {} });
    check('firmado, el PDF ya no se regenera', regenerated.status === 200 && fs.readFileSync(file, 'utf8') === 'firmado', regenerated.raw?.slice(0, 200));
    fs.rmSync(file);
  } finally {
    if (created.tenantId) {
      await prisma.rentPayment.deleteMany({ where: { tenantId: created.tenantId } });
      await prisma.contract.deleteMany({ where: { tenantId: created.tenantId } });
      await prisma.tenant.delete({ where: { id: created.tenantId } });
    }
    if (created.propertyId) await prisma.property.delete({ where: { id: created.propertyId } });
  }
};

const checkLegalProfile = async (token) => {
  console.log('\n▶ datos legales');
  const publicProfile = await api('/api/legal/profile');
  check('cualquiera puede leer al responsable', publicProfile.status === 200, `status ${publicProfile.status}`);
  const body = { responsibleName: 'Prueba', address: 'Calle 1', email: 'no-es-correo' };
  const anonymous = await api('/api/legal/profile', { method: 'PUT', body });
  check('sólo un administrador lo cambia', anonymous.status === 401, `status ${anonymous.status}`);
  const invalid = await api('/api/legal/profile', { token, method: 'PUT', body });
  check('rechaza un correo inválido', invalid.status === 422, `status ${invalid.status}`);
};

const main = async () => {
  const server = app.listen(PORT);
  await new Promise((resolve) => server.once('listening', resolve));

  try {
    console.log('\n▶ salud');
    const health = await api('/api/health');
    check('GET /api/health responde 200', health.status === 200, `status ${health.status}`);
    check('reporta status ok', health.body?.status === 'ok');

    console.log('\n▶ autenticación');
    const badLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { phone: ADMIN.phone, password: 'contraseña-incorrecta' },
    });
    check('rechaza credenciales inválidas', badLogin.status === 401, `status ${badLogin.status}`);

    const login = await api('/api/auth/login', { method: 'POST', body: ADMIN });
    check('acepta las credenciales del admin sembrado', login.status === 200, login.raw?.slice(0, 200));

    const token = login.body?.accessToken || login.body?.token;
    check('devuelve un token de acceso', Boolean(token));
    if (!token) throw new Error('sin token: no se puede continuar');

    console.log('\n▶ autorización');
    const noAuth = await api('/api/contracts');
    check('bloquea el acceso sin token', noAuth.status === 401, `status ${noAuth.status}`);

    console.log('\n▶ recursos principales');
    for (const path of ['/api/properties', '/api/tenants', '/api/representatives', '/api/contracts']) {
      const res = await api(path, { token });
      check(`GET ${path} devuelve una lista`, res.status === 200 && Array.isArray(res.body), `status ${res.status}`);
    }

    const stats = await api('/api/dashboard/stats', { token });
    check('GET /api/dashboard/stats responde 200', stats.status === 200, `status ${stats.status}`);

    await checkHistoryProtection({ api, check, token });
    await checkAccessAndTerms({ api, check, token });

    console.log('\n▶ plantillas de contrato');
    const templates = await api('/api/contract-templates', { token });
    check('hay plantillas sembradas', templates.status === 200 && templates.body?.length > 0);
    check(
      'las plantillas declaran a qué tipo de inmueble aplican',
      Array.isArray(templates.body) &&
        templates.body.some((t) => t.propertyType === 'HOUSE') &&
        templates.body.some((t) => t.propertyType === 'LOCAL'),
      'falta la plantilla de casa o la de local'
    );

    console.log('\n▶ renovaciones');
    const alerts = await api('/api/contracts/renewal-alerts', { token });
    check(
      'GET /api/contracts/renewal-alerts no colisiona con /:id',
      alerts.status === 200 && Array.isArray(alerts.body),
      `status ${alerts.status}`
    );

    await checkCollections(token);
    await checkDepositSettlement({ api, check, token, base: BASE });
    await checkPropertyTransfer({ api, check, token, base: BASE });
    await checkDeletions({ api, check, token, base: BASE });
    await checkFurnishedContract(token);
    await checkLegalProfile(token);

    console.log('\n▶ límite de intentos de acceso');
    const attempts = [];
    for (let i = 0; i < 6; i += 1) {
      const res = await api('/api/auth/login', { method: 'POST', body: { phone: '9000000000', password: 'incorrecta' } });
      attempts.push(res.status);
    }
    check('bloquea tras cinco fallos', attempts[4] === 401 && attempts[5] === 429, attempts.join(','));
  } finally {
    server.close();
  }

  console.log(`\n${failures.length === 0 ? '✅' : '❌'} ${passed} verificaciones pasaron, ${failures.length} fallaron`);
  if (failures.length > 0) {
    failures.forEach((f) => console.error(`   · ${f}`));
    process.exit(1);
  }
  process.exit(0);
};

main().catch((err) => {
  console.error('\n❌ El smoke test reventó:', err);
  process.exit(1);
});
