// Vigencia real de un contrato activo. Uno con renovación automática que ya rebasó su
// fecha de término sigue prorrogado, así que no tiene fin conocido.
const effectiveEnd = (contract, now) => {
  const end = new Date(contract.endDate);
  return contract.autoRenewal && end < now ? null : end;
};

/**
 * ¿El contrato por firmar se empalma con uno que ya está activo en la misma propiedad?
 *
 * Que uno empiece el mismo día en que termina el otro no cuenta como empalme. La renovación
 * de un contrato prorrogado tampoco: justo viene a sustituir esa prórroga.
 */
export const contractsOverlap = (active, draft, now = new Date()) => {
  const isItsRenewal = draft.previousContractId === active.id;
  const activeEnd = isItsRenewal ? new Date(active.endDate) : effectiveEnd(active, now);
  const draftStart = new Date(draft.startDate);
  const draftEnd = new Date(draft.endDate);

  return (activeEnd === null || draftStart < activeEnd) && new Date(active.startDate) < draftEnd;
};
