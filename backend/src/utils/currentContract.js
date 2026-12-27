import { mexicoToday } from './mexicoDate.js';

/**
 * De los contratos activos de un inquilino, el de la propiedad que ocupa hoy. Al cambiarse puede
 * tener dos: el nuevo ya firmado y el que sigue vigente hasta el día del cambio.
 */
export const currentContract = (contracts, today = mexicoToday()) => {
  const newestFirst = [...contracts].sort((a, b) => b.startDate - a.startDate);
  return newestFirst.find(({ startDate }) => startDate <= today) ?? newestFirst.at(-1);
};
