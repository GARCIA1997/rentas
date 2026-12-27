import { decodeImage } from './imagePreprocess';

/**
 * Reduce una foto antes de subirla: con datos móviles, una de cámara (4–8 MB) tarda mucho y
 * el servidor de todos modos la guarda reducida.
 */
export async function compressPhoto(source: Blob, maxEdge: number, name: string): Promise<File> {
  const image = await decodeImage(source);
  const width = 'naturalWidth' in image ? image.naturalWidth : image.width;
  const height = 'naturalHeight' in image ? image.naturalHeight : image.height;
  const scale = Math.min(1, maxEdge / Math.max(width, height));

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No se pudo preparar la foto');
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  if ('close' in image) image.close();

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  // Safari retiene la memoria del canvas hasta recolectarlo; con varias fotos se acaba.
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new Error('No se pudo preparar la foto');
  return new File([blob], name, { type: 'image/jpeg' });
}
