import { findCard, type Bounds } from './cardBounds';
import { imageSize, renderJpeg } from './compressPhoto';
import { toGray } from './frameQuality';
import { decodeImage, type Roi } from './imagePreprocess';

/** El servidor la guarda a este tamaño: enviarla más grande sólo gasta datos. */
const MAX_EDGE = 2000;
/** Lado largo al que se buscan las orillas; suaviza la textura fina y tarda unos 30 ms. */
const DETECTION_EDGE = 480;

/**
 * Copia del INE para el expediente: recortada a la credencial y derecha. No interviene en la
 * lectura, que usa la captura original.
 *
 * Si no se distinguen las orillas se guarda todo lo que se vio en pantalla (`view`), o la foto
 * completa si viene de la galería. Si el navegador no puede procesarla, va el original.
 */
export async function archiveIne(
  { blob, view }: { blob: Blob; view?: Roi },
  rotateDeg: 0 | 90 | -90 | 180,
  name: string,
): Promise<File> {
  try {
    const image = await decodeImage(blob);
    try {
      const { width, height } = imageSize(image);
      const area: Bounds = view
        ? { left: view.x * width, top: view.y * height, width: view.w * width, height: view.h * height }
        : { left: 0, top: 0, width, height };
      return await renderJpeg(image, MAX_EDGE, name, { crop: locateCard(image, area) ?? area, rotateDeg });
    } finally {
      if ('close' in image) image.close();
    }
  } catch {
    return new File([blob], name, { type: 'image/jpeg' });
  }
}

function locateCard(image: CanvasImageSource, area: Bounds): Bounds | null {
  const scale = DETECTION_EDGE / Math.max(area.width, area.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(area.width * scale);
  canvas.height = Math.round(area.height * scale);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, area.left, area.top, area.width, area.height, 0, 0, canvas.width, canvas.height);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);

  const card = findCard(toGray(data, canvas.width, canvas.height));
  return (
    card && {
      left: area.left + card.left / scale,
      top: area.top + card.top / scale,
      width: Math.min(card.width / scale, area.width),
      height: Math.min(card.height / scale, area.height),
    }
  );
}
