/** Avisos legales del contrato. Informan, no impiden guardarlo. */
export function LegalWarnings({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null;
  return (
    <section role="status" className="flex items-start gap-3 rounded-xl bg-warning/12 px-4 py-3 text-warning">
      <span aria-hidden className="material-symbols-outlined fill text-[22px]">
        warning
      </span>
      <div className="min-w-0 space-y-1.5 text-[15px] leading-5">
        <h2 className="font-semibold">Revisa antes de firmar</h2>
        {warnings.map((warning) => (
          <p key={warning}>{warning}</p>
        ))}
      </div>
    </section>
  );
}
