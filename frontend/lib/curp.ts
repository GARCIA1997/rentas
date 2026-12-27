// Reglas de la CURP: estructura, corrección de confusiones del OCR y dígito verificador.

const CURP_PATTERN = /[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z\d]\d/;
const CURP_EXACT = new RegExp(`^${CURP_PATTERN.source}$`);
const CURP_LENGTH = 18;
const CHECK_ALPHABET = '0123456789ABCDEFGHIJKLMNÑOPQRSTUVWXYZ';

// Entidad de nacimiento (posiciones 11-12). NE es "nacido en el extranjero".
const STATE_CODES = new Set(
  'AS BC BS CC CL CM CS CH DF DG GT GR HG JC MC MN MS NT NL OC PL QT QR SP SL SR TC TS TL VZ YN ZS NE'.split(' '),
);

const LETTER_FROM_DIGIT: Record<string, string> = {
  '0': 'O', '1': 'I', '5': 'S', '8': 'B', '6': 'G', '2': 'Z', '4': 'A',
};
const DIGIT_FROM_LETTER: Record<string, string> = {
  O: '0', Q: '0', D: '0', I: '1', L: '1', S: '5', B: '8', G: '6', Z: '2', A: '4',
};

export const toLetter = (char: string) => LETTER_FROM_DIGIT[char] ?? char;
export const toDigit = (char: string) => DIGIT_FROM_LETTER[char] ?? char;

/** Año de nacimiento a partir de AA, resolviendo el siglo por plausibilidad. */
export function inferBirthYear(yy: number): number {
  const currentYear = new Date().getFullYear();
  return 2000 + yy > currentYear ? 1900 + yy : 2000 + yy;
}

/** AAMMDD → ISO, o null si esa fecha no existe en el calendario. */
export function parseBirthDigits(digits: string): string | null {
  if (!/^\d{6}$/.test(digits)) return null;
  const iso = `${inferBirthYear(Number(digits.slice(0, 2)))}-${digits.slice(2, 4)}-${digits.slice(4, 6)}`;
  const date = new Date(`${iso}T00:00:00.000Z`);
  // Date acepta "31 de abril" y lo recorre; comparar de vuelta lo descarta.
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null;
}

// La CURP tiene un tipo fijo por posición, y eso permite corregir las confusiones clásicas
// del OCR sin adivinar: donde la norma exige dígito, una "O" sólo puede ser un 0.
//
//   0-3 letras · 4-9 dígitos (AAMMDD) · 10 H/M · 11-15 letras · 16 letra o dígito · 17 dígito
export function normalizeCurp(curp: string): string {
  const chars = [...curp].map((char, index) => {
    if (index <= 3 || (index >= 11 && index <= 15)) return toLetter(char);
    if ((index >= 4 && index <= 9) || index === 17) return toDigit(char);
    return char;
  });

  // La posición 16 admite ambos tipos, y su dígito verificador es el mismo con "0" que con
  // "O". Lo decide el siglo: dígito para nacidos antes de 2000, letra de 2000 en adelante.
  const yy = Number(chars.slice(4, 6).join(''));
  if (chars.length === CURP_LENGTH && !Number.isNaN(yy)) {
    chars[16] = inferBirthYear(yy) < 2000 ? toDigit(chars[16]) : toLetter(chars[16]);
  }
  return chars.join('');
}

export function isValidCurp(curp: string): boolean {
  if (!CURP_EXACT.test(curp)) return false;
  if (!STATE_CODES.has(curp.slice(11, 13)) || !parseBirthDigits(curp.slice(4, 10))) return false;

  const sum = [...curp.slice(0, 17)].reduce(
    (total, char, index) => total + CHECK_ALPHABET.indexOf(char) * (CURP_LENGTH - index),
    0,
  );
  return (10 - (sum % 10)) % 10 === Number(curp[17]);
}

export const birthDateFromCurp = (curp: string) => parseBirthDigits(curp.slice(4, 10));

export interface CurpReading {
  value: string;
  /** El dígito verificador cuadra. Si es false, la lectura necesita revisión. */
  verified: boolean;
}

/**
 * Busca una CURP en texto OCR sin depender de la etiqueta. Corrige cada candidato antes de
 * validarlo: exigir el patrón sobre el texto crudo descartaba justo las lecturas con una
 * "O" en la fecha, que eran las recuperables.
 */
export function findCurp(text: string): CurpReading | null {
  const flat = text.toUpperCase().replace(/[^A-Z0-9]/g, '');

  for (let start = 0; start + CURP_LENGTH <= flat.length; start++) {
    const candidate = normalizeCurp(flat.slice(start, start + CURP_LENGTH));
    if (isValidCurp(candidate)) return { value: candidate, verified: true };
  }

  // Sin dígito verificador que la respalde sólo se ofrece lo que ya tenía forma de CURP.
  const raw = flat.match(CURP_PATTERN);
  return raw ? { value: normalizeCurp(raw[0]), verified: false } : null;
}

/** Reglas de captura para los formularios; el servidor aplica las mismas. */
export const checkCurpFormat = (curp: string) =>
  curp.length !== CURP_LENGTH
    ? `Faltan caracteres: van ${curp.length} de ${CURP_LENGTH}.`
    : /^[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d$/.test(curp)
      ? undefined
      : 'El formato no corresponde a una CURP. Compárala con la credencial.';

export const checkIdDocument = (value: string) =>
  /^[A-Z0-9]{6,18}$/.test(value) ? undefined : 'Usa de 6 a 18 letras y números, sin espacios.';
