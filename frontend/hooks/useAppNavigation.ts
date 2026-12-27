import { useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { canGoBack, markPop, markReplace } from '@/lib/navigationStack';

export function useAppNavigation() {
  const router = useRouter();

  /** Regresa a la pantalla anterior; si no la hay (deep-link), va a `fallbackHref`. */
  const goBack = useCallback(
    (fallbackHref: string) => {
      if (canGoBack()) {
        markPop();
        router.back();
        return;
      }
      markReplace();
      router.replace(fallbackHref);
    },
    [router]
  );

  /** Sale de una tarea terminada (alta, renovación) sin dejarla en el historial. */
  const finishTo = useCallback(
    (href: string) => {
      markReplace();
      router.replace(href);
    },
    [router]
  );

  return { goBack, finishTo };
}
