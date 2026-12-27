import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { contractsOverlap } from './contractOverlap.js';

const NOW = new Date('2026-06-15');
const active = (overrides = {}) => ({
  id: 'activo',
  startDate: '2026-01-01',
  endDate: '2027-01-01',
  autoRenewal: false,
  ...overrides,
});
const draft = (startDate, endDate, previousContractId = null) => ({ startDate, endDate, previousContractId });

describe('contractsOverlap', () => {
  test('detecta el empalme de fechas', () => {
    assert.equal(contractsOverlap(active(), draft('2026-07-01', '2027-07-01'), NOW), true);
  });

  test('permite empezar el día en que termina el anterior', () => {
    assert.equal(contractsOverlap(active(), draft('2027-01-01', '2028-01-01'), NOW), false);
  });

  test('permite dar de alta un periodo anterior al vigente', () => {
    assert.equal(contractsOverlap(active(), draft('2025-01-01', '2026-01-01'), NOW), false);
  });

  test('un contrato prorrogado sigue ocupando la propiedad', () => {
    const extended = active({ endDate: '2026-03-01', autoRenewal: true });
    assert.equal(contractsOverlap(extended, draft('2026-07-01', '2027-07-01'), NOW), true);
  });

  test('un contrato terminado sin renovación automática no estorba', () => {
    const finished = active({ endDate: '2026-03-01' });
    assert.equal(contractsOverlap(finished, draft('2026-07-01', '2027-07-01'), NOW), false);
  });

  test('la renovación sustituye la prórroga del contrato que renueva', () => {
    const extended = active({ endDate: '2026-03-01', autoRenewal: true });
    assert.equal(contractsOverlap(extended, draft('2026-03-02', '2027-03-02', 'activo'), NOW), false);
  });
});
