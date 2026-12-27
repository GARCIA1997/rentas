'use client';

import { useState } from 'react';
import { invitesApi, Tenant, tenantsApi } from '@/lib/api';
import { useAuth } from '@/hooks/useAuth';
import { useConfirm } from '@/components/ConfirmProvider';
import { useToast } from '@/components/ToastProvider';
import { FormSection, ListRow, ValueRow } from '@/components/ios/Form';

/** Cuenta del inquilino en la app: invitarlo, darle otra contraseña y quitarle o devolverle el acceso. */
export function TenantAccessSection({ tenant, onChanged }: { tenant: Tenant; onChanged: () => Promise<void> }) {
  const { token } = useAuth();
  const { showToast } = useToast();
  const confirm = useConfirm();
  const [link, setLink] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const hasAccount = Boolean(tenant.userId);
  const hasAccess = tenant.user?.status === 'ACTIVE';

  const run = async (action: () => Promise<void>) => {
    setIsBusy(true);
    try {
      await action();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo completar la operación', 'error');
    } finally {
      setIsBusy(false);
    }
  };

  const createLink = () =>
    run(async () => {
      const created = hasAccount
        ? await tenantsApi.createPasswordReset(tenant.id, token!)
        : await invitesApi.create({ role: 'INQUILINO', tenantId: tenant.id }, token!);
      setLink(created.link);
    });

  const copyLink = async () => {
    await navigator.clipboard.writeText(link!);
    showToast('Enlace copiado', 'success');
  };

  const setAccess = async (enabled: boolean) => {
    if (!enabled) {
      const confirmed = await confirm({
        title: 'Quitar acceso',
        message: `Se cerrará la sesión de ${tenant.fullName} en todos sus dispositivos y no podrá volver a entrar. Puedes devolverle el acceso después.`,
        confirmLabel: 'Quitar acceso',
        destructive: true,
      });
      if (!confirmed) return;
    }
    await run(async () => {
      await tenantsApi.setAccess(tenant.id, enabled, token!);
      setLink(null);
      await onChanged();
      showToast(enabled ? 'Acceso devuelto.' : 'Acceso retirado.', 'success');
    });
  };

  const linkRow = (label: string, icon: string) => (
    <ListRow
      icon={link ? 'content_copy' : icon}
      label={link ? 'Copiar enlace' : label}
      onClick={link ? copyLink : createLink}
      disabled={isBusy}
    />
  );

  if (!hasAccount) {
    return (
      <FormSection
        title="Acceso a la app"
        footer={link ? <span className="break-all">{link}</span> : tenant.phone ? 'El enlace sirve una sola vez y vence en 7 días.' : 'Agrega su teléfono para poder invitarlo.'}
      >
        <ValueRow label="Estado">Sin cuenta</ValueRow>
        {tenant.phone && linkRow('Invitar a la app', 'person_add')}
      </FormSection>
    );
  }

  return (
    <FormSection
      title="Acceso a la app"
      footer={
        link ? (
          <span className="break-all">{link}</span>
        ) : hasAccess ? (
          'Si olvidó su contraseña, comparte con el inquilino el enlace para elegir otra. Vence en 24 horas.'
        ) : (
          'No puede iniciar sesión.'
        )
      }
    >
      <ValueRow label="Estado">{hasAccess ? 'Activo' : 'Sin acceso'}</ValueRow>
      {hasAccess && linkRow('Enlace para nueva contraseña', 'key')}
      <ListRow
        icon={hasAccess ? 'lock' : 'lock_open'}
        iconClass={hasAccess ? 'bg-danger-fill' : 'bg-accent-fill'}
        label={hasAccess ? 'Quitar acceso' : 'Devolver acceso'}
        onClick={() => setAccess(!hasAccess)}
        disabled={isBusy}
      />
    </FormSection>
  );
}
