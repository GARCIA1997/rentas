import { addDays } from './mexicoDate.js';

const toCents = (value) => Math.round(Number(value) * 100);

// Suma meses sin desbordar: 31 de enero + 1 mes es 28 de febrero, no 3 de marzo.
const addMonths = (date, months) => {
  const result = new Date(date);
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
};

const startOfDay = (date) => {
  const day = new Date(date);
  day.setUTCHours(0, 0, 0, 0);
  return day;
};

/**
 * Recargo por mora según la cláusula del contrato: un porcentaje del monto adeudado por
 * cada mes o fracción de retraso. Cada mes se cobra sobre lo que seguía debiéndose al
 * empezar ese mes, así que un abono baja el recargo de los meses siguientes. El total nunca
 * supera la renta: la cláusula lo pacta así, porque una pena convencional no puede exceder la
 * obligación principal (Código Civil de Colima, art. 1734).
 *
 * `until` es el día en que se liquidó, o hoy si sigue pendiente. Devuelve null si no aplica.
 */
export const calculateLateFee = ({ amountDue, dueDate, transactions = [], percentage, until }) => {
  const rate = Number(percentage);
  if (!(rate > 0)) return null;

  const due = startOfDay(dueDate);
  const end = startOfDay(until);
  if (end <= due) return null;

  let months = 0;
  let baseCents = 0;
  for (let start = due; start < end; start = addMonths(due, months)) {
    const nextDay = addDays(start, 1);
    const paidCents = transactions
      .filter((transaction) => new Date(transaction.paidAt) < nextDay)
      .reduce((sum, transaction) => sum + toCents(transaction.amount), 0);
    baseCents += Math.max(0, toCents(amountDue) - paidCents);
    months += 1;
  }

  const amount = Math.min(Math.round((baseCents * rate) / 100), toCents(amountDue)) / 100;
  return amount > 0 ? { amount, months, percentage: rate } : null;
};
