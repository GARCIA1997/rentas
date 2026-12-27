import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findFrameIssue, glareRatio, measureDetail, motionBetween, type GrayFrame } from './frameQuality.ts';

const WIDTH = 256;
const HEIGHT = 384;

const paint = (pixel: (x: number, y: number) => number): GrayFrame => ({
  width: WIDTH,
  height: HEIGHT,
  data: Uint8ClampedArray.from({ length: WIDTH * HEIGHT }, (_, i) => pixel(i % WIDTH, Math.floor(i / WIDTH))),
});

/** Renglones de "texto": barras de 4 px sobre fondo claro, con el borde repartido en `blur` px. */
const printed = (blur: number, ink = 40, paper = 210) =>
  paint((x) => {
    const phase = Math.abs((x % 32) - 16);
    const coverage = Math.min(1, Math.max(0, (phase - 6) / blur + 0.5));
    return ink + (paper - ink) * coverage;
  });

const issueOf = (frame: GrayFrame, motion = 0) => findFrameIssue(measureDetail(frame), glareRatio(frame), motion);

describe('calidad del encuadre', () => {
  it('acepta impresión nítida', () => assert.equal(issueOf(printed(1)), null));

  it('rechaza la misma impresión desenfocada', () => assert.equal(issueOf(printed(8)), 'blurry'));

  it('no confunde el ruido de una mesa lisa con texto', () => {
    assert.equal(issueOf(paint((x, y) => 128 + ((x * 7 + y * 13) % 17))), 'blurry');
  });

  it('avisa cuando falta luz', () => assert.equal(issueOf(printed(1, 5, 60)), 'dark'));

  it('avisa de un reflejo que quema una zona, no de letras blancas', () => {
    const base = printed(1);
    const glare = paint((x, y) => (Math.hypot(x - 128, y - 190) < 40 ? 255 : base.data[y * WIDTH + x]));
    assert.equal(issueOf(glare), 'glare');
    assert.equal(issueOf(paint((x) => (x % 16 < 4 ? 255 : 90))), null);
  });

  it('espera a que el teléfono esté quieto', () => {
    assert.equal(issueOf(printed(1), 20), 'moving');
    assert.equal(motionBetween(printed(1), null), Infinity);
    assert.equal(motionBetween(printed(1), printed(1)), 0);
  });
});
