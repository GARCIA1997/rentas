import { useCallback } from 'react';
import { useSearchParams } from 'next/navigation';

/**
 * Sección abierta de un detalle, guardada en la URL (`?tab=`) sin apilar historial: al volver
 * de una pantalla más profunda sigue abierta la misma, y al entrar de nuevo empieza en la primera.
 */
export function useTabParam<T extends string>(values: readonly T[], fallback: T): [T, (next: T) => void] {
  const param = useSearchParams().get('tab');
  const value = values.find((v) => v === param) ?? fallback;
  const setValue = useCallback(
    (next: T) => {
      const url = new URL(window.location.href);
      if (next === fallback) url.searchParams.delete('tab');
      else url.searchParams.set('tab', next);
      window.history.replaceState(null, '', url);
    },
    [fallback]
  );
  return [value, setValue];
}
