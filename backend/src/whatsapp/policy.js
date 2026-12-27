import { mexicoHour } from '../utils/mexicoDate.js';

// Reglas de envío. Existen para no parecer spam: WhatsApp puede bloquear el número.
export const MAX_ATTEMPTS = 5;
export const MAX_AGE_HOURS = 72;
export const DAILY_LIMIT = Number(process.env.WHATSAPP_DAILY_LIMIT) || 100;

const FIRST_HOUR = 8;
const LAST_HOUR = 20;
const MIN_GAP_MS = 8_000;
const MAX_GAP_MS = 20_000;

export const isWithinSendingHours = (now = new Date()) => {
  const hour = mexicoHour(now);
  return hour >= FIRST_HOUR && hour < LAST_HOUR;
};

export const randomGapMs = () => MIN_GAP_MS + Math.floor(Math.random() * (MAX_GAP_MS - MIN_GAP_MS));

// 1, 5, 25 y 125 minutos.
export const retryDelayMs = (attempts) => 60_000 * 5 ** (attempts - 1);

export const isExpired = (queuedAt, now = new Date()) =>
  now.getTime() - new Date(queuedAt).getTime() > MAX_AGE_HOURS * 60 * 60 * 1000;
