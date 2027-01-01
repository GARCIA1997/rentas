'use client';

import { useState } from 'react';
import { useSigningTerms } from './SigningTerms';
import { Form, FormError, FormSection, useFormId, ValueRow } from '@/components/ios/Form';
import { Modal } from '@/components/Modal';
import { hasSignature, SignaturePad, SignatureStrokes } from '@/components/SignaturePad';
import { useToast } from '@/components/ToastProvider';
import { useAuth } from '@/hooks/useAuth';
import { Contract, ContractSignature, signaturesApi } from '@/lib/api';

/** El arrendador firma y el contrato se envía al inquilino. */
export function SendToSignModal({
  contract,
  legalNotice,
  onClose,
  onSent,
}: {
  contract: Contract;
  legalNotice: string | null;
  onClose: () => void;
  onSent: (signature: ContractSignature) => void;
}) {
  const { token } = useAuth();
  const { showToast } = useToast();
  const formId = useFormId();
  const { fields, isBlocked, terms } = useSigningTerms(contract);
  const [strokes, setStrokes] = useState<SignatureStrokes>([]);
  const [isSaving, setIsSaving] = useState(false);

  const submit = async () => {
    if (!token) return;
    setIsSaving(true);
    try {
      const { whatsappQueued, ...signature } = await signaturesApi.request(contract.id, { strokes, ...terms }, token);
      showToast(whatsappQueued ? 'Enviado. El enlace sale por WhatsApp de 8:00 a 20:00.' : 'Listo para firmar. Comparte tú el enlace.', 'success');
      onSent(signature);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Enviar a firma"
      action={{ label: isSaving ? 'Enviando…' : 'Enviar', formId, disabled: isSaving || isBlocked || !hasSignature(strokes) }}
    >
      <Form id={formId} onSubmit={submit}>
        {legalNotice && <FormError>{legalNotice}</FormError>}
        <FormSection
          title="Firma del arrendador"
          footer={`Firma ${contract.representative?.fullName ?? 'el representante'}. Queda registrada la cuenta, la hora y el dispositivo.`}
        >
          <SignaturePad label="Firma del arrendador" strokes={strokes} onChange={setStrokes} />
        </FormSection>
        <FormSection title="Firma del inquilino" footer="Recibe un enlace que vence en 7 días y confirma su firma con un código que le llega a ese WhatsApp. El contrato se activa cuando firma.">
          <ValueRow label="Nombre">{contract.tenant?.fullName}</ValueRow>
          <ValueRow label="WhatsApp">{contract.tenant?.phone}</ValueRow>
        </FormSection>
        {fields}
      </Form>
    </Modal>
  );
}
