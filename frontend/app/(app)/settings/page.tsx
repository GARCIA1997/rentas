'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useTheme, ThemePreference } from '@/lib/themeContext';
import { useToast } from '@/components/ToastProvider';
import { usePushNotifications } from '@/hooks/usePushNotifications';
import { apiCall, invitesApi, reportsApi } from '@/lib/api';
import { NavigationBar } from '@/components/ios/NavigationBar';
import { SegmentedControl } from '@/components/ios/Controls';
import { FormSection, ListRow, SwitchField } from '@/components/ios/Form';
import { btnDestructive } from '@/components/ios/buttons';

const themeSegments: { value: ThemePreference; label: string }[] = [
  { value: 'light', label: 'Claro' },
  { value: 'dark', label: 'Oscuro' },
  { value: 'system', label: 'Automático' },
];

export default function SettingsPage() {
  const { user, logout, token } = useAuth();
  const { preference, setPreference } = useTheme();
  const { showToast } = useToast();
  const push = usePushNotifications();
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [adminInviteLink, setAdminInviteLink] = useState<string | null>(null);
  const [isCreatingInvite, setIsCreatingInvite] = useState(false);
  const [pendingReports, setPendingReports] = useState(0);

  useEffect(() => {
    if (!token || user?.role !== 'ADMIN') return;
    reportsApi
      .list(token)
      .then((list) => setPendingReports(list.filter((r) => r.status !== 'CLOSED').length))
      .catch(() => setPendingReports(0));
  }, [token, user?.role]);

  useEffect(() => {
    const loadSettings = async () => {
      if (!token) return;
      try {
        const settings = (await apiCall('/api/me/settings', { token })) as { notificationsEnabled?: boolean };
        setNotificationsEnabled(settings.notificationsEnabled ?? true);
      } catch (err) {
        console.error('Failed to load settings:', err);
        setNotificationsEnabled(true);
      } finally {
        setIsLoading(false);
      }
    };
    loadSettings();
  }, [token]);

  const handleNotificationsToggle = async (enabled: boolean) => {
    if (!token) return;
    setNotificationsEnabled(enabled);
    try {
      await apiCall('/api/me/settings', {
        token,
        method: 'PUT',
        body: JSON.stringify({ notificationsEnabled: enabled }),
      });
      showToast(
        enabled ? 'Notificaciones habilitadas' : 'Notificaciones deshabilitadas',
        'success'
      );
    } catch {
      setNotificationsEnabled(!enabled);
      showToast('Error al actualizar configuración', 'error');
    }
  };

  const handleTogglePush = async () => {
    if (push.permission === 'denied') {
      showToast('Bloqueaste las notificaciones en el navegador — actívalas desde su configuración del sitio.', 'error');
      return;
    }
    try {
      if (push.isSubscribed) {
        await push.unsubscribe();
        showToast('Notificaciones push desactivadas', 'success');
      } else {
        await push.subscribe();
        showToast('Notificaciones push activadas', 'success');
      }
    } catch {
      showToast('Error al configurar las notificaciones push', 'error');
    }
  };

  const handleCreateAdminInvite = async () => {
    if (!token) return;
    setIsCreatingInvite(true);
    try {
      const invite = await invitesApi.create({ role: 'ADMIN' }, token);
      setAdminInviteLink(invite.link);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al generar la invitación', 'error');
    } finally {
      setIsCreatingInvite(false);
    }
  };

  const handleCopyInviteLink = async () => {
    if (!adminInviteLink) return;
    await navigator.clipboard.writeText(adminInviteLink);
    showToast('Link copiado', 'success');
  };

  const isAdmin = user?.role === 'ADMIN';
  const initials = `${user?.firstName?.[0] ?? ''}${user?.lastName?.[0] ?? ''}`.toUpperCase() || 'KS';

  return (
    <>
      {/* Para el inquilino Ajustes es una pestaña; el admin llega desde su avatar. */}
      <NavigationBar large title="Ajustes" backHref={isAdmin ? '/dashboard' : undefined} />
      <main className="w-full max-w-2xl mx-auto px-4 pt-2 flex flex-col gap-6">
        <section className="flex items-center gap-4 rounded-xl bg-surface p-4">
          <span className="h-15 w-15 shrink-0 rounded-full bg-primary text-white text-[22px] font-semibold flex items-center justify-center">{initials}</span>
          <div className="min-w-0">
            <h2 className="truncate text-[20px] leading-[25px] font-semibold text-heading">
              {user?.firstName} {user?.lastName}
            </h2>
            <p className="text-[15px] leading-5 text-muted">
              {isAdmin ? 'Administrador' : 'Inquilino'} · {user?.phone}
            </p>
          </div>
        </section>

        {isAdmin && (
          <FormSection title="Gestión">
            <ListRow icon="badge" label="Representantes" href="/settings/representatives" />
            <ListRow icon="build" iconClass="bg-warning-fill" label="Reportes de inquilinos" href="/settings/reports" value={pendingReports || undefined} />
            <ListRow icon="chat" label="WhatsApp" href="/settings/whatsapp" />
            <ListRow icon="history" iconClass="bg-neutral" label="Bitácora" href="/settings/audit" />
            <ListRow icon="gavel" label="Datos legales" detail="Aviso de privacidad" href="/settings/legal" />
            <ListRow icon="bar_chart" iconClass="bg-accent-fill" label="Reportes financieros" href="/reports" />
          </FormSection>
        )}

        <section>
          <h3 className="px-4 pb-1.5 text-[15px] font-semibold text-subtle">Apariencia</h3>
          <SegmentedControl segments={themeSegments} value={preference} onChange={setPreference} label="Apariencia" />
        </section>

        <FormSection title="Notificaciones">
          <SwitchField
            label="En la app"
            detail="Bandeja de actividad y cobros"
            checked={notificationsEnabled}
            disabled={isLoading}
            onChange={handleNotificationsToggle}
          />
          {push.isSupported && (
            <SwitchField
              label="Push"
              detail={push.permission === 'denied' ? 'Bloqueadas en el navegador' : 'Avisos aunque la app esté cerrada'}
              checked={push.isSubscribed}
              disabled={push.isBusy}
              onChange={handleTogglePush}
            />
          )}
        </FormSection>

        <FormSection title="Seguridad">
          <ListRow icon="lock" label="Cambiar contraseña" href="/settings/password" />
        </FormSection>

        {isAdmin && (
          <FormSection
            title="Acceso"
            footer={adminInviteLink ? <span className="break-all">{adminInviteLink}</span> : 'El enlace sirve una sola vez y vence en 7 días.'}
          >
            <ListRow
              icon="person_add"
              label={isCreatingInvite ? 'Generando enlace…' : adminInviteLink ? 'Copiar enlace' : 'Invitar administrador'}
              onClick={adminInviteLink ? handleCopyInviteLink : handleCreateAdminInvite}
              disabled={isCreatingInvite}
              trailingIcon={adminInviteLink ? 'content_copy' : 'chevron_right'}
            />
          </FormSection>
        )}

        <FormSection>
          <ListRow label="Información legal" detail="Reglas generales, privacidad y términos" href="/legal" />
        </FormSection>

        <button type="button" onClick={logout} className={btnDestructive}>
          Cerrar sesión
        </button>
      </main>
    </>
  );
}
