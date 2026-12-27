'use client';

import { ReactNode } from 'react';

/** Interruptor de iOS. El área táctil la da la fila que lo contiene. */
export function Switch({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-7 w-16 shrink-0 rounded-full transition-colors duration-200 disabled:opacity-50 before:absolute before:-inset-2 before:content-[''] ${
        checked ? 'bg-accent-fill' : 'bg-neutral/60'
      }`}
    >
      <span
        className={`absolute top-0.5 left-0.5 h-6 w-9 rounded-full bg-white shadow transition-transform duration-200 ${checked ? 'translate-x-6' : ''}`}
      />
    </button>
  );
}

export interface Segment<T extends string> {
  value: T;
  label: string;
  count?: number;
}

export function SegmentedControl<T extends string>({
  segments,
  value,
  onChange,
  label,
  disabled,
}: {
  segments: Segment<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  disabled?: boolean;
}) {
  const index = Math.max(0, segments.findIndex((s) => s.value === value));
  return (
    <div role="group" aria-label={label} className="relative flex h-11 rounded-full bg-fill p-1">
      <span
        aria-hidden
        className="absolute inset-y-1 left-1 rounded-full bg-surface border-[0.5px] border-line shadow-card transition-transform duration-250 ease-out"
        style={{ width: `calc((100% - 0.5rem) / ${segments.length})`, transform: `translateX(${index * 100}%)` }}
      />
      {segments.map((s) => (
        <button
          key={s.value}
          type="button"
          aria-pressed={s.value === value}
          disabled={disabled}
          onClick={() => onChange(s.value)}
          className={`relative flex-1 min-w-0 flex items-center justify-center gap-1 rounded-full px-1 text-[13px] text-heading ${
            s.value === value ? 'font-semibold' : 'font-medium'
          }`}
        >
          <span className="truncate">{s.label}</span>
          {!!s.count && <span className="text-muted font-medium tabular-nums">{s.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Filtros en cápsulas con scroll horizontal, para cuando no caben en un segmentado. */
export function FilterChips<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: Segment<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 py-1">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(o.value)}
            className={`shrink-0 h-9 px-3.5 rounded-full text-[14px] font-medium flex items-center gap-1.5 transition-colors ${
              active ? 'bg-primary text-white' : 'bg-surface text-heading border-[0.5px] border-line'
            }`}
          >
            {o.label}
            {o.count !== undefined && <span className={`tabular-nums ${active ? 'text-white/75' : 'text-muted'}`}>{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function SearchField({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div className="relative" role="search">
      <span className="material-symbols-outlined pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[20px] text-muted">search</span>
      <input
        type="search"
        enterKeyHint="search"
        autoCorrect="off"
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-11 w-full rounded-full bg-fill pl-10 pr-11 text-[17px] text-heading placeholder:text-muted outline-none focus-visible:ring-2 focus-visible:ring-accent"
      />
      {value && (
        <button
          type="button"
          aria-label="Borrar búsqueda"
          onClick={() => onChange('')}
          className="absolute right-0 top-0 h-11 w-11 flex items-center justify-center text-muted"
        >
          <span className="material-symbols-outlined fill text-[20px]">cancel</span>
        </button>
      )}
    </div>
  );
}

/** Marcador de carga con la forma de una lista: evita el salto de contenido. */
export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Cargando" className="rounded-xl bg-surface overflow-hidden divide-y divide-line">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 p-4 animate-pulse">
          <div className="h-10 w-10 rounded-full bg-fill shrink-0" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-1/2 rounded-full bg-fill" />
            <div className="h-3 w-3/4 rounded-full bg-fill" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ icon, title, children }: { icon: string; title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl bg-surface px-6 py-10 text-center">
      <span className="material-symbols-outlined text-[40px] text-muted">{icon}</span>
      <p className="mt-2 text-[17px] font-semibold text-heading">{title}</p>
      {children && <div className="mt-1 text-[15px] leading-5 text-muted">{children}</div>}
    </div>
  );
}
