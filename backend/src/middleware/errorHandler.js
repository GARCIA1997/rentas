export const errorHandler = (err, req, res, _next) => {
  console.error('Error:', err);

  // Prisma errors
  if (err.code === 'P2002') {
    return res.status(400).json({ error: 'Ese registro ya existe' });
  }

  if (err.code === 'P2025') {
    return res.status(404).json({ error: 'Ese registro ya no existe' });
  }

  // Lo protege una llave foránea RESTRICT (p. ej. un contrato con acta o copia firmada).
  if (err.code === 'P2003') {
    return res.status(409).json({ error: 'No se puede eliminar porque tiene documentos o historial ligados' });
  }

  // Validation errors
  if (err.status === 422) {
    return res.status(422).json({ errors: err.array?.() || [err.message] });
  }

  // Default error
  res.status(err.status || 500).json({
    error: err.message || 'Internal server error',
    // Campo del formulario al que corresponde el error, cuando se sabe.
    ...(err.field && { field: err.field }),
  });
};
