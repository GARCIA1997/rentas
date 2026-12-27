import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentContract, termEnd } from './contractTerm.ts';

test('un contrato termina la víspera de su aniversario', () => {
  assert.equal(termEnd('2026-01-01', 12).slice(0, 10), '2026-12-31');
  assert.equal(termEnd('2026-03-15T00:00:00.000Z', 6).slice(0, 10), '2026-09-14');
});

test('se ajusta a los meses cortos', () => {
  assert.equal(termEnd('2026-08-31', 6).slice(0, 10), '2027-02-28');
});

test('en un cambio de propiedad sigue en la anterior hasta el día del cambio', () => {
  const old = { status: 'ACTIVE', startDate: '2026-01-01T00:00:00.000Z' };
  const next = { status: 'ACTIVE', startDate: '2026-05-10T00:00:00.000Z' };
  assert.equal(currentContract([next, old], '2026-05-09'), old);
  assert.equal(currentContract([next, old], '2026-05-10'), next);
  assert.equal(currentContract([{ ...old, status: 'EXPIRED' }], '2026-05-10'), undefined);
});
