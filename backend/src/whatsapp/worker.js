import { mexicoToday } from '../utils/mexicoDate.js';
import { closeBrowser } from '../services/pdfService.js';
import { deliver } from './deliver.js';
import * as outbox from './outbox.js';
import { DAILY_LIMIT, isWithinSendingHours, randomGapMs } from './policy.js';
import { getSession } from './session.js';

const IDLE_MS = 5_000;

// Salen a cualquier hora y antes que lo demás: hay alguien esperándolos frente a la pantalla.
const URGENT = ['TEST', 'SIGNATURE_CODE'];

// La medianoche de México va seis horas detrás de la UTC que devuelve mexicoToday().
const startOfMexicoDay = () => new Date(mexicoToday().getTime() + 6 * 60 * 60 * 1000);

// Un paso del ciclo: envía a lo sumo un mensaje y dice cuánto esperar antes del siguiente.
export const runOnce = async (provider, { now = new Date(), ...options } = {}) => {
  if (!provider.isReady()) return { result: null, waitMs: IDLE_MS };

  const { enabled } = await getSession();
  const canSendToTenants =
    enabled && isWithinSendingHours(now) && (await outbox.countSentSince(startOfMexicoDay())) < DAILY_LIMIT;

  const message =
    (await outbox.claimNext(enabled ? URGENT : ['TEST'])) ?? (canSendToTenants ? await outbox.claimNext() : null);
  if (!message) {
    // Chromium ocupa más memoria que todo el worker: no se deja abierto sin trabajo.
    await closeBrowser();
    return { result: null, waitMs: IDLE_MS };
  }

  const result = await deliver(message, provider, { now, ...options });
  return { result, waitMs: result === 'CANCELLED' ? 0 : randomGapMs() };
};
