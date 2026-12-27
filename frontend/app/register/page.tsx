'use client';

import { BrandLogo } from '@/components/BrandLogo';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { FormError, FormSection, PhoneField, TextField, ValueRow } from '@/components/ios/Form';
import { btnPrimary } from '@/components/ios/buttons';
import { getInvite, InviteDetails } from '@/lib/api';

// No hay registro público: esta pantalla sólo funciona con un ?token= válido, generado
// por un admin desde Configuración (invitación de admin) o desde el perfil de un
// inquilino (invitación ligada a ese Tenant). Sin token, o con uno inválido/usado/vencido,
// no se muestra ningún formulario — sólo un mensaje de bloqueo.
function RegisterContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token');
  const router = useRouter();
  const { acceptInvite } = useAuth();

  const [status, setStatus] = useState<'loading' | 'invalid' | 'ready'>('loading');
  const [invite, setInvite] = useState<InviteDetails | null>(null);
  const [invalidReason, setInvalidReason] = useState('');

  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!token) {
      setStatus('invalid');
      return;
    }
    getInvite(token)
      .then((data) => {
        setInvite(data);
        setStatus('ready');
      })
      .catch((err) => {
        setInvalidReason(err instanceof Error ? err.message : '');
        setStatus('invalid');
      });
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !invite) return;
    if (password !== confirm) {
      setError('Las contraseñas no coinciden.');
      return;
    }
    setError('');
    setIsSubmitting(true);

    try {
      if (invite.role === 'ADMIN') {
        await acceptInvite(token, { phone, password, firstName, lastName, email: email || undefined });
      } else {
        await acceptInvite(token, { password });
      }
      router.push('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al crear la cuenta');
    } finally {
      setIsSubmitting(false);
    }
  };

  const strength = [password.length >= 8, /[a-zA-Z]/.test(password) && /\d/.test(password), /[^a-zA-Z0-9]/.test(password), password.length >= 12].filter(Boolean).length;
  const strengthLabel = ['Muy débil', 'Débil', 'Aceptable', 'Segura', 'Muy segura'][strength];
  const mismatch = confirm.length > 0 && confirm !== password;

  if (status === 'loading') {
    return <p className="text-center text-body-sm text-muted py-6">Verificando invitación...</p>;
  }

  if (status === 'invalid') {
    return (
      <div className="text-center space-y-2 py-2">
        <div className="w-12 h-12 mx-auto rounded-full bg-danger/10 flex items-center justify-center">
          <span className="material-symbols-outlined text-danger text-[26px]">link_off</span>
        </div>
        <h1 className="font-sans text-headline-sm font-bold text-heading">Este enlace no es válido</h1>
        <p className="font-sans text-body-sm text-muted">
          {invalidReason === 'This invitation has already been used'
            ? 'Ya fue utilizado — cada invitación sirve para crear una sola cuenta.'
            : invalidReason === 'This invitation has expired'
              ? 'Ya venció. Pide al administrador que genere uno nuevo.'
              : 'Pide al administrador que te comparta un nuevo enlace de registro.'}
        </p>
        <Link
          href="/login"
          className={`${btnPrimary} mt-6 w-full`}
        >
          Ir a iniciar sesión
        </Link>
      </div>
    );
  }

  const passwordHint = mismatch ? (
    <span className="text-danger">Las contraseñas no coinciden.</span>
  ) : password ? (
    <span className={strength >= 3 ? 'text-accent' : 'text-warning'}>{strengthLabel}</span>
  ) : (
    'Mínimo 6 caracteres. Mejor si combina letras, números y un símbolo.'
  );

  return (
    <>
      <div className="text-center">
        <h1 className="text-[28px] leading-[34px] font-bold tracking-tight text-heading">
          {invite?.role === 'ADMIN' ? 'Crea tu cuenta' : 'Activa tu cuenta'}
        </h1>
        <p className="mt-1 text-[17px] leading-[22px] text-muted">
          {invite?.role === 'ADMIN' ? 'Tendrás acceso completo al panel de KsaRed.' : 'Te invitó tu administrador a tu portal de inquilino.'}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {invite?.role === 'ADMIN' ? (
          <FormSection footer="Con tu teléfono iniciarás sesión.">
            <TextField label="Nombre" autoComplete="given-name" value={firstName} onChange={setFirstName} autoCapitalize="words" enterKeyHint="next" required />
            <TextField label="Apellido" autoComplete="family-name" value={lastName} onChange={setLastName} autoCapitalize="words" enterKeyHint="next" required />
            <PhoneField label="Teléfono" autoComplete="tel-national" value={phone} onChange={setPhone} enterKeyHint="next" required />
            <TextField
              label="Email"
              type="email"
              autoComplete="email"
              placeholder="Opcional"
              value={email}
              onChange={setEmail}
              autoCapitalize="none"
              enterKeyHint="next"
            />
          </FormSection>
        ) : (
          <FormSection footer="Datos verificados por tu administrador. Con tu teléfono iniciarás sesión.">
            <ValueRow label="Nombre">{invite?.tenant?.fullName}</ValueRow>
            <ValueRow label="Teléfono">{invite?.tenant?.phone}</ValueRow>
          </FormSection>
        )}

        <FormSection title="Contraseña" footer={passwordHint}>
          <TextField
            label="Nueva"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            placeholder="Requerida"
            value={password}
            onChange={setPassword}
            minLength={6}
            enterKeyHint="next"
            required
          />
          <TextField
            label="Confirmar"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            placeholder="Repítela"
            value={confirm}
            onChange={setConfirm}
            enterKeyHint="go"
            required
          />
          <button type="button" onClick={() => setShowPassword((v) => !v)} className="min-h-13 w-full px-4 text-left text-[17px] text-accent active:bg-fill">
            {showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          </button>
        </FormSection>

        <FormError>{error}</FormError>

        <button type="submit" disabled={isSubmitting || mismatch || !confirm} className={`${btnPrimary} w-full`}>
          {isSubmitting ? 'Creando cuenta…' : 'Activar mi cuenta'}
        </button>
      </form>

      <p className="text-center text-[15px] text-muted">
        ¿Ya tienes cuenta?{' '}
        <Link href="/login" className="inline-flex min-h-11 items-center font-semibold text-accent">
          Inicia sesión
        </Link>
      </p>
    </>
  );
}

export default function RegisterPage() {
  return (
    <main className="mx-auto w-full max-w-sm px-4 pt-[calc(env(safe-area-inset-top)+2.5rem)] pb-[calc(env(safe-area-inset-bottom)+1.5rem)] space-y-6">
      <div className="flex justify-center">
        <BrandLogo size="md" />
      </div>
      <Suspense fallback={<p className="text-center text-[17px] text-muted">Cargando…</p>}>
        <RegisterContent />
      </Suspense>
    </main>
  );
}
