import { randomUUID } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import sharp from 'sharp';

// Todo vive bajo uploads/, que en producción es el volumen ksared_uploads.
const UPLOADS_DIR = path.join(process.cwd(), 'uploads');

export const uploadPath = (folder, fileName) => path.join(UPLOADS_DIR, folder, fileName);

export const saveUpload = async (folder, buffer, extension, fileName = `${randomUUID()}.${extension}`) => {
  await fs.mkdir(path.join(UPLOADS_DIR, folder), { recursive: true });
  await fs.writeFile(uploadPath(folder, fileName), buffer);
  return fileName;
};

export const removeUpload = (folder, fileName) => fs.rm(uploadPath(folder, fileName), { force: true });

// El tipo se decide por el contenido, no por lo que declara el cliente.
export const isPdf = (buffer) => buffer.subarray(0, 5).toString('latin1') === '%PDF-';

/** Recodifica a JPEG derecho y acotado; de paso descarta la ubicación GPS del EXIF. */
export const normalizePhoto = async (buffer, { maxEdge, quality = 82, message = 'El archivo debe ser una imagen válida' }) => {
  try {
    return await sharp(buffer)
      .rotate()
      .resize(maxEdge, maxEdge, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer();
  } catch {
    throw { status: 400, message };
  }
};
