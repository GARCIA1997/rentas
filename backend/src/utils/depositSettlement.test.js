import test from 'node:test';
import assert from 'node:assert/strict';
import { settleDeposit } from './depositSettlement.js';

test('sin cargos se devuelve el depósito completo', () => {
  assert.deepEqual(settleDeposit('5000.00', []), { lines: [], applied: 0, refund: 5000, remainingDebt: 0 });
});

test('descuenta los cargos y devuelve el resto', () => {
  const result = settleDeposit(5000, [{ concept: 'Renta', amount: 1200.1 }, { concept: 'Pintura', amount: 800.2 }]);
  assert.equal(result.applied, 2000.3);
  assert.equal(result.refund, 2999.7);
  assert.equal(result.remainingDebt, 0);
});

test('cuando no alcanza, cubre en orden y deja el saldo como adeudo', () => {
  const result = settleDeposit(5000, [{ concept: 'Renta', amount: 4500 }, { concept: 'Daños', amount: 2000 }, { concept: 'Llaves', amount: 300 }]);
  assert.deepEqual(result.lines.map(({ applied }) => applied), [4500, 500, 0]);
  assert.equal(result.refund, 0);
  assert.equal(result.remainingDebt, 1800);
});

test('sin depósito, todo queda como adeudo', () => {
  const result = settleDeposit(0, [{ concept: 'Daños', amount: 100 }]);
  assert.equal(result.refund, 0);
  assert.equal(result.remainingDebt, 100);
});

test('los centavos siempre cuadran', () => {
  const charges = [0.1, 0.2, 0.7, 33.33].map((amount) => ({ amount }));
  const result = settleDeposit(100.05, charges);
  assert.equal(result.applied, 34.33);
  assert.equal(result.refund, 65.72);
});
