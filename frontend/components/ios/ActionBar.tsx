import { ReactNode } from 'react';

/** Acciones fijas al pie en pantallas de tarea (sin tab bar). */
export function ActionBar({ children }: { children: ReactNode }) {
  return (
    <footer className="sticky bottom-0 z-30 border-t-[0.5px] border-line bg-[var(--c-bar)] backdrop-blur-xl px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)]">
      <div className="mx-auto flex w-full max-w-xl gap-3">{children}</div>
    </footer>
  );
}
