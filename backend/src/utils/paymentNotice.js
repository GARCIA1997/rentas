import { addDays } from './mexicoDate.js';

// Qué pagos se avisan y en qué momento. Lo comparten el push y WhatsApp.

const UPCOMING_DAYS = 3;
// Acota el vencido para que encender los avisos, o guardar la copia firmada de un contrato que ya
// corría, no cobre de golpe toda la deuda vieja.
const OVERDUE_DAYS = 7;

/**
 * Filtro de contratos con firmas a la vista. `signedAt` no basta: un contrato se puede marcar como
 * firmado sin estarlo, y a ese inquilino no se le avisa nada.
 */
export const hasSignedCopy = { signedCopy: { isNot: null } };

export const payableNow = (today) => ({
  status: { not: 'PAID' },
  dueDate: { gte: addDays(today, -OVERDUE_DAYS), lt: addDays(today, UPCOMING_DAYS + 1) },
  // Cancelar conserva las rentas con abonos, pero ya no se cobran.
  contract: { status: { in: ['ACTIVE', 'EXPIRED'] }, ...hasSignedCopy },
});

/** 'upcoming', 'due' (vence hoy) u 'overdue'. */
export const noticeStage = ({ dueDate }, today) => {
  const difference = new Date(dueDate).getTime() - today.getTime();
  if (difference === 0) return 'due';
  return difference > 0 ? 'upcoming' : 'overdue';
};
