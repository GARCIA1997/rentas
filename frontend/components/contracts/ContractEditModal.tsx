'use client';

import { useEffect, useState } from 'react';
import { Modal } from '@/components/Modal';
import { Form, FormError, useFormId } from '@/components/ios/Form';
import { ListSkeleton } from '@/components/ios/Controls';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/components/ToastProvider';
import { Contract, contractsApi, ContractTemplateSummary, contractTemplatesApi, Representative, representativesApi } from '@/lib/api';
import { fittingTemplates, isDetailedTemplate, resolveTemplate, termsFromContract, termsToPayload } from '@/lib/contractTerms';
import { AmountFields, ConditionFields, KindFields, PeriodFields, RepresentativeField } from './ContractFields';
import { InventoryFields } from './InventoryFields';

interface Props {
  contract: Contract;
  onClose: () => void;
  onSaved: () => void;
}

/** Edita un contrato sin firmar. Se monta al abrir, así que siempre parte de lo guardado. */
export function ContractEditModal({ contract, onClose, onSaved }: Props) {
  const { token } = useAuth();
  const { showToast } = useToast();
  const formId = useFormId();
  const [terms, setTerms] = useState(() => termsFromContract(contract));
  const [options, setOptions] = useState<{ representatives: Representative[]; templates: ContractTemplateSummary[] } | null>(null);
  const [loadError, setLoadError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!token) return;
    Promise.all([representativesApi.list(token), contractTemplatesApi.list(token)])
      .then(([representatives, templates]) => setOptions({ representatives: representatives.filter((r) => r.isActive), templates }))
      .catch((err: Error) => setLoadError(err.message));
  }, [token]);

  const propertyType = contract.property?.propertyType;
  const fitting = fittingTemplates(options?.templates ?? [], propertyType, terms.isFurnished);
  const template = resolveTemplate(fitting, terms.templateId);
  const isDetailed = isDetailedTemplate(template);
  const fields = { terms: { ...terms, templateId: template?.id ?? '' }, setTerms };

  const handleSubmit = async () => {
    if (!token) return;
    if (terms.isFurnished && terms.inventory.length === 0) throw new Error('Agrega al menos un mueble al inventario.');
    setIsSaving(true);
    try {
      await contractsApi.update(contract.id, termsToPayload(fields.terms), token);
      showToast('Contrato actualizado.', 'success');
      onSaved();
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Editar contrato"
      action={{ label: isSaving ? 'Guardando…' : 'Guardar', formId, disabled: isSaving || !options }}
    >
      {loadError && <FormError>{loadError}</FormError>}
      {!options && !loadError && <ListSkeleton />}
      {options && (
        <Form id={formId} onSubmit={handleSubmit}>
          <KindFields {...fields} propertyType={propertyType} templates={fitting} />
          {(terms.isFurnished || isDetailed) && <InventoryFields {...fields} />}
          <PeriodFields {...fields} />
          <AmountFields {...fields} />
          <ConditionFields {...fields} propertyType={propertyType} isDetailed={isDetailed} />
          <RepresentativeField {...fields} representatives={options.representatives} />
        </Form>
      )}
    </Modal>
  );
}
