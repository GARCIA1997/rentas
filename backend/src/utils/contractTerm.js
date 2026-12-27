import { addDays } from './mexicoDate.js';

/** Suma meses sin desbordar: 31 de enero + 1 mes es 28 de febrero, no 3 de marzo. */
export const addMonths = (date, months) => {
  const result = new Date(date);
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
};

/**
 * Último día de vigencia: el previo al aniversario. Doce meses desde el 1 de enero terminan
 * el 31 de diciembre. Si el mes final no tiene ese día, termina el último de ese mes.
 */
export const termEnd = (startDate, months) => {
  const start = new Date(startDate);
  const anniversary = addMonths(start, months);
  return anniversary.getUTCDate() === start.getUTCDate() ? addDays(anniversary, -1) : anniversary;
};

/** Día de pago dentro del mes de `date`. Se topa en 28 para que exista en cualquier mes. */
export const paymentDateIn = (date, paymentDay) =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), Math.min(paymentDay, 28)));
