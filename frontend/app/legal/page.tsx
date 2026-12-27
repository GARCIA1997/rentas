import type { Metadata } from 'next';
import { NavigationBar } from '@/components/ios/NavigationBar';
import { FormSection, ListRow } from '@/components/ios/Form';

export const metadata: Metadata = { title: 'Información legal - KsaRed' };

export default function LegalIndexPage() {
  return (
    <>
      <NavigationBar large title="Información legal" backHref="/login" />
      <main className="mx-auto w-full max-w-5xl px-4 pt-2">
        <FormSection footer="Lo particular de cada renta está en su contrato firmado.">
          <ListRow icon="gavel" label="Reglas generales" detail="Pagos, cuidado, convivencia y entrega" href="/legal/reglas" />
          <ListRow icon="lock" iconClass="bg-accent-fill" label="Aviso de privacidad" detail="Qué datos se usan y tus derechos" href="/legal/privacidad" />
          <ListRow icon="description" label="Términos de uso" detail="Uso de la aplicación" href="/legal/terminos" />
        </FormSection>
      </main>
    </>
  );
}
