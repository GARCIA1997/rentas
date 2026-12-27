import { formatMoney } from '@/lib/formatMoney';

/** Cargo con su importe. A diferencia de `ValueRow`, aquí el concepto es texto libre y es lo que se parte en líneas. */
export function ChargeRow({ concept, amount, detail }: { concept: string; amount: number; detail?: string }) {
  return (
    <div className="flex min-h-13 items-center justify-between gap-3 px-4 py-2.5 text-[17px] leading-[22px]">
      <span className="min-w-0 break-words text-heading">{concept}</span>
      <span className="shrink-0 text-right text-muted tabular-nums">
        {formatMoney(amount)}
        {detail && <span className="block text-[13px]">{detail}</span>}
      </span>
    </div>
  );
}
