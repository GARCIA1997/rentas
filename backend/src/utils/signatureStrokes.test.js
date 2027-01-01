import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidSignature, signatureSvg } from './signatureStrokes.js';

const line = Array.from({ length: 20 }, (_, i) => [i * 20, 100 + (i % 3) * 30]);

test('acepta una firma de varios trazos', () => {
  assert.equal(isValidSignature([line, [[500, 200]]]), true);
});

test('rechaza lo que no es una firma', () => {
  const dot = Array.from({ length: 20 }, () => [500, 200]);
  for (const strokes of [undefined, 'x', [], [[]], [dot], [line.slice(0, 3)], [null], Array.from({ length: 61 }, () => line)]) {
    assert.equal(isValidSignature(strokes), false, JSON.stringify(strokes)?.slice(0, 60));
  }
});

test('sólo admite números dentro del lienzo: el trazo termina en el HTML del PDF', () => {
  for (const point of [['"/><script>', 1], [1, 401], [-1, 0], [1.5, 2], [1, 2, 3], [NaN, 1]]) {
    assert.equal(isValidSignature([[...line, point]]), false, String(point));
  }
});

test('dibuja un camino por trazo', () => {
  assert.match(signatureSvg([[[1, 2], [3, 4]], [[5, 6]], []]), /<path d="M1 2L3 4"\/><path d="M5 6"\/><\/svg>$/);
});
