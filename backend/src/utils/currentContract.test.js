import assert from 'node:assert/strict';
import { it } from 'node:test';
import { currentContract } from './currentContract.js';

const day = (iso) => new Date(`${iso}T00:00:00.000Z`);
const old = { id: 'old', startDate: day('2026-01-01') };
const next = { id: 'next', startDate: day('2026-05-10') };

it('sigue en la propiedad anterior hasta el día del cambio', () => {
  assert.equal(currentContract([next, old], day('2026-05-09')).id, 'old');
  assert.equal(currentContract([old, next], day('2026-05-10')).id, 'next');
});

it('si sólo tiene uno por empezar, es ése', () => {
  assert.equal(currentContract([next], day('2026-05-01')).id, 'next');
  assert.equal(currentContract([], day('2026-05-01')), undefined);
});
