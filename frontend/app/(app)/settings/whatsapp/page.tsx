'use client';

import { useCallback, useEffect, useState } from 'react';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { Modal } from '@/components/Modal';
import { NavigationBar } from '@/components/ios/NavigationBar';
import { ListSkeleton } from '@/components/ios/Controls';
import { Form, FormError, FormSection, ListRow, PhoneField, SwitchField, ValueRow, useFormId } from '@/components/ios/Form';
import { btnCompact, btnDestructive, btnNeutral, btnPrimary } from '@/components/ios/buttons';
import { useAuth } from '@/hooks/useAuth';
import { whatsappApi, WhatsAppMessage, WhatsAppStatus } from '@/lib/api';
import { useToast } from '@/components/ToastProvider';
import { useConfirm } from '@/components/ConfirmProvider';

const statusLabels: Record<WhatsAppStatus['status'], string> = {
  UNLINKED: 'Sin vincular',
  PAIRING: 'Esperando vinculación',
  CONNECTING: 'Conectando…',
  CONNECTED: 'Conectado',
  LOGGED_OUT: 'Sesión cerrada',
  BLOCKED: 'Rechazado por WhatsApp',
};

const kindLabels: Record<WhatsAppMessage['kind'], string> = {
  PAYMENT_UPCOMING: 'Pago próximo',
  PAYMENT_DUE: 'Día de pago',
  PAYMENT_OVERDUE: 'Pago vencido',
  PAYMENT_RECEIPT: 'Recibo',
  CONTRACT_SIGNED: 'Contrato firmado',
  CONTRACT_EXPIRING: 'Fin de contrato',
  REPORT_UPDATE: 'Reporte',
  SIGNATURE_REQUEST: 'Contrato por firmar',
  SIGNATURE_CODE: 'Código de firma',
  TEST: 'Prueba',
};

const messageStatus: Record<WhatsAppMessage['status'], { label: string; className: string }> = {
  QUEUED: { label: 'En cola', className: 'text-muted' },
  SENDING: { label: 'Enviando', className: 'text-muted' },
  SENT: { label: 'Enviado', className: 'text-accent' },
  DELIVERED: { label: 'Entregado', className: 'text-accent' },
  READ: { label: 'Leído', className: 'text-accent' },
  FAILED: { label: 'Falló', className: 'text-danger' },
  UNCONFIRMED: { label: 'Sin confirmar', className: 'text-warning' },
  CANCELLED: { label: 'Cancelado', className: 'text-muted' },
};

const canRetry = (m: WhatsAppMessage) => m.status === 'FAILED' || m.status === 'UNCONFIRMED';

const formatMoment = (iso: string) =>
  new Date(iso).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export default function WhatsAppSettingsPage() {
  const { token } = useAuth();
  const { showToast } = useToast();
  const confirm = useConfirm();
  const formId = useFormId();
  const [status, setStatus] = useState<WhatsAppStatus | null>(null);
  const [messages, setMessages] = useState<WhatsAppMessage[]>([]);
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isCodeOpen, setIsCodeOpen] = useState(false);
  const [codePhone, setCodePhone] = useState('');

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const [nextStatus, nextMessages] = await Promise.all([whatsappApi.status(token), whatsappApi.messages(token)]);
      setStatus(nextStatus);
      setMessages(nextMessages);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar WhatsApp');
    }
  }, [token]);

  // El QR rota cada pocos segundos; fuera de la vinculación basta con revisar de vez en cuando.
  const isLinking = Boolean(status && (status.isBusy || status.status === 'PAIRING' || status.status === 'CONNECTING'));
  useEffect(() => {
    const first = setTimeout(load, 0);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, isLinking ? 3_000 : 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load, isLinking]);

  const run = async (action: () => Promise<unknown>, success?: string) => {
    setIsSaving(true);
    try {
      await action();
      if (success) showToast(success, 'success');
      await load();
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo completar', 'error');
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handleLinkWithCode = async () => {
    if (await run(() => whatsappApi.link(codePhone, token!))) setIsCodeOpen(false);
  };

  const handleToggle = async (enabled: boolean) => {
    if (enabled) {
      const confirmed = await confirm({
        title: 'Activar envíos',
        message: `Los avisos saldrán solos a ${status?.authorizedTenants ?? 0} inquilinos con autorización, de 8:00 a 20:00.`,
        confirmLabel: 'Activar',
      });
      if (!confirmed) return;
    }
    await run(() => whatsappApi.setEnabled(enabled, token!));
  };

  const handleUnlink = async () => {
    const confirmed = await confirm({
      title: 'Desvincular número',
      message: 'Se cerrará la sesión y nada saldrá hasta vincular un número. Lo que lleve menos de 3 días en cola sale entonces.',
      confirmLabel: 'Desvincular',
      destructive: true,
    });
    if (confirmed) await run(() => whatsappApi.unlink(token!));
  };

  const isConnected = status?.status === 'CONNECTED';
  const canLink = status?.workerOnline && !isConnected && !isLinking;

  return (
    <ProtectedRoute requiredRole="ADMIN">
      <NavigationBar title="WhatsApp" backHref="/settings" />

      <main className="w-full max-w-2xl mx-auto px-4 pt-2 space-y-6">
        <FormError>{error}</FormError>
        {!status ? (
          !error && <ListSkeleton rows={3} />
        ) : (
          <>
            {!status.workerOnline && (
              <FormError>El servicio de WhatsApp está apagado en el servidor. Se enciende con COMPOSE_PROFILES=whatsapp.</FormError>
            )}
            {status.workerOnline && <FormError>{status.lastError}</FormError>}

            <FormSection footer="Es un solo número para todos los administradores. Para cambiarlo, desvincula primero el actual. Un contrato sin su copia con firmas no genera avisos.">
              <ValueRow label="Estado">{status.workerOnline ? statusLabels[status.status] : 'Apagado'}</ValueRow>
              {status.phone && <ValueRow label="Número">{status.phone}</ValueRow>}
              <ValueRow label="Inquilinos con autorización">{status.authorizedTenants}</ValueRow>
              <ValueRow label="Contratos activos sin firmas">{status.unsignedContracts}</ValueRow>
              <ValueRow label="En cola">{status.pending}</ValueRow>
            </FormSection>

            {status.qrImage && (
              <section className="rounded-xl bg-surface p-6 text-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={status.qrImage} alt="Código QR para vincular WhatsApp" className="mx-auto w-64 max-w-full rounded-lg" />
                <p className="mt-4 text-[15px] leading-5 text-muted">En el teléfono del número: WhatsApp, Dispositivos vinculados, Vincular un dispositivo.</p>
              </section>
            )}
            {status.pairingCode && (
              <section className="rounded-xl bg-surface p-6 text-center">
                <p className="text-[34px] leading-[41px] font-bold tracking-widest text-heading">
                  {status.pairingCode.slice(0, 4)}-{status.pairingCode.slice(4)}
                </p>
                <p className="mt-3 text-[15px] leading-5 text-muted">
                  En WhatsApp: Dispositivos vinculados, Vincular un dispositivo, Vincular con número de teléfono.
                </p>
              </section>
            )}

            {canLink && (
              <div className="flex flex-col gap-3">
                <button type="button" disabled={isSaving} onClick={() => run(() => whatsappApi.link(null, token!))} className={btnPrimary}>
                  Vincular con QR
                </button>
                <button type="button" disabled={isSaving} onClick={() => setIsCodeOpen(true)} className={btnNeutral}>
                  Vincular con código
                </button>
              </div>
            )}

            {isConnected && (
              <FormSection footer="La prueba llega a tu propio teléfono y no necesita que los envíos estén activos.">
                <SwitchField
                  label="Envíos automáticos"
                  detail="Recibos, recordatorios, contratos y reportes"
                  checked={status.enabled}
                  disabled={isSaving}
                  onChange={handleToggle}
                />
                <ListRow
                  icon="send"
                  label="Enviarme una prueba"
                  disabled={isSaving}
                  onClick={() => run(() => whatsappApi.sendTest(token!), 'Prueba en cola')}
                />
              </FormSection>
            )}

            {messages.length > 0 && (
              <FormSection title="Últimos mensajes">
                {messages.map((m) => (
                  <div key={m.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[17px] leading-[22px] text-heading">{m.tenant?.fullName ?? 'Administrador'}</p>
                      <p className="text-[15px] leading-5 text-muted">
                        {kindLabels[m.kind]} · {formatMoment(m.sentAt ?? m.createdAt)}
                      </p>
                      {m.lastError && <p className="text-[13px] leading-[18px] text-muted">{m.lastError}</p>}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <span className={`text-[15px] ${messageStatus[m.status].className}`}>{messageStatus[m.status].label}</span>
                      {canRetry(m) && (
                        <button type="button" disabled={isSaving} onClick={() => run(() => whatsappApi.retry(m.id, token!), 'Mensaje en cola')} className={btnCompact}>
                          Reenviar
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </FormSection>
            )}

            {status.workerOnline && (isConnected || isLinking) && (
              <button type="button" disabled={isSaving} onClick={handleUnlink} className={`${btnDestructive} w-full`}>
                {isConnected ? 'Desvincular número' : 'Cancelar vinculación'}
              </button>
            )}
          </>
        )}
      </main>

      <Modal
        isOpen={isCodeOpen}
        onClose={() => setIsCodeOpen(false)}
        title="Vincular con código"
        action={{ label: isSaving ? 'Pidiendo…' : 'Continuar', formId, disabled: isSaving }}
      >
        <Form id={formId} onSubmit={handleLinkWithCode}>
          <FormSection footer="El número que enviará los avisos. Te daremos un código para escribirlo en ese WhatsApp.">
            <PhoneField label="Teléfono" value={codePhone} onChange={setCodePhone} required />
          </FormSection>
        </Form>
      </Modal>
    </ProtectedRoute>
  );
}
