import type { Metadata } from 'next';
import { NavigationBar } from '@/components/ios/NavigationBar';
import { FormSection, ListRow } from '@/components/ios/Form';
import { CopyLegalLink } from '@/components/legal/CopyLegalLink';
import { ResponsibleDetails } from '@/components/legal/ResponsibleDetails';
import { RULES } from '@/lib/legal/rules';
import { TERMS_DATE } from '@/lib/legal/terms';
import { PRIVACY_DATE, RULES_VERSION } from '@/lib/legal/version';
import { formatDate } from '@/lib/formatDate';

const title = 'Información legal - KsaRed';
const description = 'Reglas generales de arrendamiento, aviso de privacidad, términos de uso y leyes aplicables.';

// openGraph: lo que se ve al pegar el enlace en WhatsApp.
export const metadata: Metadata = { title, description, openGraph: { title, description } };

const previousRules = Object.keys(RULES)
  .filter((version) => version !== RULES_VERSION)
  .sort()
  .reverse();

/** Los contratos citan esta dirección y la versión de las reglas, así que toda versión debe poder abrirse desde aquí. */
export default function LegalIndexPage() {
  return (
    <>
      <NavigationBar large title="Información legal" backHref="/login" />
      <main className="mx-auto w-full max-w-2xl space-y-6 px-4 pt-2 pb-[calc(env(safe-area-inset-bottom)+3rem)]">
        <FormSection title="Documentos" footer="Lo particular de cada renta está en su contrato firmado.">
          <ListRow icon="gavel" label="Reglas generales" detail={`Versión del ${formatDate(RULES_VERSION)}`} href="/legal/reglas" />
          <ListRow icon="lock" iconClass="bg-accent-fill" label="Aviso de privacidad" detail={`Versión del ${formatDate(PRIVACY_DATE)}`} href="/legal/privacidad" />
          <ListRow icon="description" label="Términos de uso" detail={`Versión del ${formatDate(TERMS_DATE)}`} href="/legal/terminos" />
          <ListRow icon="account_balance" iconClass="bg-neutral" label="Leyes aplicables" detail="Michoacán, Colima y datos personales" href="/legal/leyes" />
        </FormSection>
        {previousRules.length > 0 && (
          <FormSection title="Reglas anteriores" footer="Tu contrato indica qué versión le corresponde.">
            {previousRules.map((version) => (
              <ListRow key={version} label={`Versión del ${formatDate(version)}`} href={`/legal/reglas/${version}`} />
            ))}
          </FormSection>
        )}
        <section>
          <h2 className="px-4 pb-1.5 text-[15px] font-semibold text-subtle">Contacto</h2>
          <div className="rounded-xl bg-surface p-4 text-[17px] leading-[22px] text-heading">
            <ResponsibleDetails />
          </div>
        </section>
        <FormSection title="Compartir">
          <CopyLegalLink />
        </FormSection>
      </main>
    </>
  );
}
