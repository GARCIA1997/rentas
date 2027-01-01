'use client';

import { useState } from 'react';
import { useSigningTerms } from './SigningTerms';
import { ChoiceRow, Form, FormSection, useFormId } from '@/components/ios/Form';
import { Modal } from '@/components/Modal';
import { useToast } from '@/components/ToastProvider';
import { useAuth } from '@/hooks/useAuth';
import { Contract, contractsApi } from '@/lib/api';

/** Registra una firma hecha fuera de la app. */
export function SignedModal({ contract, onClose, onSigned }: { contract: Contract; onClose: () => void; onSigned: () => void }) {
  const { token } = useAuth();
  const { showToast } = useToast();
  const formId = useFormId();
  const { fields, isBlocked, terms } = useSigningTerms(contract);
  const [digital, setDigital] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const submit = async () => {
    if (!token) return;
    setIsSaving(true);
    try {
      await contractsApi.markSigned(contract.id, { signedDigitallyPhone: digital, ...terms }, token);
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
          <ChoiceRow label="Física, en papel" detail="Ambas partes firmaron el documento impreso" selected={!digital} onSelect={() => setDigital(false)} />
          <ChoiceRow label="Digital, fuera de KsaRed" detail="Ambas partes firmaron el PDF con otra app" selected={digital} onSelect={() => setDigital(true)} />
        </FormSection>
        {fields}
      </Form>
    </Modal>
  );
}
