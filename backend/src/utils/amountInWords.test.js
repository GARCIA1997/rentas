import test from 'node:test';
import assert from 'node:assert/strict';
import { amountInWords } from './amountInWords.js';

test('escribe el importe con letra', () => {
  const cases = {
    '0.50': 'Cero pesos 50/100 M.N.',
    1: 'Un peso 00/100 M.N.',
    21: 'Veintiún pesos 00/100 M.N.',
    100: 'Cien pesos 00/100 M.N.',
    131: 'Ciento treinta y un pesos 00/100 M.N.',
    1000: 'Mil pesos 00/100 M.N.',
    '7500.05': 'Siete mil quinientos pesos 05/100 M.N.',
    21040: 'Veintiún mil cuarenta pesos 00/100 M.N.',
    1000000: 'Un millón de pesos 00/100 M.N.',
    2500100: 'Dos millones quinientos mil cien pesos 00/100 M.N.',
  };
  for (const [amount, words] of Object.entries(cases)) assert.equal(amountInWords(amount), words);
});
