import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findCard } from './cardBounds.ts';
import type { GrayFrame } from './frameQuality.ts';

const WIDTH = 360;
const HEIGHT = 480;
const CARD = { left: 60, top: 50, width: 240, height: 380 };

/** Credencial de pie, con renglones impresos, inclinada `tilt` grados sobre un fondo dado. */
const photo = (background: (x: number, y: number) => number, tilt = 0, paper = 215): GrayFrame => {
  const angle = (tilt * Math.PI) / 180;
  const [cx, cy] = [CARD.left + CARD.width / 2, CARD.top + CARD.height / 2];
  return {
    width: WIDTH,
    height: HEIGHT,
    data: Uint8ClampedArray.from({ length: WIDTH * HEIGHT }, (_, i) => {
      const [dx, dy] = [(i % WIDTH) - cx, Math.floor(i / WIDTH) - cy];
      const x = dx * Math.cos(angle) + dy * Math.sin(angle);
      const y = -dx * Math.sin(angle) + dy * Math.cos(angle);
      if (Math.abs(x) > CARD.width / 2 || Math.abs(y) > CARD.height / 2) return background(i % WIDTH, Math.floor(i / WIDTH));
      const isText = Math.abs(x) < 90 && Math.abs(y) < 150 && Math.floor(x + 200) % 20 < 6 && Math.floor(y + 200) % 9 < 6;
      return isText ? 60 : paper;
    }),
  };
};

const table = () => 70;

describe('contorno de la credencial', () => {
  it('recorta el fondo con un margen pequeño', () => {
    const found = findCard(photo(table));
    assert.ok(found);
    assert.ok(found.left <= CARD.left && found.left > CARD.left - 15);
    assert.ok(found.top <= CARD.top && found.top > CARD.top - 15);
    assert.ok(found.width >= CARD.width && found.width < CARD.width + 30);
    assert.ok(found.height >= CARD.height && found.height < CARD.height + 30);
  });

  it('inclinada, conserva las cuatro esquinas', () => {
    const found = findCard(photo(table, 3));
    assert.ok(found);
    const [w, h] = [CARD.width + CARD.height * Math.sin(0.0523), CARD.height + CARD.width * Math.sin(0.0523)];
    assert.ok(found.width >= w - 2 && found.height >= h - 2);
  });

  it('sin orillas distinguibles no recorta', () => {
    assert.equal(findCard(photo(() => 213)), null);
    assert.equal(findCard(photo((x, y) => ((x >> 4) + (y >> 4)) % 2 ? 200 : 60)), null);
  });

  it('una mesa vacía no es una credencial', () => {
    assert.equal(findCard({ width: WIDTH, height: HEIGHT, data: new Uint8ClampedArray(WIDTH * HEIGHT).fill(90) }), null);
  });
});
