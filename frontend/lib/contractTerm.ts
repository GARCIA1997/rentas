/**
 * Último día de vigencia: la víspera del aniversario, o el último del mes si ese mes no
 * tiene el día. Misma regla que `termEnd` del backend.
 */
export function termEnd(startDate: string, months: number): string {
  const [year, month, day] = startDate.slice(0, 10).split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, day > lastDay ? lastDay : day - 1)).toISOString();
}
