'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { FormError, FormSection, PhoneField, TextField } from '@/components/ios/Form';
import { btnPrimary } from '@/components/ios/buttons';

export function LoginForm() {
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const { login } = useAuth();
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      await login(phone, password);
      router.push('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al iniciar sesión');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <FormSection>
        <PhoneField label="Teléfono" autoComplete="username" value={phone} onChange={setPhone} enterKeyHint="next" required />
        <TextField
          label="Contraseña"
          type="password"
          autoComplete="current-password"
          placeholder="Requerida"
          value={password}
          onChange={setPassword}
          enterKeyHint="go"
          required
        />
      </FormSection>
      <FormError>{error}</FormError>
      <button type="submit" disabled={isLoading} className={`${btnPrimary} w-full`}>
        {isLoading ? 'Iniciando sesión…' : 'Iniciar sesión'}
      </button>
    </form>
  );
}
