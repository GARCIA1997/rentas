import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, paymentDateIn, termEnd } from './contractTerm.js';

const day = (date) => new Date(date).toISOString().slice(0, 10);

describe('termEnd', () => {
  test('termina el día previo al aniversario', () => {
    assert.equal(day(termEnd('2026-01-01', 12)), '2026-12-31');
    assert.equal(day(termEnd('2026-03-15', 6)), '2026-09-14');
  });

  test('si el mes final no tiene ese día, termina el último de ese mes', () => {
    assert.equal(day(termEnd('2026-08-31', 6)), '2027-02-28');
  });

  test('renovar año con año no recorre la fecha', () => {
    let start = new Date('2026-01-01');
    for (let year = 0; year < 5; year += 1) {
      const end = termEnd(start, 12);
      start = new Date(end.getTime() + 24 * 60 * 60 * 1000);
    }
    assert.equal(day(start), '2031-01-01');
  });
});

test('addMonths no desborda al mes siguiente', () => {
  assert.equal(day(addMonths('2026-01-31', 1)), '2026-02-28');
  assert.equal(day(addMonths('2026-11-30', 3)), '2027-02-28');
});

test('paymentDateIn topa el día en 28', () => {
  assert.equal(day(paymentDateIn(new Date('2026-02-10'), 31)), '2026-02-28');
});
