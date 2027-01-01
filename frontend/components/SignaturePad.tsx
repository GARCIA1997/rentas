'use client';

import { PointerEvent, useRef, useState } from 'react';

export type SignatureStrokes = [number, number][][];

// Mismo lienzo que valida el servidor en backend/src/utils/signatureStrokes.js.
const WIDTH = 1000;
const HEIGHT = 400;
const MIN_STEP = 5;
const MIN_SIGNATURE_WIDTH = 80;

const clamp = (value: number, max: number) => Math.min(max, Math.max(0, Math.round(value)));

/** ¿Hay una firma, y no un toque accidental? El servidor aplica la misma regla. */
export const hasSignature = (strokes: SignatureStrokes) => {
  const xs = strokes.flat().map(([x]) => x);
  return xs.length >= 8 && Math.max(...xs) - Math.min(...xs) >= MIN_SIGNATURE_WIDTH;
};

/** Recuadro para firmar con el dedo. Entrega trazos y no una imagen: pesa menos y se imprime nítido. */
export function SignaturePad({
  label,
  strokes,
  onChange,
  isLocked = false,
  placeholder = 'Firma aquí con el dedo',
}: {
  label: string;
  strokes: SignatureStrokes;
  onChange: (strokes: SignatureStrokes) => void;
  /** Muestra una firma ya guardada: para cambiarla hay que borrarla, no se le agregan trazos. */
  isLocked?: boolean;
  placeholder?: string;
}) {
  const [current, setCurrent] = useState<[number, number][]>([]);
  const activePointer = useRef<number | null>(null);

  const pointOf = (e: PointerEvent<SVGSVGElement>): [number, number] => {
    const box = e.currentTarget.getBoundingClientRect();
    return [clamp(((e.clientX - box.left) / box.width) * WIDTH, WIDTH), clamp(((e.clientY - box.top) / box.height) * HEIGHT, HEIGHT)];
  };

  const start = (e: PointerEvent<SVGSVGElement>) => {
    // La palma apoyada es otro puntero: sólo cuenta el primero.
    if (isLocked || activePointer.current !== null) return;
    activePointer.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    setCurrent([pointOf(e)]);
  };

  const move = (e: PointerEvent<SVGSVGElement>) => {
    if (activePointer.current !== e.pointerId) return;
    const [x, y] = pointOf(e);
    setCurrent((points) => {
      const [lastX, lastY] = points[points.length - 1];
      return Math.hypot(x - lastX, y - lastY) < MIN_STEP ? points : [...points, [x, y]];
    });
  };

  const end = (e: PointerEvent<SVGSVGElement>) => {
    if (activePointer.current !== e.pointerId) return;
    activePointer.current = null;
    onChange([...strokes, current]);
    setCurrent([]);
  };

  const isEmpty = strokes.length === 0 && current.length === 0;

  return (
    <div>
      <div className="relative">
        <svg
          role="img"
          aria-label={label}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          className={`block w-full select-none text-heading ${isLocked ? '' : 'touch-none'}`}
          fill="none"
          stroke="currentColor"
          strokeWidth={7}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <line x1={80} x2={WIDTH - 80} y1={320} y2={320} className="text-line" strokeWidth={3} />
          {[...strokes, current].map((points, i) => points.length > 0 && <path key={i} d={`M${points.map((point) => point.join(' ')).join('L')}`} />)}
        </svg>
        {isEmpty && <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-[17px] text-muted">{placeholder}</p>}
      </div>
      {!isEmpty && (
        <button type="button" onClick={() => onChange([])} className="flex min-h-11 w-full items-center justify-center border-t border-line text-[17px] text-accent active:bg-fill">
          {isLocked ? 'Usar otra firma' : 'Borrar y firmar otra vez'}
        </button>
      )}
    </div>
  );
}
