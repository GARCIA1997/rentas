// El botón atrás de iOS "saca" la pantalla actual; no abre otra. Antes cada encabezado hacía
// router.push(backHref), que apila: tras volver, el gesto de deslizar regresaba al detalle.
//
// Aquí se cuenta cuántas pantallas propias hay debajo de la actual. Con al menos una se usa
// router.back(); con cero (se abrió un deep-link de una notificación push) se reemplaza por
// la pantalla padre, para no sacar al usuario de la app.

/** `swipe` es un regreso que no pidió la app (gesto o botón del sistema): ya trae su animación. */
export type NavigationKind = 'push' | 'pop' | 'swipe' | 'replace';

let depth = 0;
let lastPath: string | null = null;
let pending: Exclude<NavigationKind, 'push'> | null = null;

/** Lo llama AppShell cada vez que cambia la ruta. `null` si no hubo cambio de pantalla. */
export function trackNavigation(pathname: string): NavigationKind | null {
  const kind = lastPath === null || pathname === lastPath ? null : (pending ?? 'push');
  if (kind === 'pop' || kind === 'swipe') depth = Math.max(0, depth - 1);
  else if (kind === 'push') depth += 1;
  lastPath = pathname;
  pending = null;
  return kind;
}

/** El botón Volver de la app. */
export const markPop = () => {
  pending = 'pop';
};

/** Evento `popstate`: si no lo pidió la app, fue el gesto o el botón del sistema. */
export const markPopState = (pathname: string) => {
  if (pathname !== lastPath) pending ??= 'swipe';
};

export const markReplace = () => {
  pending = 'replace';
};

export const canGoBack = () => depth > 0;
