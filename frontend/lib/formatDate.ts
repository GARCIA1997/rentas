// "1 jun 2026" en vez de "1/6/2026": el formato numérico se confunde fácil entre
// día/mes. UTC porque las fechas de pago/contrato se guardan a medianoche UTC.
export function formatDate(isoDate: string): string {
  return new Date(isoDate)
    .toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    .replace('.', '');
}

/** Día de un instante (no de una fecha de calendario) en México, como el vencimiento de un enlace. */
export const formatMexicoDay = (moment: string) =>
  formatDate(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date(moment)));

/** Día de hoy en México como YYYY-MM-DD, sin importar la zona del dispositivo. */
export const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());

/** Días de calendario que faltan para una fecha guardada a medianoche UTC; negativo si ya pasó. */
export const daysUntil = (isoDate: string) =>
  Math.round((Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`) - Date.parse(`${todayIso()}T00:00:00Z`)) / 86_400_000);
