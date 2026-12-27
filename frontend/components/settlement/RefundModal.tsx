'use client';

import { useState } from 'react';
import { Form, FormSection, SelectField, TextField, useFormId, ValueRow } from '@/components/ios/Form';
import { Modal } from '@/components/Modal';
import { useToast } from '@/components/ToastProvider';
import { useAuth } from '@/hooks/useAuth';
import { depositSettlementApi, PaymentMethod, paymentMethodLabels } from '@/lib/api';
import { todayIso } from '@/lib/formatDate';
import { formatMoney } from '@/lib/formatMoney';

const methodOptions = Object.entries(paymentMethodLabels).map(([value, label]) => ({ value, label }));

export function RefundModal({
  contractId,
  amount,
  tenant,
  onClose,
  onSaved,
}: {
  contractId: string;
  amount: string;
  tenant: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { token } = useAuth();
  const { showToast } = useToast();
  const formId = useFormId();
  const [refundedAt, setRefundedAt] = useState(todayIso);
  const [method, setMethod] = useState<PaymentMethod>('TRANSFERENCIA');
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const submit = async () => {
    if (!token) return;
    setIsSaving(true);
    try {
      await depositSettlementApi.addRefund(contractId, { refundedAt, method, notes: notes.trim() }, token);
      await onSaved();
      showToast('Devolución registrada.', 'success');
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Registrar devolución"
      subtitle={tenant}
      action={{ label: isSaving ? 'Guardando…' : 'Registrar', formId, disabled: isSaving }}
    >
      <Form id={formId} onSubmit={submit}>
        <FormSection footer="Sólo deja constancia: la app no envía el dinero.">
          <ValueRow label="Importe">{formatMoney(amount)}</ValueRow>
          <TextField label="Fecha" name="refundedAt" type="date" max={todayIso()} value={refundedAt} onChange={setRefundedAt} required />
          <SelectField label="Forma de entrega" name="method" value={method} onChange={(value) => setMethod(value as PaymentMethod)} options={methodOptions} />
          <TextField label="Referencia" name="notes" maxLength={200} placeholder="Opcional" value={notes} onChange={setNotes} />
        </FormSection>
      </Form>
    </Modal>
  );
}
