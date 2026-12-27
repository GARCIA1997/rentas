'use client';

import { createContext, useCallback, useContext, useRef, useState, ReactNode } from 'react';

export type ToastVariant = 'success' | 'error' | 'info';

interface Toast {
  id: string;
  message: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  showToast: (message: string, variant?: ToastVariant) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const VARIANT_STYLES: Record<ToastVariant, { icon: string; color: string }> = {
  success: { icon: 'check_circle', color: 'text-accent' },
  error: { icon: 'error', color: 'text-danger' },
  info: { icon: 'info', color: 'text-info' },
};

const AUTO_DISMISS_MS = 5000;

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  const v = VARIANT_STYLES[toast.variant];
  return (
    <button
      type="button"
      onClick={onDismiss}
      role={toast.variant === 'error' ? 'alert' : 'status'}
      className="glass pointer-events-auto flex min-h-13 max-w-full items-center gap-2.5 rounded-[1.75rem] py-2.5 pl-3.5 pr-5 text-left shadow-[var(--shadow-float)] animate-toast-in"
    >
      <span className={`material-symbols-outlined fill text-[24px] ${v.color}`}>{v.icon}</span>
      <span className="min-w-0 text-[15px] leading-5 font-medium text-heading">{toast.message}</span>
    </button>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const showToast = useCallback(
    (message: string, variant: ToastVariant = 'info') => {
      const id = Math.random().toString(36).slice(2);
      setToasts((prev) => [...prev, { id, message, variant }]);
      const timer = setTimeout(() => dismiss(id), AUTO_DISMISS_MS);
      timers.current.set(id, timer);
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div className="fixed top-0 inset-x-0 z-[90] flex flex-col items-center gap-2 px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)] pointer-events-none sm:items-end sm:pr-6 sm:pt-6">
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} onDismiss={() => dismiss(toast.id)} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}
