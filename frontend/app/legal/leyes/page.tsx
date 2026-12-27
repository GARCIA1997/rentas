import type { Metadata } from 'next';
import { LegalPage, List, Section } from '@/components/legal/LegalText';
import { LAWS, LAWS_DATE } from '@/lib/legal/laws';
import { formatDate } from '@/lib/formatDate';

export const metadata: Metadata = { title: 'Leyes aplicables - KsaRed' };

export default function LawsPage() {
  return (
    <LegalPage title="Leyes aplicables" date={LAWS_DATE}>
      <p>La renta se rige por las leyes del estado donde está el inmueble. Este resumen es informativo: vale el texto oficial de cada ley.</p>
      {LAWS.map(({ title, intro, points, laws }) => (
        <Section key={title} title={title}>
          <p>{intro}</p>
          <List items={points} />
          {laws.map(({ name, updated, url }) => (
            <p key={url}>
              <a href={url} target="_blank" rel="noopener noreferrer" className="text-accent underline underline-offset-2">
                {name}
              </a>
              <span className="block text-[13px] leading-[18px] text-muted">Reforma del {formatDate(updated)}, PDF oficial</span>
            </p>
          ))}
        </Section>
      ))}
    </LegalPage>
  );
}
