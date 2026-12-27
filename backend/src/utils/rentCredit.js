import { addMonths } from './contractTerm.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const toCents = (amount) => Math.round(Number(amount) * 100);

/**
 * Parte de las rentas que cubre días posteriores a `moveDate`. La renta número n cubre el mes n
 * del contrato, contado desde su inicio y no desde el día de pago.
 */
export const unusedRent = ({ startDate, monthlyRent, rents, moveDate }) => {
  const months = rents.reduce((sum, { paymentNumber }) => {
    if (!paymentNumber) return sum;
    const start = addMonths(startDate, paymentNumber - 1);
    const end = addMonths(startDate, paymentNumber);
    const unusedDays = Math.max(0, end - Math.max(start, moveDate)) / DAY_MS;
    return sum + unusedDays / ((end - start) / DAY_MS);
  }, 0);
  return Math.round(months * toCents(monthlyRent)) / 100;
};

/**
 * Descuenta el saldo a favor de las primeras rentas. Una que queda cubierta por completo no se
 * genera: un cobro de cero nunca podría liquidarse.
 */
export const applyRentCredit = (payments, credit) => {
  let available = toCents(credit);
  if (available === 0) return payments;

  const charged = [];
  for (const payment of payments) {
    const discount = Math.min(available, toCents(payment.amountDue));
    const amountDue = (toCents(payment.amountDue) - discount) / 100;
    available -= discount;
    if (amountDue === 0) continue;
    charged.push(
      discount > 0
        ? { ...payment, amountDue, notes: `Incluye un descuento de $${(discount / 100).toFixed(2)} por días ya cobrados en la propiedad anterior` }
        : payment
    );
  }
  return charged;
};
