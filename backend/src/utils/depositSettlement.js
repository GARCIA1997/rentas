const toCents = (amount) => Math.round(Number(amount) * 100);
const sumCents = (items, key) => items.reduce((sum, item) => sum + toCents(item[key]), 0);

/**
 * Reparte el depósito entre los cargos, en el orden recibido. Lo que sobra se devuelve; lo que
 * no alcanza a cubrir lo sigue debiendo el inquilino. En centavos para que siempre cuadre.
 */
export const settleDeposit = (depositHeld, charges) => {
  let available = toCents(depositHeld);
  const lines = charges.map((charge) => {
    const applied = Math.min(available, toCents(charge.amount));
    available -= applied;
    return { ...charge, amount: toCents(charge.amount) / 100, applied: applied / 100 };
  });
  const applied = sumCents(lines, 'applied');
  return {
    lines,
    applied: applied / 100,
    refund: available / 100,
    remainingDebt: (sumCents(lines, 'amount') - applied) / 100,
  };
};

/** De lo que sobra del depósito, cuánto pasa al de la nueva propiedad y cuánto se devuelve. */
export const splitRefund = (refund, pendingDeposit) => {
  const transferred = Math.min(toCents(refund), toCents(pendingDeposit));
  return { transferred: transferred / 100, refund: (toCents(refund) - transferred) / 100 };
};
