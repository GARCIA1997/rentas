// El botón atrás de iOS "saca" la pantalla actual; no abre otra. Antes cada encabezado hacía
// router.push(backHref), que apila: tras volver, el gesto de deslizar regresaba al detalle.
//
// Aquí se cuenta cuántas pantallas propias hay debajo de la actual. Con al menos una se usa
// router.back(); con cero (se abrió un deep-link de una notificación push) se reemplaza por
// la pantalla padre, para no sacar al usuario de la app.
let depth = 0;
let lastPath: string | null = null;
let pending: 'pop' | 'replace' | null = null;

/** Lo llama AppShell cada vez que cambia la ruta. */
export function trackNavigation(pathname: string) {
  if (pathname === lastPath) {
    pending = null;
    return;
  }
  if (lastPath !== null) {
    if (pending === 'pop') depth = Math.max(0, depth - 1);
    else if (pending !== 'replace') depth += 1;
  }
  lastPath = pathname;
  pending = null;
}

export const markPop = () => {
  pending = 'pop';
};

export const markReplace = () => {
  pending = 'replace';
};

export const canGoBack = () => depth > 0;
