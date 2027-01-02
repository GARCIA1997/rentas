'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { BrandLogo } from '@/components/BrandLogo';
import { btnNeutral, btnPrimary } from '@/components/ios/buttons';
import { Form, FormSection, ListRow, SwitchField, TextField, ValueRow } from '@/components/ios/Form';
import { SignatureField, SignatureStrokes } from '@/components/SignaturePad';
import { PublicSignature, signaturesApi } from '@/lib/api';
import { formatDate } from '@/lib/formatDate';
import { formatMoney } from '@/lib/formatMoney';

const heading = 'text-[28px] leading-[34px] font-bold tracking-tight text-heading';
const lead = 'mt-1 text-[17px] leading-[22px] text-muted';

const messageOf = (err: unknown) => (err instanceof Error ? err.message : 'No se pudo completar. Intenta de nuevo.');

function Signed({ signature, documentUrl }: { signature: PublicSignature; documentUrl: string }) {
  return (
    <div className="space-y-6 text-center">
      <div>
        <span className="material-symbols-outlined fill !text-[56px] text-accent">check_circle</span>
        <h1 className={`mt-2 ${heading}`}>Contrato firmado</h1>
        <p className={lead}>
          Guarda tu copia: trae las firmas de las dos partes. Este enlace la abre hasta el {formatDate(signature.expiresAt)}.
        </p>
      </div>
      <a href={documentUrl} target="_blank" rel="noopener noreferrer" className={`${btnPrimary} w-full`}>
        Abrir mi copia
      </a>
    </div>
  );
}

/** Aceptar, trazar la firma y confirmarla con el código. */
function SignForm({ token, signature, onSigned }: { token: string; signature: PublicSignature; onSigned: (signature: PublicSignature) => void }) {
  const [isAccepted, setIsAccepted] = useState(false);
  const [authorizesWhatsApp, setAuthorizesWhatsApp] = useState(signature.suggestsWhatsApp);
  const [strokes, setStrokes] = useState<SignatureStrokes>([]);
  const [hasCode, setHasCode] = useState(false);
  const [code, setCode] = useState('');
  const [wait, setWait] = useState(0);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    if (wait === 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const isReady = isAccepted && strokes.length > 0;

  // Un solo formulario con dos pasos: así el error de cualquiera sale en el mismo lugar.
  const submit = async (action: 'code' | 'sign') => {
    setIsBusy(true);
    try {
      if (action === 'sign') {
        onSigned(await signaturesApi.sign(token, { strokes, code, accepted: isAccepted, authorizesWhatsApp }));
        return;
      }
      const { resendInSeconds } = await signaturesApi.sendCode(token);
      setWait(resendInSeconds);
      setHasCode(true);
      setCode('');
    } finally {
      setIsBusy(false);
    }
  };

  const [resendError, setResendError] = useState('');
  const resend = () => {
    setResendError('');
    submit('code').catch((err) => setResendError(messageOf(err)));
  };

  return (
    <Form onSubmit={() => submit(hasCode ? 'sign' : 'code')}>
      <FormSection title="Tu firma">
        <SwitchField label="Acepto el contrato" detail={signature.consentText} checked={isAccepted} onChange={setIsAccepted} />
        <SignatureField title={`Firma de ${signature.tenantName}`} strokes={strokes} onChange={setStrokes} />
      </FormSection>
      <FormSection footer="Es opcional y no cambia tu contrato. Si lo apagas, descarga tu copia aquí al terminar.">
        <SwitchField
          label="Recibir avisos por WhatsApp"
          detail="Tu copia, recibos y recordatorios. Te sales respondiendo BAJA"
          checked={authorizesWhatsApp}
          onChange={setAuthorizesWhatsApp}
        />
      </FormSection>
      {hasCode && (
        <FormSection
          title="Código de confirmación"
          footer={resendError || `Lo enviamos al WhatsApp que termina en ${signature.phoneHint}. Puede tardar un minuto. No lo compartas con nadie.`}
        >
          <TextField
            label="Código"
            name="code"
            value={code}
            onChange={(value) => setCode(value.replace(/\D/g, '').slice(0, 6))}
            validate={(value) => (value.length === 6 ? undefined : 'Son 6 dígitos.')}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="000000"
            required
            autoFocus
          />
        </FormSection>
      )}
      <div className="flex flex-col gap-3">
        <button type="submit" disabled={isBusy || !isReady} className={btnPrimary}>
          {hasCode ? (isBusy ? 'Un momento…' : 'Firmar contrato') : isBusy ? 'Enviando…' : 'Recibir código por WhatsApp'}
        </button>
        {hasCode && (
          <button type="button" disabled={isBusy || wait > 0 || !isReady} onClick={resend} className={btnNeutral}>
            {wait > 0 ? `Pedir otro código en ${wait} s` : 'Pedir otro código'}
          </button>
        )}
      </div>
    </Form>
  );
}

// Pública: el inquilino puede no tener cuenta. Sólo sirve con el ?token= que le envió el administrador.
function SignContent() {
  const token = useSearchParams().get('token');
  const [signature, setSignature] = useState<PublicSignature | null>(null);
  const [problem, setProblem] = useState(token ? '' : 'El enlace está incompleto. Ábrelo completo desde el mensaje que recibiste.');
  const [isOpened, setIsOpened] = useState(false);

  useEffect(() => {
    if (!token) return;
    signaturesApi
      .getPublic(token)
      .then((found) => {
        setSignature(found);
        setIsOpened(Boolean(found.documentOpenedAt));
      })
      .catch((err) => setProblem(messageOf(err)));
  }, [token]);

  if (problem) {
    return (
      <div className="text-center">
        <h1 className={heading}>No se puede usar este enlace</h1>
        <p className={lead}>{problem}</p>
      </div>
    );
  }
  if (!token || !signature) return <p className="text-center text-[17px] text-muted">Abriendo tu contrato…</p>;

  const documentUrl = signaturesApi.publicDocumentUrl(token);
  if (signature.signedAt) return <Signed signature={signature} documentUrl={documentUrl} />;

  const openContract = () => {
    window.open(documentUrl, '_blank', 'noopener');
    setIsOpened(true);
  };

  return (
    <>
      <div className="text-center">
        <h1 className={heading}>Firma tu contrato</h1>
        <p className={lead}>{isOpened ? 'Cuando termines de leerlo, firma aquí abajo.' : 'Primero léelo completo. Después podrás firmarlo aquí.'}</p>
      </div>
      <FormSection title={signature.property.name} footer="Es un resumen: vale lo que dice el contrato. Si algo no coincide, no firmes y avisa al administrador.">
        <ValueRow label="Inquilino">{signature.tenantName}</ValueRow>
        <ValueRow label="Arrendador">{signature.landlordName}</ValueRow>
        <ValueRow label="Inicia">{formatDate(signature.startDate)}</ValueRow>
        <ValueRow label="Termina">{formatDate(signature.endDate)}</ValueRow>
        <ValueRow label="Renta mensual">{formatMoney(signature.monthlyRent)}</ValueRow>
        <ValueRow label="Depósito">{formatMoney(signature.depositAmount)}</ValueRow>
        <ValueRow label="Día de pago">{signature.paymentDay} de cada mes</ValueRow>
        {isOpened && <ListRow icon="description" label="Leer el contrato" trailingIcon="open_in_new" onClick={openContract} />}
        <ListRow icon="gavel" label="Reglas y aviso de privacidad" trailingIcon="open_in_new" onClick={() => window.open('/legal', '_blank', 'noopener')} />
      </FormSection>
      {isOpened ? (
        <SignForm token={token} signature={signature} onSigned={setSignature} />
      ) : (
        <button type="button" onClick={openContract} className={`${btnPrimary} w-full`}>
          Leer el contrato
        </button>
      )}
    </>
  );
}

export default function SignPage() {
  return (
    <main className="mx-auto w-full max-w-md px-4 pt-[calc(env(safe-area-inset-top)+2.5rem)] pb-[calc(env(safe-area-inset-bottom)+1.5rem)] space-y-6">
      <div className="flex justify-center">
        <BrandLogo size="md" />
      </div>
      <Suspense fallback={<p className="text-center text-[17px] text-muted">Cargando…</p>}>
        <SignContent />
      </Suspense>
    </main>
  );
}
