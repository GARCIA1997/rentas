'use client';

import { useEffect, useRef, useState } from 'react';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { IneCamera, type IneCaptureResult } from '@/components/IneCamera';
import { useAuth } from '@/hooks/useAuth';
import { tenantsApi, TenantInput } from '@/lib/api';
import { emptyIneResult, parseIneData, type FieldName, type FieldStatus, type ParsedIneResult } from '@/lib/ineParser';
import { checkCurpFormat, checkIdDocument, isValidCurp } from '@/lib/curp';
import { IneReader, type Rotation } from '@/lib/ineOcr';
import { archiveIne } from '@/lib/archiveIne';
import type { Roi } from '@/lib/imagePreprocess';
import {
  CheckCircleIcon,
  CameraIcon,
  RotateCardIcon,
  AlertTriangleIcon,
  InfoIcon,
} from '@/components/icons';
import { useConfirm } from '@/components/ConfirmProvider';
import { useAppNavigation } from '@/hooks/useAppNavigation';
import { NavigationBar } from '@/components/ios/NavigationBar';
import { ActionBar } from '@/components/ios/ActionBar';
import { Form, FormSection, PhoneField, TextAreaField, TextField } from '@/components/ios/Form';
import { btnNeutral, btnPrimary } from '@/components/ios/buttons';

// El flujo es un wizard de pantallas dedicadas, no un formulario con pasos: cada
// captura tiene su pantalla de indicaciones antes y su pantalla de confirmación
// después. Así el usuario nunca está adivinando qué foto le toca ni si salió bien.
type Stage =
  | 'intro-front'
  | 'camera-front'
  | 'confirm-front'
  | 'intro-back'
  | 'camera-back'
  | 'confirm-back'
  | 'processing'
  | 'review';

interface Capture {
  blob: Blob;
  roi?: Roi;
  view?: Roi;
  rotateDeg: Rotation;
  previewUrl: string;
  /** Copia recortada a la credencial, que es la que se guarda. */
  archive?: File;
}

const emptyForm: TenantInput = {
  fullName: '',
  email: '',
  phone: '',
  idDocument: '',
  status: 'ACTIVE',
  notes: '',
  address: '',
  curp: '',
  birthDate: '',
  ineExpiryDate: '',
  ineCic: '',
};

const toCapture = (result: IneCaptureResult): Capture => ({
  blob: result.blob,
  roi: result.roi,
  view: result.view,
  rotateDeg: result.rotateDeg,
  previewUrl: URL.createObjectURL(result.blob),
});

/** Una foto de galería ya viene en su orientación natural: sin marco no hay ROI ni giro. */
const fileToCapture = (file: File): Capture => ({
  blob: file,
  roi: undefined,
  rotateDeg: 0,
  previewUrl: URL.createObjectURL(file),
});

export default function NewTenantWizardPage() {
  const { token } = useAuth();
  const { goBack, finishTo } = useAppNavigation();
  const confirm = useConfirm();

  const [stage, setStage] = useState<Stage>('intro-front');
  const [front, setFront] = useState<Capture | null>(null);
  const [back, setBack] = useState<Capture | null>(null);

  const [ocrMessage, setOcrMessage] = useState('');
  const [ocrProgress, setOcrProgress] = useState(0);
  const [parsed, setParsed] = useState<ParsedIneResult | null>(null);

  const [form, setForm] = useState<TenantInput>(emptyForm);
  const [isSaving, setIsSaving] = useState(false);

  // Las URLs de preview se liberan al desmontar; si no, cada retoma deja una viva.
  const previewUrls = useRef<string[]>([]);
  useEffect(() => {
    const urls = previewUrls.current;
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  const readerRef = useRef<IneReader | null>(null);
  useEffect(
    () => () => {
      readerRef.current?.dispose();
      readerRef.current = null;
    },
    [],
  );
  const getReader = () => (readerRef.current ??= new IneReader());

  const openCamera = (side: 'front' | 'back') => {
    // El motor pesa ~10 MB: se descarga mientras se encuadra, no después de la última foto.
    getReader();
    setStage(side === 'front' ? 'camera-front' : 'camera-back');
  };

  const trackPreview = (capture: Capture) => {
    previewUrls.current.push(capture.previewUrl);
    return capture;
  };

  const archive = async (capture: Capture, rotation: Rotation | null, name: string): Promise<Capture> => {
    const file = await archiveIne(capture, rotation ?? capture.rotateDeg, name);
    return trackPreview({ ...capture, archive: file, previewUrl: URL.createObjectURL(file) });
  };

  const runOcr = async (frontCapture: Capture, backCapture: Capture | null) => {
    setStage('processing');
    setOcrProgress(0);
    setOcrMessage('Preparando...');

    let frontRotation: Rotation | null = null;
    let backRotation: Rotation | null = null;
    try {
      const result = await getReader().read(frontCapture, backCapture, (message, progress) => {
        setOcrMessage(message);
        setOcrProgress(progress);
      });

      ({ frontRotation, backRotation } = result);
      const data = parseIneData(result);
      setParsed(data);
      setForm((previous) => ({
        ...previous,
        fullName: data.fullName ?? previous.fullName,
        curp: data.curp ?? previous.curp,
        birthDate: data.birthDate ?? previous.birthDate,
        address: data.address ?? previous.address,
        idDocument: data.idDocument ?? previous.idDocument,
        ineExpiryDate: data.ineExpiryDate ?? previous.ineExpiryDate,
        ineCic: data.ineCic ?? previous.ineCic,
      }));
    } catch (ocrError) {
      console.error('OCR del INE falló:', ocrError);
      setParsed(emptyIneResult);
    } finally {
      readerRef.current?.dispose();
      readerRef.current = null;
      setFront(await archive(frontCapture, frontRotation, 'ine-front.jpg'));
      if (backCapture) setBack(await archive(backCapture, backRotation, 'ine-back.jpg'));
      setOcrProgress(1);
      setStage('review');
    }
  };

  const cancelReview = async () => {
    const hasData = front || Object.entries(form).some(([field, value]) => value && field !== 'status');
    const isDiscarded =
      !hasData ||
      (await confirm({
        title: '¿Descartar este inquilino?',
        message: 'Se perderán los datos y las fotos que capturaste.',
        confirmLabel: 'Descartar',
        cancelLabel: 'Seguir editando',
        destructive: true,
      }));
    if (isDiscarded) goBack('/tenants');
  };

  const skipToManual = () => {
    setParsed(null);
    setStage('review');
  };

  const handleSubmit = async () => {
    if (!token) return;
    setIsSaving(true);
    try {
      // Sin lectura (captura a mano tras tomar una foto) aún no hay copia recortada.
      const frontFile = front && (front.archive ?? (await archiveIne(front, front.rotateDeg, 'ine-front.jpg')));
      const backFile = back && (back.archive ?? (await archiveIne(back, back.rotateDeg, 'ine-back.jpg')));
      const created = await tenantsApi.createWithIne(form, { front: frontFile, back: backFile }, token);
      finishTo(`/tenants/${created.id}/profile`);
    } finally {
      setIsSaving(false);
    }
  };

  // Las pantallas de cámara se devuelven antes del contenedor con padding: ocupan
  // el viewport completo y no deben heredar el layout del wizard.
  if (stage === 'camera-front') {
    return (
      <IneCamera
        side="front"
        stepLabel="Paso 1 de 2"
        isAutomatic={!front}
        onCapture={(result) => {
          setFront(trackPreview(toCapture(result)));
          setStage('confirm-front');
        }}
        onPickFile={(file) => {
          setFront(trackPreview(fileToCapture(file)));
          setStage('confirm-front');
        }}
        onCancel={() => setStage('intro-front')}
      />
    );
  }

  if (stage === 'camera-back') {
    return (
      <IneCamera
        side="back"
        stepLabel="Paso 2 de 2"
        isAutomatic={!back}
        onCapture={(result) => {
          setBack(trackPreview(toCapture(result)));
          setStage('confirm-back');
        }}
        onPickFile={(file) => {
          setBack(trackPreview(fileToCapture(file)));
          setStage('confirm-back');
        }}
        onCancel={() => setStage('intro-back')}
      />
    );
  }

  return (
    <ProtectedRoute requiredRole="ADMIN">
      <div className="flex min-h-[100dvh] flex-col">
        {stage === 'intro-front' && (
          <IntroScreen
            step="Paso 1 de 2"
            title="Foto del frente"
            description="Del frente sacamos el nombre, la CURP, el domicilio y la clave de elector."
            onBack={() => goBack('/tenants')}
            onContinue={() => openCamera('front')}
            continueLabel="Abrir cámara"
            footer={
              <>
                <button onClick={skipToManual} className="min-h-11 text-[17px] text-accent">
                  Prefiero capturar los datos a mano
                </button>
                {/* La ley pide mostrar el aviso al recabar los datos. En otra pestaña, para no perder el alta. */}
                <a href="/legal/privacidad" target="_blank" rel="noopener" className="text-center text-[13px] leading-[18px] text-muted underline underline-offset-2">
                  Muéstrale al inquilino el aviso de privacidad
                </a>
              </>
            }
          />
        )}

        {stage === 'confirm-front' && front && (
          <ConfirmScreen
            step="Paso 1 de 2"
            title="¿Se lee bien el frente?"
            previewUrl={front.previewUrl}
            onRetake={() => openCamera('front')}
            onContinue={() => {
              // Se lee mientras se toma el reverso.
              getReader().prepareFront(front);
              setStage('intro-back');
            }}
            onBack={() => setStage('intro-front')}
          />
        )}

        {stage === 'intro-back' && (
          <IntroScreen
            step="Paso 2 de 2"
            title="Foto del reverso"
            description="El reverso trae la zona MRZ: esas líneas con «<<<» de abajo. Es la parte más confiable de toda la credencial, así que procura que salga completa y nítida."
            onBack={() => setStage('confirm-front')}
            onContinue={() => openCamera('back')}
            continueLabel="Abrir cámara"
            footer={
              <button
                onClick={() => front && runOcr(front, null)}
                className="min-h-11 text-[17px] text-accent"
              >
                Continuar sólo con el frente
              </button>
            }
          />
        )}

        {stage === 'confirm-back' && back && (
          <ConfirmScreen
            step="Paso 2 de 2"
            title="¿Se leen las líneas del MRZ?"
            previewUrl={back.previewUrl}
            onRetake={() => openCamera('back')}
            onContinue={() => front && runOcr(front, back)}
            continueLabel="Leer credencial"
            onBack={() => setStage('intro-back')}
          />
        )}

        {stage === 'processing' && (
          <div className="py-24 text-center">
            <div className="mx-auto mb-6 h-12 w-12 animate-spin rounded-full border-4 border-accent/20 border-t-primary" />
            <p className="font-medium text-heading">{ocrMessage || 'Procesando...'}</p>
            <div className="mx-auto mt-5 h-1.5 w-48 overflow-hidden rounded-full bg-black/10">
              <div
                className="h-full rounded-full bg-accent-fill transition-all duration-300"
                style={{ width: `${Math.round(ocrProgress * 100)}%` }}
              />
            </div>
            <p className="mt-4 px-8 text-xs leading-relaxed text-muted">
              La primera vez se descarga el modelo de lectura (~10 MB). Después es más rápido.
            </p>
          </div>
        )}

        {stage === 'review' && (
          <ReviewScreen
            form={form}
            setForm={setForm}
            parsed={parsed}
            front={front}
            back={back}
            isSaving={isSaving}
            onSubmit={handleSubmit}
            onRetake={() => setStage('intro-front')}
            onCancel={cancelReview}
          />
        )}
      </div>
    </ProtectedRoute>
  );
}

// --- Pantallas del wizard ---------------------------------------------------

function IntroScreen({
  step,
  title,
  description,
  onBack,
  onContinue,
  continueLabel,
  footer,
}: {
  step: string;
  title: string;
  description: string;
  onBack: () => void;
  onContinue: () => void;
  continueLabel: string;
  footer?: React.ReactNode;
}) {
  return (
    <>
      <NavigationBar title="Nuevo inquilino" subtitle={step} onBack={onBack} />
      <main className="flex w-full max-w-xl flex-1 flex-col items-center justify-center mx-auto px-6 py-6 text-center">
        <span className="flex h-24 w-24 items-center justify-center rounded-full bg-accent/12">
          <RotateCardIcon className="h-12 w-12 text-accent" />
        </span>
        <h2 className="mt-6 text-[28px] leading-[34px] font-bold tracking-tight text-heading">{title}</h2>
        <p className="mt-2 text-[17px] leading-[22px] text-muted">{description}</p>
        <ul className="mt-8 space-y-4 text-left">
          {[
            'Gira la credencial: va de pie dentro del marco.',
            'Llena el marco por completo, sin dejar borde.',
            'Luz pareja, sin reflejos ni sombras encima.',
          ].map((tip) => (
            <li key={tip} className="flex gap-3 text-[17px] leading-[22px] text-heading">
              <CheckCircleIcon className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
              {tip}
            </li>
          ))}
        </ul>
      </main>
      <ActionBar>
        <div className="flex flex-1 flex-col gap-1">
          <button type="button" onClick={onContinue} className={btnPrimary}>
            <CameraIcon className="h-5 w-5" />
            {continueLabel}
          </button>
          {footer}
        </div>
      </ActionBar>
    </>
  );
}

function ConfirmScreen({
  step,
  title,
  previewUrl,
  onRetake,
  onContinue,
  continueLabel = 'Continuar',
  onBack,
}: {
  step: string;
  title: string;
  previewUrl: string;
  onRetake: () => void;
  onContinue: () => void;
  continueLabel?: string;
  onBack: () => void;
}) {
  return (
    <>
      <NavigationBar title="Nuevo inquilino" subtitle={step} onBack={onBack} />
      <main className="w-full max-w-xl flex-1 mx-auto px-4 py-4">
        <h2 className="text-[28px] leading-[34px] font-bold tracking-tight text-heading">{title}</h2>
        <p className="mt-1 mb-5 text-[17px] leading-[22px] text-muted">
          Si el texto se ve borroso o cortado, vuelve a tomarla: de esta foto sale todo lo demás.
        </p>
        <div className="overflow-hidden rounded-xl bg-black">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={previewUrl} alt="Foto capturada del INE" className="mx-auto max-h-[52vh] w-auto" />
        </div>
      </main>
      <ActionBar>
        <button type="button" onClick={onRetake} className={`${btnNeutral} flex-1`}>
          Repetir
        </button>
        <button type="button" onClick={onContinue} className={`${btnPrimary} flex-1`}>
          {continueLabel}
        </button>
      </ActionBar>
    </>
  );
}

/** Aviso de qué tan bien salió la lectura, para que el admin sepa cuánto revisar. */
function ConfidenceBanner({ parsed }: { parsed: ParsedIneResult | null }) {
  if (!parsed) {
    return (
      <div className="flex gap-2.5 rounded-xl bg-fill px-4 py-3 text-[15px] leading-5 text-muted">
        <InfoIcon className="mt-0.5 h-4 w-4 flex-shrink-0" />
        Captura manual: llena los datos del inquilino a mano.
      </div>
    );
  }

  if (parsed.confidence === 'high') {
    return (
      <div className="flex gap-2.5 rounded-xl bg-accent/10 px-4 py-3 text-[15px] leading-5 text-accent">
        <CheckCircleIcon className="mt-0.5 h-4 w-4 flex-shrink-0" />
        Nombre, CURP y fecha de nacimiento verificados. Falta el teléfono, y revisa el domicilio.

      </div>
    );
  }

  if (parsed.confidence === 'medium') {
    return (
      <div className="flex gap-2.5 rounded-xl bg-warning/10 px-4 py-3 text-[15px] leading-5 text-warning">
        <AlertTriangleIcon className="mt-0.5 h-4 w-4 flex-shrink-0" />
        Compara con la credencial los campos marcados «Revisar» antes de guardar.
      </div>
    );
  }

  return (
    <div className="flex gap-2.5 rounded-xl bg-warning/10 px-4 py-3 text-[15px] leading-5 text-warning">
      <AlertTriangleIcon className="mt-0.5 h-4 w-4 flex-shrink-0" />
      No se pudo leer la credencial. Puedes volver a tomar las fotos o capturar los datos a mano.
    </div>
  );
}

/** Dice si un dígito verificador o la otra cara respaldan el dato leído. */
function StatusBadge({ status }: { status?: FieldStatus }) {
  if (!status) return null;
  const [style, label] = status === 'verified' ? ['bg-accent/10 text-accent', 'Verificado'] : ['bg-warning/10 text-warning', 'Revisar'];
  return <span className={`ml-2 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${style}`}>{label}</span>;
}

/** Valor en su propio renglón y completo: en una fila se corta, y es lo que hay que comparar con la credencial. */
function IdentityField({ onChange, ...field }: Parameters<typeof TextAreaField>[0]) {
  return <TextAreaField rows={1} {...field} onChange={(value) => onChange(value.replace(/\n/g, ''))} />;
}

function ReviewScreen({
  form,
  setForm,
  parsed,
  front,
  back,
  isSaving,
  onSubmit,
  onRetake,
  onCancel,
}: {
  form: TenantInput;
  setForm: (form: TenantInput) => void;
  parsed: ParsedIneResult | null;
  front: Capture | null;
  back: Capture | null;
  isSaving: boolean;
  onSubmit: () => Promise<void>;
  onRetake: () => void;
  onCancel: () => void;
}) {
  // Un campo corregido a mano ya no es lo que se leyó: su etiqueta dejaría de ser cierta.
  const badge = (field: FieldName) =>
    (form[field] ?? '') === (parsed?.[field] ?? '') && <StatusBadge status={parsed?.statuses[field]} />;
  // Aviso y no error: existen CURP reales asignadas con un dígito que no cuadra.
  const isCurpSuspicious = !checkCurpFormat(form.curp ?? '') && !isValidCurp(form.curp ?? '');

  return (
    <>
      <NavigationBar title="Revisa los datos" onBack={onCancel} />
      <Form onSubmit={onSubmit} className="flex flex-1 flex-col">
      <main className="w-full max-w-xl flex-1 mx-auto px-4 pt-2 pb-6 space-y-6">
        <ConfidenceBanner parsed={parsed} />
        {parsed?.warnings.map((warning) => (
          <p key={warning} role="alert" className="flex gap-2.5 rounded-xl bg-danger/10 px-4 py-3 text-[15px] leading-5 text-danger">
            <AlertTriangleIcon className="mt-0.5 h-4 w-4 flex-shrink-0" />
            {warning}
          </p>
        ))}

        {(front || back) && (
          <div className="flex items-center gap-3 rounded-xl bg-surface p-3">
            {front && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={front.previewUrl} alt="Frente del INE" className="h-16 w-auto rounded-md" />
            )}
            {back && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={back.previewUrl} alt="Reverso del INE" className="h-16 w-auto rounded-md" />
            )}
            <button type="button" onClick={onRetake} className="ml-auto min-h-11 px-2 text-[17px] text-accent">
              Repetir fotos
            </button>
          </div>
        )}

        <FormSection footer={front ? 'El teléfono no viene en el INE: agrégalo a mano.' : undefined}>
          <IdentityField
            label="Nombre"
            badge={badge('fullName')}
            placeholder="Nombre completo"
            name="fullName"
            value={form.fullName}
            onChange={(fullName) => setForm({ ...form, fullName })}
            autoCapitalize="words"
            autoComplete="off"
            required
          />
          <PhoneField label="Teléfono" name="phone" value={form.phone ?? ''} onChange={(phone) => setForm({ ...form, phone })} required />
          <TextField
            label="Email"
            type="email"
            placeholder="Opcional"
            name="email"
            value={form.email ?? ''}
            onChange={(email) => setForm({ ...form, email })}
            autoCapitalize="none"
            autoComplete="off"
          />
        </FormSection>

        <FormSection
          title="Identificación"
          footer={isCurpSuspicious ? 'El último dígito de la CURP no cuadra con el resto. Compárala letra por letra con la credencial.' : undefined}
        >
          <IdentityField
            label="CURP"
            badge={badge('curp')}
            placeholder="18 caracteres"
            name="curp"
            value={form.curp ?? ''}
            onChange={(v) => setForm({ ...form, curp: v.toUpperCase() })}
            validate={checkCurpFormat}
            maxLength={18}
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
          />
          <TextField
            label="Nacimiento"
            badge={badge('birthDate')}
            type="date"
            name="birthDate"
            value={form.birthDate ?? ''}
            onChange={(birthDate) => setForm({ ...form, birthDate })}
          />
          <IdentityField
            label="Clave de elector"
            badge={badge('idDocument')}
            name="idDocument"
            value={form.idDocument ?? ''}
            onChange={(v) => setForm({ ...form, idDocument: v.toUpperCase().replace(/\s/g, '') })}
            validate={checkIdDocument}
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
          />
          <TextField
            label="Vigencia"
            type="date"
            name="ineExpiryDate"
            value={form.ineExpiryDate ?? ''}
            onChange={(ineExpiryDate) => setForm({ ...form, ineExpiryDate })}
          />
          <TextAreaField label="Domicilio" name="address" value={form.address ?? ''} onChange={(address) => setForm({ ...form, address })} />
        </FormSection>

        <FormSection title="Notas internas" footer="El inquilino no las ve.">
          <TextAreaField label="Notas internas" hideLabel name="notes" value={form.notes ?? ''} onChange={(notes) => setForm({ ...form, notes })} />
        </FormSection>
      </main>
      <ActionBar>
        <div className="flex flex-1 flex-col gap-3">
          <button type="submit" disabled={isSaving} className={btnPrimary}>
            {isSaving ? 'Guardando…' : 'Guardar inquilino'}
          </button>
        </div>
      </ActionBar>
      </Form>
    </>
  );
}
