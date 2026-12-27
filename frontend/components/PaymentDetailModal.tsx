'use client';

import { useCallback, useEffect, useState } from 'react';
import { Modal } from './Modal';
import { DeleteRecordModal } from './DeleteRecordModal';
import { useConfirm } from './ConfirmProvider';
import { useToast } from './ToastProvider';
import { ListSkeleton } from './ios/Controls';
import { FormError, FormSection, ListRow, ValueRow } from './ios/Form';
import { useAuth } from '@/hooks/useAuth';
import { getBalance, getPaymentLabel, rentPaymentsApi, shareReceiptOnWhatsApp, transactionMethodLabels, PaymentTransaction, RentPayment } from '@/lib/api';
import { formatDate } from '@/lib/formatDate';
import { formatMoney } from '@/lib/formatMoney';

/** Abonos de un cobro: se corrige uno solo, sin revertir todo, y se cobra la mora pactada. */
export function PaymentDetailModal({ paymentId, onClose, onChanged }: { paymentId: string | null; onClose: () => void; onChanged: () => void }) {
  const { token } = useAuth();
  const { showToast } = useToast();
  const confirm = useConfirm();
  const [payment, setPayment] = useState<RentPayment | null>(null);
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);

  const load = useCallback(async () => {
    if (!token || !paymentId) return;
    try {
      setPayment(await rentPaymentsApi.get(paymentId, token));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el pago');
    }
  }, [token, paymentId]);

  useEffect(() => {
    setIsDeleteOpen(false);
    setPayment(null);
    load();
  }, [load]);

  const run = async (action: () => Promise<unknown>, successMessage: string) => {
    setIsSaving(true);
    try {
      await action();
      showToast(successMessage, 'success');
      onChanged();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el cambio');
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemove = async (transaction: PaymentTransaction) => {
    if (!token || !payment) return;
    const ok = await confirm({
      title: 'Eliminar abono',
      message: `Se quitará el abono de ${formatMoney(transaction.amount)} del ${formatDate(transaction.paidAt)} y el saldo volverá a subir.`,
      confirmLabel: 'Eliminar',
      destructive: true,
    });
    if (ok) await run(() => rentPaymentsApi.removeTransaction(payment.id, transaction.id, token), 'Abono eliminado.');
  };

  const handleReceipt = async (deliver: (payment: RentPayment, token: string) => Promise<unknown>) => {
    if (!token || !payment) return;
    setIsSaving(true);
    try {
      const result = await deliver(payment, token);
      setError('');
      if (result === 'fallback') showToast('El recibo se descargó. Adjúntalo en la conversación de WhatsApp que se abrió.', 'info');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar el recibo');
    } finally {
      setIsSaving(false);
    }
  };

  const lateFee = payment?.suggestedLateFee;
  const handleLateFee = async () => {
    if (!token || !payment || !lateFee) return;
    const ok = await confirm({
      title: 'Cobrar recargo por mora',
      message: `Se creará un cobro aparte de ${formatMoney(lateFee.amount)}. Si después lo condonas, basta con eliminarlo.`,
      confirmLabel: 'Cobrar recargo',
    });
    if (ok) await run(() => rentPaymentsApi.chargeLateFee(payment.id, token), 'Recargo agregado a los pagos por cobrar.');
  };

  const transactions = payment?.transactions ?? [];
  const isLateFeeUnpaid = Boolean(payment?.lateFeeForId) && transactions.length === 0;

  // En lugar del detalle y no encima: dos hojas abiertas se cerrarían juntas con Escape.
  if (paymentId && isDeleteOpen) {
    return (
      <DeleteRecordModal
        kind="payment"
        id={paymentId}
        onClose={() => setIsDeleteOpen(false)}
        onDeleted={() => {
          onChanged();
          onClose();
        }}
      />
    );
  }

  return (
    <Modal isOpen={!!paymentId} onClose={onClose} title="Detalle del pago" subtitle={payment?.tenant?.fullName}>
      <div className="space-y-6">
        <FormError>{error}</FormError>
        {!payment ? (
          !error && <ListSkeleton rows={3} />
        ) : (
          <>
            <FormSection>
              <ValueRow label="Concepto">{getPaymentLabel(payment)}</ValueRow>
              <ValueRow label="Propiedad">{payment.property?.name ?? '—'}</ValueRow>
              <ValueRow label="Vencimiento">{formatDate(payment.dueDate)}</ValueRow>
              <ValueRow label="Monto">{formatMoney(payment.amountDue)}</ValueRow>
              <ValueRow label="Saldo">{formatMoney(getBalance(payment))}</ValueRow>
            </FormSection>

            <FormSection title="Abonos" footer={transactions.length > 0 ? 'Toca un abono para eliminarlo.' : undefined}>
              {transactions.length === 0 ? (
                <p className="px-4 py-4 text-[15px] leading-5 text-muted">Aún no se ha recibido nada de este pago.</p>
              ) : (
                transactions.map((t) => (
                  <ListRow
                    key={t.id}
                    label={formatMoney(t.amount)}
                    detail={`${formatDate(t.paidAt)} · ${transactionMethodLabels[t.method]}`}
                    onClick={() => handleRemove(t)}
                    disabled={isSaving}
                    trailingIcon="delete"
                  />
                ))
              )}
            </FormSection>

            {transactions.length > 0 && (
              <FormSection title="Recibo" footer={getBalance(payment) > 0 ? 'Incluye los abonos recibidos y el saldo pendiente.' : undefined}>
                <ListRow icon="chat" iconClass="bg-accent-fill" label="Enviar recibo" onClick={() => handleReceipt(shareReceiptOnWhatsApp)} disabled={isSaving} />
                <ListRow
                  icon="download"
                  label="Descargar recibo"
                  onClick={() => handleReceipt(({ id }, session) => rentPaymentsApi.downloadReceipt(id, session))}
                  disabled={isSaving}
                  trailingIcon="download"
                />
              </FormSection>
            )}

            {lateFee && (
              <FormSection
                title="Recargo por mora"
                footer={`${lateFee.percentage}% mensual pactado en el contrato, ${lateFee.months} ${lateFee.months === 1 ? 'mes' : 'meses'} de atraso.`}
              >
                <ListRow icon="add" iconClass="bg-warning-fill" label={`Cobrar ${formatMoney(lateFee.amount)}`} onClick={handleLateFee} disabled={isSaving} />
              </FormSection>
            )}
            {payment.lateFee && (
              <FormSection title="Recargo por mora">
                <ValueRow label={payment.lateFee.status === 'PAID' ? 'Pagado' : 'Por cobrar'}>{formatMoney(payment.lateFee.amountDue)}</ValueRow>
              </FormSection>
            )}
            <FormSection>
              <ListRow
                icon={isLateFeeUnpaid ? 'money_off' : 'delete'}
                iconClass="bg-danger-fill"
                label={isLateFeeUnpaid ? 'Condonar recargo' : 'Eliminar pago'}
                onClick={() => setIsDeleteOpen(true)}
                disabled={isSaving}
              />
            </FormSection>
          </>
        )}
      </div>
    </Modal>
  );
}
