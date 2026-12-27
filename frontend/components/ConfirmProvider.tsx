'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { btnDestructive, btnNeutral, btnPrimary } from './ios/buttons';

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

type ConfirmInput = string | ConfirmOptions;

interface PendingConfirm extends ConfirmOptions {
  resolve: (value: boolean) => void;
}

interface ConfirmContextValue {
  confirm: (input: ConfirmInput) => Promise<boolean>;
}

const ConfirmContext = createContext<ConfirmContextValue | null>(null);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<PendingConfirm | null>(null);

  const confirm = useCallback((input: ConfirmInput) => {
    const options: ConfirmOptions = typeof input === 'string' ? { message: input } : input;
    return new Promise<boolean>((resolve) => {
      setPending({ ...options, resolve });
    });
  }, []);

  const settle = (result: boolean) => {
    pending?.resolve(result);
    setPending(null);
  };

  return (
    <ConfirmContext.Provider value={{ confirm }}>
      {children}
      {pending && <Alert key={pending.message} options={pending} onSettle={settle} />}
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (!ctx) {
    throw new Error('useConfirm must be used within a ConfirmProvider');
  }
  return ctx.confirm;
}

/** Alerta de iOS: texto alineado a la izquierda y botones en cápsula. */
function Alert({ options, onSettle }: { options: ConfirmOptions; onSettle: (result: boolean) => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  // El foco cae en Cancelar: un Enter accidental nunca confirma una acción destructiva.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    cancelRef.current?.focus({ preventScroll: true });
    return () => opener?.focus?.({ preventScroll: true });
  }, []);

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-8"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' && e.key !== 'Tab') return;
        // La hoja de abajo también escucha estas teclas en `document`: que no reaccione.
        e.nativeEvent.stopImmediatePropagation();
        if (e.key === 'Escape') {
          onSettle(false);
          return;
        }
        e.preventDefault();
        const next = document.activeElement === cancelRef.current ? confirmRef.current : cancelRef.current;
        next?.focus();
      }}
    >
      <div className="absolute inset-0 bg-black/40 animate-fade-in" />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="alert-title"
        aria-describedby="alert-message"
        className="glass relative w-full max-w-[20rem] rounded-[2rem] p-4 shadow-[var(--shadow-float)] animate-toast-in"
      >
        <div className="px-2 pt-2 pb-5">
          <h3 id="alert-title" className="text-[17px] leading-[22px] font-semibold text-heading">
            {options.title ?? '¿Continuar?'}
          </h3>
          <p id="alert-message" className="mt-1.5 text-[15px] leading-5 text-subtle">
            {options.message}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button ref={cancelRef} type="button" onClick={() => onSettle(false)} className={`${btnNeutral} flex-1 whitespace-nowrap`}>
            {options.cancelLabel ?? 'Cancelar'}
          </button>
          <button
            ref={confirmRef}
            type="button"
            onClick={() => onSettle(true)}
            className={`${options.destructive ? btnDestructive : btnPrimary} flex-1 whitespace-nowrap`}
          >
            {options.confirmLabel ?? 'Confirmar'}
          </button>
        </div>
      </div>
    </div>
  );
}
