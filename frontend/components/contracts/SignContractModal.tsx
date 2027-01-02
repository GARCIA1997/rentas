'use client';

import { useEffect, useState } from 'react';
import { useSigningTerms } from './SigningTerms';
import { ChoiceRow, Form, FormError, FormSection, ListRow, SwitchField, useFormId, ValueRow } from '@/components/ios/Form';
import { Modal } from '@/components/Modal';
import { SignatureField, SignatureStrokes } from '@/components/SignaturePad';
import { useToast } from '@/components/ToastProvider';
import { useAuth } from '@/hooks/useAuth';
import { Contract, contractsApi, ContractSignature, representativesApi, signaturesApi } from '@/lib/api';

type Method = 'digital' | 'paper';

/**
 * Firma digital con envío al inquilino, o registro de una firma en papel, sin salir de la hoja. En un
 * contrato ya activo sólo se firma digitalmente: el papel se sube en el expediente.
 */
export function SignContractModal({
  contract,
  signature,
  onClose,
  onSent,
  onSigned,
}: {
  contract: Contract;
  /** Nulo si no se pudo consultar. */
  signature: ContractSignature | null;
  onClose: () => void;
  onSent: (signature: ContractSignature) => void;
  onSigned?: () => void;
}) {
  const { token } = useAuth();
  const { showToast } = useToast();
  const formId = useFormId();
  const { fields, isBlocked, terms } = useSigningTerms(contract);
  const isActive = Boolean(contract.signedAt);
  // Ya enviado a firma, lo único que queda por registrar aquí es que se firmó en papel.
  const isAwaiting = Boolean(signature?.request && !signature.request.isExpired);
  const [method, setMethod] = useState<Method | null>(isActive ? 'digital' : isAwaiting ? 'paper' : null);
  const [strokes, setStrokes] = useState<SignatureStrokes>([]);
  const [saved, setSaved] = useState<SignatureStrokes | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [authorizesWhatsApp, setAuthorizesWhatsApp] = useState(true);
  const isUsingSaved = saved !== null && strokes === saved;
  const representativeId = contract.representative?.id;
  const representativeName = contract.representative?.fullName ?? 'el representante';
  const blockers = signature ? signature.blockers : ['No se pudo revisar si el contrato se puede enviar. Cierra y vuelve a intentarlo.'];
  const canSend = blockers.length === 0;

  useEffect(() => {
    if (!token || !representativeId) return;
    representativesApi
      .get(representativeId, token)
      .then((representative) => {
        if (!representative.signature) return;
        setSaved(representative.signature);
        // Si ya firmó, se respeta su trazo.
        setStrokes((current) => (current.length === 0 ? representative.signature! : current));
      })
      // Sin la firma guardada se puede trazar.
      .catch(() => undefined);
  }, [representativeId, token]);

  const submit = async () => {
    if (!token) return;
    setIsSaving(true);
    try {
      if (method === 'paper') {
        await contractsApi.markSigned(contract.id, { signedDigitallyPhone: false, authorizesWhatsApp, ...terms }, token);
        showToast('Contrato activo. Sube la copia con firmas en Expediente para que empiecen los avisos.', 'success');
        onSigned?.();
      } else {
        const { whatsappQueued, ...sent } = await signaturesApi.request(contract.id, { ...(!isUsingSaved && { strokes }), ...terms }, token);
        showToast(whatsappQueued ? 'Enviado. El enlace sale por WhatsApp de 8:00 a 20:00.' : 'Listo para firmar. Comparte tú el enlace.', 'success');
        onSent(sent);
      }
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const isReady = method === 'paper' || (method === 'digital' && canSend && strokes.length > 0);
  const label = method === 'digital' ? (isSaving ? 'Enviando…' : 'Enviar') : isSaving ? 'Guardando…' : 'Registrar';

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Firmar contrato"
      action={method ? { label, formId, disabled: isSaving || isBlocked || !isReady } : undefined}
    >
      <Form id={formId} onSubmit={submit}>
        {!isAwaiting && !isActive && (
          <FormSection title="¿Cómo se firma?">
            <ChoiceRow
              label="Digital"
              detail="Firmas aquí y el inquilino firma desde su teléfono"
              selected={method === 'digital'}
              onSelect={() => setMethod('digital')}
            />
            <ChoiceRow
              label="Ya se firmó en papel"
              detail="Las dos partes firmaron el documento impreso"
              selected={method === 'paper'}
              onSelect={() => setMethod('paper')}
            />
          </FormSection>
        )}
        {method === 'paper' && (
          <FormSection footer={isAwaiting ? 'Se cancela el enlace que enviaste al inquilino.' : undefined}>
            <p className="px-4 py-3 text-[15px] leading-5 text-subtle">
              El contrato queda activo en este momento y ya no se podrá editar. Regístralo sólo si las dos partes ya firmaron.
            </p>
          </FormSection>
        )}
        {method === 'paper' && (
          <FormSection footer="Los avisos empiezan cuando subes la copia con firmas en Expediente. Si antes respondió BAJA, sigue sin recibirlos.">
            <SwitchField
              label="Aceptó avisos por WhatsApp"
              detail="Apágalo si el inquilino no quiere recibirlos"
              checked={authorizesWhatsApp}
              onChange={setAuthorizesWhatsApp}
            />
          </FormSection>
        )}
        {method === 'digital' && !canSend && (
          <FormSection title="Falta esto para enviarlo">
            {blockers.map((blocker) => (
              <p key={blocker} className="px-4 py-3 text-[15px] leading-5 text-subtle">
                {blocker}
              </p>
            ))}
            {signature && !signature.isWhatsAppReady && <ListRow icon="chat" label="Abrir Ajustes de WhatsApp" href="/settings/whatsapp" />}
          </FormSection>
        )}
        {method === 'digital' && canSend && (
          <>
            {signature?.legalNotice && <FormError>{signature.legalNotice}</FormError>}
            <FormSection
              title="1. Firma del arrendador"
              footer={
                isUsingSaved
                  ? `Es la firma guardada de ${representativeName}. Al enviar, firmas con ella y quedan registrados tu cuenta, la hora y el dispositivo.`
                  : `Firma ${representativeName}. Quedan registrados tu cuenta, la hora y el dispositivo. Para no trazarla cada vez, guárdala en Ajustes › Representantes.`
              }
            >
              <SignatureField title={`Firma de ${representativeName}`} strokes={strokes} onChange={setStrokes} />
            </FormSection>
            <FormSection
              title="2. Firma del inquilino"
              footer={`Al enviar recibe un enlace que vence en 7 días y confirma su firma con un código que le llega a ese WhatsApp. ${
                isActive ? 'El contrato sigue activo y sus pagos no cambian.' : 'El contrato se activa cuando firma.'
              }`}
            >
              <ValueRow label="Nombre">{contract.tenant?.fullName}</ValueRow>
              <ValueRow label="WhatsApp">{contract.tenant?.phone}</ValueRow>
            </FormSection>
          </>
        )}
        {!isActive && (method === 'paper' || (method === 'digital' && canSend)) && fields}
      </Form>
    </Modal>
  );
}
