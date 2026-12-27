'use client';

import { useState } from 'react';
import { NewPasswordSection } from '@/components/NewPasswordSection';
import { useToast } from '@/components/ToastProvider';
import { btnPrimary } from '@/components/ios/buttons';
import { Form, FormSection, PasswordField } from '@/components/ios/Form';
import { NavigationBar } from '@/components/ios/NavigationBar';
import { useAppNavigation } from '@/hooks/useAppNavigation';
import { useAuth } from '@/hooks/useAuth';
import { passwordsApi } from '@/lib/api';

export default function ChangePasswordPage() {
  const { token, startSession } = useAuth();
  const { goBack } = useAppNavigation();
  const { showToast } = useToast();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async () => {
    if (!token) return;
    setIsSaving(true);
    try {
      startSession(await passwordsApi.change({ currentPassword, newPassword }, token));
      showToast('Contraseña actualizada.', 'success');
      goBack('/settings');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
      <NavigationBar title="Cambiar contraseña" backHref="/settings" />
      <main className="w-full max-w-2xl mx-auto px-4 pt-2">
        <Form onSubmit={handleSubmit}>
          <FormSection footer="Al cambiarla se cierra tu sesión en los demás dispositivos.">
            <PasswordField
              label="Actual"
              name="currentPassword"
              autoComplete="current-password"
              placeholder="Requerida"
              value={currentPassword}
              onChange={setCurrentPassword}
              required
            />
          </FormSection>
          <NewPasswordSection title="Contraseña nueva" name="newPassword" password={newPassword} onChange={setNewPassword} />
          <button type="submit" disabled={isSaving} className={`${btnPrimary} w-full`}>
            {isSaving ? 'Guardando…' : 'Cambiar contraseña'}
          </button>
        </Form>
      </main>
    </>
  );
}
