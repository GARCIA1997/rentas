import multer from 'multer';

const MAX_FILE_BYTES = 8 * 1024 * 1024;

// Multer reporta sus límites como error genérico; sin traducirlo el usuario vería un 500.
export const uploadFiles = (field, maxFiles = 1) => {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_FILE_BYTES, files: maxFiles },
  }).array(field, maxFiles);

  return (req, res, next) =>
    upload(req, res, (error) => {
      if (!(error instanceof multer.MulterError)) return next(error);
      const message =
        error.code === 'LIMIT_FILE_SIZE'
          ? 'El archivo no se pudo recibir. El máximo es de 8 MB.'
          : `Envía como máximo ${maxFiles} ${maxFiles === 1 ? 'archivo' : 'archivos'}.`;
      res.status(400).json({ error: message });
    });
};

export const sendPrivateFile = (res, filePath, mimeType) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.type(mimeType);
  res.sendFile(filePath);
};
