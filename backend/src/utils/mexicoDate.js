export const MEXICO_TZ = 'America/Mexico_City';

const DAY_MS = 24 * 60 * 60 * 1000;

// Las fechas de negocio (vencimientos, fin de contrato) se guardan a medianoche UTC del día
// que representan. Para compararlas contra "hoy" hay que usar el día calendario de México
// llevado a esa misma medianoche UTC, no el instante actual: si no, un pago que vence hoy
// ya aparece vencido.
export const mexicoToday = (now = new Date()) => {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: MEXICO_TZ }).format(now);
  return new Date(`${day}T00:00:00.000Z`);
};

export const addDays = (date, days) => new Date(date.getTime() + days * DAY_MS);

export const mexicoHour = (now = new Date()) =>
  Number(new Intl.DateTimeFormat('en-US', { timeZone: MEXICO_TZ, hour: 'numeric', hourCycle: 'h23' }).format(now));
