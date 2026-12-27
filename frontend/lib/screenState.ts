// Lo que una pestaña mostraba, en memoria: al volver de un detalle la lista se pinta completa
// en el primer render (y así puede recuperar su scroll) mientras se actualiza por detrás.
// No va a localStorage a propósito: son datos personales y mueren con la sesión.
const store = new Map<string, unknown>();

export const hasScreenState = (key: string) => store.has(key);
export const getScreenState = <T>(key: string, fallback: T): T => (store.has(key) ? (store.get(key) as T) : fallback);
export const saveScreenState = (key: string, value: unknown) => {
  store.set(key, value);
};

/** Al entrar o salir una cuenta: la siguiente no debe ver nada de la anterior. */
export const clearScreenState = () => store.clear();
