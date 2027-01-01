'use client';

import { useEffect, useState } from 'react';
import { useSigningTerms } from './SigningTerms';
import { Form, FormError, FormSection, useFormId, ValueRow } from '@/components/ios/Form';
import { Modal } from '@/components/Modal';
import { hasSignature, SignaturePad, SignatureStrokes } from '@/components/SignaturePad';
import { useToast } from '@/components/ToastProvider';
import { useAuth } from '@/hooks/useAuth';
import { Contract, ContractSignature, representativesApi, signaturesApi } from '@/lib/api';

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
  const [saved, setSaved] = useState<SignatureStrokes | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const isUsingSaved = saved !== null && strokes === saved;
  const representativeId = contract.representative?.id;

  useEffect(() => {
    if (!token || !representativeId) return;
    representativesApi
      .get(representativeId, token)
      .then(({ signature }) => {
        if (!signature) return;
        setSaved(signature);
        // Si ya empezó a firmar, se respeta su trazo.
        setStrokes((current) => (current.length === 0 ? signature : current));
      })
      // Sin la firma guardada se puede trazar.
      .catch(() => undefined);
  }, [representativeId, token]);

  const submit = async () => {
    if (!token) return;
    setIsSaving(true);
    try {
      const { whatsappQueued, ...signature } = await signaturesApi.request(contract.id, { ...(!isUsingSaved && { strokes }), ...terms }, token);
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
          footer={
            isUsingSaved
              ? `Es la firma guardada de ${contract.representative?.fullName}. Al enviar, firmas con ella y quedan registrados tu cuenta, la hora y el dispositivo.`
              : `Firma ${contract.representative?.fullName ?? 'el representante'}. Quedan registrados tu cuenta, la hora y el dispositivo. Para no trazarla cada vez, guárdala en Ajustes › Representantes.`
          }
        >
          <SignaturePad label="Firma del arrendador" strokes={strokes} onChange={setStrokes} isLocked={isUsingSaved} />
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
