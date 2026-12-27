'use client';

import { useEffect, useState } from 'react';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { NavigationBar } from '@/components/ios/NavigationBar';
import { ListSkeleton } from '@/components/ios/Controls';
import { Form, FormError, FormSection, ListRow, PhoneField, TextAreaField, TextField } from '@/components/ios/Form';
import { btnPrimary } from '@/components/ios/buttons';
import { CopyLegalLink } from '@/components/legal/CopyLegalLink';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/components/ToastProvider';
import { legalApi, LegalProfile } from '@/lib/api';

const empty: LegalProfile = { responsibleName: '', address: '', email: '', phone: '' };

export default function LegalProfilePage() {
  const { token } = useAuth();
  const { showToast } = useToast();
  const [form, setForm] = useState<LegalProfile | null>(null);
  const [loadError, setLoadError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    legalApi
      .getProfile()
      .then(({ profile }) => setForm(profile ?? empty))
      .catch((err: Error) => setLoadError(err.message));
  }, []);

  const set = (key: keyof LegalProfile) => (value: string) => setForm((prev) => prev && { ...prev, [key]: value });

  const handleSubmit = async () => {
    if (!token || !form) return;
    setIsSaving(true);
    try {
      await legalApi.saveProfile(form, token);
      showToast('Datos legales guardados.', 'success');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ProtectedRoute requiredRole="ADMIN">
      <NavigationBar title="Datos legales" backHref="/settings" />
      <main className="mx-auto w-full max-w-2xl space-y-6 px-4 pt-2">
        {loadError && <FormError>{loadError}</FormError>}
        {!form && !loadError && <ListSkeleton />}
        {form && (
          <Form onSubmit={handleSubmit}>
            <FormSection
              title="Responsable de los datos personales"
              footer="La ley obliga a publicarlos en el aviso de privacidad, y salen en cada contrato nuevo. Cualquiera puede verlos, así que usa un domicilio y un correo de contacto que quieras hacer públicos."
            >
              <TextField
                label="Nombre"
                name="responsibleName"
                autoComplete="off"
                autoCapitalize="words"
                placeholder="Persona o empresa"
                maxLength={160}
                value={form.responsibleName}
                onChange={set('responsibleName')}
                required
              />
              <TextAreaField label="Domicilio" name="address" maxLength={300} value={form.address} onChange={set('address')} required />
              <TextField label="Correo" name="email" type="email" autoComplete="off" autoCapitalize="none" value={form.email} onChange={set('email')} required />
              <PhoneField label="Teléfono" name="phone" placeholder="Opcional" value={form.phone ?? ''} onChange={set('phone')} />
            </FormSection>
            <button type="submit" disabled={isSaving} className={`${btnPrimary} w-full`}>
              {isSaving ? 'Guardando…' : 'Guardar'}
            </button>
          </Form>
        )}
        <FormSection title="Página pública" footer="Cualquiera con el enlace puede abrirla sin cuenta. Los contratos nuevos citan esta misma dirección.">
          <ListRow icon="public" label="Ver la página" href="/legal" />
          <CopyLegalLink />
        </FormSection>
      </main>
    </ProtectedRoute>
  );
}
