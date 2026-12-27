import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, mexicoHour, mexicoToday } from './mexicoDate.js';

test('mexicoToday usa el día de México, no el de UTC', () => {
  // 02:00 UTC del 6 son las 20:00 del 5 en México.
  assert.equal(mexicoToday(new Date('2027-01-06T02:00:00Z')).toISOString(), '2027-01-05T00:00:00.000Z');
});

test('un pago que vence hoy no está vencido a las 9:00', () => {
  const dueDate = new Date('2027-01-05T00:00:00Z');
  assert.equal(dueDate < mexicoToday(new Date('2027-01-05T15:00:00Z')), false);
  assert.equal(dueDate < mexicoToday(new Date('2027-01-06T15:00:00Z')), true);
});

test('addDays cruza de mes y mexicoHour da la hora local', () => {
  assert.equal(addDays(new Date('2027-01-31T00:00:00Z'), 1).toISOString(), '2027-02-01T00:00:00.000Z');
  assert.equal(mexicoHour(new Date('2027-01-05T06:00:00Z')), 0);
});
