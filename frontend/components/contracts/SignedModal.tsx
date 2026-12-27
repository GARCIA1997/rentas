'use client';

import { useEffect, useState } from 'react';
import { ListSkeleton } from '@/components/ios/Controls';
import { ChoiceRow, Form, FormError, FormSection, MoneyField, SwitchField, useFormId, ValueRow } from '@/components/ios/Form';
import { Modal } from '@/components/Modal';
import { useToast } from '@/components/ToastProvider';
import { useAuth } from '@/hooks/useAuth';
import { Contract, contractsApi, TransferPreview } from '@/lib/api';
import { formatDate } from '@/lib/formatDate';
import { formatMoney } from '@/lib/formatMoney';

/** Marca el contrato como firmado. En un cambio de propiedad muestra qué pasa con el anterior. */
export function SignedModal({ contract, onClose, onSigned }: { contract: Contract; onClose: () => void; onSigned: () => void }) {
  const { token } = useAuth();
  const { showToast } = useToast();
  const formId = useFormId();
  const isTransfer = Boolean(contract.transferredFrom);
  const [digital, setDigital] = useState(true);
  const [includeDeposit, setIncludeDeposit] = useState(!isTransfer);
  const [transfer, setTransfer] = useState<TransferPreview | null>(null);
  const [rentCredit, setRentCredit] = useState('');
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!token || !isTransfer) return;
    contractsApi
      .getTransfer(contract.id, token)
      .then((preview) => {
        setTransfer(preview);
        setRentCredit(String(preview.suggestedCredit));
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'No se pudo revisar el contrato anterior'));
  }, [contract.id, isTransfer, token]);

  const isBlocked = isTransfer && (!transfer || transfer.blockers.length > 0);

  const submit = async () => {
    if (!token) return;
    setIsSaving(true);
    try {
      await contractsApi.markSigned(
        contract.id,
        { signedDigitallyPhone: digital, includeDeposit, ...(isTransfer && { rentCredit: Number(rentCredit) }) },
        token
      );
      showToast('Contrato marcado como firmado.', 'success');
      onSigned();
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="¿Cómo se firmó?"
      action={{ label: isSaving ? 'Guardando…' : 'Confirmar', formId, disabled: isSaving || isBlocked }}
    >
      <Form id={formId} onSubmit={submit}>
        <FormSection>
          <ChoiceRow label="Digital, por teléfono" detail="El inquilino firmó desde su teléfono" selected={digital} onSelect={() => setDigital(true)} />
          <ChoiceRow label="Física, en papel" detail="Ambas partes firmaron el documento impreso" selected={!digital} onSelect={() => setDigital(false)} />
        </FormSection>

        {isTransfer && !transfer && (error ? <FormError>{error}</FormError> : <ListSkeleton />)}
        {transfer && (
          <>
            {transfer.blockers.map((blocker) => (
              <FormError key={blocker}>{blocker}</FormError>
            ))}
            <FormSection
              title={`Contrato de ${transfer.property}`}
              footer="La propiedad se libera al liquidar su depósito, con el acta de devolución."
            >
              <ValueRow label="Termina">{formatDate(transfer.endDate)}</ValueRow>
              <ValueRow label="Rentas que se eliminan">{transfer.voidedRents}</ValueRow>
            </FormSection>
            <FormSection footer={`Es la renta de ${transfer.property} que cubre días posteriores al cambio. Se resta de la primera renta para no cobrarlos dos veces.`}>
              <MoneyField label="Descuento de renta" name="rentCredit" value={rentCredit} onChange={setRentCredit} required />
            </FormSection>
          </>
        )}

        <FormSection footer={`Al confirmar se genera el calendario completo de ${contract.durationMonths} pagos.`}>
          <SwitchField
            label="Cobrar depósito"
            detail={
              isTransfer && !includeDeposit
                ? 'Se pasa el anterior al liquidarlo y se cobra sólo la diferencia'
                : `Crea un pago por ${formatMoney(contract.depositAmount)}`
            }
            checked={includeDeposit}
            onChange={setIncludeDeposit}
          />
        </FormSection>
      </Form>
    </Modal>
  );
}
