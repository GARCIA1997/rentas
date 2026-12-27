import assert from 'node:assert/strict';
import test from 'node:test';
import { settleDeposit } from './settleDeposit.ts';

test('devuelve lo que sobra del depósito, sin perder centavos', () => {
  assert.deepEqual(settleDeposit('5000', [{ amount: 1000.1 }, { amount: '800.2' }]), { refund: 3199.7, remainingDebt: 0 });
});

test('si no alcanza, lo que falta es adeudo', () => {
  assert.deepEqual(settleDeposit(5000, [{ amount: 6500 }]), { refund: 0, remainingDebt: 1500 });
});

test('un monto sin escribir cuenta como cero', () => {
  assert.deepEqual(settleDeposit('', [{ amount: '' }]), { refund: 0, remainingDebt: 0 });
});
