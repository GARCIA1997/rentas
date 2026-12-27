import assert from 'node:assert/strict';
import { test } from 'node:test';
import { termEnd } from './contractTerm.ts';

test('un contrato termina la víspera de su aniversario', () => {
  assert.equal(termEnd('2026-01-01', 12).slice(0, 10), '2026-12-31');
  assert.equal(termEnd('2026-03-15T00:00:00.000Z', 6).slice(0, 10), '2026-09-14');
});

test('se ajusta a los meses cortos', () => {
  assert.equal(termEnd('2026-08-31', 6).slice(0, 10), '2027-02-28');
});
