// Mide si el encuadre de la cámara ya sirve para leer, a partir de luminancia (0–255).
// Puro y sin canvas, para poder probarlo con imágenes sintéticas.

export type FrameIssue = 'dark' | 'glare' | 'blurry' | 'moving';

export interface FrameStats {
  brightness: number;
  /** Fracción del encuadre con impresión legible: casi cero en una mesa o una mano. */
  printed: number;
  /** Salto de los bordes entre dos píxeles, relativo a su contraste: 0.4 nítido, 0.2 borroso. */
  sharpness: number;
}

export interface GrayFrame {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/**
 * Alto al que se analiza el encuadre. Fijo, para que los umbrales signifiquen lo mismo en
 * cualquier cámara; es también lo mínimo que el OCR necesita para resolver la CURP.
 */
export const ANALYSIS_HEIGHT = 1280;

const TILE = 64;
/** Contraste mínimo para considerar que un bloque tiene letras y no ruido del sensor. */
const MIN_TILE_CONTRAST = 60;
const MIN_BRIGHTNESS = 55;
const MIN_PRINTED = 0.12;
const MIN_SHARPNESS = 0.3;
const MIN_GLARE = 0.015;
/** Más que esto no es un reflejo sino papel claro muy iluminado, que aún se puede leer. */
const MAX_GLARE = 0.35;
const MAX_MOTION = 7;

/** De RGBA a luminancia. */
export function toGray(rgba: Uint8ClampedArray, width: number, height: number): GrayFrame {
  const data = new Uint8ClampedArray(width * height);
  for (let i = 0; i < data.length; i++) {
    data[i] = rgba[i * 4] * 0.299 + rgba[i * 4 + 1] * 0.587 + rgba[i * 4 + 2] * 0.114;
  }
  return { data, width, height };
}

/**
 * Nitidez por bloques, sólo sobre los que tienen impresión: así no importa qué parte de la
 * credencial esté lisa. Se toma el percentil 70 porque la fotografía es suave aun enfocada.
 */
export function measureDetail({ data, width, height }: GrayFrame): FrameStats {
  const ratios: number[] = [];
  let sum = 0;
  let tiles = 0;
  for (let top = 0; top + TILE <= height; top += TILE) {
    for (let left = 0; left + TILE <= width; left += TILE) {
      let min = 255;
      let max = 0;
      let steepest = 0;
      for (let y = top; y < top + TILE - 1; y++) {
        for (let x = left; x < left + TILE - 1; x++) {
          const i = y * width + x;
          const value = data[i];
          if (value < min) min = value;
          if (value > max) max = value;
          const step = Math.max(Math.abs(value - data[i + 1]), Math.abs(value - data[i + width]));
          if (step > steepest) steepest = step;
          sum += value;
        }
      }
      tiles++;
      if (max - min >= MIN_TILE_CONTRAST) ratios.push(steepest / (max - min));
    }
  }
  if (!tiles) return { brightness: 0, printed: 0, sharpness: 0 };
  ratios.sort((a, b) => a - b);
  return {
    brightness: sum / (tiles * (TILE - 1) ** 2),
    printed: ratios.length / tiles,
    sharpness: ratios[Math.floor(ratios.length * 0.7)] ?? 0,
  };
}

/**
 * Fracción del encuadre quemada por un reflejo. Se cuentan bloques completos: una letra blanca
 * o un borde claro no llenan un bloque, un reflejo sí.
 */
export function glareRatio({ data, width, height }: GrayFrame, block = 6): number {
  let burned = 0;
  let total = 0;
  for (let y = 0; y + block <= height; y += block) {
    for (let x = 0; x + block <= width; x += block) {
      total++;
      let isBurned = true;
      for (let dy = 0; dy < block && isBurned; dy++) {
        for (let dx = 0; dx < block; dx++) {
          if (data[(y + dy) * width + x + dx] < 252) {
            isBurned = false;
            break;
          }
        }
      }
      if (isBurned) burned++;
    }
  }
  return total ? burned / total : 0;
}

/** Diferencia media con el cuadro anterior. */
export function motionBetween(current: GrayFrame, previous: GrayFrame | null): number {
  if (!previous || previous.data.length !== current.data.length) return Infinity;
  let sum = 0;
  for (let i = 0; i < current.data.length; i++) sum += Math.abs(current.data[i] - previous.data[i]);
  return sum / current.data.length;
}

/** Lo primero que hay que corregir, o null si ya se puede disparar. */
export function findFrameIssue(detail: FrameStats, glare: number, motion: number): FrameIssue | null {
  if (detail.brightness < MIN_BRIGHTNESS) return 'dark';
  if (glare > MIN_GLARE && glare < MAX_GLARE) return 'glare';
  if (motion > MAX_MOTION) return 'moving';
  if (detail.printed < MIN_PRINTED || detail.sharpness < MIN_SHARPNESS) return 'blurry';
  return null;
}
