import test from 'node:test';
import assert from 'node:assert/strict';
import { noticeStage, payableNow } from './paymentNotice.js';

const day = (iso) => new Date(`${iso}T00:00:00Z`);
const today = day('2027-02-01');

test('el pago que vence hoy no es próximo ni vencido', () => {
  const stage = (dueDate) => noticeStage({ dueDate: day(dueDate) }, today);
  assert.deepEqual(['2027-02-04', '2027-02-01', '2027-01-31'].map(stage), ['upcoming', 'due', 'overdue']);
});

test('sólo entran pagos de contratos con firmas y sin cancelar', () => {
  const { contract, dueDate } = payableNow(today);
  assert.deepEqual(contract, { status: { in: ['ACTIVE', 'EXPIRED'] }, signedCopy: { isNot: null } });
  assert.deepEqual(dueDate, { gte: day('2027-01-25'), lt: day('2027-02-05') });
});
