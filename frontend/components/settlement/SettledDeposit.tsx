'use client';

import { useState } from 'react';
import { useConfirm } from '@/components/ConfirmProvider';
import { btnDestructive, btnPrimary } from '@/components/ios/buttons';
import { FormSection, ValueRow } from '@/components/ios/Form';
import { useToast } from '@/components/ToastProvider';
import { useAuth } from '@/hooks/useAuth';
import { DepositSettlement, depositSettlementApi, paymentMethodLabels } from '@/lib/api';
import { formatDate } from '@/lib/formatDate';
import { formatMoney } from '@/lib/formatMoney';
import { ChargeRow } from './ChargeRow';
import { RefundModal } from './RefundModal';

/** Depósito ya liquidado: el resultado, y el registro de cuándo se devolvió el dinero. */
export function SettledDeposit({
  contractId,
  settlement,
  tenant,
  onChanged,
}: {
  contractId: string;
  settlement: DepositSettlement;
  tenant: string;
  onChanged: () => Promise<void>;
}) {
  const { token } = useAuth();
  const { showToast } = useToast();
  const confirm = useConfirm();
  const [isRefundOpen, setIsRefundOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const owesRefund = Number(settlement.refundAmount) > 0 && !settlement.refundedAt;

  const run = async (question: { title: string; message: string; confirmLabel: string }, action: (token: string) => Promise<unknown>, done: string) => {
    if (!token || !(await confirm({ ...question, destructive: true }))) return;
    setIsSaving(true);
    try {
      await action(token);
      await onChanged();
      showToast(done, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo completar la operación', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const undo = () =>
    run(
      {
        title: 'Deshacer liquidación',
        message: 'Los adeudos vuelven a quedar por cobrar y se quitan los descuentos. El contrato sigue terminado y la propiedad libre.',
        confirmLabel: 'Deshacer',
      },
      (t) => depositSettlementApi.undo(contractId, t),
      'Liquidación deshecha.'
    );

  const removeRefund = () =>
    run(
      {
        title: 'Quitar devolución',
        message: `La devolución de ${formatMoney(settlement.refundAmount)} volverá a aparecer como pendiente.`,
        confirmLabel: 'Quitar',
      },
      (t) => depositSettlementApi.removeRefund(contractId, t),
      'Devolución quitada.'
    );

  const refundDeadline = settlement.refundDueDate && `El contrato da hasta el ${formatDate(settlement.refundDueDate)} para devolverlo.`;

  return (
    <main className="mx-auto w-full max-w-xl space-y-6 px-4 pb-6 pt-2">
      <FormSection footer={owesRefund ? refundDeadline : undefined}>
        <ValueRow label="Inquilino">{tenant}</ValueRow>
        <ValueRow label="Depósito recibido">{formatMoney(settlement.depositHeld)}</ValueRow>
        <ValueRow label="Descontado">{formatMoney(settlement.appliedAmount)}</ValueRow>
        {Number(settlement.transferredAmount) > 0 && (
          <ValueRow label="Pasó al nuevo depósito">{formatMoney(settlement.transferredAmount)}</ValueRow>
        )}
        <ValueRow label={settlement.refundedAt ? 'Devuelto' : 'Por devolver'}>
          <span className="font-semibold text-heading tabular-nums">{formatMoney(settlement.refundAmount)}</span>
        </ValueRow>
        {settlement.remainingDebt > 0 && (
          <ValueRow label="Quedó debiendo">
            <span className="font-semibold text-danger tabular-nums">{formatMoney(settlement.remainingDebt)}</span>
          </ValueRow>
        )}
      </FormSection>

      {settlement.lines.length > 0 && (
        <FormSection title="Adeudos y descuentos">
          {settlement.lines.map(({ concept, amount, applied }, i) => (
            <ChargeRow key={i} concept={concept} amount={amount} detail={applied < amount ? `Cubierto: ${formatMoney(applied)}` : undefined} />
          ))}
        </FormSection>
      )}

      {settlement.refundedAt && (
        <FormSection title="Devolución del dinero">
          <ValueRow label="Fecha">{formatDate(settlement.refundedAt)}</ValueRow>
          {settlement.refundMethod && <ValueRow label="Forma de entrega">{paymentMethodLabels[settlement.refundMethod]}</ValueRow>}
          {settlement.refundNotes && <ValueRow label="Referencia">{settlement.refundNotes}</ValueRow>}
        </FormSection>
      )}

      <div className="flex flex-col gap-3">
        {owesRefund && (
          <button type="button" onClick={() => setIsRefundOpen(true)} disabled={isSaving} className={btnPrimary}>
            Registrar devolución
          </button>
        )}
        <button type="button" onClick={settlement.refundedAt ? removeRefund : undo} disabled={isSaving} className={btnDestructive}>
          {settlement.refundedAt ? 'Quitar devolución' : 'Deshacer liquidación'}
        </button>
      </div>

      {isRefundOpen && (
        <RefundModal
          contractId={contractId}
          amount={settlement.refundAmount}
          tenant={tenant}
          onClose={() => setIsRefundOpen(false)}
          onSaved={onChanged}
        />
      )}
    </main>
  );
}
