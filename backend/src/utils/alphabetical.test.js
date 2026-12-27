import assert from 'node:assert/strict';
import test from 'node:test';
import { sortAlphabetically } from './alphabetical.js';

const sorted = (...names) => sortAlphabetically(names.map((name) => ({ name })), 'name').map(({ name }) => name);

test('los acentos y las mayúsculas no cambian el orden', () => {
  assert.deepEqual(sorted('Zoe', 'ángel', 'Beatriz', 'Álvaro', 'andrea'), ['Álvaro', 'andrea', 'ángel', 'Beatriz', 'Zoe']);
});

test('la Ñ va después de la N', () => {
  assert.deepEqual(sorted('Ñáñez', 'Ocampo', 'Nuñez', 'Nunez', 'Nuzco'), ['Nunez', 'Nuñez', 'Nuzco', 'Ñáñez', 'Ocampo']);
});

test('los números se ordenan por valor', () => {
  assert.deepEqual(sorted('Casa 10', 'Local 1', 'Casa 2'), ['Casa 2', 'Casa 10', 'Local 1']);
});
