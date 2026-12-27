'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Modal } from './Modal';
import { ChoiceRow, FormError, FormSection, MoneyField, ValueRow, useFormId } from './ios/Form';
import { btnNeutral, btnPrimary } from './ios/buttons';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from './ToastProvider';
import { rentPaymentsApi, shareReceiptOnWhatsApp, RentPayment } from '@/lib/api';

const paymentMethodLabels: Record<RentPayment['paymentMethod'], string> = {
  MANUAL: 'Manual',
  TRANSFERENCIA: 'Transferencia',
  EFECTIVO: 'Efectivo',
  CHEQUE: 'Cheque',
};

export function PayPaymentModal({
  payment,
  isOpen,
  onClose,
  onPaid,
}: {
  payment: RentPayment | null;
  isOpen: boolean;
  onClose: () => void;
  onPaid: (updated: RentPayment) => void;
}) {
  const { token } = useAuth();
  const { showToast } = useToast();
  const formId = useFormId();
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<RentPayment['paymentMethod']>('TRANSFERENCIA');
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Once a payment reaches PAID, we switch the modal into a confirmation
  // view with an explicit "send receipt" step, instead of firing the share
  // silently in the background and closing — that's what left the admin
  // unable to send it right then and having to go hunt it down in "Pagados".
  const [completedPayment, setCompletedPayment] = useState<RentPayment | null>(null);
  const [isSharing, setIsSharing] = useState(false);
  const [receiptSent, setReceiptSent] = useState(false);

  const remaining = payment ? Number(payment.amountDue) - Number(payment.amountPaid || 0) : 0;

  useEffect(() => {
    if (isOpen && payment) {
      setAmount(remaining > 0 ? remaining.toString() : '0');
      setPaymentMethod('TRANSFERENCIA');
      setError('');
      setCompletedPayment(null);
      setReceiptSent(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, payment?.id]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !payment) return;

    const parsed = Number(amount);
    if (!parsed || parsed <= 0) {
      setError('Ingresa un monto válido');
      return;
    }
    if (parsed > remaining + 0.01) {
      setError(`El monto no puede superar el saldo pendiente ($${remaining.toLocaleString('es-MX')})`);
      return;
    }

    setError('');
    setIsSaving(true);
    try {
      const newAmountPaid = Number(payment.amountPaid || 0) + parsed;
      const updated = await rentPaymentsApi.update(
        payment.id,
        {
          amountPaid: newAmountPaid,
          paidDate: new Date().toISOString(),
          paymentMethod,
        },
        token
      );

      onPaid(updated);

      if (updated.status === 'PAID') {
        setCompletedPayment(updated);
      } else {
        onClose();
        showToast(
          `Abono registrado. Saldo pendiente: $${(Number(updated.amountDue) - Number(updated.amountPaid)).toLocaleString('es-MX')}`,
          'success'
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al registrar el pago');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSendReceipt = async () => {
    if (!token || !completedPayment) return;
    setIsSharing(true);
    try {
      const result = await shareReceiptOnWhatsApp(completedPayment, token);
      setReceiptSent(true);
      if (result === 'fallback') {
        showToast('El recibo se descargó — adjúntalo manualmente en la conversación de WhatsApp que se abrió.', 'success');
      } else if (result === 'shared') {
        showToast('Recibo enviado.', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo enviar el recibo', 'error');
    } finally {
      setIsSharing(false);
    }
  };

  const handleDownloadReceipt = async () => {
    if (!token || !completedPayment) return;
    try {
      await rentPaymentsApi.downloadReceipt(completedPayment.id, token);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo descargar el recibo', 'error');
    }
  };

  if (!payment) return null;

  const methodIcons: Record<RentPayment['paymentMethod'], string> = {
    TRANSFERENCIA: 'account_balance',
    EFECTIVO: 'payments',
    CHEQUE: 'receipt_long',
    MANUAL: 'edit_note',
  };
  const mx = (n: number) => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  // Estado de éxito tras registrar el pago
  if (completedPayment) {
    return (
      // `key` propio: monta una hoja nueva, sin el aviso de "cambios sin guardar" del formulario.
      <Modal key="done" isOpen={isOpen} onClose={onClose} title="Pago registrado">
        <div className="pt-4 text-center">
          <span className="material-symbols-outlined fill text-accent text-[64px]">check_circle</span>
          <p className="mt-3 text-[28px] leading-[34px] font-bold text-heading tabular-nums">{mx(Number(completedPayment.amountPaid))}</p>
          <p className="mt-1 text-[15px] leading-5 text-muted">
            {completedPayment.tenant?.fullName} · {completedPayment.property?.name}
          </p>
          {completedPayment.whatsappQueued && (
            <p className="mt-4 text-[15px] leading-5 text-accent">El recibo saldrá solo por WhatsApp.</p>
          )}
          <div className="mt-8 flex flex-col gap-3">
            <button
              onClick={handleSendReceipt}
              disabled={isSharing}
              type="button"
              className={completedPayment.whatsappQueued ? btnNeutral : btnPrimary}
            >
              <span className="material-symbols-outlined text-[22px]">chat</span>
              {isSharing ? 'Enviando…' : receiptSent ? 'Reenviar recibo' : completedPayment.whatsappQueued ? 'Enviarlo a mano' : 'Enviar recibo por WhatsApp'}
            </button>
            <button onClick={handleDownloadReceipt} type="button" className={btnNeutral}>
              <span className="material-symbols-outlined text-[22px]">download</span>
              Descargar recibo
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  const isPartial = Number(amount) > 0 && Number(amount) < remaining;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Registrar pago"
      subtitle={payment.tenant?.fullName}
      action={{ label: isSaving ? 'Guardando…' : isPartial ? 'Abonar' : 'Registrar', formId, disabled: isSaving }}
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-6">
        <FormError>{error}</FormError>

        <FormSection footer={isPartial ? `Es un abono: quedará un saldo de ${mx(remaining - Number(amount))}.` : undefined}>
          <MoneyField label="Monto recibido" min="0.01" max={remaining} value={amount} onChange={setAmount} required />
        </FormSection>

        <FormSection title="Método de pago">
          {(Object.keys(paymentMethodLabels) as RentPayment['paymentMethod'][]).map((m) => (
            <ChoiceRow
              key={m}
              label={paymentMethodLabels[m]}
              selected={paymentMethod === m}
              onSelect={() => setPaymentMethod(m)}
              leading={<span className="material-symbols-outlined text-[22px] text-muted">{methodIcons[m]}</span>}
            />
          ))}
        </FormSection>

        <FormSection title="Detalle">
          <ValueRow label="Propiedad">{payment.property?.name ?? '—'}</ValueRow>
          <ValueRow label="Periodo">
            {new Date(payment.dueDate).toLocaleDateString('es-MX', { month: 'short', year: 'numeric' })}
            {payment.paymentNumber ? ` · ${payment.paymentNumber} de ${payment.totalPaymentsInContract}` : ''}
          </ValueRow>
          <ValueRow label="Monto exigible">{mx(Number(payment.amountDue))}</ValueRow>
          {Number(payment.amountPaid) > 0 && <ValueRow label="Abonado">{mx(Number(payment.amountPaid))}</ValueRow>}
          <ValueRow label="Saldo">{mx(remaining)}</ValueRow>
        </FormSection>
      </form>
    </Modal>
  );
}
