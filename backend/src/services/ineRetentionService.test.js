import assert from 'node:assert/strict';
import { test } from 'node:test';
import { endedBefore } from './ineRetentionService.js';

const limit = new Date('2026-01-01');
const old = new Date('2025-06-30');
const recent = new Date('2026-06-30');
const expired = (endDate) => ({ status: 'EXPIRED', cancelledAt: null, endDate });
const cancelled = (cancelledAt) => ({ status: 'CANCELLED', cancelledAt, endDate: old });

test('el plazo se cumple sólo si todos los contratos terminaron antes del límite', () => {
  assert.equal(endedBefore([expired(old), cancelled(old)], limit), true);
  assert.equal(endedBefore([expired(old), expired(recent)], limit), false);
  assert.equal(endedBefore([cancelled(recent)], limit), false);
});

test('un contrato sin fecha de término conserva las fotos', () => {
  assert.equal(endedBefore([expired(null)], limit), false);
  assert.equal(endedBefore([cancelled(null)], limit), false);
  assert.equal(endedBefore([expired(old), cancelled(null)], limit), false);
});
