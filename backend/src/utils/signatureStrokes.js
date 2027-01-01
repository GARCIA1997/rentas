// Una firma se guarda como trazos, no como imagen: listas de puntos [x, y] enteros dentro de un
// lienzo de 1000 × 400. Pesa poco, se imprime nítida y no hay que procesar un archivo ajeno.
// El mismo lienzo usa frontend/components/SignaturePad.tsx.
export const CANVAS = { width: 1000, height: 400 };

const MAX_STROKES = 60;
const MAX_POINTS = 4000;
const MIN_POINTS = 8;
const MIN_WIDTH = 80;

const isCoordinate = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;
const isPoint = (point) =>
  Array.isArray(point) && point.length === 2 && isCoordinate(point[0], CANVAS.width) && isCoordinate(point[1], CANVAS.height);

/** Descarta lo que no es un trazo y lo que no puede ser una firma, como un toque accidental. */
export const isValidSignature = (strokes) => {
  if (!Array.isArray(strokes) || strokes.length === 0 || strokes.length > MAX_STROKES || !strokes.every(Array.isArray)) return false;
  const points = strokes.flat();
  if (points.length < MIN_POINTS || points.length > MAX_POINTS || !points.every(isPoint)) return false;
  const xs = points.map(([x]) => x);
  return Math.max(...xs) - Math.min(...xs) >= MIN_WIDTH;
};

export const signatureSvg = (strokes) => {
  const paths = strokes.filter(({ length }) => length > 0).map((points) => `<path d="M${points.map((point) => point.join(' ')).join('L')}"/>`);
  return `<svg viewBox="0 0 ${CANVAS.width} ${CANVAS.height}" fill="none" stroke="#12305a" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">${paths.join('')}</svg>`;
};
