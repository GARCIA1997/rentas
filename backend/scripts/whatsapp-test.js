// Integración del envío por WhatsApp contra Postgres real y un proveedor falso: no se
// conecta a WhatsApp. Corre en CI tras migrar y sembrar; usa la base de DATABASE_URL y
// borra lo que crea. No correr contra producción.
//
//   npm run test:whatsapp
import assert from 'node:assert/strict';
import { app } from '../src/index.js';
import { prisma } from '../src/db/prisma.js';
import { closeBrowser } from '../src/services/pdfService.js';
import { sendPaymentReminders } from '../src/services/paymentReminderService.js';
import { queueDailyNotices } from '../src/services/whatsappNoticeService.js';
import * as outbox from '../src/whatsapp/outbox.js';
import { acquireLease, getSession, releaseLease, takeCommand, updateSession } from '../src/whatsapp/session.js';
import { runOnce } from '../src/whatsapp/worker.js';
import { PermanentError } from '../src/whatsapp/deliver.js';
import { deleteTestData } from './clean-up.js';

if (process.env.NODE_ENV === 'production') throw new Error('Esta prueba no corre en producción');

const PORT = Number(process.env.SMOKE_PORT || 4598);
const NOW = new Date('2027-03-02T16:00:00Z'); // 10:00 en México
const PHONE = '3120000001';
const PDF = { content: Buffer.from('%PDF-'), fileName: 'prueba.pdf' };
const day = (iso) => new Date(`${iso}T00:00:00Z`);

const fakeProvider = (onSend = () => {}) => {
  let ids = 0;
  const run = `${Date.now()}-${Math.random()}`;
  const sent = [];
  return {
    sent,
    isReady: () => true,
    newMessageId: () => `fake-${run}-${ids++}`,
    send: async (message) => {
      await onSend(message);
      sent.push(message);
    },
  };
};

const drain = async (provider, options = {}) => {
  const results = [];
  for (;;) {
    const { result } = await runOnce(provider, { now: NOW, loadDocument: async (m) => (m.hasDocument ? PDF : null), ...options });
    if (!result) return results;
    results.push(result);
  }
};

const only = async (where) => {
  const rows = await prisma.whatsAppMessage.findMany({ where });
  assert.equal(rows.length, 1, `se esperaba 1 mensaje y hay ${rows.length}`);
  return rows[0];
};

const step = async (name, run) => {
  await run();
  console.log(`  ✔ ${name}`);
};

const server = app.listen(PORT);
const created = {};

const main = async () => {
  const api = async (path, { method = 'GET', body, token = created.token } = {}) => {
    const res = await fetch(`http://127.0.0.1:${PORT}/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      ...(body && { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
  };

  await prisma.whatsAppMessage.deleteMany({});
  await getSession();
  await updateSession({ enabled: false, status: 'UNLINKED', workerId: null, heartbeatAt: null, command: null });

  const login = await api('/auth/login', {
    method: 'POST',
    body: {
      phone: process.env.SEED_ADMIN_PHONE || '5550000000',
      password: process.env.SEED_ADMIN_PASSWORD || 'changeme-dev-only',
    },
  });
  created.token = login.body.accessToken;
  const admin = login.body.user;

  const template = await prisma.contractTemplate.findFirst({ where: { propertyType: 'HOUSE' } });
  const property = await prisma.property.create({
    data: { ownerId: admin.id, name: 'Casa Prueba', address: 'Calle 1', city: 'Villa de Álvarez, Colima', postalCode: '28970', propertyType: 'HOUSE', rentalPrice: 5000 },
  });
  created.propertyId = property.id;
  const tenant = await prisma.tenant.create({ data: { fullName: 'Ana Prueba', phone: PHONE } });
  created.tenantId = tenant.id;
  const contract = await prisma.contract.create({
    data: {
      tenantId: tenant.id, propertyId: property.id, templateUsed: template.id, status: 'DRAFT',
      startDate: day(new Date().toISOString().slice(0, 10)), endDate: day('2027-04-20'), durationMonths: 3, paymentDay: 3, monthlyRent: 5000, depositAmount: 0,
    },
  });
  const newPayment = (dueDate, extra = {}) =>
    prisma.rentPayment.create({
      data: { contractId: contract.id, tenantId: tenant.id, propertyId: property.id, amountDue: 5000, dueDate: day(dueDate), paymentMethod: 'MANUAL', ...extra },
    });
  const uploadCopy = async () => {
    const form = new FormData();
    form.append('files', new Blob(['%PDF-1.4'], { type: 'application/pdf' }), 'papel.pdf');
    const headers = { Authorization: `Bearer ${created.token}` };
    const res = await fetch(`http://127.0.0.1:${PORT}/api/contracts/${contract.id}/signed-copy`, { method: 'POST', headers, body: form });
    assert.equal(res.status, 201, await res.text());
  };
  const consent = (optIn) => api(`/tenants/${tenant.id}/whatsapp-consent`, { method: 'PUT', body: { optIn } });

  console.log('\n▶ permisos y estado');
  await step('las rutas exigen sesión de admin', async () => {
    assert.equal((await api('/whatsapp/status', { token: null })).status, 401);
  });
  await step('con el worker apagado no se puede vincular ni activar', async () => {
    const { body, headers } = await api('/whatsapp/status');
    assert.equal(body.workerOnline, false);
    assert.equal(headers.get('cache-control'), 'no-store');
    assert.equal((await api('/whatsapp/link', { method: 'POST', body: {} })).status, 409);
    assert.equal((await api('/whatsapp/settings', { method: 'PUT', body: { enabled: true } })).status, 409);
  });
  await step('un solo worker puede tener el número', async () => {
    assert.equal(await acquireLease('a'), true);
    assert.equal(await acquireLease('b'), false);
    assert.equal(await acquireLease('a'), true);
  });
  await step('vincular deja una orden que se consume una vez', async () => {
    assert.equal((await api('/whatsapp/link', { method: 'POST', body: { phone: '3121112233' } })).status, 202);
    assert.equal((await api('/whatsapp/link', { method: 'POST', body: { phone: '3129998877' } })).status, 409);
    assert.deepEqual(await takeCommand(), { command: 'LINK', phone: '3121112233' });
    assert.equal(await takeCommand(), null);
    assert.equal((await api('/whatsapp/link', { method: 'POST', body: { phone: '12' } })).status, 400);
  });
  await step('con un número ya vinculado no se puede ligar otro', async () => {
    await updateSession({ status: 'CONNECTED' });
    assert.equal((await api('/whatsapp/link', { method: 'POST', body: {} })).status, 409);
    assert.equal(await takeCommand(), null);
    await updateSession({ status: 'UNLINKED' });
  });

  console.log('\n▶ candados antes de enviar');
  await step('apagado o sin autorización no se encola nada', async () => {
    await consent(true);
    const first = await newPayment('2027-03-03');
    assert.equal(await queueDailyNotices(NOW), 0);
    await updateSession({ status: 'CONNECTED' });
    assert.equal((await api('/whatsapp/settings', { method: 'PUT', body: { enabled: true } })).status, 200);
    await consent(false);
    assert.equal(await queueDailyNotices(NOW), 0);
    await consent(true);
    await prisma.rentPayment.delete({ where: { id: first.id } });
  });

  console.log('\n▶ recordatorios');
  await prisma.contract.update({ where: { id: contract.id }, data: { status: 'ACTIVE' } });
  const provider = fakeProvider();
  const unsigned = await newPayment('2027-03-03');
  await step('sin la copia con firmas no se avisa, aunque el contrato esté activo', async () => {
    assert.equal(await queueDailyNotices(NOW), 0);
    const paid = await api(`/rent-payments/${unsigned.id}/mark-paid`, { method: 'POST', body: {} });
    assert.ok(!paid.body.whatsappQueued);
    assert.equal(await prisma.whatsAppMessage.count({ where: { tenantId: tenant.id } }), 0);
  });
  await prisma.signedCopy.create({ data: { contractId: contract.id, fileName: 'prueba.pdf' } });
  const soon = await newPayment('2027-03-04', { amountPaid: 1000 });
  const today = await newPayment('2027-03-02');
  const late = await newPayment('2027-02-27');
  const old = await newPayment('2027-01-03');
  await step('avisa próximos, hoy, vencidos recientes y fin de contrato; la deuda vieja no', async () => {
    assert.equal(await queueDailyNotices(NOW), 4);
    assert.equal((await only({ referenceId: soon.id })).kind, 'PAYMENT_UPCOMING');
    assert.equal((await only({ referenceId: today.id })).kind, 'PAYMENT_DUE');
    assert.equal((await only({ referenceId: late.id })).kind, 'PAYMENT_OVERDUE');
    assert.equal(await prisma.whatsAppMessage.count({ where: { referenceId: old.id } }), 0);
  });
  await step('correr dos veces no duplica', async () => assert.equal(await queueDailyNotices(NOW), 0));
  await step('en la app avisa una vez por etapa, y no los de un contrato cancelado', async () => {
    const user = await prisma.user.create({ data: { phone: PHONE, firstName: 'Ana', lastName: 'Prueba', passwordHash: 'x', role: 'INQUILINO' } });
    created.userId = user.id;
    const logs = () => prisma.notificationLog.count({ where: { userId: user.id } });
    await prisma.tenant.update({ where: { id: tenant.id }, data: { userId: user.id } });
    await prisma.contract.update({ where: { id: contract.id }, data: { status: 'CANCELLED' } });
    await sendPaymentReminders(NOW);
    assert.equal(await logs(), 0);
    await prisma.contract.update({ where: { id: contract.id }, data: { status: 'ACTIVE' } });
    await sendPaymentReminders(NOW);
    await sendPaymentReminders(NOW);
    assert.equal(await logs(), 3);
    // Con «En la app» apagado no entra a la bandeja.
    await prisma.user.update({ where: { id: user.id }, data: { notificationsEnabled: false } });
    await prisma.rentPayment.update({ where: { id: today.id }, data: { dueReminderSentAt: null } });
    await sendPaymentReminders(NOW);
    assert.equal(await logs(), 3);
  });
  await step('fuera de horario no sale nada', async () => {
    assert.deepEqual(await drain(provider, { now: new Date('2027-03-02T05:00:00Z') }), []);
  });
  await step('si pagó antes de salir el aviso, se cancela; el resto sale', async () => {
    await prisma.rentPayment.update({ where: { id: today.id }, data: { status: 'PAID' } });
    assert.deepEqual((await drain(provider)).sort(), ['CANCELLED', 'SENT', 'SENT', 'SENT']);
    assert.equal(provider.sent[0].phone, PHONE);
    assert.ok(provider.sent.some((m) => m.text.includes('4,000.00')));
  });

  console.log('\n▶ recibos y contratos');
  await step('liquidar encola un recibo con PDF; un abono no', async () => {
    const pay = (amount) =>
      api(`/rent-payments/${late.id}/transactions`, { method: 'POST', body: { amount, method: 'EFECTIVO' } });
    const partial = await pay(2000);
    assert.equal(partial.body.whatsappQueued, undefined);
    const full = await pay(3000);
    assert.equal(full.body.whatsappQueued, true);
    assert.deepEqual(await drain(provider), ['SENT']);
    assert.equal(provider.sent.at(-1).document.fileName, 'prueba.pdf');
  });
  await step('revertir y volver a registrar el mismo día encola un recibo nuevo', async () => {
    await api(`/rent-payments/${late.id}/transactions`, { method: 'DELETE' });
    assert.equal((await api(`/rent-payments/${late.id}/mark-paid`, { method: 'POST', body: {} })).body.whatsappQueued, true);
    assert.deepEqual(await drain(provider), ['SENT']);
  });
  await step('firmar en papel autoriza los avisos y guardar la copia envía el contrato', async () => {
    await prisma.signedCopy.delete({ where: { contractId: contract.id } });
    await prisma.tenant.update({ where: { id: tenant.id }, data: { whatsappOptInAt: null, whatsappOptOutAt: null } });
    assert.equal((await api(`/contracts/${contract.id}/mark-signed`, { method: 'POST', body: { authorizesWhatsApp: true } })).status, 200);
    assert.ok((await prisma.tenant.findUnique({ where: { id: tenant.id } })).whatsappOptInAt);
    assert.equal(await prisma.whatsAppMessage.count({ where: { kind: 'CONTRACT_SIGNED' } }), 0);
    await uploadCopy();
    await only({ kind: 'CONTRACT_SIGNED' });
  });
  await step('el fin próximo del contrato se avisa una sola vez', async () => {
    await queueDailyNotices(NOW);
    await queueDailyNotices(new Date('2027-03-10T16:00:00Z'));
    await only({ kind: 'CONTRACT_EXPIRING' });
    await prisma.whatsAppMessage.deleteMany({ where: { status: 'QUEUED' } });
  });

  console.log('\n▶ fallos');
  const queueReceipt = async () => {
    const payment = await newPayment('2027-03-20');
    await api(`/rent-payments/${payment.id}/mark-paid`, { method: 'POST', body: {} });
    return () => only({ referenceId: payment.id });
  };
  await step('un fallo temporal se reintenta con el mismo id', async () => {
    const row = await queueReceipt();
    const usedIds = [];
    let calls = 0;
    const flaky = fakeProvider(({ messageId }) => {
      usedIds.push(messageId);
      if (calls++ === 0) throw new Error('sin red');
    });
    assert.deepEqual(await drain(flaky), ['FAILED']);
    assert.equal((await row()).status, 'QUEUED');
    await prisma.whatsAppMessage.updateMany({ where: { status: 'QUEUED' }, data: { nextAttemptAt: new Date() } });
    assert.deepEqual(await drain(flaky), ['SENT']);
    assert.equal(usedIds[0], usedIds[1]);
  });
  await step('un número sin WhatsApp falla sin reintentos y el admin puede reenviar', async () => {
    const row = await queueReceipt();
    await drain(fakeProvider(() => { throw new PermanentError('El número no tiene WhatsApp'); }));
    const failed = await row();
    assert.equal(failed.status, 'FAILED');
    assert.equal((await api(`/whatsapp/messages/${failed.id}/retry`, { method: 'POST' })).status, 202);
    assert.deepEqual(await drain(provider), ['SENT']);
    assert.equal((await api(`/whatsapp/messages/${failed.id}/retry`, { method: 'POST' })).status, 409);
  });
  await step('los acuses sólo avanzan', async () => {
    const [row] = await prisma.whatsAppMessage.findMany({ where: { status: 'SENT' }, take: 1 });
    await outbox.applyReceipt(row.providerMessageId, 'READ');
    await outbox.applyReceipt(row.providerMessageId, 'DELIVERED');
    assert.equal((await only({ id: row.id })).status, 'READ');
  });
  await step('un envío interrumpido queda sin confirmar, no se repite solo', async () => {
    const row = await queueReceipt();
    await outbox.claimNext();
    await outbox.flagInterrupted();
    assert.equal((await row()).status, 'UNCONFIRMED');
    assert.deepEqual(await drain(provider), []);
  });
  await step('BAJA retira la autorización y vacía su cola', async () => {
    const row = await queueReceipt();
    assert.equal(await outbox.optOutByPhone(PHONE), 1);
    assert.equal((await row()).status, 'CANCELLED');
    await outbox.optIn(tenant.id);
    assert.equal((await prisma.tenant.findUnique({ where: { id: tenant.id } })).whatsappOptInAt, null, 'firmar en papel respeta la baja');
  });
  await step('con los envíos apagados sólo sale la prueba al admin', async () => {
    await consent(true);
    const row = await queueReceipt();
    await updateSession({ enabled: false });
    assert.equal((await api('/whatsapp/test', { method: 'POST' })).status, 202);
    assert.deepEqual(await drain(provider), ['SENT']);
    assert.equal(provider.sent.at(-1).phone, admin.phone);
    assert.equal((await row()).status, 'QUEUED');
  });

  if (process.env.PUPPETEER_EXECUTABLE_PATH) {
    await step('el recibo real se genera como PDF', async () => {
      await updateSession({ enabled: true });
      assert.deepEqual(await drain(provider, { loadDocument: undefined }), ['SENT']);
      assert.equal(provider.sent.at(-1).document.content.subarray(0, 5).toString(), '%PDF-');
    });
  }
};

main()
  .then(() => console.log('\n✅ Envío por WhatsApp verificado'))
  .catch((err) => {
    console.error('\n❌', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    server.close();
    await deleteTestData({ ...created, tenantIds: [created.tenantId].filter(Boolean) });
    await prisma.whatsAppMessage.deleteMany({});
    await releaseLease('a');
    await updateSession({ enabled: false, status: 'UNLINKED', command: null });
    await closeBrowser();
    process.exit();
  });
