import test from 'node:test';
import assert from 'node:assert/strict';
import { findCurp, isValidCurp } from './curp.ts';
import { extractAddress, extractClaveElector, parseIneData } from './ineParser.ts';
import { mergeNames } from './ineName.ts';
import { extractMrzData } from './mrzParser.ts';

// Todos los datos son inventados.
const CURP = 'MUHG850312MCMXRD04';
const TODAY = '2026-12-27';

const checkDigit = (field: string) =>
  [...field].reduce((sum, char, i) => {
    const value = /\d/.test(char) ? Number(char) : char === '<' ? 0 : char.charCodeAt(0) - 55;
    return sum + value * [7, 3, 1][i % 3];
  }, 0) % 10;

const buildMrz = ({ name = 'MUNOZ<HERNANDEZ<<MARIA', birth = '850312', sex = 'F', expiry = '341231' } = {}) =>
  [
    `IDMEX123456789${checkDigit('123456789')}<<1234567890123`,
    `${birth}${checkDigit(birth)}${sex}${expiry}${checkDigit(expiry)}MEX<02<<12345<`.padEnd(30, '<'),
    name.padEnd(30, '<').slice(0, 30),
  ].join('\n');

const FRONT = `NOMBRE
MUÑOZ
HERNANDEZ
MARIA GUADALUPE
DOMICILIO
C HIDALGO 12
COL CENTRO 28970
VILLA DE ALVAREZ, COL.
CLAVE DE ELECTOR MZHRGD85031206M100
CURP ${CURP}
VIGENCIA 2024 - 2034`;

const parse = (mrzText: string, frontText = FRONT) => parseIneData({ frontText, mrz: extractMrzData(mrzText) }, TODAY);

test('el dígito verificador acepta la CURP correcta y rechaza una letra cambiada', () => {
  assert.equal(isValidCurp(CURP), true);
  assert.equal(isValidCurp('MVHG850312MCMXRD04'), false);
});

test('la CURP rechaza entidades y fechas que no existen', () => {
  assert.equal(isValidCurp('MUHG850231MCMXRD04'), false);
  assert.equal(isValidCurp('MUHG850312MXXXRD04'), false);
});

test('corrige O por 0 e I por 1 antes de buscar la CURP', () => {
  for (const misread of ['MUHG85O312MCMXRD04', 'MUHG8503I2MCMXRD04', 'MUHG850312MCMXRDO4']) {
    assert.deepEqual(findCurp(`RUIDO CURP ${misread} FIN`), { value: CURP, verified: true });
  }
});

test('una CURP con forma correcta pero sin verificador queda por revisar', () => {
  assert.deepEqual(findCurp('CURP MVHG850312MCMXRD04'), { value: 'MVHG850312MCMXRD04', verified: false });
});

test('entre varias lecturas gana la que cuadra', () => {
  assert.deepEqual(findCurp(`MVHG850312MCMXRD04\n${CURP}`), { value: CURP, verified: true });
});

test('conserva la Ñ y el nombre completo aunque el MRZ venga cortado', () => {
  const result = parse(buildMrz({ name: 'MUNOZ<HERNANDEZ<<MARIA<GUADALUPE' }));
  assert.equal(result.fullName, 'MUÑOZ HERNANDEZ MARIA GUADALUPE');
  assert.equal(result.statuses.fullName, 'verified');
  assert.equal(result.confidence, 'high');
});

test('si una palabra no coincide usa la del MRZ y pide revisión', () => {
  const merged = mergeNames('MUÑOZ HERNANOEZ MARIA', { fullName: 'MUNOZ HERNANDEZ MARIA', truncated: false });
  assert.deepEqual(merged, { value: 'MUÑOZ HERNANDEZ MARIA', verified: false });
});

test('un nombre de una sola cara queda por revisar', () => {
  assert.equal(mergeNames(null, { fullName: 'LOPEZ RUIZ ANA', truncated: false })?.verified, false);
  assert.equal(mergeNames('LOPEZ RUIZ ANA', null)?.verified, false);
  assert.equal(mergeNames(null, null), null);
});

test('un MRZ sin cortar no confirma un nombre al que le falta una palabra', () => {
  const merged = mergeNames('LOPEZ RUIZ ANA MARIA', { fullName: 'LOPEZ RUIZ ANA', truncated: false });
  assert.equal(merged?.verified, false);
});

test('avisa cuando la credencial venció, por el reverso o por el frente', () => {
  assert.match(parse(buildMrz({ expiry: '201231' })).warnings.join(), /ya venció/);
  assert.match(parse('', 'VIGENCIA 2015 - 2025').warnings.join(), /ya venció/);
  assert.deepEqual(parse(buildMrz()).warnings, []);
});

test('una fecha del MRZ que no cuadra cede ante la CURP', () => {
  const damaged = buildMrz({ name: 'MUNOZ<HERNANDEZ<<MARIA<GUADALUPE' }).replace('850312', '860312');
  const result = parse(damaged);
  assert.equal(result.birthDate, '1985-03-12');
  assert.equal(result.statuses.birthDate, 'verified');
});

test('una fecha del MRZ que no cuadra y sin CURP nunca se marca verificada', () => {
  const result = parse(buildMrz().replace('850312', '860312'), '');
  assert.equal(result.statuses.birthDate, 'review');
  assert.notEqual(result.confidence, 'high');
});

test('dos fechas verificadas que se contradicen piden revisión', () => {
  const result = parse(buildMrz({ birth: '900101' }));
  assert.equal(result.statuses.birthDate, 'review');
  assert.equal(result.statuses.curp, 'review');
  assert.equal(result.warnings.length, 1);
});

test('un MRZ mal leído no estropea un nombre bien leído del frente', () => {
  const merged = mergeNames('MUÑOZ HERNANDEZ MARIA GUADALUPE', { fullName: 'MUNOZ HERNANDEZ MARTIA GUADA', truncated: false });
  assert.deepEqual(merged, { value: 'MUÑOZ HERNANDEZ MARIA GUADALUPE', verified: false });
});

test('la M del reverso no acusa contradicción: puede ser masculino o mujer', () => {
  assert.deepEqual(parse(buildMrz({ sex: 'M' })).warnings, []);
  assert.equal(parse(buildMrz({ sex: 'H' })).warnings.length, 1);
});

test('la clave de elector se corrige por posición y se cruza con la fecha', () => {
  assert.equal(extractClaveElector('CLAVE DE ELECTOR MZHRGD85O312O6M1OO'), 'MZHRGD85031206M100');
  assert.equal(parse(buildMrz()).statuses.idDocument, 'verified');
});

test('lee el CIC sólo si cuadra su verificador', () => {
  assert.equal(parse(buildMrz()).ineCic, '123456789');
  assert.equal(parse(buildMrz().replace('123456789', '123456780')).ineCic, undefined);
});

test('el domicilio se detiene en la siguiente etiqueta', () => {
  assert.equal(extractAddress(FRONT), 'C HIDALGO 12, COL CENTRO 28970, VILLA DE ALVAREZ, COL.');
});

test('sin texto no inventa nada', () => {
  assert.deepEqual(parse('', ''), {
    fullName: undefined, curp: undefined, birthDate: undefined, address: undefined, idDocument: undefined,
    ineExpiryDate: undefined, ineCic: undefined, statuses: {}, confidence: 'low', warnings: [],
  });
});
