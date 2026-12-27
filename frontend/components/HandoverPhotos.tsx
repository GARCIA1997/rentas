'use client';

import { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { btnDestructive } from './ios/buttons';
import { useAuth } from '@/hooks/useAuth';
import { HandoverPhoto, handoversApi } from '@/lib/api';

/** Las fotos van por una ruta autenticada: se traen como blob, igual que las del INE. */
function PrivatePhoto({ id, isThumb = false, alt, className }: { id: string; isThumb?: boolean; alt: string; className: string }) {
  const { token } = useAuth();
  const [url, setUrl] = useState<string | null>(null);
  const [hasFailed, setHasFailed] = useState(false);

  useEffect(() => {
    if (!token) return;
    let isCurrent = true;
    let objectUrl: string | null = null;
    handoversApi
      .getPhoto(id, isThumb, token)
      .then((blob) => {
        if (!isCurrent) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => isCurrent && setHasFailed(true));
    return () => {
      isCurrent = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, isThumb, token]);

  if (!url) {
    return (
      <span className={`flex items-center justify-center bg-fill text-muted ${className}`}>
        <span className="material-symbols-outlined text-[22px]">{hasFailed ? 'broken_image' : 'image'}</span>
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={alt} className={className} />;
}

function PhotoStrip({ photos, area, onOpen }: { photos: HandoverPhoto[]; area: string; onOpen: (photo: HandoverPhoto) => void }) {
  return photos.map((photo, i) => (
    <button key={photo.id} type="button" onClick={() => onOpen(photo)} className="h-20 w-20 shrink-0 overflow-hidden rounded-lg active:opacity-70">
      <PrivatePhoto id={photo.id} isThumb alt={`${area}, foto ${i + 1}`} className="h-full w-full object-cover" />
    </button>
  ));
}

/** Fotos de un área; en la devolución, arriba van las de la entrega para comparar. */
export function HandoverArea({
  area,
  photos,
  previousPhotos,
  isUploading,
  onAdd,
  onRemove,
}: {
  area: string;
  photos: HandoverPhoto[];
  previousPhotos?: HandoverPhoto[];
  isUploading: boolean;
  /** Sin esto el acta es de sólo lectura. */
  onAdd?: (files: File[]) => void;
  onRemove: (photo: HandoverPhoto) => void;
}) {
  const [opened, setOpened] = useState<HandoverPhoto | null>(null);
  const isOwn = photos.some((photo) => photo.id === opened?.id);

  return (
    <div className="space-y-2 px-4 py-3">
      <p className="text-[17px] leading-[22px] text-heading">{area}</p>
      {previousPhotos && previousPhotos.length > 0 && (
        <>
          <p className="text-[13px] text-muted">Al entregar</p>
          <div className="flex gap-2 overflow-x-auto">
            <PhotoStrip photos={previousPhotos} area={`${area} al entregar`} onOpen={setOpened} />
          </div>
          <p className="text-[13px] text-muted">Al devolver</p>
        </>
      )}
      <div className="flex gap-2 overflow-x-auto">
        {onAdd && (
          <label
            className={`flex h-20 w-20 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-fill text-accent active:opacity-70 focus-within:outline-2 focus-within:outline-accent ${isUploading ? 'pointer-events-none opacity-50' : ''}`}
          >
            <span className="material-symbols-outlined text-[26px]">add_a_photo</span>
            <input
              type="file"
              multiple
              accept="image/jpeg,image/png"
              disabled={isUploading}
              aria-label={`Agregar fotos de ${area}`}
              className="sr-only"
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = '';
                if (files.length) onAdd(files);
              }}
            />
          </label>
        )}
        <PhotoStrip photos={photos} area={area} onOpen={setOpened} />
        {!onAdd && photos.length === 0 && <p className="text-[15px] text-muted">Sin fotos</p>}
      </div>

      <Modal isOpen={Boolean(opened)} onClose={() => setOpened(null)} title={area}>
        {opened && (
          <div className="space-y-4">
            <PrivatePhoto id={opened.id} alt={area} className="mx-auto max-h-[65vh] min-h-48 max-w-full rounded-xl object-contain" />
            {onAdd && isOwn && (
              <button
                type="button"
                onClick={() => {
                  onRemove(opened);
                  setOpened(null);
                }}
                className={`${btnDestructive} w-full`}
              >
                Eliminar foto
              </button>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
