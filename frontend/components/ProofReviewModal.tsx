'use client';

import { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { useToast } from './ToastProvider';
import { FormError, FormSection, TextAreaField, ValueRow } from './ios/Form';
import { btnDestructive, btnNeutral } from './ios/buttons';
import { useAuth } from '@/hooks/useAuth';
import { getBalance, paymentProofsApi, PendingProof } from '@/lib/api';
import { formatDate } from '@/lib/formatDate';
import { formatMoney } from '@/lib/formatMoney';

/** El administrador compara el comprobante con lo que declaró el inquilino y decide. */
export function ProofReviewModal({ proof, onClose, onResolved }: { proof: PendingProof | null; onClose: () => void; onResolved: () => void }) {
  const { token } = useAuth();
  const { showToast } = useToast();
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const [isRejecting, setIsRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // El archivo va por una ruta autenticada: se trae como blob, igual que las fotos del INE.
  useEffect(() => {
    if (!token || !proof) return;
    let isCurrent = true;
    let url: string | null = null;
    setFileUrl(null);
    setIsRejecting(false);
    setReason('');
    setError('');
    paymentProofsApi
      .getFile(proof.id, token)
      .then((blob) => {
        if (!isCurrent) return;
        url = URL.createObjectURL(blob);
        setFileUrl(url);
      })
      .catch((err) => isCurrent && setError(err instanceof Error ? err.message : 'No se pudo abrir el comprobante'));
    return () => {
      isCurrent = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [token, proof]);

  if (!proof) return null;

  const resolve = async (action: () => Promise<unknown>, message: string) => {
    setIsSaving(true);
    setError('');
    try {
      await action();
      showToast(message, 'success');
      onResolved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la revisión');
    } finally {
      setIsSaving(false);
    }
  };

  const approve = () => token && resolve(() => paymentProofsApi.approve(proof.id, token), 'Pago registrado.');
  const reject = () => token && resolve(() => paymentProofsApi.reject(proof.id, reason.trim(), token), 'Comprobante rechazado.');

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Revisar comprobante"
      subtitle={proof.payment.tenant.fullName}
      action={
        isRejecting
          ? { label: 'Rechazar', onClick: reject, disabled: isSaving || !reason.trim(), destructive: true }
          : { label: 'Aprobar', onClick: approve, disabled: isSaving || !fileUrl }
      }
    >
      <div className="space-y-6">
        <FormError>{error}</FormError>

        <div className="flex min-h-48 items-center justify-center overflow-hidden rounded-xl bg-fill">
          {!fileUrl ? (
            <p className="text-[15px] text-muted">{error ? 'Sin vista previa' : 'Cargando…'}</p>
          ) : proof.mimeType === 'application/pdf' ? (
            <a href={fileUrl} target="_blank" rel="noopener noreferrer" className={btnNeutral}>
              <span className="material-symbols-outlined text-[22px]">picture_as_pdf</span>
              Abrir PDF
            </a>
          ) : (
            <a href={fileUrl} target="_blank" rel="noopener noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={fileUrl} alt="Comprobante de pago" className="max-h-[45vh] w-auto" />
            </a>
          )}
        </div>

        <FormSection footer="Al aprobar se registra el abono con esta fecha y este monto. Confirma primero que el dinero llegó a tu cuenta.">
          <ValueRow label="Monto declarado">{formatMoney(proof.amount)}</ValueRow>
          <ValueRow label="Fecha del pago">{formatDate(proof.paidAt)}</ValueRow>
          <ValueRow label="Saldo del pago">{formatMoney(getBalance(proof.payment))}</ValueRow>
          <ValueRow label="Propiedad">{proof.payment.property.name}</ValueRow>
        </FormSection>

        {isRejecting ? (
          <FormSection title="Motivo del rechazo" footer="El inquilino lo verá para corregir y volver a enviar.">
            <TextAreaField
              label="Motivo del rechazo"
              hideLabel
              maxLength={300}
              value={reason}
              onChange={setReason}
              placeholder="La transferencia no aparece en la cuenta"
            />
          </FormSection>
        ) : (
          <button type="button" onClick={() => setIsRejecting(true)} disabled={isSaving} className={`${btnDestructive} w-full`}>
            Rechazar comprobante
          </button>
        )}
      </div>
    </Modal>
  );
}
