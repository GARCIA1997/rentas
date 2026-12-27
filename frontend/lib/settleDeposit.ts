const toCents = (amount: number | string) => Math.round(Number(amount) * 100);

/** Resultado de restar los cargos al depósito, en centavos para que cuadre con el servidor. */
export const settleDeposit = (depositHeld: number | string, charges: { amount: number | string }[]) => {
  const balance = toCents(depositHeld) - charges.reduce((sum, { amount }) => sum + toCents(amount), 0);
  return { refund: Math.max(balance, 0) / 100, remainingDebt: Math.max(-balance, 0) / 100 };
};
