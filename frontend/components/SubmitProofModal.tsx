'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Modal } from './Modal';
import { useToast } from './ToastProvider';
import { FormError, FormSection, MoneyField, TextField, useFormId } from './ios/Form';
import { useAuth } from '@/hooks/useAuth';
import { getBalance, getPaymentLabel, meApi, RentPayment } from '@/lib/api';
import { formatDate, todayIso } from '@/lib/formatDate';

const MAX_FILE_BYTES = 8 * 1024 * 1024;

export function SubmitProofModal({ payment, onClose, onSent }: { payment: RentPayment | null; onClose: () => void; onSent: () => void }) {
  const { token } = useAuth();
  const { showToast } = useToast();
  const formId = useFormId();
  const [file, setFile] = useState<File | null>(null);
  const [amount, setAmount] = useState('');
  const [paidAt, setPaidAt] = useState('');
  const [error, setError] = useState('');
  const [isSending, setIsSending] = useState(false);

  useEffect(() => {
    if (!payment) return;
    setFile(null);
    setAmount(String(getBalance(payment)));
    setPaidAt(todayIso());
    setError('');
  }, [payment]);

  if (!payment) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !file) return;
    if (file.size > MAX_FILE_BYTES) {
      setError('El archivo pesa más de 8 MB. Envía una captura de pantalla.');
      return;
    }
    setError('');
    setIsSending(true);
    try {
      await meApi.submitProof(payment.id, { file, amount, paidAt }, token);
      showToast('Comprobante enviado. Te avisaremos cuando lo revisen.', 'success');
      onSent();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar el comprobante');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Enviar comprobante"
      subtitle={`${getPaymentLabel(payment)} · ${formatDate(payment.dueDate)}`}
      action={{ label: isSending ? 'Enviando…' : 'Enviar', formId, disabled: isSending || !file }}
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-6">
        <FormError>{error}</FormError>
        <FormSection footer="Captura de la transferencia o PDF del banco, hasta 8 MB.">
          <label className="flex min-h-13 cursor-pointer items-center gap-3 px-4 py-2.5 active:bg-fill focus-within:bg-accent/10">
            <span className="material-symbols-outlined text-[24px] text-accent">{file ? 'check_circle' : 'upload_file'}</span>
            <span className="min-w-0 flex-1 truncate text-[17px] leading-[22px] text-heading">{file?.name ?? 'Elegir comprobante'}</span>
            {/* Sin image/heic a propósito: así iOS convierte la foto a JPEG al elegirla. */}
            <input type="file" accept="image/jpeg,image/png,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="sr-only" />
          </label>
        </FormSection>
        <FormSection footer="El pago queda registrado cuando el administrador lo aprueba.">
          <MoneyField label="Monto pagado" min="0.01" max={getBalance(payment)} value={amount} onChange={setAmount} required />
          <TextField label="Fecha del pago" type="date" max={todayIso()} value={paidAt} onChange={setPaidAt} required />
        </FormSection>
      </form>
    </Modal>
  );
}
