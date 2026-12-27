import { ReactNode } from 'react';
import { NavigationBar } from '@/components/ios/NavigationBar';
import type { LegalSection } from '@/lib/legal/rules';
import { formatDate } from '@/lib/formatDate';

/** Página de texto legal: columna de lectura, no lista agrupada. */
export function LegalPage({ title, date, children }: { title: string; date: string; children: ReactNode }) {
  return (
    <>
      <NavigationBar large title={title} subtitle={`Versión del ${formatDate(date)}`} backHref="/legal" />
      <main className="mx-auto w-full max-w-5xl px-4 pt-4 pb-[calc(env(safe-area-inset-bottom)+3rem)]">
        <div className="max-w-[68ch] space-y-8 text-[17px] leading-[26px] text-heading">{children}</div>
      </main>
    </>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-[20px] leading-[25px] font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export const Sections = ({ sections }: { sections: LegalSection[] }) =>
  sections.map(({ title, paragraphs }) => (
    <Section key={title} title={title}>
      {paragraphs.map((text) => (
        <p key={text}>{text}</p>
      ))}
    </Section>
  ));

export const List = ({ items }: { items: string[] }) => (
  <ul className="list-disc space-y-1.5 pl-5 marker:text-muted">
    {items.map((item) => (
      <li key={item}>{item}</li>
    ))}
  </ul>
);
