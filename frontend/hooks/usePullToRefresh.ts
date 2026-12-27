import { useEffect } from 'react';

type Refresh = () => Promise<unknown>;
let current: Refresh | null = null;

/** Lo que recarga la pantalla visible, o `null` si no se puede deslizar para actualizar. */
export const getRefresh = () => current;

/**
 * Deslizar hacia abajo recarga la pantalla con `refresh`, que no debe mostrar el esqueleto de
 * carga. Si rechaza, el gesto avisa del error; si la pantalla ya lo muestra, no debe rechazar.
 */
export function usePullToRefresh(refresh: Refresh) {
  useEffect(() => {
    current = refresh;
    return () => {
      if (current === refresh) current = null;
    };
  });
}
