'use client';

import { ListRow } from '@/components/ios/Form';
import { useToast } from '@/components/ToastProvider';

/** Página pública que reúne todo lo legal. Los contratos citan esta misma dirección. */
export const legalUrl = () => `${window.location.origin}/legal`;

export function CopyLegalLink() {
  const { showToast } = useToast();

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(legalUrl());
      showToast('Enlace copiado', 'success');
    } catch {
      showToast('No se pudo copiar. Copia la dirección desde el navegador.', 'error');
    }
  };

  return (
    <ListRow
      icon="link"
      iconClass="bg-neutral"
      label="Copiar enlace"
      detail="Reglas, privacidad y términos"
      onClick={copy}
      trailingIcon="content_copy"
    />
  );
}
