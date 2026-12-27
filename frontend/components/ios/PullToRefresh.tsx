'use client';

import { RefObject, useEffect, useRef, useState } from 'react';
import { getRefresh } from '@/hooks/usePullToRefresh';
import { useToast } from '@/components/ToastProvider';

const TRIGGER = 60;
const RESTING = 52;
const MIN_VISIBLE_MS = 500;
const SETTLE_MS = 250;
// Entre más se jala, menos cede: se acerca a 130px sin llegar.
const resist = (distance: number) => 130 * (1 - Math.exp(-distance / 190));
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * La app instalada no tiene botón de recargar. Mueve el contenido con una variable CSS, no con
 * estado de React, para no volver a pintar la pantalla en cada cuadro del gesto.
 */
export function PullToRefresh({ contentRef }: { contentRef: RefObject<HTMLDivElement | null> }) {
  const { showToast } = useToast();
  const iconRef = useRef<HTMLSpanElement>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    let start: { x: number; y: number } | null = null;
    let pull = 0;
    let isBusy = false;

    const move = (value: number) => {
      pull = value;
      content.style.setProperty('--pull', `${value}px`);
      if (!iconRef.current) return;
      iconRef.current.style.opacity = String(Math.min(1, value / TRIGGER));
      iconRef.current.style.rotate = `${value * 4}deg`;
    };

    const settle = async (value: number) => {
      content.dataset.pull = 'settling';
      move(value);
      await wait(SETTLE_MS);
    };

    // El listener que puede frenar el scroll sólo existe mientras el gesto es posible: puesto
    // siempre, el navegador esperaría a JavaScript en cada desplazamiento.
    const stopTracking = () => {
      start = null;
      content.removeEventListener('touchmove', handleMove);
    };

    const handleMove = (event: TouchEvent) => {
      if (!start || event.touches.length > 1) return stopTracking();
      const dx = event.touches[0].clientX - start.x;
      const dy = event.touches[0].clientY - start.y;
      if (pull === 0 && (dy < 0 || Math.abs(dx) > dy || window.scrollY > 0)) {
        if (Math.abs(dx) > 6 || dy < -6 || window.scrollY > 0) stopTracking();
        return;
      }
      event.preventDefault();
      content.dataset.pull = 'dragging';
      move(resist(Math.max(0, dy)));
    };

    const finish = async () => {
      if (!start && pull === 0) return;
      stopTracking();
      if (pull === 0) return;
      const refresh = getRefresh();
      const path = window.location.pathname;
      isBusy = true;
      if (pull >= TRIGGER && refresh) {
        setIsRefreshing(true);
        await settle(RESTING);
        try {
          await Promise.all([refresh(), wait(MIN_VISIBLE_MS)]);
        } catch (error) {
          if (window.location.pathname === path) showToast(error instanceof Error ? error.message : 'No se pudo actualizar', 'error');
        }
        setIsRefreshing(false);
      }
      await settle(0);
      delete content.dataset.pull;
      isBusy = false;
    };

    const handleStart = (event: TouchEvent) => {
      if (isBusy || event.touches.length > 1 || window.scrollY > 0 || !getRefresh()) return;
      start = { x: event.touches[0].clientX, y: event.touches[0].clientY };
      content.addEventListener('touchmove', handleMove, { passive: false });
    };

    content.addEventListener('touchstart', handleStart, { passive: true });
    content.addEventListener('touchend', finish);
    content.addEventListener('touchcancel', finish);
    return () => {
      stopTracking();
      content.removeEventListener('touchstart', handleStart);
      content.removeEventListener('touchend', finish);
      content.removeEventListener('touchcancel', finish);
    };
  }, [contentRef, showToast]);

  return (
    <div
      role="status"
      className="pull-indicator pointer-events-none absolute inset-x-0 top-[calc(env(safe-area-inset-top)+3.5rem)] flex h-13 items-center justify-center sm:hidden"
    >
      <span ref={iconRef} aria-hidden className="flex text-muted opacity-0">
        <span className={`material-symbols-outlined text-[26px] ${isRefreshing ? 'animate-spin' : ''}`}>progress_activity</span>
      </span>
      {isRefreshing && <span className="sr-only">Actualizando</span>}
    </div>
  );
}
