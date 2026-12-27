'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { meApi, Notification } from '@/lib/api';
import { formatDate } from '@/lib/formatDate';
import Link from 'next/link';
import { Modal } from './Modal';
import { useToast } from './ToastProvider';
import { EmptyState } from './ios/Controls';

// Sondeo ligero en vez de websockets: el volumen de notificaciones de esta app
// (reportes + cambios de estatus) no justifica una conexión persistente.
const POLL_INTERVAL_MS = 60_000;

export function NotificationBell({ onDark = false }: { onDark?: boolean }) {
  const { token, user } = useAuth();
  const [count, setCount] = useState(0);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const { showToast } = useToast();

  useEffect(() => {
    if (!token) return;
    const poll = () => meApi.getUnreadNotificationCount(token).then((r) => setCount(r.count)).catch(() => {});
    poll();
    const interval = setInterval(poll, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [token]);

  const handleOpen = async () => {
    if (!token) return;
    setIsOpen(true);
    try {
      setNotifications(await meApi.getNotifications(token));
      if (count > 0) {
        await meApi.markNotificationsAsRead(token);
        setCount(0);
      }
    } catch {
      showToast('No se pudieron cargar las notificaciones.', 'error');
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        aria-label={count > 0 ? `Notificaciones, ${count} sin leer` : 'Notificaciones'}
        className={`relative h-11 w-11 rounded-full flex items-center justify-center active:scale-95 transition-transform ${
          onDark ? 'text-white hover:bg-white/10' : 'glass text-heading'
        }`}
      >
        <span className="material-symbols-outlined text-[22px]">notifications</span>
        {count > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-5 h-5 px-1 rounded-full bg-danger-fill text-white text-[12px] leading-5 font-semibold text-center">
            {count > 9 ? '9+' : count}
          </span>
        )}
      </button>

      <Modal isOpen={isOpen} onClose={() => setIsOpen(false)} title="Notificaciones">
        {notifications.length === 0 ? (
          <EmptyState icon="notifications_off" title="Sin notificaciones" />
        ) : (
          <div className="overflow-hidden rounded-xl bg-surface divide-y divide-line">
            {notifications.map((n) => (
              <NotificationRow key={n.id} notification={n} href={notificationHref(n, user?.role)} onNavigate={() => setIsOpen(false)} />
            ))}
          </div>
        )}
      </Modal>
    </>
  );
}

function NotificationRow({ notification: n, href, onNavigate }: { notification: Notification; href: string | null; onNavigate: () => void }) {
  const meta = TYPE_META[n.notificationType] ?? TYPE_META.MAINTENANCE_REPORT;
  const className = 'flex items-start gap-3 px-4 py-3';
  const body = (
    <>
      <span className={`h-9 w-9 shrink-0 rounded-md flex items-center justify-center ${meta.box}`}>
        <span className="material-symbols-outlined text-[20px]">{meta.icon}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate text-[15px] leading-5 font-semibold text-heading">{meta.title}</span>
          <span className="shrink-0 text-[13px] text-muted">{timeAgo(n.sentAt)}</span>
        </span>
        <span className="block text-[15px] leading-5 text-subtle">{n.whatsappMessage}</span>
      </span>
      {!n.readAt && <span aria-label="Sin leer" className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-accent-fill" />}
    </>
  );
  return href ? (
    <Link href={href} onClick={onNavigate} className={`${className} active:bg-fill`}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}

const TYPE_META: Record<Notification['notificationType'], { icon: string; title: string; box: string }> = {
  MAINTENANCE_REPORT: { icon: 'build', title: 'Reporte de mantenimiento', box: 'bg-accent/15 text-accent' },
  REPORT_STATUS_CHANGED: { icon: 'sync_alt', title: 'Cambio de estatus', box: 'bg-heading/10 text-heading' },
  PAYMENT_REMINDER: { icon: 'receipt_long', title: 'Recordatorio de pago', box: 'bg-warning/15 text-warning' },
  PAYMENT_CONFIRMED: { icon: 'payments', title: 'Pago confirmado', box: 'bg-accent/15 text-accent' },
  PAYMENT_PROOF: { icon: 'upload_file', title: 'Comprobante de pago', box: 'bg-warning/15 text-warning' },
  CONTRACT_EXPIRED: { icon: 'event_busy', title: 'Contrato terminado', box: 'bg-warning/15 text-warning' },
  CONTRACT_SIGNED: { icon: 'history_edu', title: 'Contrato firmado', box: 'bg-heading/10 text-heading' },
};

// NotificationLog no guarda URL; se infiere el destino por tipo y rol.
function notificationHref(n: Notification, role?: string): string | null {
  const admin = role === 'ADMIN';
  switch (n.notificationType) {
    case 'MAINTENANCE_REPORT':
    case 'REPORT_STATUS_CHANGED':
      return admin ? '/settings/reports' : '/profile?tab=reportes';
    case 'PAYMENT_REMINDER':
    case 'PAYMENT_CONFIRMED':
      return admin ? '/payments' : '/dashboard';
    case 'PAYMENT_PROOF':
      return admin ? '/payments' : '/profile';
    case 'CONTRACT_SIGNED':
    case 'CONTRACT_EXPIRED':
      return admin ? '/contracts' : '/profile';
    default:
      return null;
  }
}

function timeAgo(iso: string) {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'Ahora';
  if (mins < 60) return `Hace ${mins} min`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `Hace ${hrs} h`;
  const days = Math.round(hrs / 24);
  return days < 7 ? `Hace ${days} d` : formatDate(iso);
}
