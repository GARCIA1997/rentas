const UNITS = [
  '', 'un', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece',
  'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiún', 'veintidós',
  'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve',
];
const TENS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const HUNDREDS = [
  '', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos',
  'ochocientos', 'novecientos',
];

const belowThousand = (value) => {
  if (value === 100) return 'cien';
  const rest = value % 100;
  const tens = rest < 30 ? UNITS[rest] : [TENS[Math.floor(rest / 10)], UNITS[rest % 10]].filter(Boolean).join(' y ');
  return [HUNDREDS[Math.floor(value / 100)], tens].filter(Boolean).join(' ');
};

const belowMillion = (value) => {
  const thousands = Math.floor(value / 1000);
  const prefix = thousands === 0 ? '' : thousands === 1 ? 'mil' : `${belowThousand(thousands)} mil`;
  return [prefix, belowThousand(value % 1000)].filter(Boolean).join(' ');
};

/** Importe con letra, como se acostumbra en un recibo: "Siete mil quinientos pesos 00/100 M.N." */
export const amountInWords = (amount) => {
  const [pesos, cents] = Number(amount).toFixed(2).split('.');
  const value = Number(pesos);
  const millions = Math.floor(value / 1_000_000);
  const rest = belowMillion(value % 1_000_000);
  const millionWords = millions === 0 ? '' : millions === 1 ? 'un millón' : `${belowMillion(millions)} millones`;
  const words = [millionWords, rest].filter(Boolean).join(' ') || 'cero';
  const currency = value === 1 ? 'peso' : millions > 0 && !rest ? 'de pesos' : 'pesos';
  return `${words[0].toUpperCase()}${words.slice(1)} ${currency} ${cents}/100 M.N.`;
};
