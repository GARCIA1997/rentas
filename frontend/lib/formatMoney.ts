/** "$5,000" o "$5,000.50": los centavos sólo se muestran cuando existen. */
export const formatMoney = (amount: number | string) => {
  const value = Number(amount);
  return `$${value.toLocaleString('es-MX', { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 })}`;
};
