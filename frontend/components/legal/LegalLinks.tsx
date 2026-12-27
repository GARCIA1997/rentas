import Link from 'next/link';

const link = 'font-semibold text-accent';

/** Pie con los textos legales para las pantallas sin sesión. */
export function LegalLinks({ prefix }: { prefix?: string }) {
  return (
    <p className="text-center text-[13px] leading-[18px] text-muted">
      {prefix ? `${prefix} los ` : ''}
      <Link href="/legal/terminos" className={link}>
        Términos de uso
      </Link>
      {prefix ? ' y conoces el ' : ' · '}
      <Link href="/legal/privacidad" className={link}>
        Aviso de privacidad
      </Link>
      {prefix && '.'}
    </p>
  );
}
