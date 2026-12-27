import sharp from 'sharp';
import { prisma } from '../src/db/prisma.js';
import { addMonths } from '../src/utils/contractTerm.js';
import { addDays, mexicoToday } from '../src/utils/mexicoDate.js';
import { deleteTestData } from './clean-up.js';

const isoDay = (date) => date.toISOString().slice(0, 10);

// Liquidación del depósito de punta a punta, con una renovación de por medio.
export const checkDepositSettlement = async ({ api, check, token, base }) => {
  console.log('\n▶ liquidación del depósito');
  const suffix = String(Date.now()).slice(-8);
  const today = mexicoToday();
  const created = {};
  const post = (path, body = {}) => api(path, { token, method: 'POST', body });

  try {
    const property = await post('/api/properties', {
      name: `Depósito ${suffix}`, address: 'Calle 3', city: 'Villa de Álvarez, Colima', postalCode: '28970', propertyType: 'HOUSE', rentalPrice: 5000,
    });
    created.propertyId = property.body?.id;
    const tenant = await post('/api/tenants', { fullName: 'Inquilino Depósito', phone: `97${suffix}` });
    created.tenantId = tenant.body?.id;
    const invite = await post('/api/invites', { role: 'INQUILINO', tenantId: created.tenantId });
    const account = await api(`/api/invites/${invite.body?.token}/accept`, { method: 'POST', body: { password: 'smoke-test-1' } });
    created.userId = account.body?.user?.id;
    const tenantToken = account.body?.accessToken;

    const terms = { tenantId: created.tenantId, propertyId: created.propertyId, paymentDay: 1, monthlyRent: 5000, depositAmount: 5000 };
    const first = await post('/api/contracts', { ...terms, startDate: isoDay(addMonths(today, -8)), durationMonths: 6 });
    const firstId = first.body?.id;
    await post(`/api/contracts/${firstId}/mark-signed`);
    // Se firma como renovación: hereda el depósito y no lo vuelve a cobrar.
    const second = await post('/api/contracts', { ...terms, startDate: isoDay(addDays(new Date(first.body.endDate), 1)), durationMonths: 12 });
    const contractId = second.body?.id;
    await prisma.contract.update({ where: { id: contractId }, data: { previousContractId: firstId } });
    await post(`/api/contracts/${contractId}/mark-signed`, { includeDeposit: false });
    await prisma.contract.update({ where: { id: firstId }, data: { status: 'EXPIRED' } });

    const path = `/api/contracts/${contractId}/deposit-settlement`;
    const payments = (where) => prisma.rentPayment.findMany({ where: { tenantId: created.tenantId, ...where }, orderBy: { dueDate: 'asc' } });
    check('exige el acta de devolución', (await api(path, { token })).status === 400);

    const handover = await post(`/api/contracts/${contractId}/handovers`, { type: 'DEVOLUCION' });
    const handoverPath = `/api/handovers/${handover.body?.id}`;
    await api(handoverPath, { token, method: 'PUT', body: { date: isoDay(today), items: [], depositDeduction: 800.5, deductionReason: 'Pintura' } });
    const form = new FormData();
    form.append('area', 'Sala');
    form.append('file', new Blob([await sharp({ create: { width: 60, height: 60, channels: 3, background: '#357' } }).png().toBuffer()]), 'foto');
    await fetch(`${base}${handoverPath}/photos`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
    await post(`${handoverPath}/close`);

    // Se deja sin pagar la última renta vencida; las demás se liquidan en efectivo.
    const due = await payments({ paymentType: 'RENT', dueDate: { lte: today } });
    const [oldest] = due;
    const deposit = (await payments({ paymentType: 'DEPOSIT' }))[0];
    const unpaid = due.at(-1);
    for (const { id } of due.slice(1, -1)) await post(`/api/rent-payments/${id}/mark-paid`, { paymentMethod: 'EFECTIVO' });
    await post(`/api/rent-payments/${oldest.id}/transactions`, { amount: 4000, method: 'EFECTIVO' });

    const blocked = await api(path, { token });
    check('avisa que el depósito no se ha cobrado', blocked.body?.statement?.depositBalance === 5000 && blocked.body.statement.voidedRents > 0, blocked.raw?.slice(0, 300));
    check('no liquida sin aclararlo', (await post(path, { deductions: [], expectedRefund: 0 })).status === 409);
    const waived = await post(path, { deductions: [], expectedRefund: 0, waivesDepositBalance: true });
    check('si no se recibió, los adeudos quedan completos', waived.body?.settlement?.remainingDebt === 6000, waived.raw?.slice(0, 300));
    await api(path, { token, method: 'DELETE' });
    await prisma.rentPayment.create({ data: { ...deposit, contractId: firstId } });
    await post(`/api/rent-payments/${deposit.id}/mark-paid`, { paymentMethod: 'EFECTIVO' });
    await post(`/api/rent-payments/${unpaid.id}/transactions`, { amount: 3000, method: 'EFECTIVO' });

    const preview = (await api(path, { token })).body?.statement;
    check(
      'suma los adeudos de toda la cadena y propone el descuento del acta',
      preview?.depositHeld === 5000 &&
        preview.debts.map(({ amount }) => amount).join() === '1000,2000' &&
        preview.suggestedDeductions[0]?.amount === 800.5,
      JSON.stringify(preview)
    );
    const deductions = preview.suggestedDeductions;
    check('rechaza un importe distinto al que resulta', (await post(path, { deductions, expectedRefund: 1200 })).status === 409);
    check('el inquilino no puede liquidar', (await api(path, { token: tenantToken, method: 'POST', body: { deductions, expectedRefund: 1199.5 } })).status === 403);

    const race = await Promise.all([1, 2].map(() => post(path, { deductions, expectedRefund: 1199.5 })));
    const settled = race.find(({ status }) => status === 201);
    check('dos toques liquidan una sola vez', race.map(({ status }) => status).sort().join() === '201,409', race.map((r) => r.raw?.slice(0, 200)).join(' | '));
    check('devuelve lo que sobra', Number(settled?.body?.settlement?.refundAmount) === 1199.5, settled?.raw?.slice(0, 300));

    const contract = await prisma.contract.findUnique({ where: { id: contractId }, include: { property: true } });
    check('termina el contrato en la fecha de salida', contract.status === 'EXPIRED' && +contract.endDate === +today, `${contract.status} ${contract.endDate}`);
    check('libera la propiedad', contract.property.status === 'LIBRE', contract.property.status);
    check('no queda nada por cobrar', (await payments({ status: { not: 'PAID' } })).length === 0);
    check('no encola recibos de WhatsApp por lo que cubrió el depósito', (await prisma.whatsAppMessage.count({ where: { tenantId: created.tenantId, referenceId: oldest.id } })) === 0);

    const locked = await Promise.all([
      api(`/api/rent-payments/${oldest.id}/transactions`, { token, method: 'DELETE' }),
      api(`/api/rent-payments/${deposit.id}/transactions`, { token, method: 'DELETE' }),
      api(`/api/rent-payments/${deposit.id}`, { token, method: 'PUT', body: { amountDue: 9000 } }),
    ]);
    check('sus pagos no se cambian por separado', locked.every(({ status }) => status === 409), locked.map(({ status }) => status).join());
    const mine = await api('/api/me/contracts', { token: tenantToken });
    check('el inquilino ve que hay liquidación', Boolean(mine.body?.find(({ id }) => id === contractId)?.settlement?.id));

    console.log('\n▶ deshacer y devolver el dinero');
    const undo = await api(path, { token, method: 'DELETE' });
    check('se puede deshacer', undo.status === 204, undo.raw?.slice(0, 200));
    const reopened = await payments({ status: { not: 'PAID' } });
    check('los adeudos regresan y el descuento desaparece', reopened.map(({ amountPaid }) => Number(amountPaid)).join() === '4000,3000', JSON.stringify(reopened.map(({ amountPaid }) => amountPaid)));

    const bigger = [{ concept: 'Daños', amount: 3500 }];
    const short = await post(path, { deductions: bigger, expectedRefund: 0 });
    check('si no alcanza, el resto sigue como adeudo', short.body?.settlement?.remainingDebt === 1500, short.raw?.slice(0, 300));
    check('sin saldo a favor no hay devolución que registrar', (await post(`${path}/refund`, { refundedAt: isoDay(today), method: 'EFECTIVO' })).status === 400);
    await api(path, { token, method: 'DELETE' });

    await post(path, { deductions, expectedRefund: 1199.5 });
    const future = await post(`${path}/refund`, { refundedAt: isoDay(addDays(today, 1)), method: 'EFECTIVO' });
    check('rechaza una devolución futura', future.status === 400, `status ${future.status}`);
    const refund = await post(`${path}/refund`, { refundedAt: isoDay(today), method: 'TRANSFERENCIA', notes: 'SPEI 123' });
    check('registra la devolución', Boolean(refund.body?.settlement?.refundedAt), refund.raw?.slice(0, 200));
    check('no la registra dos veces', (await post(`${path}/refund`, { refundedAt: isoDay(today), method: 'EFECTIVO' })).status === 409);
    check('con el dinero devuelto ya no se deshace', (await api(path, { token, method: 'DELETE' })).status === 409);
    check('la devolución se puede quitar', (await api(`${path}/refund`, { token, method: 'DELETE' })).body?.settlement?.refundedAt === null);
    const audited = await prisma.auditLog.count({ where: { entityId: contractId, action: { startsWith: 'DEPOSIT_' } } });
    check('todo queda en la bitácora', audited === 9, `${audited} renglones`);
  } finally {
    await deleteTestData({ ...created, tenantIds: [created.tenantId].filter(Boolean) });
  }
};
