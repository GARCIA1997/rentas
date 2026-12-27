'use client';

import { ReactNode, useEffect, useLayoutEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { markPopState, trackNavigation } from '@/lib/navigationStack';
import { getScreenState, saveScreenState } from '@/lib/screenState';
import { BrandLogo } from '@/components/BrandLogo';
import { NotificationBell } from './NotificationBell';
import { PullToRefresh } from './ios/PullToRefresh';

interface TabItem {
  href: string;
  label: string;
  icon: string; // nombre del ícono de Material Symbols
}

// Cinco pestañas como máximo, el tope de iOS en iPhone: con seis los blancos quedaban de
// ~55px. Ajustes no es una pestaña; se abre desde el avatar, igual que en las apps de Apple.
const adminTabs: TabItem[] = [
  { href: '/dashboard', label: 'Inicio', icon: 'home' },
  { href: '/properties', label: 'Propiedades', icon: 'apartment' },
  { href: '/tenants', label: 'Inquilinos', icon: 'group' },
  { href: '/contracts', label: 'Contratos', icon: 'description' },
  { href: '/payments', label: 'Pagos', icon: 'payments' },
];

const tenantTabs: TabItem[] = [
  { href: '/dashboard', label: 'Inicio', icon: 'home' },
  { href: '/profile', label: 'Mi renta', icon: 'key' },
  { href: '/settings', label: 'Ajustes', icon: 'settings' },
];

/** La pantalla nueva entra deslizándose, como en iOS. Las pestañas cambian sin animación. */
function slideIn(element: HTMLElement, from: 'right' | 'left') {
  if (!window.matchMedia('(max-width: 639px) and (prefers-reduced-motion: no-preference)').matches) return;
  element.animate([{ transform: `translateX(${from === 'right' ? 28 : -28}%)`, opacity: 0 }, { transform: 'none', opacity: 1 }], {
    duration: 280,
    easing: 'cubic-bezier(0.32, 0.72, 0, 1)',
  });
}

const sideLink = 'flex items-center gap-3 px-3 min-h-11 rounded-lg text-[15px] font-medium transition-colors';

export function AppShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const pathname = usePathname() ?? '';
  const tabs = user?.role === 'ADMIN' ? adminTabs : tenantTabs;
  // La tab bar sólo acompaña a la raíz de cada pestaña. Es una lista de lo permitido, no de
  // excepciones: una pantalla nueva nace sin ella y su salida es el botón Volver.
  const isTabRoot = tabs.some((tab) => tab.href === pathname);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handlePopState = () => markPopState(window.location.pathname);
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Antes de pintar: la pantalla recuperada debe aparecer ya en su sitio, sin salto.
  useLayoutEffect(() => {
    const kind = trackNavigation(pathname);
    if (kind === 'pop' || kind === 'swipe') window.scrollTo(0, getScreenState(`scroll:${pathname}`, 0));
    else saveScreenState(`scroll:${pathname}`, 0);
    if (contentRef.current && kind === 'push' && !isTabRoot) slideIn(contentRef.current, 'right');
    if (contentRef.current && kind === 'pop') slideIn(contentRef.current, 'left');

    const saveScroll = () => saveScreenState(`scroll:${pathname}`, window.scrollY);
    window.addEventListener('scroll', saveScroll, { passive: true });
    return () => window.removeEventListener('scroll', saveScroll);
  }, [pathname, isTabRoot]);

  const isActive = (href: string) => pathname === href || (href !== '/dashboard' && pathname.startsWith(`${href}/`));

  // Tocar la pestaña en la que ya estás sube al inicio de la lista, como en iOS.
  const handleTabClick = (href: string) => {
    if (pathname === href) window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const sideClass = (active: boolean) =>
    `${sideLink} ${active ? 'bg-white/12 text-white' : 'text-white/75 hover:bg-white/5 hover:text-white'}`;

  return (
    <div className="min-h-screen flex bg-canvas">
      <aside className="hidden sm:flex sm:flex-col w-64 shrink-0 sticky top-0 h-screen bg-[#173A5F] dark:bg-elevated text-white">
        <div className="flex items-center justify-between px-5 h-16">
          <Link href="/dashboard">
            <BrandLogo size="md" onDark />
          </Link>
          <NotificationBell onDark />
        </div>
        <nav aria-label="Principal" className="flex flex-col gap-1 p-3">
          {tabs
            .filter((t) => t.href !== '/settings')
            .map((tab) => (
              <Link key={tab.href} href={tab.href} aria-current={isActive(tab.href) ? 'page' : undefined} className={sideClass(isActive(tab.href))}>
                <span className={`material-symbols-outlined text-[22px] ${isActive(tab.href) ? 'fill' : ''}`}>{tab.icon}</span>
                {tab.label}
              </Link>
            ))}
        </nav>
        <div className="mt-auto flex flex-col gap-1 p-3">
          <Link href="/settings" className={sideClass(isActive('/settings'))}>
            <span className="material-symbols-outlined text-[22px]">settings</span>
            Ajustes
          </Link>
          <button type="button" onClick={logout} className={`${sideLink} text-white/75 hover:bg-white/5 hover:text-white text-left`}>
            <span className="material-symbols-outlined text-[22px]">logout</span>
            Cerrar sesión
          </button>
        </div>
      </aside>

      {/* `clip` y no `hidden`: la animación no ensancha la página y la barra sigue siendo sticky. */}
      <div className="flex-1 flex flex-col min-w-0 overflow-x-clip">
        <div
          ref={contentRef}
          className={`relative flex-1 flex flex-col min-w-0 sm:pb-6 has-[[data-bottom-bar]]:pb-0 ${
            isTabRoot ? 'pb-[var(--tabbar-space)]' : 'pb-[calc(env(safe-area-inset-bottom)+1.5rem)]'
          }`}
        >
          <PullToRefresh contentRef={contentRef} />
          {children}
        </div>
      </div>

      <nav
        aria-label="Principal"
        inert={!isTabRoot}
        className={`tab-bar glass sm:hidden fixed inset-x-3 bottom-[var(--tabbar-inset)] z-50 mx-auto flex max-w-[26rem] rounded-full p-1 shadow-[var(--shadow-float)] transition-[translate,transform,visibility] duration-250 ${
          isTabRoot ? '' : 'invisible translate-y-[160%]'
        }`}
      >
        {tabs.map((tab) => {
          const active = isActive(tab.href);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? 'page' : undefined}
              onClick={() => handleTabClick(tab.href)}
              className={`flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full transition-colors active:scale-95 ${
                active ? 'bg-[var(--c-glass-selected)] text-accent' : 'text-heading'
              }`}
            >
              <span className={`material-symbols-outlined text-[24px] ${active ? 'fill' : ''}`}>{tab.icon}</span>
              <span className={`text-[11px] leading-[13px] tracking-tight ${active ? 'font-semibold' : 'font-medium'}`}>{tab.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
