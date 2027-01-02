'use client';

import { useState } from 'react';
import { btnCompact } from './ios/buttons';
import { useToast } from './ToastProvider';
import { usePushNotifications } from '@/hooks/usePushNotifications';

const DISMISSED_KEY = 'ksared.pushPrompt.dismissed';

/** El navegador no deja encender las notificaciones sin un toque: se ofrecen una vez en Inicio. */
export function PushPrompt() {
  const push = usePushNotifications();
  const { showToast } = useToast();
  // Sólo se pinta tras montar (isSupported nace en falso), así que localStorage ya existe.
  const [isDismissed, setIsDismissed] = useState(() => typeof window !== 'undefined' && localStorage.getItem(DISMISSED_KEY) !== null);

  if (!push.isSupported || push.isSubscribed || push.permission !== 'default' || isDismissed) return null;

  const dismiss = () => {
    localStorage.setItem(DISMISSED_KEY, '1');
    setIsDismissed(true);
  };

  return (
    <section className="rounded-xl bg-surface p-4">
      <h2 className="text-[17px] leading-[22px] font-semibold text-heading">Activa las notificaciones</h2>
      <p className="mt-0.5 text-[15px] leading-5 text-muted">Recibe los avisos de pagos y reportes aunque la app esté cerrada.</p>
      <div className="mt-3 flex gap-3">
        <button
          type="button"
          disabled={push.isBusy}
          onClick={() => push.subscribe().catch(() => showToast('No se pudieron activar las notificaciones', 'error'))}
          className={btnCompact}
        >
          Activar
        </button>
        <button type="button" onClick={dismiss} className="px-3 text-[15px] font-semibold text-muted">
          Ahora no
        </button>
      </div>
    </section>
  );
}
