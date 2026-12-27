'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { BrandLogo } from '@/components/BrandLogo';
import { NewPasswordSection } from '@/components/NewPasswordSection';
import { btnPrimary } from '@/components/ios/buttons';
import { Form, FormSection, ValueRow } from '@/components/ios/Form';
import { useAuth } from '@/hooks/useAuth';
import { PasswordResetDetails, passwordsApi } from '@/lib/api';

// Pública, pero sólo sirve con el ?token= de un enlace creado por el administrador.
function ResetPasswordContent() {
  const token = useSearchParams().get('token');
  const router = useRouter();
  const { startSession } = useAuth();
  const [account, setAccount] = useState<PasswordResetDetails | null>(null);
  const [linkProblem, setLinkProblem] = useState(token ? '' : 'El enlace está incompleto. Pide uno nuevo al administrador.');
  const [password, setPassword] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!token) return;
    passwordsApi
      .getReset(token)
      .then(setAccount)
      .catch((err) => setLinkProblem(err instanceof Error ? err.message : 'No se pudo abrir el enlace.'));
  }, [token]);

  const handleSubmit = async () => {
    if (!token) return;
    setIsSaving(true);
    try {
      startSession(await passwordsApi.reset(token, password));
      router.replace('/dashboard');
    } finally {
      setIsSaving(false);
    }
  };

  if (linkProblem) {
    return (
      <div className="text-center space-y-2 py-2">
        <h1 className="text-[22px] leading-7 font-bold text-heading">No se puede usar este enlace</h1>
        <p className="text-[17px] leading-[22px] text-muted">{linkProblem}</p>
        <Link href="/login" className={`${btnPrimary} mt-6 w-full`}>
          Ir a iniciar sesión
        </Link>
      </div>
    );
  }

  if (!account) return <p className="text-center text-[17px] text-muted">Verificando enlace…</p>;

  return (
    <>
      <div className="text-center">
        <h1 className="text-[28px] leading-[34px] font-bold tracking-tight text-heading">Elige otra contraseña</h1>
        <p className="mt-1 text-[17px] leading-[22px] text-muted">Se cerrará tu sesión en los demás dispositivos.</p>
      </div>
      <Form onSubmit={handleSubmit}>
        <FormSection>
          <ValueRow label="Nombre">{account.firstName}</ValueRow>
          <ValueRow label="Teléfono">{account.phone}</ValueRow>
        </FormSection>
        <NewPasswordSection password={password} onChange={setPassword} />
        <button type="submit" disabled={isSaving} className={`${btnPrimary} w-full`}>
          {isSaving ? 'Guardando…' : 'Guardar y entrar'}
        </button>
      </Form>
    </>
  );
}

export default function ResetPasswordPage() {
  return (
    <main className="mx-auto w-full max-w-sm px-4 pt-[calc(env(safe-area-inset-top)+2.5rem)] pb-[calc(env(safe-area-inset-bottom)+1.5rem)] space-y-6">
      <div className="flex justify-center">
        <BrandLogo size="md" />
      </div>
      <Suspense fallback={<p className="text-center text-[17px] text-muted">Cargando…</p>}>
        <ResetPasswordContent />
      </Suspense>
    </main>
  );
}
