import { todayIso } from './formatDate.ts';

/**
 * Último día de vigencia: la víspera del aniversario, o el último del mes si ese mes no
 * tiene el día. Misma regla que `termEnd` del backend.
 */
export function termEnd(startDate: string, months: number): string {
  const [year, month, day] = startDate.slice(0, 10).split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, day > lastDay ? lastDay : day - 1)).toISOString();
}

/**
 * El contrato de la propiedad que el inquilino ocupa hoy. Al cambiarse puede tener dos activos: el
 * nuevo ya firmado y el que sigue vigente hasta el día del cambio.
 */
export function currentContract<T extends { status: string; startDate: string }>(contracts: T[], today = todayIso()): T | undefined {
  const newestFirst = contracts.filter(({ status }) => status === 'ACTIVE').sort((a, b) => b.startDate.localeCompare(a.startDate));
  return newestFirst.find(({ startDate }) => startDate.slice(0, 10) <= today) ?? newestFirst.at(-1);
}
