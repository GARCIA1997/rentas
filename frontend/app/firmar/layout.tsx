import type { Metadata } from 'next';
import { ReactNode } from 'react';

// El enlace lleva la credencial en la dirección: ni buscadores ni otros sitios deben verla.
export const metadata: Metadata = { title: 'Firmar contrato - KsaRed', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default function SignLayout({ children }: { children: ReactNode }) {
  return children;
}
