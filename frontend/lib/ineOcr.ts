// Orquestación del OCR del INE con tesseract.js.
//
// El `recognize()` de una línea que había antes usaba TODO por defecto: PSM AUTO,
// sin DPI declarado, sin whitelist, sobre la foto cruda completa. Con eso Tesseract
// intenta primero segmentar la página (falla, porque una credencial no es una página),
// y acaba leyendo el fondo. De ahí el "no lee nada".
//
// Lo que cambia aquí:
//   1. Se le pasa la credencial YA recortada, girada, escalada y binarizada.
//   2. PSM SINGLE_BLOCK: "esto es un bloque de texto", no "descubre el layout".
//   3. user_defined_dpi=300: sin esto Tesseract asume un DPI bajo y escoge mal la escala.
//   4. Pasada aparte para el MRZ, con whitelist del alfabeto MRZ.
//   5. Varias pasadas y se escoge la mejor por confianza y campos hallados.

import type { Worker } from 'tesseract.js';
import { cropBand, decodeImage, preprocessForOcr, type Roi } from './imagePreprocess';
import { findCurp, type CurpReading } from './curp';
import { extractMrzData, type MrzResult } from './mrzParser';

export type Rotation = 0 | 90 | -90 | 180;

export interface IneCapture {
  blob: Blob;
  /** Recorte del marco guía, en coordenadas normalizadas del frame de video. */
  roi?: Roi;
  /** Giro necesario para dejar el texto horizontal (el marco guía es vertical). */
  rotateDeg?: Rotation;
}

export interface IneOcrResult {
  frontText: string;
  backText: string;
  mrzText: string;
  mrz: MrzResult | null;
  curp: CurpReading | null;
  meanConfidence: number;
  /** Giro con el que se leyó cada lado; null si no se leyó lo suficiente para saberlo. */
  frontRotation: Rotation | null;
  backRotation: Rotation | null;
}

export type OcrProgressHandler = (message: string, progress: number) => void;

/** El MRZ vive en la franja inferior del reverso; se recorta con holgura. */
const MRZ_BAND = { from: 0.55, to: 1 };
const MRZ_WHITELIST = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<';
const COMMON_PARAMS = { user_defined_dpi: '300', preserve_interword_spaces: '1', tessedit_char_whitelist: '' };
/** Debajo de este puntaje se asume que la credencial está girada y se prueba otro giro. */
const ROTATION_RETRY_SCORE = 25;

/** Mensajes en español para los estados internos de tesseract.js. */
const STATUS_LABELS: Record<string, string> = {
  'loading tesseract core': 'Cargando motor de lectura...',
  'initializing tesseract': 'Iniciando motor...',
  'loading language traineddata': 'Descargando modelo de español...',
  'initializing api': 'Preparando lector...',
  'recognizing text': 'Leyendo credencial...',
};

/**
 * Puntúa un texto OCR por cuánta información útil del INE contiene.
 * Sirve para elegir entre pasadas: la confianza que reporta Tesseract sube con
 * texto basura "bien leído", así que sola no basta como criterio.
 */
function scoreIneText(text: string): number {
  const upper = text.toUpperCase();
  let score = 0;

  const curp = findCurp(upper);
  if (curp) score += curp.verified ? 60 : 40;
  if (/[A-Z]{6}\d{8}[HM]\d{3}/.test(upper.replace(/[^A-Z0-9]/g, ''))) score += 25;
  for (const label of ['NOMBRE', 'DOMICILIO', 'CLAVE DE ELECTOR', 'CURP', 'FECHA DE NACIMIENTO']) {
    if (upper.includes(label)) score += 6;
  }
  // Densidad de letras: penaliza salidas que son casi todo símbolos.
  const letters = (upper.match(/[A-Z]/g) ?? []).length;
  score += Math.min(15, letters / 20);

  return score;
}

interface PassResult {
  text: string;
  confidence: number;
  score: number;
}

async function runPass(
  worker: Worker,
  image: HTMLCanvasElement,
  params: Record<string, string>,
): Promise<PassResult> {
  await worker.setParameters(params);
  const { data } = await worker.recognize(image);
  const text = data.text ?? '';
  return { text, confidence: data.confidence ?? 0, score: scoreIneText(text) };
}

/** Ejecuta una pasada y devuelve null en vez de propagar: una pasada mala no debe tumbar el flujo. */
async function tryPass(
  label: string,
  worker: Worker,
  image: HTMLCanvasElement,
  params: Record<string, string>,
): Promise<PassResult | null> {
  try {
    return await runPass(worker, image, params);
  } catch (error) {
    console.warn(`Pasada OCR "${label}" falló:`, error);
    return null;
  }
}

interface FrontReading {
  texts: string[];
  best: PassResult | null;
  rotation: Rotation;
}

interface BackReading {
  text: string;
  mrzText: string;
  mrz: MrzResult | null;
  confidence: number;
  rotation: Rotation;
}

const byScore = (a: PassResult, b: PassResult) => b.score - a.score || b.confidence - a.confidence;

/**
 * Giros por probar, en orden. En la cámara el marco es vertical, así que el texto sólo puede
 * estar hacia un lado o hacia el otro. Una foto de galería puede venir en cualquiera de los
 * cuatro; se empieza por la derecha y se para en el primero que se lea.
 */
function rotationsToTry(capture: IneCapture, known?: Rotation): Rotation[] {
  const isFromCamera = capture.rotateDeg === 90 || capture.rotateDeg === -90;
  const candidates: Rotation[] = isFromCamera ? [capture.rotateDeg!, capture.rotateDeg === 90 ? -90 : 90] : [0, 90, -90, 180];
  // Si el frente se leyó girado hacia un lado, casi con certeza el reverso se tomó igual.
  return known !== undefined && candidates.includes(known) ? [known, ...candidates.filter((r) => r !== known)] : candidates;
}

async function readFrontSide(
  worker: Worker,
  PSM: typeof import('tesseract.js').PSM,
  front: IneCapture,
  onProgress: OcrProgressHandler,
  isDiscarded: () => boolean,
): Promise<FrontReading> {
  const image = await decodeImage(front.blob);
  const passes: PassResult[] = [];
  let best: PassResult | null = null;
  const rotations = rotationsToTry(front);
  let rotation = rotations[0];

  for (const candidate of rotations) {
    if (isDiscarded()) break;
    if (candidate !== rotations[0]) onProgress('Ajustando orientación...', 0.45);
    const canvas = await preprocessForOcr(image, { roi: front.roi, rotateDeg: candidate, binarize: true });
    const pass = await tryPass('frente/binaria', worker, canvas, { ...COMMON_PARAMS, tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
    if (!pass) continue;
    passes.push(pass);
    if (!best || pass.score > best.score) {
      best = pass;
      rotation = candidate;
    }
    if (pass.score >= ROTATION_RETRY_SCORE) break;
  }

  // Segunda lectura sólo en gris, ya con el giro correcto: rescata credenciales muy tenues,
  // donde el umbral se come el texto.
  if (!isDiscarded()) {
    const gray = await preprocessForOcr(image, { roi: front.roi, rotateDeg: rotation, binarize: false });
    const grayPass = await tryPass('frente/gris-disperso', worker, gray, { ...COMMON_PARAMS, tessedit_pageseg_mode: PSM.SPARSE_TEXT });
    if (grayPass) passes.push(grayPass);
  }

  return { texts: passes.map((pass) => pass.text), best: [...passes].sort(byScore)[0] ?? null, rotation };
}

async function readBackSide(
  worker: Worker,
  PSM: typeof import('tesseract.js').PSM,
  back: IneCapture,
  frontRotation: Rotation,
  onProgress: OcrProgressHandler,
): Promise<BackReading> {
  const image = await decodeImage(back.blob);
  const readings: BackReading[] = [];

  for (const rotation of rotationsToTry(back, frontRotation)) {
    onProgress(readings.length ? 'Ajustando orientación...' : 'Leyendo zona MRZ...', 0.6);
    // El MRZ es texto chico: se le da más resolución que al frente.
    const canvas = await preprocessForOcr(image, { roi: back.roi, rotateDeg: rotation, binarize: true, targetLongEdge: 2600 });

    // Pasada dedicada al MRZ: sólo la franja inferior y sólo su alfabeto. La whitelist es lo
    // que más ayuda: le quita a Tesseract la opción de "leer" acentos, comas o minúsculas.
    const mrzPass = await tryPass('reverso/mrz', worker, cropBand(canvas, MRZ_BAND.from, MRZ_BAND.to), {
      user_defined_dpi: '300',
      preserve_interword_spaces: '0',
      tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
      tessedit_char_whitelist: MRZ_WHITELIST,
    });
    const mrzText = mrzPass?.text ?? '';
    const mrz = extractMrzData(mrzText);

    // La pasada completa sólo hace falta si la franja no dio el MRZ: en una credencial
    // encuadrada con margen, las líneas pueden quedar más arriba.
    const fullPass = mrz
      ? null
      : await tryPass('reverso/completo', worker, canvas, { ...COMMON_PARAMS, tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
    const text = fullPass?.text ?? '';
    const reading = { text, mrzText, mrz: mrz ?? extractMrzData(text), confidence: (fullPass ?? mrzPass)?.confidence ?? 0, rotation };
    if (reading.mrz) return reading;
    readings.push(reading);
  }
  return readings.sort((a, b) => b.confidence - a.confidence)[0];
}

/**
 * Lector de una credencial. Es una sesión y no una sola llamada para que el motor cargue
 * mientras se encuadra y el frente se lea mientras se toma el reverso.
 */
export class IneReader {
  private readonly engine: Promise<{ worker: Worker; PSM: typeof import('tesseract.js').PSM }>;
  private front: { capture: IneCapture; reading: Promise<FrontReading> } | null = null;
  private onProgress: OcrProgressHandler = () => {};
  private baseProgress = 0;

  constructor() {
    this.engine = import('tesseract.js').then(async ({ createWorker, PSM, OEM }) => ({
      PSM,
      worker: await createWorker(['spa'], OEM.LSTM_ONLY, {
        logger: ({ status, progress }) =>
          this.onProgress(STATUS_LABELS[status] ?? 'Procesando...', Math.min(0.95, this.baseProgress + progress * 0.15)),
      }),
    }));
    // Si falla, el error sale en `read`; aquí sólo se evita el aviso de promesa sin atender.
    this.engine.catch(() => {});
  }

  /** Empieza a leer el frente en segundo plano. Repetir la foto descarta la lectura anterior. */
  prepareFront(capture: IneCapture): Promise<FrontReading> {
    if (this.front?.capture.blob === capture.blob) return this.front.reading;
    // El motor es uno solo: dos lecturas a la vez se cambiarían los parámetros entre sí.
    const previous = this.front?.reading.catch(() => null);
    const reading = Promise.all([this.engine, previous]).then(([{ worker, PSM }]) =>
      readFrontSide(
        worker,
        PSM,
        capture,
        (message, progress) => this.onProgress(message, progress),
        () => this.front?.capture !== capture,
      ),
    );
    reading.catch(() => {});
    this.front = { capture, reading };
    return reading;
  }

  async read(front: IneCapture, back: IneCapture | null, onProgress: OcrProgressHandler = () => {}): Promise<IneOcrResult> {
    this.onProgress = onProgress;
    this.baseProgress = 0.2;
    onProgress('Leyendo frente del INE...', 0.2);
    const frontReading = await this.prepareFront(front);

    let backReading: BackReading | null = null;
    if (back) {
      this.baseProgress = 0.55;
      onProgress('Leyendo reverso del INE...', 0.55);
      const { worker, PSM } = await this.engine;
      backReading = await readBackSide(worker, PSM, back, frontReading.rotation, onProgress);
    }

    onProgress('Interpretando datos...', 0.95);
    const backText = backReading?.text ?? '';
    const mrzText = backReading?.mrzText ?? '';
    // Se busca en todas las pasadas, no sólo en la mejor: con el dígito verificador se sabe
    // cuál lectura es la buena.
    const curp = findCurp([...frontReading.texts, backText, mrzText].join('\n'));
    const confidences = [frontReading.best?.confidence ?? 0, backReading?.confidence ?? 0].filter((value) => value > 0);
    return {
      frontText: frontReading.best?.text ?? '',
      backText,
      mrzText,
      mrz: backReading?.mrz ?? null,
      curp,
      frontRotation: (frontReading.best?.score ?? 0) >= ROTATION_RETRY_SCORE ? frontReading.rotation : null,
      backRotation: backReading?.mrz ? backReading.rotation : null,
      meanConfidence: confidences.length ? confidences.reduce((sum, value) => sum + value, 0) / confidences.length : 0,
    };
  }

  /** Sin esto quedan vivos un Web Worker y el WASM cargado. */
  dispose() {
    this.front = null;
    this.onProgress = () => {};
    this.engine.then(({ worker }) => worker.terminate()).catch(() => {});
  }
}
