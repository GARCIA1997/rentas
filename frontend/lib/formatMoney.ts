/** "$5,000", "-$850" o "$5,000.50": los centavos sólo se muestran cuando existen. */
export const formatMoney = (amount: number | string) => {
  const value = Number(amount);
  return `${value < 0 ? '-' : ''}$${Math.abs(value).toLocaleString('es-MX', { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 })}`;
};

/**
 * Lo que el usuario teclea o pega en un campo de monto, a "6500.50". Una coma tecleada al
 * final es el punto decimal (algunos teclados de iOS sólo traen coma); las demás son de miles.
 */
export const cleanAmount = (next: string, previous = '') => {
  const text = next === `${previous},` && !previous.includes('.') ? `${previous}.` : next;
  const [integer, ...decimals] = text.replace(/[^\d.]/g, '').split('.');
  return decimals.length ? `${integer || '0'}.${decimals.join('').slice(0, 2)}` : integer;
};

/** "6500" → "6,500", para leer el monto cuando el campo no tiene el foco. */
export const groupAmount = (amount: number | string) => (amount === '' ? '' : formatMoney(amount).replace('$', ''));
