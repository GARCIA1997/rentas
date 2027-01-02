'use client';

import { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { useToast } from './ToastProvider';
import { Form, FormSection, ListRow, useFormId } from './ios/Form';
import { useAuth } from '@/hooks/useAuth';
import { contractRecordsApi } from '@/lib/api';
import { compressPhoto } from '@/lib/compressPhoto';

const MAX_PAGES = 15;
const MAX_TOTAL_BYTES = 8 * 1024 * 1024;

const isPdf = (file: File) => file.type === 'application/pdf';

export function SignedCopyModal({
  contractId,
  isOpen,
  isReplacing,
  onClose,
  onSaved,
  onSignElectronically,
}: {
  contractId: string;
  isOpen: boolean;
  isReplacing: boolean;
  onClose: () => void;
  onSaved: () => void;
  /** Sólo si el contrato aún no tiene ninguna copia con firmas. */
  onSignElectronically?: () => void;
}) {
  const { token } = useAuth();
  const { showToast } = useToast();
  const formId = useFormId();
  const [files, setFiles] = useState<File[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) setFiles([]);
  }, [isOpen]);

  // Un PDF ya es el contrato completo: sustituye a las hojas, y viceversa.
  const addFiles = (added: File[]) => {
    const pdf = added.find(isPdf);
    setFiles((current) => (pdf ? [pdf] : [...current.filter((file) => !isPdf(file)), ...added]));
  };

  const handleSubmit = async () => {
    if (!token || !files.length) return;
    if (files.length > MAX_PAGES) throw new Error(`Son más de ${MAX_PAGES} hojas. Escanéalas en un solo PDF.`);
    setIsSaving(true);
    try {
      const ready: File[] = [];
      for (const [i, file] of files.entries()) {
        ready.push(isPdf(file) ? file : await compressPhoto(file, 1800, `hoja-${i + 1}.jpg`));
      }
      if (ready.reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL_BYTES) {
        throw new Error('El contrato pesa más de 8 MB. Escanéalo en un PDF de menor calidad.');
      }
      await contractRecordsApi.uploadSignedCopy(contractId, ready, token);
      showToast('Contrato firmado guardado.', 'success');
      onSaved();
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Contrato con firmas"
      action={{ label: isSaving ? 'Guardando…' : 'Guardar', formId, disabled: isSaving || !files.length }}
    >
      <Form id={formId} onSubmit={handleSubmit}>
        <FormSection
          footer={
            isReplacing
              ? 'La copia anterior se elimina al guardar ésta.'
              : 'Un PDF de hasta 8 MB, o una foto por hoja en orden. Las fotos se unen en un solo PDF.'
          }
        >
          {files.map((file, i) => (
            <div key={`${file.name}-${i}`} className="flex min-h-13 items-center gap-3 pl-4">
              <span className="material-symbols-outlined text-[22px] text-accent">{isPdf(file) ? 'picture_as_pdf' : 'description'}</span>
              <span className="min-w-0 flex-1 truncate text-[17px] text-heading">{isPdf(file) ? file.name : `Hoja ${i + 1}`}</span>
              <button
                type="button"
                aria-label={isPdf(file) ? 'Quitar PDF' : `Quitar hoja ${i + 1}`}
                onClick={() => setFiles((current) => current.filter((_, index) => index !== i))}
                className="flex h-13 w-12 items-center justify-center text-muted active:bg-fill"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>
          ))}
          <label className="flex min-h-13 cursor-pointer items-center gap-3 px-4 active:bg-fill focus-within:bg-accent/10">
            <span className="material-symbols-outlined text-[22px] text-accent">add_circle</span>
            <span className="text-[17px] text-accent">{files.length ? 'Agregar hojas' : 'Elegir PDF o fotos'}</span>
            {/* Sin image/heic a propósito: así iOS convierte la foto a JPEG al elegirla. */}
            <input
              type="file"
              multiple
              accept="image/jpeg,image/png,application/pdf"
              className="sr-only"
              onChange={(e) => {
                addFiles([...(e.target.files ?? [])]);
                e.target.value = '';
              }}
            />
          </label>
        </FormSection>
        {onSignElectronically && files.length === 0 && (
          <FormSection title="¿Aún no lo firman?" footer="Firmas aquí y el inquilino recibe un enlace por WhatsApp. La copia con las dos firmas se guarda sola.">
            <ListRow icon="draw" label="Firmar contrato electrónico" onClick={onSignElectronically} />
          </FormSection>
        )}
      </Form>
    </Modal>
  );
}
