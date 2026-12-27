import test from 'node:test';
import assert from 'node:assert/strict';
import { contractSignedMessage, isBackfilled, receiptMessage, upcomingPaymentMessage } from './messages.js';
import { isExpired, isWithinSendingHours, randomGapMs, retryDelayMs } from './policy.js';

const payment = {
  id: 'p1',
  tenantId: 't1',
  paymentType: 'RENT',
  amountDue: '5000.00',
  amountPaid: '1500.00',
  dueDate: new Date('2027-01-05T00:00:00Z'),
  transactions: [{ id: 'a1' }, { id: 'a2' }],
  tenant: { fullName: 'María López' },
  property: { name: 'Casa Centro' },
};

test('el recordatorio cobra el saldo, no el monto completo', () => {
  const { body } = upcomingPaymentMessage(payment);
  assert.match(body, /Hola María/);
  assert.match(body, /3,500\.00/);
  assert.match(body, /5 de enero de 2027/);
  assert.match(body, /BAJA/);
});

test('mover el vencimiento produce un aviso nuevo; repetir el evento, no', () => {
  const key = upcomingPaymentMessage(payment).dedupeKey;
  assert.equal(upcomingPaymentMessage({ ...payment }).dedupeKey, key);
  assert.notEqual(upcomingPaymentMessage({ ...payment, dueDate: new Date('2027-01-08T00:00:00Z') }).dedupeKey, key);
});

test('un pago revertido y vuelto a registrar genera otro recibo', () => {
  assert.notEqual(
    receiptMessage(payment).dedupeKey,
    receiptMessage({ ...payment, transactions: [{ id: 'a1' }, { id: 'a3' }] }).dedupeKey
  );
});

test('el contrato sin representante se avisa sin PDF', () => {
  const contract = { id: 'c1', tenantId: 't1', tenant: payment.tenant, property: payment.property, startDate: payment.dueDate, monthlyRent: 5000 };
  assert.equal(contractSignedMessage(contract).hasDocument, false);
  assert.equal(contractSignedMessage({ ...contract, representativeId: 'r1' }).hasDocument, true);
});

test('distingue la puesta al día de un pago tardío', () => {
  assert.equal(isBackfilled('2026-06-01', '2027-01-05'), true);
  assert.equal(isBackfilled('2027-01-01', '2027-01-05'), false);
});

test('sólo se envía de 8:00 a 20:00 de México', () => {
  assert.equal(isWithinSendingHours(new Date('2027-01-05T13:59:00Z')), false);
  assert.equal(isWithinSendingHours(new Date('2027-01-05T14:00:00Z')), true);
  assert.equal(isWithinSendingHours(new Date('2027-01-06T02:00:00Z')), false);
});

test('reintentos espaciados, pausas acotadas y caducidad', () => {
  assert.deepEqual([1, 2, 3].map(retryDelayMs), [60_000, 300_000, 1_500_000]);
  const gap = randomGapMs();
  assert.ok(gap >= 8_000 && gap < 20_000);
  const now = new Date('2027-01-05T00:00:00Z');
  assert.equal(isExpired('2027-01-01T00:00:00Z', now), true);
  assert.equal(isExpired('2027-01-04T00:00:00Z', now), false);
});
