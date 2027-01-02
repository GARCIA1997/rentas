// Integración de la firma electrónica contra Postgres real, con PDFs reales y un proveedor de
// WhatsApp falso: no envía nada. Usa la base de DATABASE_URL y borra lo que crea. No correr contra
// producción.
//
//   npm run test:signature
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, PDFName } from 'pdf-lib';
import { app } from '../src/index.js';
import { prisma } from '../src/db/prisma.js';
import { closeBrowser } from '../src/services/pdfService.js';
import { acquireLease, getSession, releaseLease, updateSession } from '../src/whatsapp/session.js';
import { runOnce } from '../src/whatsapp/worker.js';
import { deleteTestData } from './clean-up.js';

if (process.env.NODE_ENV === 'production') throw new Error('Esta prueba no corre en producción');

const PORT = Number(process.env.SMOKE_PORT || 4597);
const BASE = `http://127.0.0.1:${PORT}/api`;
const PHONE = '3120000002';
const NIGHT = new Date('2027-03-02T05:00:00Z'); // 23:00 en México
const MORNING = new Date('2027-03-02T16:00:00Z');
const STROKES = [Array.from({ length: 40 }, (_, i) => [100 + i * 18, Math.round(200 + 120 * Math.sin(i / 2))])];

const sent = [];
let ids = 0;
const provider = {
  isReady: () => true,
  newMessageId: () => `firma-${process.pid}-${ids++}`,
  send: async (message) => void sent.push(message),
};
const drain = async (now = MORNING) => {
  const results = [];
  for (;;) {
    const { result } = await runOnce(provider, { now });
    if (!result) return results;
    results.push(result);
  }
};

const step = async (name, run) => {
  await run();
  console.log(`  ✔ ${name}`);
};

const sha256 = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');
const filesIn = (folder) => {
  const dir = path.join(process.cwd(), 'uploads', folder);
  return fs.existsSync(dir) ? fs.readdirSync(dir).length : 0;
};

const server = app.listen(PORT);
const created = { tenantIds: [] };

const main = async () => {
  const request = async (route, { method = 'GET', body, token = created.token } = {}) => {
    const res = await fetch(`${BASE}${route}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      ...(body && { body: JSON.stringify(body) }),
    });
    const bytes = Buffer.from(await res.arrayBuffer());
    const isJson = res.headers.get('content-type')?.includes('json');
    return { status: res.status, bytes, body: isJson ? JSON.parse(bytes) : null };
  };
  const visit = (route, options) => request(route, { token: null, ...options });
  const post = (route, body = {}) => request(route, { method: 'POST', body });

  await prisma.whatsAppMessage.deleteMany({});
  await getSession();
  await updateSession({ enabled: false, status: 'UNLINKED', workerId: null, heartbeatAt: null, command: null });

  const login = await visit('/auth/login', {
    method: 'POST',
    body: { phone: process.env.SEED_ADMIN_PHONE || '5550000000', password: process.env.SEED_ADMIN_PASSWORD || 'changeme-dev-only' },
  });
  created.token = login.body.accessToken;
  const admin = login.body.user;

  const property = await prisma.property.create({
    data: { ownerId: admin.id, name: 'Casa Firma', address: 'Calle 2', city: 'Villa de Álvarez, Colima', postalCode: '28970', propertyType: 'HOUSE', rentalPrice: 5000 },
  });
  created.propertyId = property.id;
  const tenant = await prisma.tenant.create({ data: { fullName: 'Ana Firma <b>', phone: PHONE } });
  created.tenantIds.push(tenant.id);
  const representative = await prisma.representative.create({ data: { fullName: 'Rosa Arrendadora', createdBy: admin.id } });
  created.representativeId = representative.id;

  const startDate = new Date().toISOString().slice(0, 10);
  const terms = { startDate, durationMonths: 12, paymentDay: 5, monthlyRent: 5000, depositAmount: 5000 };
  const draft = async (extra) => (await post('/contracts', { tenantId: tenant.id, propertyId: property.id, representativeId: representative.id, ...terms, ...extra })).body.id;
  const contractId = await draft();
  const route = `/contracts/${contractId}/signature`;
  const send = (extra) => post(route, { strokes: STROKES, ...extra });
  const row = () => prisma.contractSignature.findUnique({ where: { contractId } });
  const tokenOf = (link) => new URL(link).searchParams.get('token');

  console.log('\n▶ enviar a firma');
  await step('exige administrador y WhatsApp conectado', async () => {
    assert.equal((await visit(route)).status, 401);
    assert.match((await request(route)).body.blockers[0], /WhatsApp no está conectado/);
    assert.equal((await send()).status, 409);
  });
  await acquireLease('firma');
  await updateSession({ status: 'CONNECTED', enabled: true });
  await step('exige el trazo del arrendador y un representante', async () => {
    assert.equal((await send({ strokes: [[[1, 1]]] })).status, 422);
    const other = await draft({ representativeId: undefined });
    assert.match((await post(`/contracts/${other}/signature`, { strokes: STROKES })).body.error, /representante/);
    await request(`/contracts/${other}`, { method: 'DELETE' });
  });

  await step('guarda la firma del representante y la usa sin volver a trazarla', async () => {
    const save = (signature) =>
      request(`/representatives/${representative.id}`, { method: 'PUT', body: { fullName: representative.fullName, signature } });
    assert.equal((await send({ strokes: undefined })).status, 422);
    assert.equal((await save([[[1, 1]]])).status, 422);
    assert.deepEqual((await save(STROKES)).body.signature, STROKES);
    assert.deepEqual((await save(undefined)).body.signature, STROKES);
    assert.equal((await send({ strokes: undefined })).status, 201);
    const sentSignature = await row();
    assert.deepEqual(sentSignature.landlordSignature, STROKES);
    assert.equal(sentSignature.isLandlordSignatureSaved, true);
    assert.equal((await request(route, { method: 'DELETE' })).status, 204);
    assert.equal((await save(null)).body.signature, null);
    const actions = await prisma.auditLog.findMany({ where: { entityId: representative.id }, select: { action: true } });
    assert.deepEqual(actions.map(({ action }) => action).sort(), ['SIGNATURE_REMOVED', 'SIGNATURE_SAVED']);
  });

  let token;
  await step('sin autorización de avisos crea el enlace pero no manda WhatsApp', async () => {
    const { status, body } = await send();
    assert.equal(status, 201, JSON.stringify(body));
    assert.equal(body.whatsappQueued, false);
    assert.equal((await post(`${route}/resend`)).status, 409);
    token = tokenOf(body.request.link);
  });
  await step('mientras espera no se edita, no se regenera el PDF ni se envía dos veces', async () => {
    assert.equal((await post(`/contracts/${contractId}/generate-pdf`)).status, 409);
    assert.equal((await send()).status, 409);
    assert.equal((await request(`/contracts/${contractId}`, { method: 'PUT', body: { ...terms, monthlyRent: 9000 } })).status, 409);
  });
  await step('cancelar anula el enlace y borra el archivo', async () => {
    const before = filesIn('contract-signatures');
    assert.equal((await request(route, { method: 'DELETE' })).status, 204);
    assert.equal((await visit(`/signatures/${token}`)).status, 410);
    assert.equal(filesIn('contract-signatures'), before - 1);
  });
  await step('con autorización el enlace sale por WhatsApp, en horario', async () => {
    await prisma.tenant.update({ where: { id: tenant.id }, data: { whatsappOptInAt: new Date() } });
    const { body } = await send();
    assert.equal(body.whatsappQueued, true);
    token = tokenOf(body.request.link);
    assert.deepEqual(await drain(NIGHT), []);
    assert.deepEqual(await drain(), ['SENT']);
    assert.ok(sent.at(-1).text.includes(body.request.link));
  });

  console.log('\n▶ leer y confirmar');
  let original;
  await step('la página pública no muestra datos de más', async () => {
    const { body } = await visit(`/signatures/${token}`);
    assert.equal(body.phoneHint, PHONE.slice(-4));
    assert.ok(!JSON.stringify(body).includes(PHONE));
    assert.equal(body.documentOpenedAt, null);
  });
  await step('no hay código sin abrir antes el contrato', async () => {
    assert.equal((await visit(`/signatures/${token}/code`, { method: 'POST' })).status, 409);
    await request(`${route}/document`);
    assert.equal((await row()).documentOpenedAt, null, 'que lo abra el administrador no cuenta');
    original = (await visit(`/signatures/${token}/document`)).bytes;
    assert.equal(sha256(original), (await row()).documentHash);
    assert.ok((await row()).documentOpenedAt);
  });
  const askCode = async () => {
    await prisma.contractSignature.update({ where: { contractId }, data: { codeSentAt: null } });
    assert.equal((await visit(`/signatures/${token}/code`, { method: 'POST' })).status, 202);
  };
  await step('dos toques mandan un solo código, también de noche y sin autorización', async () => {
    await prisma.tenant.update({ where: { id: tenant.id }, data: { whatsappOptInAt: null } });
    const asks = await Promise.all([1, 2].map(() => visit(`/signatures/${token}/code`, { method: 'POST' })));
    assert.deepEqual(asks.map(({ status }) => status).sort(), [202, 429]);
    assert.deepEqual(await drain(NIGHT), ['SENT']);
    assert.equal(sent.at(-1).phone, PHONE);
    assert.ok(sent.at(-1).text.includes((await row()).code));
    await prisma.tenant.update({ where: { id: tenant.id }, data: { whatsappOptInAt: new Date() } });
  });
  await step('el administrador no puede ver el código', async () => {
    const { code } = await row();
    for (const url of ['/whatsapp/messages', route, `/contracts/${contractId}`, '/contracts', '/audit']) {
      assert.ok(!(await request(url)).bytes.toString().includes(code), url);
    }
  });
  const sign = (code, extra) => visit(`/signatures/${token}`, { method: 'POST', body: { strokes: STROKES, code, accepted: true, ...extra } });
  await step('la baja se sugiere apagada en la página de firma', async () => {
    assert.equal((await visit(`/signatures/${token}`)).body.suggestsWhatsApp, true);
    await prisma.tenant.update({ where: { id: tenant.id }, data: { whatsappOptOutAt: new Date() } });
    assert.equal((await visit(`/signatures/${token}`)).body.suggestsWhatsApp, false);
  });
  await step('un código nuevo cancela el anterior que no salió', async () => {
    await askCode();
    await askCode();
    assert.deepEqual((await drain()).sort(), ['CANCELLED', 'SENT']);
  });
  await step('cinco intentos fallidos agotan el código, aun en paralelo', async () => {
    const { code } = await row();
    const wrong = code === '000000' ? '111111' : '000000';
    const tries = await Promise.all(Array.from({ length: 8 }, () => sign(wrong)));
    assert.ok(tries.every(({ status, body }) => status === 400 && body.field === 'code'));
    assert.equal((await row()).codeAttempts, 5);
    assert.equal((await sign(code)).status, 400);
  });
  await step('un código vencido no sirve, y hay que aceptar el contrato', async () => {
    await askCode();
    const { code } = await row();
    assert.equal((await sign(code, { accepted: false })).status, 422);
    await prisma.contractSignature.update({ where: { contractId }, data: { codeExpiresAt: new Date(Date.now() - 1000) } });
    assert.equal((await sign(code)).status, 400);
  });

  console.log('\n▶ firmar');
  await step('si el contrato ya no se puede activar, no queda firmado y no se filtra el motivo', async () => {
    const rival = await prisma.tenant.create({ data: { fullName: 'Vecino Rival', phone: '3120000003' } });
    created.tenantIds.push(rival.id);
    const rivalId = await draft({ tenantId: rival.id });
    assert.equal((await post(`/contracts/${rivalId}/mark-signed`, {})).status, 200);
    await askCode();
    const { status, body } = await sign((await row()).code);
    assert.equal(status, 409);
    assert.ok(!body.error.includes('Vecino'));
    assert.equal((await row()).signedAt, null);
    assert.equal(await prisma.signedCopy.count({ where: { contractId } }), 0);
    const notice = await prisma.notificationLog.findFirst({ where: { userId: admin.id }, orderBy: { createdAt: 'desc' } });
    assert.ok(notice.whatsappMessage.includes('Vecino Rival'));
    await request(`/contracts/${rivalId}`, { method: 'DELETE', body: { confirmation: 'Vecino Rival' } });
    await prisma.whatsAppMessage.deleteMany({});
  });
  let signedPdf;
  await step('dos envíos simultáneos firman una sola vez y activan el contrato', async () => {
    await askCode();
    const { code } = await row();
    // Autoriza al firmar: por eso sí le llega su copia.
    await prisma.tenant.update({ where: { id: tenant.id }, data: { whatsappOptInAt: null } });
    const approve = { authorizesWhatsApp: true };
    const results = await Promise.all([sign(code, approve), sign(code, approve)]);
    const signer = await prisma.tenant.findUnique({ where: { id: tenant.id } });
    assert.ok(signer.whatsappOptInAt && !signer.whatsappOptOutAt);
    assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409], JSON.stringify(results.map((r) => r.body)));
    const contract = await prisma.contract.findUnique({ where: { id: contractId }, include: { rentPayments: true, property: true } });
    assert.equal(contract.status, 'ACTIVE');
    assert.equal(contract.signedDigitallyPhone, true);
    assert.equal(contract.rentPayments.length, 13);
    assert.equal(contract.property.status, 'OCUPADA');
    const signature = await row();
    assert.equal(signature.code, null);
    signedPdf = (await request(`/contracts/${contractId}/signed-copy`)).bytes;
    assert.equal(sha256(signedPdf), signature.signedHash);
    assert.equal(sha256((await request(`/contracts/${contractId}/pdf`)).bytes), signature.signedHash);
  });
  await step('el PDF final agrega la hoja de firmas y lleva adjunto el original', async () => {
    const [before, after] = await Promise.all([original, signedPdf].map((pdf) => PDFDocument.load(pdf)));
    assert.ok(after.getPageCount() > before.getPageCount());
    assert.ok(after.catalog.has(PDFName.of('Names')));
    if (process.env.SIGNATURE_SAMPLE) fs.writeFileSync(process.env.SIGNATURE_SAMPLE, signedPdf);
  });
  await step('las dos partes reciben su copia por WhatsApp', async () => {
    const from = sent.length;
    await drain();
    const copies = sent.slice(from).filter(({ document }) => document);
    assert.deepEqual(copies.map(({ phone }) => phone).sort(), [PHONE, admin.phone].sort());
    assert.ok(copies.every(({ document }) => sha256(document.content) === sha256(signedPdf)));
  });
  await step('el enlace abre la copia firmada, no vuelve a firmar y vence', async () => {
    assert.ok((await visit(`/signatures/${token}`)).body.signedAt);
    assert.equal(sha256((await visit(`/signatures/${token}/document`)).bytes), sha256(signedPdf));
    assert.equal((await sign('123456')).status, 409);
    await prisma.contractSignature.update({ where: { contractId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    assert.equal((await visit(`/signatures/${token}/document`)).status, 410);
  });
  await step('la evidencia no se cancela ni se reemplaza', async () => {
    assert.equal((await request(route, { method: 'DELETE' })).status, 409);
    const form = new FormData();
    form.append('files', new Blob([signedPdf], { type: 'application/pdf' }), 'otro.pdf');
    const res = await fetch(`${BASE}/contracts/${contractId}/signed-copy`, { method: 'POST', headers: { Authorization: `Bearer ${created.token}` }, body: form });
    assert.equal(res.status, 409);
  });
  await step('la bitácora nombra al inquilino como autor', async () => {
    const entry = await prisma.auditLog.findFirst({ where: { entityId: contractId, action: 'SIGNED' } });
    assert.equal(entry.actorName, tenant.fullName);
  });
  await step('eliminar el contrato borra su firma y sus archivos', async () => {
    const before = filesIn('contract-signatures');
    assert.equal((await request(`/contracts/${contractId}`, { method: 'DELETE', body: { confirmation: tenant.fullName } })).status, 204);
    assert.equal(await row(), null);
    assert.equal(filesIn('contract-signatures'), before - 1);
  });
  await step('un contrato activado sin firmas se firma después, sin tocar sus pagos', async () => {
    const id = await draft();
    const late = `/contracts/${id}/signature`;
    assert.equal((await post(`/contracts/${id}/mark-signed`, {})).status, 200);
    const state = () =>
      prisma.contract.findUnique({ where: { id }, select: { status: true, rentPayments: { orderBy: { id: 'asc' } }, property: { select: { status: true } } } });
    const before = await state();
    await drain();

    const firstLink = tokenOf((await post(late, { strokes: STROKES })).body.request.link);
    assert.equal((await request(late, { method: 'DELETE' })).status, 204);
    assert.equal((await visit(`/signatures/${firstLink}`)).status, 410);
    assert.equal((await request(`/contracts/${id}`)).body.status, 'ACTIVE');

    const lateToken = tokenOf((await post(late, { strokes: STROKES })).body.request.link);
    await prisma.contract.update({ where: { id }, data: { status: 'CANCELLED' } });
    assert.equal((await visit(`/signatures/${lateToken}`)).status, 410, 'cancelado, el enlace no sirve');
    await prisma.contract.update({ where: { id }, data: { status: 'ACTIVE' } });
    await visit(`/signatures/${lateToken}/document`);
    assert.equal((await visit(`/signatures/${lateToken}/code`, { method: 'POST' })).status, 202);
    const { code } = await prisma.contractSignature.findUnique({ where: { contractId: id } });
    await drain();
    const from = sent.length;
    const body = { strokes: STROKES, code, accepted: true };
    const results = await Promise.all([1, 2].map(() => visit(`/signatures/${lateToken}`, { method: 'POST', body })));
    assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409], JSON.stringify(results.map((r) => r.body)));
    assert.deepEqual(await state(), before);
    assert.equal((await request(`/contracts/${id}/signed-copy`)).status, 200);
    await drain();
    assert.deepEqual(sent.slice(from).filter(({ document }) => document).map(({ phone }) => phone).sort(), [PHONE, admin.phone].sort());
    assert.equal((await post(late, { strokes: STROKES })).status, 409);
    await request(`/contracts/${id}`, { method: 'DELETE', body: { confirmation: tenant.fullName } });
  });
  await step('subir la copia en papel anula el envío y ya no se firma electrónicamente', async () => {
    const id = await draft();
    await post(`/contracts/${id}/mark-signed`, {});
    const { body } = await post(`/contracts/${id}/signature`, { strokes: STROKES });
    const form = new FormData();
    form.append('files', new Blob([signedPdf], { type: 'application/pdf' }), 'papel.pdf');
    const res = await fetch(`${BASE}/contracts/${id}/signed-copy`, { method: 'POST', headers: { Authorization: `Bearer ${created.token}` }, body: form });
    assert.equal(res.status, 201);
    assert.equal((await visit(`/signatures/${tokenOf(body.request.link)}`)).status, 410);
    assert.equal((await post(`/contracts/${id}/signature`, { strokes: STROKES })).status, 409);
    await request(`/contracts/${id}`, { method: 'DELETE', body: { confirmation: tenant.fullName } });
  });
  await step('firmar en papel deja sin efecto la solicitud pendiente', async () => {
    const id = await draft();
    const { body } = await post(`/contracts/${id}/signature`, { strokes: STROKES });
    assert.equal((await post(`/contracts/${id}/mark-signed`, { signedDigitallyPhone: false })).status, 200);
    assert.equal((await visit(`/signatures/${tokenOf(body.request.link)}`)).status, 410);
  });
};

main()
  .then(() => console.log('\n✅ Firma electrónica verificada'))
  .catch((err) => {
    console.error('\n❌', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    server.close();
    await deleteTestData(created);
    if (created.representativeId) await prisma.representative.deleteMany({ where: { id: created.representativeId } });
    await prisma.whatsAppMessage.deleteMany({});
    await releaseLease('firma');
    await updateSession({ enabled: false, status: 'UNLINKED', command: null });
    await closeBrowser();
    process.exit();
  });
