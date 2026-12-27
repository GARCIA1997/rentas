// Contorno de la credencial dentro de una foto, para archivarla sin el fondo.
//
// Es independiente del recorte que usa el OCR (`detectCardBounds` en imagePreprocess.ts):
// aquél sólo aprieta el margen. Éste busca las cuatro orillas y, si no está seguro, devuelve
// null: guardar de más es preferible a cortar un dato de la identificación.

import type { GrayFrame } from './frameQuality';

export interface Bounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Line {
  /** Posición a la mitad de la imagen. */
  at: number;
  slope: number;
  votes: number;
}

const CARD_RATIO = 85.6 / 54;
/** Tolerancia por perspectiva. Más amplia aceptaría como orilla una franja impresa. */
const MAX_RATIO_ERROR = 0.07;
const MIN_STEP = 10;
const SLOPES = Array.from({ length: 15 }, (_, i) => (i - 7) / 70); // ±5.7°
const MAX_LINES = 16;
const MIN_SIDE_SUPPORT = 0.6;
const MIN_MEAN_SUPPORT = 0.75;
/** La credencial debe ocupar al menos esta fracción de cada lado de la foto. */
const MIN_SPAN = 0.3;
const MARGIN = 0.02;

/** Lee la imagen por filas o por columnas, para buscar igual orillas verticales y horizontales. */
function axisReader({ data, width, height }: GrayFrame, isVertical: boolean) {
  const across = isVertical ? width : height;
  const along = isVertical ? height : width;
  const strideAcross = isVertical ? 1 : width;
  const strideAlong = isVertical ? width : 1;
  /** Salto de luminancia con signo al cruzar la línea. */
  const step = (a: number, l: number) => {
    if (a < 1 || a >= across - 1) return 0;
    const i = a * strideAcross + l * strideAlong;
    return data[i + strideAcross] - data[i - strideAcross];
  };
  return { across, along, step };
}

type Axis = ReturnType<typeof axisReader>;

/** Fracción de la línea, entre dos puntos, que es una orilla con el mismo sentido de contraste. */
function support(axis: Axis, line: Line, from: number, to: number): number {
  const start = Math.max(0, Math.ceil(from));
  const end = Math.min(axis.along - 1, Math.floor(to));
  let rising = 0;
  let falling = 0;
  for (let l = start; l <= end; l++) {
    const at = Math.round(line.at + line.slope * (l - axis.along / 2));
    let high = 0;
    let low = 0;
    for (let offset = -1; offset <= 1; offset++) {
      const value = axis.step(at + offset, l);
      if (value > high) high = value;
      if (value < low) low = value;
    }
    if (high >= MIN_STEP) rising++;
    if (low <= -MIN_STEP) falling++;
  }
  return end > start ? Math.max(rising, falling) / (end - start + 1) : 0;
}

function findLines(axis: Axis): Line[] {
  const best: Line[] = [];
  for (let at = 1; at < axis.across - 1; at++) {
    let line: Line = { at, slope: 0, votes: 0 };
    for (const slope of SLOPES) {
      let rising = 0;
      let falling = 0;
      for (let l = 0; l < axis.along; l += 2) {
        const value = axis.step(Math.round(at + slope * (l - axis.along / 2)), l);
        if (value >= MIN_STEP) rising++;
        else if (value <= -MIN_STEP) falling++;
      }
      const votes = Math.max(rising, falling);
      if (votes > line.votes) line = { at, slope, votes };
    }
    if (line.votes * 2 >= axis.along * MIN_SPAN * 0.7) best.push(line);
  }

  best.sort((a, b) => b.votes - a.votes);
  const picked: Line[] = [];
  const separation = axis.across * 0.012;
  for (const line of best) {
    if (picked.length === MAX_LINES) break;
    if (picked.every((other) => Math.abs(other.at - line.at) > separation)) picked.push(line);
  }
  return picked.sort((a, b) => a.at - b.at);
}

/** Pares de líneas casi paralelas y lo bastante separadas. */
function pairs(lines: Line[], across: number): [Line, Line][] {
  return lines.flatMap((first, i) =>
    lines
      .slice(i + 1)
      .filter((second) => second.at - first.at >= across * MIN_SPAN && Math.abs(second.slope - first.slope) <= 0.05)
      .map((second): [Line, Line] => [first, second]),
  );
}

const positionAt = (line: Line, l: number, axis: Axis) => line.at + line.slope * (l - axis.along / 2);

/** Detalle medio de una franja, para saber si fuera del recorte sigue habiendo impresión. */
function detailIn({ data, width, height }: GrayFrame, left: number, top: number, right: number, bottom: number): number | null {
  const [x0, y0] = [Math.max(1, Math.round(left)), Math.max(1, Math.round(top))];
  const [x1, y1] = [Math.min(width, Math.round(right)), Math.min(height, Math.round(bottom))];
  if (x1 - x0 < 2 || y1 - y0 < 2) return null;
  let sum = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * width + x;
      sum += Math.abs(data[i] - data[i - 1]) + Math.abs(data[i] - data[i - width]);
    }
  }
  return sum / ((x1 - x0) * (y1 - y0));
}

/** Contorno de la credencial con un pequeño margen, o null si no hay certeza. */
export function findCard(frame: GrayFrame): Bounds | null {
  const { width, height } = frame;
  const vertical = axisReader(frame, true);
  const horizontal = axisReader(frame, false);
  const columns = pairs(findLines(vertical), width);
  const rows = pairs(findLines(horizontal), height);

  let best: { score: number; left: number; top: number; right: number; bottom: number } | null = null;
  for (const [left, right] of columns) {
    for (const [top, bottom] of rows) {
      const w = right.at - left.at;
      const h = bottom.at - top.at;
      const ratio = Math.max(w, h) / Math.min(w, h);
      if (Math.abs(ratio / CARD_RATIO - 1) > MAX_RATIO_ERROR) continue;
      // Un rectángulo inclinado gira sus cuatro lados a la vez, en sentidos opuestos por eje.
      if (Math.abs(left.slope + right.slope + top.slope + bottom.slope) > 0.09) continue;

      // Las esquinas son redondeadas: se mide el tramo recto de cada lado.
      const [insetX, insetY] = [w * 0.08, h * 0.08];
      const supports = [
        support(vertical, left, top.at + insetY, bottom.at - insetY),
        support(vertical, right, top.at + insetY, bottom.at - insetY),
        support(horizontal, top, left.at + insetX, right.at - insetX),
        support(horizontal, bottom, left.at + insetX, right.at - insetX),
      ];
      const mean = supports.reduce((sum, value) => sum + value, 0) / 4;
      if (Math.min(...supports) < MIN_SIDE_SUPPORT || mean < MIN_MEAN_SUPPORT) continue;

      // A igual certeza gana el más grande: el error caro es quedarse con un recuadro interior.
      const score = mean + (0.5 * w * h) / (width * height);
      if (best && score <= best.score) continue;
      best = {
        score,
        left: Math.min(positionAt(left, top.at, vertical), positionAt(left, bottom.at, vertical)),
        right: Math.max(positionAt(right, top.at, vertical), positionAt(right, bottom.at, vertical)),
        top: Math.min(positionAt(top, left.at, horizontal), positionAt(top, right.at, horizontal)),
        bottom: Math.max(positionAt(bottom, left.at, horizontal), positionAt(bottom, right.at, horizontal)),
      };
    }
  }
  if (!best) return null;

  const { left, top, right, bottom } = best;
  const [w, h] = [right - left, bottom - top];
  // Si pegado al recorte sigue habiendo tanto detalle como adentro, la orilla encontrada puede
  // ser una franja impresa de la propia credencial.
  const inside = detailIn(frame, left, top, right, bottom) ?? 0;
  const outside = [
    detailIn(frame, left - w * 0.07, top, left - w * 0.02, bottom),
    detailIn(frame, right + w * 0.02, top, right + w * 0.07, bottom),
    detailIn(frame, left, top - h * 0.07, right, top - h * 0.02),
    detailIn(frame, left, bottom + h * 0.02, right, bottom + h * 0.07),
  ];
  if (outside.some((detail) => detail !== null && detail > inside * 0.6)) return null;

  const margin = Math.max(w, h) * MARGIN;
  const x0 = Math.max(0, left - margin);
  const y0 = Math.max(0, top - margin);
  return { left: x0, top: y0, width: Math.min(width, right + margin) - x0, height: Math.min(height, bottom + margin) - y0 };
}
