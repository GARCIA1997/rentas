'use client';

import { useState } from 'react';
import { FormSection, PasswordField } from '@/components/ios/Form';

const STRENGTH = ['Muy débil', 'Débil', 'Aceptable', 'Segura', 'Muy segura'];

const strengthOf = (password: string) =>
  [password.length >= 8, /[a-zA-Z]/.test(password) && /\d/.test(password), /[^a-zA-Z0-9]/.test(password), password.length >= 12].filter(Boolean).length;

/** Contraseña nueva con confirmación e indicador de fuerza. `name` es el campo que valida el backend. */
export function NewPasswordSection({
  password,
  onChange,
  name = 'password',
  title = 'Contraseña',
}: {
  password: string;
  onChange: (password: string) => void;
  name?: string;
  title?: string;
}) {
  const [confirmation, setConfirmation] = useState('');
  const strength = strengthOf(password);

  return (
    <FormSection
      title={title}
      footer={
        password ? (
          <span className={strength >= 3 ? 'text-accent' : 'text-warning'}>{STRENGTH[strength]}</span>
        ) : (
          'Mínimo 6 caracteres. Mejor si combina letras, números y un símbolo.'
        )
      }
    >
      <PasswordField label="Nueva" name={name} autoComplete="new-password" placeholder="Requerida" value={password} onChange={onChange} minLength={6} required />
      <PasswordField
        label="Confirmar"
        autoComplete="new-password"
        placeholder="Repítela"
        value={confirmation}
        onChange={setConfirmation}
        validate={(v) => (v === password ? undefined : 'No coincide con la contraseña de arriba.')}
        required
      />
    </FormSection>
  );
}
