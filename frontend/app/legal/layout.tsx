'use client';

import { ReactNode, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { markPop, trackNavigation } from '@/lib/navigationStack';

/** Estas páginas viven fuera de AppShell: aquí se lleva la cuenta para que atrás haga pop. */
export default function LegalLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  useEffect(() => {
    window.addEventListener('popstate', markPop);
    return () => window.removeEventListener('popstate', markPop);
  }, []);

  useEffect(() => {
    trackNavigation(pathname);
  }, [pathname]);

  return children;
}
