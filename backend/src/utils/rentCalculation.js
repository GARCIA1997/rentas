import { addMonths } from './contractTerm.js';
import { mexicoToday } from './mexicoDate.js';

export const RENEWAL_WINDOW_MONTHS = 2;

// Calculate suggested rent with 7% increase, rounded up to nearest 10
export const calculateSuggestedRent = (currentRent) => {
  const increased = Number(currentRent) * 1.07;
  // Round up to nearest 10
  return Math.ceil(increased / 10) * 10;
};

// Get the next occurrence of a given day of month after a reference date
// Used to calculate first payment date for renewed contracts
export const getNextPaymentDateFromDay = (referenceDate, paymentDay) => {
  const ref = new Date(referenceDate);
  const nextMonth = new Date(ref);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  nextMonth.setUTCDate(Math.min(paymentDay, 28)); // Cap at 28 to avoid month-end issues
  return nextMonth;
};

// Se puede renovar un contrato activo desde dos meses antes de su término y hasta ese día.
export const isContractRenewalEligible = ({ status, endDate }, today = mexicoToday()) => {
  const end = new Date(endDate);
  return status === 'ACTIVE' && end >= today && end <= addMonths(today, RENEWAL_WINDOW_MONTHS);
};
