import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError } from './apiError.ts';
import { cleanAmount, groupAmount } from './formatMoney.ts';

test('cleanAmount acepta montos tecleados y pegados', () => {
  assert.equal(cleanAmount('$6,500.00'), '6500.00');
  assert.equal(cleanAmount('6,500'), '6500');
  assert.equal(cleanAmount('12,', '12'), '12.');
  assert.equal(cleanAmount('12.5,', '12.5'), '12.5');
  assert.equal(cleanAmount('.5'), '0.5');
  assert.equal(cleanAmount('10.999'), '10.99');
  assert.equal(cleanAmount('abc'), '');
});

test('groupAmount separa miles y conserva centavos', () => {
  assert.equal(groupAmount('6500.00'), '6,500');
  assert.equal(groupAmount('1234567.5'), '1,234,567.50');
  assert.equal(groupAmount(''), '');
});

test('ApiError ubica cada error en su campo', () => {
  const invalid = new ApiError({ errors: [{ path: 'phone', msg: 'A' }, { path: 'phone', msg: 'B' }, { path: 'curp', msg: 'C' }] }, 'x');
  assert.deepEqual(invalid.fields, { phone: 'A', curp: 'C' });
  assert.equal(invalid.message, 'A');
  assert.deepEqual(new ApiError({ error: 'Ya existe', field: 'phone' }, 'x').fields, { phone: 'Ya existe' });
  assert.equal(new ApiError({}, 'Sin conexión').message, 'Sin conexión');
});
