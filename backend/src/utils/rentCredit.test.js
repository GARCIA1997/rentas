import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { applyRentCredit, unusedRent } from './rentCredit.js';

const day = (iso) => new Date(`${iso}T00:00:00.000Z`);
const rents = (count) => Array.from({ length: count }, (_, i) => ({ paymentNumber: i + 1 }));

describe('unusedRent', () => {
  const contract = { startDate: day('2026-01-01'), monthlyRent: '6000' };

  it('calcula los días ya cobrados después del cambio', () => {
    // Abril tiene 30 días; del 16 al 30 son 15.
    assert.equal(unusedRent({ ...contract, rents: rents(4), moveDate: day('2026-04-16') }), 3000);
  });

  it('no hay nada a favor si el cambio coincide con el fin del mes cobrado', () => {
    assert.equal(unusedRent({ ...contract, rents: rents(4), moveDate: day('2026-05-01') }), 0);
  });

  it('cuenta el mes desde el inicio del contrato, no desde el día de pago', () => {
    // Las tres rentas cubren hasta el 14 de abril, aunque la tercera venciera el 1 de marzo.
    const result = unusedRent({ ...contract, startDate: day('2026-01-15'), rents: rents(3), moveDate: day('2026-03-15') });
    assert.equal(result, 6000);
  });

  it('ignora rentas capturadas a mano sin número', () => {
    assert.equal(unusedRent({ ...contract, rents: [{ paymentNumber: null }], moveDate: day('2026-01-10') }), 0);
  });
});

describe('applyRentCredit', () => {
  const payments = [1, 2, 3].map((paymentNumber) => ({ paymentNumber, amountDue: '5000' }));

  it('descuenta de la primera renta y lo explica', () => {
    const [first, second] = applyRentCredit(payments, 1200.5);
    assert.equal(first.amountDue, 3799.5);
    assert.match(first.notes, /1200\.50/);
    assert.deepEqual(second, payments[1]);
  });

  it('pasa a la siguiente renta lo que no cabe en la primera', () => {
    const result = applyRentCredit(payments, 5800);
    assert.deepEqual(result.map(({ paymentNumber, amountDue }) => [paymentNumber, Number(amountDue)]), [[2, 4200], [3, 5000]]);
  });

  it('sin descuento deja el calendario igual', () => {
    assert.equal(applyRentCredit(payments, 0), payments);
  });
});
