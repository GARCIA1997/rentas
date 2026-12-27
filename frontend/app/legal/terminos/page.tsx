import type { Metadata } from 'next';
import { LegalPage, Sections } from '@/components/legal/LegalText';
import { TERMS, TERMS_DATE } from '@/lib/legal/terms';

export const metadata: Metadata = { title: 'Términos de uso - KsaRed' };

export default function TermsPage() {
  return (
    <LegalPage title="Términos de uso" date={TERMS_DATE}>
      <Sections sections={TERMS} />
    </LegalPage>
  );
}
