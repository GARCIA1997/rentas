'use client';

import { useEffect, useState } from 'react';
import { ListSkeleton } from '@/components/ios/Controls';
import { FormError, FormSection, MoneyField, SwitchField, ValueRow } from '@/components/ios/Form';
import { useAuth } from '@/hooks/useAuth';
import { Contract, contractsApi, TransferPreview } from '@/lib/api';
import { formatDate } from '@/lib/formatDate';
import { formatMoney } from '@/lib/formatMoney';

/** Lo que se decide al firmar, en papel o electrónicamente. En un cambio de propiedad muestra qué pasa con el anterior. */
export function useSigningTerms(contract: Contract) {
  const { token } = useAuth();
  // Ya activo, estos términos se resolvieron al activarlo.
  const isTransfer = Boolean(contract.transferredFrom) && !contract.signedAt;
  const [includeDeposit, setIncludeDeposit] = useState(!isTransfer);
  const [transfer, setTransfer] = useState<TransferPreview | null>(null);
  const [rentCredit, setRentCredit] = useState('');
  const [error, setError] = useState('');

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

  const fields = (
    <>
      {isTransfer && !transfer && (error ? <FormError>{error}</FormError> : <ListSkeleton />)}
      {transfer && (
        <>
          {transfer.blockers.map((blocker) => (
            <FormError key={blocker}>{blocker}</FormError>
          ))}
          <FormSection title={`Contrato de ${transfer.property}`} footer="La propiedad se libera al liquidar su depósito, con el acta de devolución.">
            <ValueRow label="Termina">{formatDate(transfer.endDate)}</ValueRow>
            <ValueRow label="Rentas que se eliminan">{transfer.voidedRents}</ValueRow>
          </FormSection>
          <FormSection footer={`Es la renta de ${transfer.property} que cubre días posteriores al cambio. Se resta de la primera renta para no cobrarlos dos veces.`}>
            <MoneyField label="Descuento de renta" name="rentCredit" value={rentCredit} onChange={setRentCredit} required />
          </FormSection>
        </>
      )}
      <FormSection footer={`Al quedar firmado se genera el calendario completo de ${contract.durationMonths} pagos.`}>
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
    </>
  );

  return {
    fields,
    isBlocked: isTransfer && (!transfer || transfer.blockers.length > 0),
    terms: { includeDeposit, ...(isTransfer && { rentCredit: Number(rentCredit) }) },
  };
}
