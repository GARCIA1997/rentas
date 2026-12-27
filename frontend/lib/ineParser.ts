// Interpreta el texto que el OCR sacó de la credencial. Funciones puras: no dependen del motor
// de OCR ni de React.

import { birthDateFromCurp, findCurp, parseBirthDigits, toDigit, toLetter, type CurpReading } from './curp.ts';
import { mergeNames } from './ineName.ts';
import type { MrzResult } from './mrzParser.ts';

const CURP_REGEX = /[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z\d]\d/;
// 6 letras + AAMMDD + 2 dígitos de entidad + sexo + 3 dígitos.
const CLAVE_ELECTOR_REGEX = /[A-Z]{6}\d{8}[HM]\d{3}/;
const CLAVE_ELECTOR_LENGTH = 18;

const stripNonAlnum = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '');

const toLines = (rawText: string) =>
  rawText
    .toUpperCase()
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

const normalizeClaveElector = (value: string) =>
  [...value]
    .map((char, index) => {
      if (index < 6) return toLetter(char);
      return index === 14 ? char : toDigit(char);
    })
    .join('');

/** Clave de elector: con su etiqueta si se leyó, o por su forma en cualquier parte del frente. */
export function extractClaveElector(rawText: string): string | null {
  const flat = stripNonAlnum(rawText);
  const labelEnd = flat.indexOf('ELECTOR');
  const starts = labelEnd === -1 ? [] : [labelEnd + 'ELECTOR'.length];
  for (let start = 0; start + CLAVE_ELECTOR_LENGTH <= flat.length; start++) starts.push(start);

  for (const start of starts) {
    const candidate = normalizeClaveElector(flat.slice(start, start + CLAVE_ELECTOR_LENGTH));
    if (CLAVE_ELECTOR_REGEX.test(candidate) && parseBirthDigits(candidate.slice(6, 12))) return candidate;
  }
  return null;
}

/** "VIGENCIA 2024 - 2034" del frente: la credencial vence el último día de ese año. */
function extractFrontExpiry(rawText: string): string | null {
  const match = rawText.toUpperCase().match(/VIGENCIA\D{0,10}(20\d{2})(?:\D{1,5}(20\d{2}))?/);
  const year = match?.[2] ?? match?.[1];
  return year ? `${year}-12-31` : null;
}

const ADDRESS_STOP_LABELS = [
  'CLAVE DE ELECTOR',
  'CURP',
  'FECHA DE NACIMIENTO',
  'SEXO',
  'AÑO DE REGISTRO',
  'ANO DE REGISTRO',
  'ESTADO',
  'MUNICIPIO',
  'LOCALIDAD',
  'SECCION',
  'SECCIÓN',
  'EMISION',
  'EMISIÓN',
  'VIGENCIA',
  'INSTITUTO NACIONAL',
];

/**
 * ¿Este renglón puede ser un fragmento real de domicilio, o es ruido del OCR?
 *
 * A diferencia del nombre, una línea de domicilio SÍ puede traer dígitos (número
 * exterior, código postal), así que el filtro es más laxo — pero un domicilio real
 * siempre trae al menos una letra: un fragmento de puros dígitos o símbolos es
 * casi siempre basura de un código de barras o el holograma de seguridad.
 */
const looksLikeAddressFragment = (line: string) => {
  const trimmed = line.trim();
  if (trimmed.length < 3) return false;
  if (ADDRESS_STOP_LABELS.some((label) => trimmed.includes(label))) return false;
  // Si el propio renglón trae un CURP o clave de elector reconocible, el OCR se saltó
  // la etiqueta que debía detener la captura — se corta aquí de todos modos.
  if (CURP_REGEX.test(trimmed) || CLAVE_ELECTOR_REGEX.test(trimmed)) return false;

  // Un domicilio real siempre trae al menos una letra — salvo el código postal, que a
  // veces Tesseract envuelve solo en su propio renglón cuando la línea física se parte.
  // Se distingue de basura de código de barras/holograma por el largo: un CP mexicano
  // son 5 dígitos, así que una racha corta de puros dígitos (4-6) se acepta y cualquier
  // otra cosa sin letras (más larga, más corta, o con símbolos) se rechaza.
  if (!/[A-ZÁÉÍÓÚÜÑ]/.test(trimmed)) {
    return /^\d{4,6}$/.test(trimmed);
  }

  return true;
};

/**
 * Domicilio desde el texto del frente.
 *
 * El domicilio real del INE mide 3 renglones casi siempre (calle y número, colonia y
 * CP, municipio/estado), pero el recorte de la imagen puede hacer que Tesseract envuelva
 * una de esas líneas en dos — con el tope viejo de 3 renglones fijos eso cortaba la
 * dirección a la mitad. Ahora se avanza mientras cada renglón parezca domicilio (con
 * un tope generoso de seguridad) y se corta en la primera etiqueta u otro campo.
 */
export function extractAddress(rawText: string): string | null {
  const lines = toLines(rawText);
  // DOMICILIO es casi siempre legible tal cual, pero se tolera que el OCR pierda la
  // última letra ("DOMICILI0" con cero en vez de O) igual que se hace para NOMBRE.
  const startIdx = lines.findIndex((line) => line.includes('DOMICILI'));
  if (startIdx === -1) return null;

  const MAX_ADDRESS_LINES = 6;
  const addressLines: string[] = [];
  for (let i = startIdx + 1; i < lines.length && addressLines.length < MAX_ADDRESS_LINES; i++) {
    if (!lines[i].trim()) continue; // renglón en blanco: se ignora, no corta la captura
    if (!looksLikeAddressFragment(lines[i])) break;
    addressLines.push(lines[i].trim());
  }

  return addressLines.length ? addressLines.join(', ') : null;
}

// Palabras impresas en la credencial que NO son parte de un nombre. Se comparan como
// palabra completa, no como subcadena: buscar "ESTADO" dentro de la línea descartaría
// apellidos legítimos que la contengan por casualidad.
const NON_NAME_WORDS = new Set([
  'INSTITUTO', 'NACIONAL', 'ELECTORAL', 'CREDENCIAL', 'PARA', 'VOTAR', 'MEXICO', 'MÉXICO',
  'NOMBRE', 'DOMICILIO', 'CLAVE', 'ELECTOR', 'CURP', 'SEXO', 'FECHA', 'NACIMIENTO',
  'EDAD', 'ANO', 'AÑO', 'REGISTRO', 'ESTADO', 'MUNICIPIO', 'LOCALIDAD', 'SECCION',
  'SECCIÓN', 'EMISION', 'EMISIÓN', 'VIGENCIA', 'CALLE', 'COL', 'COLONIA',
]);

const NAME_CHARS = /^[A-ZÁÉÍÓÚÜÑ][A-ZÁÉÍÓÚÜÑ'.\- ]*$/;

/**
 * ¿Esto se ve como el nombre de una persona y no como una etiqueta o basura del OCR?
 *
 * Existe porque el modo de falla del OCR del frente no es devolver nada, es devolver
 * *algo*: media etiqueta, un pedazo del domicilio, o ruido del holograma. Meter eso en
 * el campo del nombre es peor que dejarlo vacío — un campo vacío se ve y se llena, un
 * nombre equivocado se firma en el contrato.
 */
export function looksLikePersonName(value: string): boolean {
  const cleaned = value.trim().replace(/\s+/g, ' ');
  if (cleaned.length < 5 || cleaned.length > 70) return false;
  if (/\d/.test(cleaned)) return false;
  if (!NAME_CHARS.test(cleaned)) return false;

  const words = cleaned.split(' ').filter(Boolean);
  // Un nombre completo trae al menos apellido y nombre.
  if (words.length < 2) return false;
  if (words.some((word) => NON_NAME_WORDS.has(word))) return false;
  // Y al menos una palabra de largo real: "DE LA" solo no es un nombre.
  return words.some((word) => word.length >= 3);
}

/** Las líneas de nombre del INE son sólo letras; sirve para saber dónde cortar. */
const isNameFragment = (line: string) =>
  /^[A-ZÁÉÍÓÚÜÑ][A-ZÁÉÍÓÚÜÑ'.\- ]*$/.test(line.trim()) &&
  line.trim().length >= 2 &&
  !line.trim().split(/\s+/).some((word) => NON_NAME_WORDS.has(word));

/**
 * Nombre desde el texto del frente.
 *
 * El INE moderno imprime el nombre en tres renglones bajo la etiqueta NOMBRE (apellido
 * paterno, apellido materno, nombres); los formatos viejos lo ponen en uno o dos. En vez
 * de tomar ciegamente los 3 siguientes renglones, se avanza mientras cada uno *parezca*
 * un fragmento de nombre y se corta en el primero que no: así una etiqueta o una línea
 * de domicilio que el OCR haya dejado en medio ya no se cuela al campo.
 */
export function extractFullName(rawText: string): string | null {
  const lines = toLines(rawText);
  const labelIdx = lines.findIndex((line) => /\bNOMBRE\b/.test(line));

  const collectFrom = (startIdx: number, sameLineRest = ''): string | null => {
    const fragments: string[] = [];
    // El OCR a veces deja el valor pegado a la etiqueta en el mismo renglón.
    if (sameLineRest && isNameFragment(sameLineRest)) fragments.push(sameLineRest.trim());

    for (let i = startIdx; i < lines.length && fragments.length < 3; i++) {
      if (!isNameFragment(lines[i])) break;
      fragments.push(lines[i].trim());
    }

    if (!fragments.length) return null;
    const candidate = fragments.join(' ').replace(/\s+/g, ' ').trim();
    return looksLikePersonName(candidate) ? candidate : null;
  };

  if (labelIdx !== -1) {
    const rest = lines[labelIdx].split(/\bNOMBRE\b/)[1] ?? '';
    const fromLabel = collectFrom(labelIdx + 1, rest);
    if (fromLabel) return fromLabel;
  }

  // Respaldo estructural para cuando el OCR no leyó la etiqueta "NOMBRE": el nombre es
  // el bloque de renglones de puras letras que está justo antes del domicilio.
  const addressIdx = lines.findIndex((line) => /\bDOMICILIO\b/.test(line));
  if (addressIdx > 0) {
    for (let start = Math.max(0, addressIdx - 3); start < addressIdx; start++) {
      const candidate = collectFrom(start);
      if (candidate) return candidate;
    }
  }

  return null;
}

export type FieldName = 'fullName' | 'curp' | 'birthDate' | 'address' | 'idDocument';

/**
 * `verified`: lo respalda un dígito verificador o coincide en las dos caras.
 * `review`: se leyó, pero nada lo confirma.
 */
export type FieldStatus = 'verified' | 'review';

export interface ParsedIneResult {
  fullName?: string;
  curp?: string;
  birthDate?: string; // ISO yyyy-mm-dd
  address?: string;
  idDocument?: string; // Clave de elector
  ineExpiryDate?: string; // ISO yyyy-mm-dd
  ineCic?: string;
  statuses: Partial<Record<FieldName, FieldStatus>>;
  confidence: 'high' | 'medium' | 'low';
  /** Contradicciones y vigencia vencida, ya redactadas para mostrarse. */
  warnings: string[];
}

export const emptyIneResult: ParsedIneResult = { statuses: {}, confidence: 'low', warnings: [] };

const statusOf = (verified: boolean): FieldStatus => (verified ? 'verified' : 'review');

/** Fusiona las lecturas de ambas caras y comprueba que no se contradigan. */
export function parseIneData(
  ocr: {
    frontText: string;
    backText?: string;
    mrzText?: string;
    mrz?: MrzResult | null;
    curp?: CurpReading | null;
  },
  today = new Date().toLocaleDateString('en-CA'),
): ParsedIneResult {
  const { frontText } = ocr;
  const mrz = ocr.mrz ?? null;
  const warnings: string[] = [];
  const statuses: ParsedIneResult['statuses'] = {};

  const curp = ocr.curp ?? findCurp(`${frontText}\n${ocr.backText ?? ''}\n${ocr.mrzText ?? ''}`);
  const curpBirthDate = curp ? birthDateFromCurp(curp.value) : null;
  const mrzBirthDate = mrz?.birthDate ?? null;
  const isMrzDateVerified = Boolean(mrzBirthDate && mrz?.checksums.birthDate);

  const datesConflict = Boolean(isMrzDateVerified && curpBirthDate && curpBirthDate !== mrzBirthDate);
  if (datesConflict) warnings.push('La fecha de la CURP no coincide con la del reverso. Revisa ambas.');
  const sexConflict = Boolean(isMrzDateVerified && curp && mrz?.sex && curp.value[10] !== mrz.sex);
  if (sexConflict) warnings.push('El sexo de la CURP no coincide con el del reverso. Revisa la CURP.');

  if (curp) statuses.curp = statusOf(curp.verified && !datesConflict && !sexConflict);

  let birthDate: string | null = null;
  if (isMrzDateVerified) birthDate = mrzBirthDate;
  else birthDate = curpBirthDate ?? mrzBirthDate;
  const isBirthDateVerified = !datesConflict && (isMrzDateVerified || Boolean(curp?.verified && curpBirthDate));
  if (birthDate) statuses.birthDate = statusOf(isBirthDateVerified);

  const mrzName = mrz?.fullName ? { fullName: mrz.fullName, truncated: Boolean(mrz.nameTruncated) } : null;
  const name = mergeNames(extractFullName(frontText), mrzName);
  if (name) statuses.fullName = statusOf(name.verified && looksLikePersonName(name.value));

  // La clave de elector no tiene dígito verificador, pero repite la fecha y el sexo.
  const idDocument = extractClaveElector(frontText);
  if (idDocument) {
    const sameDate = parseBirthDigits(idDocument.slice(6, 12)) === birthDate;
    const sameSex = !curp || curp.value[10] === idDocument[14];
    statuses.idDocument = statusOf(isBirthDateVerified && sameDate && sameSex);
  }

  const address = extractAddress(frontText);
  if (address) statuses.address = 'review';

  const ineExpiryDate = (mrz?.checksums.expiryDate && mrz.expiryDate) || extractFrontExpiry(frontText);
  if (ineExpiryDate && ineExpiryDate < today) {
    warnings.push('Esta credencial ya venció. Pide una identificación vigente.');
  }

  const keyStatuses = [statuses.fullName, statuses.curp, statuses.birthDate];
  let confidence: ParsedIneResult['confidence'] = 'low';
  if (keyStatuses.every((status) => status === 'verified')) confidence = 'high';
  else if (Object.keys(statuses).length > 0) confidence = 'medium';

  return {
    fullName: name?.value,
    curp: curp?.value,
    birthDate: birthDate ?? undefined,
    address: address ?? undefined,
    idDocument: idDocument ?? undefined,
    ineExpiryDate: ineExpiryDate || undefined,
    ineCic: mrz?.checksums.documentNumber ? mrz.cic : undefined,
    statuses,
    confidence,
    warnings,
  };
}
