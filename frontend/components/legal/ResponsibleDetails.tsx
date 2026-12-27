'use client';

import { useEffect, useState } from 'react';
import { legalApi, LegalProfile } from '@/lib/api';

/** Responsable de los datos. Sale de Ajustes, no del código, porque el repositorio es público. */
export function ResponsibleDetails() {
  const [state, setState] = useState<{ profile: LegalProfile | null } | 'loading' | 'error'>('loading');

  useEffect(() => {
    legalApi
      .getProfile()
      .then(setState)
      .catch(() => setState('error'));
  }, []);

  if (state === 'loading') return <p className="text-muted">Cargando los datos del responsable…</p>;
  if (state === 'error') return <p className="text-danger">No se pudieron cargar los datos del responsable. Recarga la página.</p>;
  if (!state.profile) {
    return <p className="text-warning">El administrador aún no publica sus datos de contacto. Pídeselos directamente antes de entregar tu información.</p>;
  }

  const { responsibleName, address, email, phone } = state.profile;
  return (
    <address className="not-italic">
      <strong className="font-semibold">{responsibleName}</strong>
      <br />
      {address}
      <br />
      <a href={`mailto:${email}`} className="text-accent underline underline-offset-2 break-all">
        {email}
      </a>
      {phone && (
        <>
          <br />
          <a href={`tel:${phone}`} className="text-accent underline underline-offset-2">
            {phone}
          </a>
        </>
      )}
    </address>
  );
}
