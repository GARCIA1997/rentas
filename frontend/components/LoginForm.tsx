'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { Form, FormSection, PasswordField, PhoneField } from '@/components/ios/Form';
import { btnPrimary } from '@/components/ios/buttons';

export function LoginForm() {
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const { login } = useAuth();
  const router = useRouter();

  const handleSubmit = async () => {
    setIsLoading(true);

    try {
      await login(phone, password);
      router.push('/dashboard');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Form onSubmit={handleSubmit} className="space-y-5">
      <FormSection>
        <PhoneField label="Teléfono" name="phone" autoComplete="username" value={phone} onChange={setPhone} required />
        <PasswordField
          label="Contraseña"
          name="password"
          autoComplete="current-password"
          placeholder="Requerida"
          value={password}
          onChange={setPassword}
          required
        />
      </FormSection>
      <button type="submit" disabled={isLoading} className={`${btnPrimary} w-full`}>
        {isLoading ? 'Iniciando sesión…' : 'Iniciar sesión'}
      </button>
      <p className="text-center text-[15px] leading-5 text-muted">¿Olvidaste tu contraseña? Pide al administrador un enlace para elegir otra.</p>
    </Form>
  );
}
