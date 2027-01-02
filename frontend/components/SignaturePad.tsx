'use client';

import { PointerEvent, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { btnCompact, btnCompactPrimary } from '@/components/ios/buttons';

export type SignatureStrokes = [number, number][][];

// Mismo lienzo que valida el servidor en backend/src/utils/signatureStrokes.js.
const WIDTH = 1000;
const HEIGHT = 400;
const MIN_STEP = 5;
const MIN_SIGNATURE_WIDTH = 80;
/** En un teléfono de pie, la pantalla de firma se dibuja acostada para aprovechar el lado largo. */
const UPRIGHT_PHONE = '(orientation: portrait) and (max-width: 639px)';

const clamp = (value: number, max: number) => Math.min(max, Math.max(0, Math.round(value)));

/** ¿Hay una firma, y no un toque accidental? El servidor aplica la misma regla. */
const hasSignature = (strokes: SignatureStrokes) => {
  const xs = strokes.flat().map(([x]) => x);
  return xs.length >= 8 && Math.max(...xs) - Math.min(...xs) >= MIN_SIGNATURE_WIDTH;
};

const canvas = {
  viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 7,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

const Ink = ({ strokes }: { strokes: SignatureStrokes }) => (
  <>
    <line x1={80} x2={WIDTH - 80} y1={320} y2={320} className="text-line" strokeWidth={3} />
    {strokes.map((points, i) => points.length > 0 && <path key={i} d={`M${points.map((point) => point.join(' ')).join('L')}`} />)}
  </>
);

/** Pantalla completa sólo para firmar. Entrega trazos y no una imagen: pesa menos y se imprime nítido. */
function SignatureScreen({ title, onCancel, onDone }: { title: string; onCancel: () => void; onDone: (strokes: SignatureStrokes) => void }) {
  const [strokes, setStrokes] = useState<SignatureStrokes>([]);
  const [current, setCurrent] = useState<[number, number][]>([]);
  const [isRotated, setIsRotated] = useState(() => window.matchMedia(UPRIGHT_PHONE).matches);
  const activePointer = useRef<number | null>(null);
  const screenRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const query = window.matchMedia(UPRIGHT_PHONE);
    const update = () => setIsRotated(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    screenRef.current?.focus({ preventScroll: true });
    return () => opener?.focus?.({ preventScroll: true });
  }, []);

  // En captura: si no, Escape y Tab también los atendería la hoja de abajo.
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== 'Tab') return;
      e.stopPropagation();
      if (e.key === 'Escape') {
        onCancel();
        return;
      }
      e.preventDefault();
      const buttons = [...(screenRef.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? [])];
      const index = buttons.indexOf(document.activeElement as HTMLElement);
      const next = index === -1 ? (e.shiftKey ? buttons.length - 1 : 0) : (index + (e.shiftKey ? buttons.length - 1 : 1)) % buttons.length;
      buttons[next]?.focus();
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [onCancel]);

  const pointOf = (e: PointerEvent<SVGSVGElement>): [number, number] => {
    const box = e.currentTarget.getBoundingClientRect();
    // Girado, lo ancho del lienzo corre hacia abajo y lo alto hacia la izquierda.
    const x = isRotated ? (e.clientY - box.top) / box.height : (e.clientX - box.left) / box.width;
    const y = isRotated ? (box.right - e.clientX) / box.width : (e.clientY - box.top) / box.height;
    return [clamp(x * WIDTH, WIDTH), clamp(y * HEIGHT, HEIGHT)];
  };

  const start = (e: PointerEvent<SVGSVGElement>) => {
    // La palma apoyada es otro puntero: sólo cuenta el primero.
    if (activePointer.current !== null) return;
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
    setStrokes([...strokes, current]);
    setCurrent([]);
  };

  const isEmpty = strokes.length === 0 && current.length === 0;

  return createPortal(
    <div className="fixed inset-0 z-[75] overflow-hidden bg-canvas">
      <div
        ref={screenRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`absolute flex select-none flex-col gap-3 outline-none ${
          isRotated
            ? 'left-1/2 top-1/2 h-[100dvw] w-[100dvh] -translate-x-1/2 -translate-y-1/2 rotate-90 py-3 pl-[max(1rem,env(safe-area-inset-top))] pr-[max(1rem,env(safe-area-inset-bottom))]'
            : 'inset-0 pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[max(0.75rem,env(safe-area-inset-top))]'
        }`}
      >
        <header className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={onCancel} className={btnCompact}>
            Cancelar
          </button>
          <h2 className="min-w-0 flex-1 truncate text-center text-[17px] leading-[22px] font-semibold text-heading">{title}</h2>
          <button type="button" onClick={() => setStrokes([])} disabled={isEmpty} className={btnCompact}>
            Borrar
          </button>
          <button type="button" onClick={() => onDone(strokes)} disabled={!hasSignature(strokes)} className={btnCompactPrimary}>
            Listo
          </button>
        </header>
        <div className="flex min-h-0 flex-1 items-center justify-center [container-type:size]">
          <div className="relative aspect-[5/2] w-[min(100cqw,250cqh)] overflow-hidden rounded-xl bg-surface">
            <svg
              {...canvas}
              role="img"
              aria-label="Recuadro para firmar"
              onPointerDown={start}
              onPointerMove={move}
              onPointerUp={end}
              onPointerCancel={end}
              className="block h-full w-full touch-none text-heading"
            >
              <Ink strokes={[...strokes, current]} />
            </svg>
            {isEmpty && <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-[17px] text-muted">Firma aquí</p>}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Firma dentro de un formulario: la muestra y abre la pantalla para trazarla. */
export function SignatureField({
  title,
  strokes,
  onChange,
  onRemove,
}: {
  /** De quién es la firma; encabeza la pantalla. */
  title: string;
  strokes: SignatureStrokes;
  onChange: (strokes: SignatureStrokes) => void;
  /** Sólo donde la firma es opcional. */
  onRemove?: () => void;
}) {
  const [isSigning, setIsSigning] = useState(false);
  const isEmpty = strokes.length === 0;
  const action = 'flex min-h-12 w-full items-center justify-center gap-2 border-t border-line text-[17px] first:border-t-0 active:bg-fill';

  return (
    <div>
      {!isEmpty && (
        <svg {...canvas} role="img" aria-label={title} className="mx-auto block w-full max-w-xs text-heading">
          <Ink strokes={strokes} />
        </svg>
      )}
      <button type="button" onClick={() => setIsSigning(true)} className={`${action} font-semibold text-accent`}>
        <span className="material-symbols-outlined text-[22px]">draw</span>
        {isEmpty ? 'Abrir pantalla para firmar' : 'Firmar otra vez'}
      </button>
      {!isEmpty && onRemove && (
        <button type="button" onClick={onRemove} className={`${action} text-danger`}>
          Quitar firma
        </button>
      )}
      {isSigning && (
        <SignatureScreen
          title={title}
          onCancel={() => setIsSigning(false)}
          onDone={(next) => {
            onChange(next);
            setIsSigning(false);
          }}
        />
      )}
    </div>
  );
}
