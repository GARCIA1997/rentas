'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FormSection, ListRow } from './ios/Form';
import { SignedCopyModal } from './SignedCopyModal';
import { useToast } from './ToastProvider';
import { useAuth } from '@/hooks/useAuth';
import { ContractRecords, contractRecordsApi, handoverLabels, HandoverSummary, HandoverType } from '@/lib/api';
import { formatDate } from '@/lib/formatDate';
import { formatMoney } from '@/lib/formatMoney';

const settlementDetail = (settlement: ContractRecords['settlement']) => {
  if (!settlement) return 'Adeudos, descuentos y devolución';
  if (Number(settlement.refundAmount) === 0) return 'Cerrada, sin saldo por devolver';
  return settlement.refundedAt
    ? `Devuelto el ${formatDate(settlement.refundedAt)}`
    : `Falta devolver ${formatMoney(settlement.refundAmount)}`;
};

/** Copia firmada, actas y liquidación de un contrato ya firmado. */
export function ContractRecordsSection({
  contractId,
  isElectronic,
  isAwaitingSignature,
  onSignElectronically,
  onChange,
}: {
  contractId: string;
  isElectronic: boolean;
  isAwaitingSignature: boolean;
  /** Abre la firma electrónica; ausente si el contrato ya no la admite. */
  onSignElectronically?: () => void;
  onChange: () => void;
}) {
  const { token } = useAuth();
  const { showToast } = useToast();
  const router = useRouter();
  const [records, setRecords] = useState<ContractRecords | null>(null);
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  const load = useCallback(() => {
    if (!token) return;
    contractRecordsApi
      .get(contractId, token)
      .then(setRecords)
      .catch((err) => showToast(err instanceof Error ? err.message : 'No se pudo cargar el expediente', 'error'));
  }, [contractId, token, showToast]);

  useEffect(load, [load]);

  if (!records || !token) return null;

  const run = async (action: () => Promise<unknown>) => {
    setIsBusy(true);
    try {
      await action();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo completar la operación', 'error');
    } finally {
      setIsBusy(false);
    }
  };

  const openHandover = (handover: HandoverSummary) => router.push(`/contracts/${contractId}/handovers/${handover.id}`);

  const handoverRow = (type: HandoverType, handover: HandoverSummary | null) => (
    <ListRow
      icon={type === 'ENTREGA' ? 'key' : 'assignment_return'}
      label={handoverLabels[type]}
      detail={
        handover
          ? `${formatDate(handover.date)} · ${handover._count.photos} ${handover._count.photos === 1 ? 'foto' : 'fotos'}`
          : 'Estado, medidores y fotos'
      }
      value={handover ? (handover.closedAt ? 'Cerrada' : 'Borrador') : 'Levantar'}
      disabled={isBusy}
      onClick={() =>
        handover ? openHandover(handover) : run(async () => openHandover(await contractRecordsApi.createHandover(contractId, type, token)))
      }
    />
  );

  return (
    <>
      <FormSection
        title="Expediente"
        footer={records.signedCopy ? undefined : 'Sin el contrato con firmas, el inquilino no recibe recordatorios ni recibos automáticos.'}
      >
        <ListRow
          icon="history_edu"
          label="Contrato con firmas"
          detail={isElectronic ? 'Firma electrónica, con su hoja de firmas' : records.signedCopy ? `Guardado el ${formatDate(records.signedCopy.createdAt)}` : isAwaitingSignature ? 'Esperando la firma del inquilino' : 'Fírmenlo aquí, o sube el PDF o fotos'}
          value={records.signedCopy ? undefined : 'Agregar'}
          trailingIcon={records.signedCopy ? 'download' : 'chevron_right'}
          disabled={isBusy}
          onClick={() =>
            records.signedCopy ? run(() => contractRecordsApi.downloadSignedCopy(contractId, token)) : setIsUploadOpen(true)
          }
        />
        {records.signedCopy && !isElectronic && <ListRow icon="sync" iconClass="bg-neutral" label="Reemplazar copia" onClick={() => setIsUploadOpen(true)} />}
        {handoverRow('ENTREGA', records.delivery)}
        {handoverRow('DEVOLUCION', records.return)}
        {records.return?.closedAt && (
          <ListRow
            icon="account_balance_wallet"
            label="Liquidación del depósito"
            detail={settlementDetail(records.settlement)}
            value={records.settlement ? undefined : 'Liquidar'}
            href={`/contracts/${contractId}/settlement`}
          />
        )}
      </FormSection>
      <SignedCopyModal
        contractId={contractId}
        isOpen={isUploadOpen}
        isReplacing={Boolean(records.signedCopy)}
        onClose={() => setIsUploadOpen(false)}
        onSaved={() => {
          load();
          onChange();
        }}
        onSignElectronically={
          onSignElectronically && !records.signedCopy && !isAwaitingSignature
            ? () => {
                setIsUploadOpen(false);
                onSignElectronically();
              }
            : undefined
        }
      />
    </>
  );
}
