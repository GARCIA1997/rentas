import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LegalPage, Sections } from '@/components/legal/LegalText';
import { RULES } from '@/lib/legal/rules';

export const metadata: Metadata = { title: 'Reglas generales - KsaRed' };

export const generateStaticParams = () => Object.keys(RULES).map((version) => ({ version }));
export const dynamicParams = false;

/** Dirección fija que cita cada contrato. */
export default async function RulesPage({ params }: { params: Promise<{ version: string }> }) {
  const { version } = await params;
  const sections = RULES[version];
  if (!sections) notFound();
  return (
    <LegalPage title="Reglas generales" date={version}>
      <Sections sections={sections} />
    </LegalPage>
  );
}
