import type { Metadata } from 'next';
import { LegalPage, Sections } from '@/components/legal/LegalText';
import { RULES } from '@/lib/legal/rules';
import { RULES_VERSION } from '@/lib/legal/version';

export const metadata: Metadata = { title: 'Reglas generales - KsaRed' };

export default function CurrentRulesPage() {
  return (
    <LegalPage title="Reglas generales" date={RULES_VERSION}>
      <Sections sections={RULES[RULES_VERSION]} />
    </LegalPage>
  );
}
