'use client';

import { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { useToast } from './ToastProvider';
import { ListSkeleton } from './ios/Controls';
import { Form, FormError, FormSection, TextField, useFormId, ValueRow } from './ios/Form';
import { useAuth } from '@/hooks/useAuth';
import { DeletionKind, DeletionPreview, deletionsApi } from '@/lib/api';
import { formatMoney } from '@/lib/formatMoney';

const TEXTS: Record<DeletionKind, { title: string; success: string; advice: string }> = {
  tenant: {
    title: 'Eliminar inquilino',
    success: 'Inquilino eliminado.',
    advice: 'Si sólo dejó de rentar, archívalo: sale de las listas y conserva su historial.',
  },
  contract: {
    title: 'Eliminar contrato',
    success: 'Contrato eliminado.',
    advice: 'Si el contrato sí existió y ya terminó, cancélalo o liquida su depósito: así conservas lo cobrado.',
  },
  payment: {
    title: 'Eliminar pago',
    success: 'Pago eliminado.',
    advice: 'Si sólo quieres corregir un abono, elimina ese abono en el detalle del pago.',
  },
};

const listRemovals = (kind: DeletionKind, preview: DeletionPreview) => {
  const { contracts = 0, activeContracts = 0, signedCopies = 0, handovers = 0, settlements = 0, reports = 0 } = preview;
  const rows: [label: string, value: string | number | false | null | undefined][] = [
    ['Acceso a la app', preview.hasAccess && 'Deja de funcionar'],
    ['Fotos del INE', preview.hasInePhotos && 'Se borran'],
    ['Contratos', kind === 'tenant' && (activeContracts > 0 ? `${contracts} (${activeContracts} ${activeContracts === 1 ? 'vigente' : 'vigentes'})` : contracts)],
    ['Monto del pago', preview.amountDue && formatMoney(preview.amountDue)],
    ['Pagos', kind !== 'payment' && preview.payments],
    ['Recargo por mora', preview.lateFee && formatMoney(preview.lateFee)],
    ['Dinero ya cobrado', preview.collected > 0 && formatMoney(preview.collected)],
    ['Copias firmadas', signedCopies],
    ['Actas con sus fotos', handovers],
    ['Liquidaciones de depósito', settlements],
    ['Reportes', reports],
  ];
  return rows.filter(([, value]) => value);
};

/** Muestra qué se va a borrar y, si hay historial, pide escribir el nombre del inquilino. */
export function DeleteRecordModal({ kind, id, onClose, onDeleted }: { kind: DeletionKind; id: string; onClose: () => void; onDeleted: () => void }) {
  const { token } = useAuth();
  const { showToast } = useToast();
  const formId = useFormId();
  const [preview, setPreview] = useState<DeletionPreview | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const { title, success, advice } = TEXTS[kind];

  useEffect(() => {
    if (!token) return;
    deletionsApi
      .preview(kind, id, token)
      .then(setPreview)
      .catch((err) => setError(err instanceof Error ? err.message : 'No se pudo revisar qué se eliminaría'));
  }, [kind, id, token]);

  const handleSubmit = async () => {
    if (!token) return;
    setIsDeleting(true);
    try {
      await deletionsApi.remove(kind, id, confirmation, token);
      showToast(success, 'success');
      onDeleted();
    } finally {
      setIsDeleting(false);
    }
  };

  const isBlocked = !preview || preview.blockers.length > 0;
  const removals = preview ? listRemovals(kind, preview) : [];

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={title}
      subtitle={preview?.name}
      action={{ label: isDeleting ? 'Eliminando…' : 'Eliminar', formId, disabled: isDeleting || isBlocked, destructive: true }}
    >
      {!preview ? (
        error ? <FormError>{error}</FormError> : <ListSkeleton rows={3} />
      ) : isBlocked ? (
        <div className="space-y-2">
          {preview.blockers.map((blocker) => (
            <FormError key={blocker}>{blocker}</FormError>
          ))}
        </div>
      ) : (
        <Form id={formId} onSubmit={handleSubmit}>
          <p className="flex items-start gap-2.5 rounded-xl bg-danger/10 px-4 py-3 text-[15px] leading-5 text-danger">
            <span className="material-symbols-outlined text-[20px]">warning</span>
            <span>
              No se puede deshacer.
              {preview.collected > 0 && ' Lo cobrado también dejará de contar en Inicio y en Reportes.'}
              {preview.freedProperties && preview.freedProperties.length > 0 && ` Quedará libre: ${preview.freedProperties.join(', ')}.`}
              {preview.endedProperty && ` El contrato de ${preview.endedProperty} sigue terminado: eliminar éste no lo reactiva.`}
            </span>
          </p>
          {removals.length > 0 && (
            <FormSection title="Se eliminará" footer={preview.needsName ? advice : undefined}>
              {removals.map(([label, value]) => (
                <ValueRow key={label} label={label}>
                  {value}
                </ValueRow>
              ))}
            </FormSection>
          )}
          {preview.needsName && (
            <FormSection title="Para confirmar" footer={`Escribe ${preview.name}`}>
              <TextField
                label="Nombre"
                name="confirmation"
                required
                autoComplete="off"
                autoCapitalize="words"
                autoCorrect="off"
                spellCheck={false}
                value={confirmation}
                onChange={setConfirmation}
              />
            </FormSection>
          )}
        </Form>
      )}
    </Modal>
  );
}
