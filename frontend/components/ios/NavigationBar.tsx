'use client';

import { ReactNode, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/hooks/useAuth';
import { useAppNavigation } from '@/hooks/useAppNavigation';
import { NotificationBell } from '@/components/NotificationBell';

const barButton =
  'glass h-11 min-w-11 rounded-full flex items-center justify-center text-heading active:scale-95 transition-transform disabled:opacity-40';
const prominent =
  'h-11 min-w-11 rounded-full flex items-center justify-center bg-accent-fill text-white active:bg-accent-pressed active:scale-95 transition-transform disabled:opacity-40';

/** Acción de la barra. `prominent` marca la principal de la pantalla (una como máximo). */
export function BarButton({
  icon,
  label,
  href,
  onClick,
  disabled,
  isProminent = false,
}: {
  icon: string;
  label: string;
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
  isProminent?: boolean;
}) {
  const className = isProminent ? prominent : barButton;
  const glyph = <span className="material-symbols-outlined text-[22px]">{icon}</span>;
  return href ? (
    <Link href={href} aria-label={label} className={className}>
      {glyph}
    </Link>
  ) : (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} className={className}>
      {glyph}
    </button>
  );
}

function AccountButton() {
  const { user } = useAuth();
  const initials = `${user?.firstName?.[0] ?? ''}${user?.lastName?.[0] ?? ''}`.toUpperCase() || 'KS';
  return (
    <Link
      href="/settings"
      aria-label="Cuenta y ajustes"
      className="sm:hidden h-11 w-11 rounded-full bg-primary text-white text-sm font-semibold flex items-center justify-center active:scale-95 transition-transform"
    >
      {initials}
    </Link>
  );
}

/**
 * Barra de navegación de iOS. Con `large` pinta el título grande bajo la barra y lo pasa al
 * centro al hacer scroll; sin él, el título va siempre al centro.
 */
export function NavigationBar({
  title,
  subtitle,
  large = false,
  backHref,
  onBack,
  actions,
  showAccount = false,
  children,
}: {
  title: string;
  subtitle?: string;
  large?: boolean;
  /** Pantalla padre: sólo se usa cuando no hay historial propio al que volver. */
  backHref?: string;
  /** Sustituye la navegación hacia atrás (p. ej. paso anterior de un asistente). */
  onBack?: () => void;
  actions?: ReactNode;
  /** Campana + avatar: sólo en las pantallas raíz de cada pestaña. */
  showAccount?: boolean;
  children?: ReactNode;
}) {
  const { goBack } = useAppNavigation();
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [isScrolled, setIsScrolled] = useState(false);
  const hasBack = Boolean(backHref || onBack);

  // Un IntersectionObserver en lugar de un listener de scroll: sólo avisa al cruzar el
  // umbral, no en cada frame.
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const barHeight = sentinel.previousElementSibling?.getBoundingClientRect().height ?? 56;
    const observer = new IntersectionObserver(([entry]) => setIsScrolled(!entry.isIntersecting), {
      rootMargin: `-${Math.round(barHeight)}px 0px 0px 0px`,
    });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [large]);

  const showInlineTitle = !large || isScrolled;

  return (
    <>
      <header data-scrolled={isScrolled} className="nav-bar sticky top-0 z-40 isolate w-full pt-[env(safe-area-inset-top)]">
        <div className="max-w-5xl mx-auto grid grid-cols-[1fr_minmax(0,auto)_1fr] items-center gap-2 px-4 h-14">
          <div className="flex items-center">
            {hasBack && (
              <BarButton icon="chevron_left" label="Volver" onClick={onBack ?? (() => goBack(backHref as string))} />
            )}
          </div>
          <div
            aria-hidden={!showInlineTitle}
            className={`min-w-0 text-center transition-opacity duration-150 ${showInlineTitle ? 'opacity-100' : 'opacity-0'}`}
          >
            {large ? (
              <p className="text-[17px] leading-[22px] font-semibold text-heading truncate">{title}</p>
            ) : (
              <h1 className="text-[17px] leading-[22px] font-semibold text-heading truncate">{title}</h1>
            )}
            {!large && subtitle && <p className="text-[12px] leading-4 text-muted truncate">{subtitle}</p>}
          </div>
          <div className="flex items-center justify-end gap-2">
            {actions}
            {showAccount && (
              <>
                <span className="sm:hidden">
                  <NotificationBell />
                </span>
                <AccountButton />
              </>
            )}
          </div>
        </div>
      </header>
      {large ? (
        <div ref={sentinelRef} className="max-w-5xl mx-auto w-full px-4 pb-2">
          <h1 className="text-[34px] leading-[41px] font-bold tracking-tight text-heading">{title}</h1>
          {subtitle && <p className="text-[15px] leading-5 text-muted mt-0.5">{subtitle}</p>}
        </div>
      ) : (
        <div ref={sentinelRef} className="h-px -mt-px" />
      )}
      {children && <div className="max-w-5xl mx-auto w-full px-4">{children}</div>}
    </>
  );
}
