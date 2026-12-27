'use client';

import { PointerEvent, ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useConfirm } from './ConfirmProvider';

const DISMISS_DISTANCE_PX = 120;
const DISMISS_VELOCITY_PX_MS = 0.6;
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])';

export interface SheetAction {
  label: string;
  /** Formulario que envía; así el botón vive en la barra y Enter sigue funcionando. */
  formId?: string;
  onClick?: () => void;
  disabled?: boolean;
  destructive?: boolean;
}

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  /** Acción principal, arriba a la derecha: queda visible con el teclado abierto. */
  action?: SheetAction;
  children: ReactNode;
}

/**
 * Hoja de iOS: se cierra arrastrando hacia abajo, con Escape o tocando fuera. Si ya se
 * escribió algo pide confirmar antes de descartarlo. En escritorio es un diálogo centrado.
 */
export function Modal(props: ModalProps) {
  // El cuerpo se monta sólo abierto: el estado interno (arrastre, "ya escribió") nace limpio.
  return props.isOpen ? createPortal(<Sheet {...props} />, document.body) : null;
}

function Sheet({ onClose, title, subtitle, action, children }: ModalProps) {
  const titleId = useId();
  const confirm = useConfirm();
  const sheetRef = useRef<HTMLDivElement>(null);
  const isDirty = useRef(false);
  const isAsking = useRef(false);
  const drag = useRef<{ startY: number; startedAt: number } | null>(null);
  const [offset, setOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const requestClose = useCallback(async () => {
    if (isAsking.current) return;
    if (isDirty.current) {
      isAsking.current = true;
      const discard = await confirm({
        title: '¿Descartar los cambios?',
        message: 'Lo que escribiste no se ha guardado.',
        confirmLabel: 'Descartar',
        cancelLabel: 'Seguir editando',
        destructive: true,
      });
      isAsking.current = false;
      if (!discard) return;
    }
    onClose();
  }, [confirm, onClose]);

  // Foco dentro de la hoja al abrir y de vuelta al control que la abrió al cerrar.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    sheetRef.current?.focus({ preventScroll: true });
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflow;
      opener?.focus?.({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (isAsking.current) return;
      if (e.key === 'Escape') {
        requestClose();
        return;
      }
      const sheet = sheetRef.current;
      if (e.key !== 'Tab' || !sheet) return;
      const items = [...sheet.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = items[0];
      const last = items[items.length - 1];
      const current = document.activeElement;
      if (e.shiftKey && (current === first || current === sheet)) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && current === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [requestClose]);

  const startDrag = (e: PointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    drag.current = { startY: e.clientY, startedAt: e.timeStamp };
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const moveDrag = (e: PointerEvent<HTMLElement>) => {
    if (drag.current) setOffset(Math.max(0, e.clientY - drag.current.startY));
  };
  const endDrag = (e: PointerEvent<HTMLElement>) => {
    if (!drag.current) return;
    const distance = e.clientY - drag.current.startY;
    const velocity = distance / Math.max(1, e.timeStamp - drag.current.startedAt);
    drag.current = null;
    setIsDragging(false);
    setOffset(0);
    if (e.type === 'pointerup' && (distance > DISMISS_DISTANCE_PX || (distance > 40 && velocity > DISMISS_VELOCITY_PX_MS))) {
      requestClose();
    }
  };

  const markDirty = () => {
    isDirty.current = true;
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/40 animate-fade-in" onClick={requestClose} />
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onInput={markDirty}
        // Elegir una opción o mover un interruptor también es un cambio, y no emite `input`.
        onClick={(e) => (e.target as HTMLElement).closest('[role=radio], [role=switch]') && markDirty()}
        className="relative z-10 flex w-full max-h-[calc(100dvh-env(safe-area-inset-top)-1rem)] flex-col rounded-t-[2rem] bg-canvas outline-none animate-sheet-up sm:max-h-[85vh] sm:max-w-lg sm:rounded-[2rem] sm:animate-fade-in"
        style={{ transform: offset ? `translateY(${offset}px)` : undefined, transition: isDragging ? 'none' : 'transform 0.25s ease-out' }}
      >
        <header
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className="shrink-0 touch-none select-none px-4 pb-3"
        >
          <div aria-hidden className="mx-auto mt-1.5 mb-1.5 h-1 w-9 rounded-full bg-neutral sm:invisible" />
          <div className="grid grid-cols-[1fr_minmax(0,auto)_1fr] items-center gap-2">
            <button
              type="button"
              onClick={requestClose}
              aria-label="Cerrar"
              className="glass h-11 w-11 rounded-full flex items-center justify-center text-heading active:scale-95 transition-transform"
            >
              <span className="material-symbols-outlined text-[22px]">close</span>
            </button>
            <div className="min-w-0 text-center">
              <h2 id={titleId} className="text-[17px] leading-[22px] font-semibold text-heading truncate">
                {title}
              </h2>
              {subtitle && <p className="text-[12px] leading-4 text-muted truncate">{subtitle}</p>}
            </div>
            <div className="flex justify-end">
              {action && (
                <button
                  type={action.formId ? 'submit' : 'button'}
                  form={action.formId}
                  onClick={action.onClick}
                  disabled={action.disabled}
                  className={`h-11 px-4 rounded-full text-[17px] font-semibold text-white whitespace-nowrap active:scale-95 transition-transform disabled:opacity-40 ${
                    action.destructive ? 'bg-danger-fill' : 'bg-accent-fill'
                  }`}
                >
                  {action.label}
                </button>
              )}
            </div>
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-1 pb-[calc(env(safe-area-inset-bottom)+1.5rem)]">{children}</div>
      </div>
    </div>
  );
}
