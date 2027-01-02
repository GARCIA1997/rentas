'use client';

import { useState } from 'react';
import { useConfirm } from '@/components/ConfirmProvider';
import { FormSection, ListRow, ValueRow } from '@/components/ios/Form';
import { useToast } from '@/components/ToastProvider';
import { useAuth } from '@/hooks/useAuth';
import { SignatureRequest, signaturesApi } from '@/lib/api';
import { formatMexicoDay } from '@/lib/formatDate';

const describeMessage = (message: SignatureRequest['message']) => {
  if (!message) return 'Sin enviar: comparte el enlace';
  if (['FAILED', 'UNCONFIRMED', 'CANCELLED'].includes(message.status)) return 'No se confirmó el envío';
  if (['QUEUED', 'SENDING'].includes(message.status)) return 'En cola';
  return message.status === 'READ' ? 'Leído' : 'Enviado';
};

/** Seguimiento de un contrato que espera la firma del inquilino. */
export function PendingSignatureSection({
  contractId,
  isActive,
  request,
  onChange,
}: {
  contractId: string;
  /** El contrato ya estaba activo: cancelar el envío no lo regresa a borrador. */
  isActive: boolean;
  request: SignatureRequest;
  onChange: () => Promise<unknown>;
}) {
  const { token } = useAuth();
  const { showToast } = useToast();
  const confirm = useConfirm();
  const [isBusy, setIsBusy] = useState(false);

  const run = async (action: () => Promise<unknown>, success?: string) => {
    setIsBusy(true);
    try {
      await action();
      if (success) showToast(success, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo completar', 'error');
    } finally {
      setIsBusy(false);
    }
  };

  const cancel = async () => {
    const confirmed = await confirm({
      title: 'Cancelar la firma',
      message: `El enlace dejará de servir${isActive ? '; el contrato sigue activo' : ' y podrás editar el contrato'}. Para firmarlo habrá que enviarlo otra vez.`,
      confirmLabel: 'Cancelar la firma',
      cancelLabel: 'Volver',
      destructive: true,
    });
    if (!confirmed) return;
    await run(async () => {
      await signaturesApi.cancel(contractId, token!);
      await onChange();
    }, 'Firma cancelada');
  };

  return (
    <FormSection title="Firma electrónica" footer="No abras tú el enlace: quedaría registrado como si el inquilino hubiera leído el contrato.">
      <ValueRow label="Inquilino">{request.documentOpenedAt ? 'Ya abrió el contrato' : 'Falta que lo abra'}</ValueRow>
      <ValueRow label="WhatsApp">{describeMessage(request.message)}</ValueRow>
      <ValueRow label="Vence">{formatMexicoDay(request.expiresAt)}</ValueRow>
      <ListRow
        icon="picture_as_pdf"
        label="Ver el contrato enviado"
        trailingIcon="download"
        disabled={isBusy}
        onClick={() => run(() => signaturesApi.downloadDocument(contractId, token!))}
      />
      <ListRow
        icon="link"
        label="Copiar enlace para firmar"
        trailingIcon="content_copy"
        disabled={isBusy}
        onClick={() => run(() => navigator.clipboard.writeText(request.link!), 'Enlace copiado')}
      />
      <ListRow
        icon="send"
        label="Reenviar por WhatsApp"
        disabled={isBusy}
        onClick={() =>
          run(async () => {
            await signaturesApi.resend(contractId, token!);
            await onChange();
          }, 'Enlace en cola')
        }
      />
      <ListRow icon="close" iconClass="bg-danger-fill" label="Cancelar la firma" disabled={isBusy} onClick={cancel} />
    </FormSection>
  );
}
