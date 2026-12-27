// Combina el nombre del frente con el del MRZ. Ninguno basta solo: el MRZ se lee mejor,
// pero no tiene Ñ y corta a 30 caracteres; el frente trae el nombre completo, pero el OCR
// se equivoca más.

export interface NameReading {
  value: string;
  /** Las dos caras coinciden. */
  verified: boolean;
}

const toWords = (name: string) => name.trim().split(/\s+/).filter(Boolean);

/** Quita acentos y convierte Ñ en N, que es como el MRZ escribe los nombres. */
const fold = (word: string) => word.toUpperCase().normalize('NFD').replace(/[^A-Z]/g, '');

export function mergeNames(
  front: string | null,
  mrz: { fullName: string; truncated: boolean } | null,
): NameReading | null {
  if (!front) return mrz ? { value: mrz.fullName, verified: false } : null;
  if (!mrz) return { value: front, verified: false };

  const frontWords = toWords(front);
  const mrzWords = toWords(mrz.fullName);
  const matches = (mrzWord: string, index: number) => {
    const frontWord = fold(frontWords[index] ?? '');
    const isCutWord = mrz.truncated && index === mrzWords.length - 1;
    return isCutWord ? frontWord.startsWith(fold(mrzWord)) : frontWord === fold(mrzWord);
  };

  const sameLength = frontWords.length === mrzWords.length;
  const isCovered = sameLength || (mrz.truncated && frontWords.length > mrzWords.length);
  if (isCovered && mrzWords.every(matches)) return { value: front, verified: true };

  // Con las mismas palabras se corrige sólo la que difiere, para no perder la Ñ de las otras.
  if (sameLength) {
    const value = mrzWords.map((word, index) => (matches(word, index) ? frontWords[index] : word)).join(' ');
    return { value, verified: false };
  }
  return { value: mrz.truncated ? front : mrz.fullName, verified: false };
}
