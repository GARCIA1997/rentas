// Botones en cápsula de alto táctil (≥44px). Una sola acción principal por pantalla.
const base =
  'min-h-12 px-5 rounded-full text-[17px] font-semibold flex items-center justify-center gap-2 text-center active:scale-[0.98] transition-transform disabled:opacity-40 disabled:active:scale-100';

export const btnPrimary = `${base} bg-accent-fill active:bg-accent-pressed text-white`;
export const btnNeutral = `${base} bg-fill text-heading`;
export const btnDestructive = `${base} bg-danger/10 text-danger`;

/** Variante compacta para acciones dentro de una tarjeta. */
const compact =
  'min-h-11 px-3.5 rounded-full text-[15px] font-semibold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform disabled:opacity-40';

export const btnCompactPrimary = `${compact} bg-accent-fill active:bg-accent-pressed text-white`;
export const btnCompact = `${compact} bg-fill text-heading`;
