import { decodeImage } from './imagePreprocess';
import type { Bounds } from './cardBounds';

type DecodedImage = Awaited<ReturnType<typeof decodeImage>>;

export const imageSize = (image: DecodedImage) =>
  'naturalWidth' in image ? { width: image.naturalWidth, height: image.naturalHeight } : { width: image.width, height: image.height };

/** Dibuja la imagen (o sólo `crop`), girada y reducida a `maxEdge`, como JPEG. */
export async function renderJpeg(
  image: DecodedImage,
  maxEdge: number,
  name: string,
  { crop, rotateDeg = 0 }: { crop?: Bounds; rotateDeg?: 0 | 90 | -90 | 180 } = {},
): Promise<File> {
  const { left, top, width, height } = crop ?? { left: 0, top: 0, ...imageSize(image) };
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const [drawnWidth, drawnHeight] = [Math.round(width * scale), Math.round(height * scale)];
  const isSideways = Math.abs(rotateDeg) === 90;

  const canvas = document.createElement('canvas');
  canvas.width = isSideways ? drawnHeight : drawnWidth;
  canvas.height = isSideways ? drawnWidth : drawnHeight;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No se pudo preparar la foto');
  context.imageSmoothingQuality = 'high';
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((rotateDeg * Math.PI) / 180);
  context.drawImage(image, left, top, width, height, -drawnWidth / 2, -drawnHeight / 2, drawnWidth, drawnHeight);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  // Safari retiene la memoria del canvas hasta recolectarlo; con varias fotos se acaba.
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new Error('No se pudo preparar la foto');
  return new File([blob], name, { type: 'image/jpeg' });
}

/**
 * Reduce una foto antes de subirla: con datos móviles, una de cámara (4–8 MB) tarda mucho y
 * el servidor de todos modos la guarda reducida.
 */
export async function compressPhoto(source: Blob, maxEdge: number, name: string): Promise<File> {
  const image = await decodeImage(source);
  try {
    return await renderJpeg(image, maxEdge, name);
  } finally {
    if ('close' in image) image.close();
  }
}
