const normalize = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();

/** Compara el nombre escrito para confirmar un borrado, sin exigir acentos ni mayúsculas. */
export const matchesName = (written, name) => normalize(written) === normalize(name);
