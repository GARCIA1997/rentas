import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateLateFee } from './lateFee.js';

const day = (iso) => new Date(`${iso}T00:00:00.000Z`);
const base = { amountDue: '5000.00', dueDate: day('2026-01-07'), percentage: 5 };

test('no hay recargo si se paga el día del vencimiento', () => {
  assert.equal(calculateLateFee({ ...base, until: day('2026-01-07') }), null);
});

test('un día de retraso cuenta como un mes', () => {
  assert.deepEqual(calculateLateFee({ ...base, until: day('2026-01-08') }), { amount: 250, months: 1, percentage: 5 });
});

test('el segundo mes empieza al día siguiente de cumplirse el primero', () => {
  assert.equal(calculateLateFee({ ...base, until: day('2026-02-07') }).months, 1);
  assert.equal(calculateLateFee({ ...base, until: day('2026-02-08') }).amount, 500);
});

test('un abono a tiempo reduce la base del recargo', () => {
  const transactions = [{ amount: '3000', paidAt: day('2026-01-07') }];
  assert.equal(calculateLateFee({ ...base, transactions, until: day('2026-01-20') }).amount, 100);
});

test('un abono tardío sólo reduce los meses siguientes', () => {
  const transactions = [{ amount: '3000', paidAt: day('2026-01-20') }];
  assert.equal(calculateLateFee({ ...base, transactions, until: day('2026-02-10') }).amount, 350);
});

test('un vencimiento a fin de mes no se salta febrero', () => {
  const late = calculateLateFee({ ...base, dueDate: day('2026-01-31'), until: day('2026-03-01') });
  assert.equal(late.months, 2);
});

test('sin porcentaje pactado no hay recargo', () => {
  assert.equal(calculateLateFee({ ...base, percentage: undefined, until: day('2026-05-01') }), null);
});
