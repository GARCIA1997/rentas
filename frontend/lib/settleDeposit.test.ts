import assert from 'node:assert/strict';
import test from 'node:test';
import { settleDeposit, splitRefund } from './settleDeposit.ts';

test('devuelve lo que sobra del depósito, sin perder centavos', () => {
  assert.deepEqual(settleDeposit('5000', [{ amount: 1000.1 }, { amount: '800.2' }]), { refund: 3199.7, remainingDebt: 0 });
});

test('si no alcanza, lo que falta es adeudo', () => {
  assert.deepEqual(settleDeposit(5000, [{ amount: 6500 }]), { refund: 0, remainingDebt: 1500 });
});

test('un monto sin escribir cuenta como cero', () => {
  assert.deepEqual(settleDeposit('', [{ amount: '' }]), { refund: 0, remainingDebt: 0 });
});

test('al cambiar de propiedad sólo se devuelve lo que no cabe en el depósito nuevo', () => {
  assert.deepEqual(splitRefund(5500.5, 8000), { transferred: 5500.5, refund: 0 });
  assert.deepEqual(splitRefund(5500.5, 4000), { transferred: 4000, refund: 1500.5 });
  assert.deepEqual(splitRefund(5500.5, 0), { transferred: 0, refund: 5500.5 });
});
