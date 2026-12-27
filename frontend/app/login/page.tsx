'use client';

import { BrandLogo } from '@/components/BrandLogo';
import { LegalLinks } from '@/components/legal/LegalLinks';
import { LoginForm } from '@/components/LoginForm';
import { useAuth } from '@/hooks/useAuth';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

export default function LoginPage() {
  const { user, isLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && user) {
      router.push('/dashboard');
    }
  }, [user, isLoading, router]);

  if (isLoading) {
    return <div className="flex items-center justify-center min-h-screen">Cargando...</div>;
  }

  return (
    <main className="min-h-[100dvh] flex flex-col justify-center px-4 pt-[env(safe-area-inset-top)] pb-[calc(env(safe-area-inset-bottom)+2rem)]">
      <div className="mx-auto w-full max-w-sm">
        <div className="mb-10 flex flex-col items-center text-center">
          <BrandLogo size="lg" />
          <h1 className="mt-4 text-[17px] text-muted">Gestión inteligente de propiedades</h1>
        </div>
        <LoginForm />
        <div className="mt-8">
          <LegalLinks />
        </div>
      </div>
    </main>
  );
}
