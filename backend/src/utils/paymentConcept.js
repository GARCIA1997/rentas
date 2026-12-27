const monthOf = (date) =>
  new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(date));

/** Qué se está cobrando, como lo leen los recibos y los avisos: "Renta de enero de 2027". */
export const paymentConcept = ({ paymentType, lateFeeForId, settlementId, dueDate }) => {
  if (lateFeeForId) return 'Recargo por mora';
  if (paymentType === 'DEPOSIT') return 'Depósito en garantía';
  if (paymentType === 'EXTRA') return settlementId ? 'Cargo al terminar el contrato' : 'Cargo extra';
  return `Renta de ${monthOf(dueDate)}`;
};

export const receiptFolio = (paymentId) => paymentId.slice(-8).toUpperCase();
