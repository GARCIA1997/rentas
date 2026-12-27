import { FormSection, ListRow } from '@/components/ios/Form';
import { Contract } from '@/lib/api';
import { formatDate } from '@/lib/formatDate';

/** Enlaza los dos contratos de un inquilino que se cambió de propiedad. */
export function TransferRows({ contract }: { contract: Contract }) {
  const { transferredFrom, transferredTo } = contract;
  const next = transferredTo?.[0];
  if (!transferredFrom && !next) return null;

  const isWaitingReturn = next?.signedAt && !contract.settlement;
  return (
    <FormSection
      title="Cambio de propiedad"
      footer={isWaitingReturn ? 'Cuando entregue el inmueble, cierra el acta de devolución y liquida el depósito desde el expediente.' : undefined}
    >
      {transferredFrom && (
        <ListRow icon="logout" label={`Viene de ${transferredFrom.property.name}`} detail="Ver el contrato anterior" href={`/contracts/${transferredFrom.id}`} />
      )}
      {next && (
        <ListRow
          icon="move_down"
          label={`Se cambia a ${next.property.name}`}
          detail={next.signedAt ? `Desde el ${formatDate(next.startDate)}` : 'En borrador, falta firmarlo'}
          href={`/contracts/${next.id}`}
        />
      )}
    </FormSection>
  );
}
