import { useCallback, useState } from 'react';
import { getScreenState, saveScreenState } from '@/lib/screenState';

/** `useState` que conserva su valor al salir de la pantalla y volver. */
export function useScreenState<T>(key: string, initial: T): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(() => getScreenState(key, initial));
  const update = useCallback(
    (next: T) => {
      saveScreenState(key, next);
      setValue(() => next);
    },
    [key]
  );
  return [value, update];
}
