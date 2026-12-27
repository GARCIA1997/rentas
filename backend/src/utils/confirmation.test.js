import assert from 'node:assert/strict';
import test from 'node:test';
import { matchesName } from './confirmation.js';

test('acepta el nombre sin acentos, mayúsculas ni espacios de más', () => {
  assert.ok(matchesName(' jose  nunez ', 'José Núñez'));
});

test('rechaza un nombre incompleto o vacío', () => {
  assert.ok(!matchesName('José', 'José Núñez'));
  assert.ok(!matchesName(undefined, 'José Núñez'));
});
