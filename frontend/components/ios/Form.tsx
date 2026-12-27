'use client';

import { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes, useId } from 'react';
import Link from 'next/link';
import { Switch } from './Controls';

// Formularios en lista agrupada, como Ajustes de iOS: etiqueta a la izquierda y valor a la
// derecha en la misma fila. Los campos van a 17px: por debajo de 16px Safari hace zoom al
// enfocar, y por eso la app tenía bloqueado el zoom del usuario.

const row = 'flex min-h-13 items-center gap-3 px-4';
const control = 'min-w-0 bg-transparent text-[17px] leading-[22px] text-heading placeholder:text-muted/70 outline-none';

export function FormSection({ title, footer, children }: { title?: string; footer?: ReactNode; children: ReactNode }) {
  return (
    <section>
      {title && <h3 className="px-4 pb-1.5 text-[15px] font-semibold text-subtle">{title}</h3>}
      <div className="overflow-hidden rounded-xl bg-surface divide-y divide-line">{children}</div>
      {footer && <div className="px-4 pt-2 text-[13px] leading-[18px] text-muted">{footer}</div>}
    </section>
  );
}

type NativeInput = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'className' | 'prefix'>;

export function TextField({
  label,
  value,
  onChange,
  prefix,
  suffix,
  badge,
  ...input
}: NativeInput & {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  prefix?: string;
  suffix?: string;
  badge?: ReactNode;
}) {
  return (
    <label className={`${row} focus-within:bg-accent/10`}>
      <span className="shrink-0 max-w-[55%] text-[17px] leading-[22px] text-heading">
        {label}
        {badge}
      </span>
      <span className="flex min-w-0 flex-1 items-center justify-end gap-1 text-[17px] text-muted">
        {prefix}
        <input
          {...input}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={`${control} h-13 text-right ${prefix ? 'field-sizing-content min-w-4' : input.type === 'date' ? 'min-w-32' : 'flex-1'}`}
        />
        {suffix}
      </span>
    </label>
  );
}

/** Monto en pesos: teclado decimal y "$" fijo. */
export function MoneyField(props: Omit<Parameters<typeof TextField>[0], 'type' | 'prefix' | 'suffix' | 'inputMode'>) {
  return <TextField min="0" step="0.01" placeholder="0" {...props} type="number" inputMode="decimal" prefix="$" />;
}

/** Sin `maxLength`: recortaría un número pegado con guiones antes de limpiarlo. */
export function PhoneField(props: Omit<Parameters<typeof TextField>[0], 'type' | 'inputMode' | 'maxLength'>) {
  return (
    <TextField
      placeholder="10 dígitos"
      autoComplete="off"
      {...props}
      type="tel"
      inputMode="numeric"
      onChange={(v) => props.onChange(v.replace(/\D/g, '').slice(0, 10))}
    />
  );
}

export function TextAreaField({
  label,
  value,
  onChange,
  hideLabel = false,
  badge,
  ...textarea
}: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange' | 'value' | 'className'> & {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hideLabel?: boolean;
  badge?: ReactNode;
}) {
  return (
    <label className="block px-4 py-3.5 focus-within:bg-accent/10">
      <span className={hideLabel ? 'sr-only' : 'mb-1 block text-[13px] text-muted'}>
        {label}
        {badge}
      </span>
      <textarea
        rows={2}
        {...textarea}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${control} block w-full resize-none field-sizing-content`}
      />
    </label>
  );
}

/** Selector nativo: en iPhone abre el menú o la rueda del sistema. */
export function SelectField({
  label,
  value,
  onChange,
  options,
  placeholder,
  required,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
  required?: boolean;
}) {
  return (
    <label className={`${row} relative focus-within:bg-accent/10`}>
      <span className="shrink-0 max-w-[50%] text-[17px] leading-[22px] text-heading">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        className="h-13 min-w-0 flex-1 appearance-none bg-transparent pr-6 text-right text-[17px] text-muted outline-none truncate [text-align-last:right]"
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <span className="material-symbols-outlined pointer-events-none absolute right-3 text-[18px] text-muted">unfold_more</span>
    </label>
  );
}

export function SwitchField({
  label,
  detail,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  detail?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className={`${row} py-2`}>
      <div className="min-w-0 flex-1">
        <p className="text-[17px] leading-[22px] text-heading">{label}</p>
        {detail && <p className="text-[13px] leading-[18px] text-muted">{detail}</p>}
      </div>
      <Switch checked={checked} onChange={onChange} disabled={disabled} label={label} />
    </div>
  );
}

/** Opción única con palomita, para elegir entre pocas alternativas con explicación. */
export function ChoiceRow({
  label,
  detail,
  selected,
  onSelect,
  leading,
}: {
  label: string;
  detail?: string;
  selected: boolean;
  onSelect: () => void;
  leading?: ReactNode;
}) {
  return (
    <button type="button" role="radio" aria-checked={selected} onClick={onSelect} className={`${row} w-full py-2.5 text-left active:bg-fill`}>
      {leading}
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] leading-[22px] text-heading">{label}</span>
        {detail && <span className="block text-[13px] leading-[18px] text-muted">{detail}</span>}
      </span>
      <span className={`material-symbols-outlined text-[22px] text-accent ${selected ? '' : 'invisible'}`}>check</span>
    </button>
  );
}

/** Fila que navega o ejecuta una acción. */
export function ListRow({
  icon,
  iconClass = 'bg-primary',
  label,
  detail,
  value,
  href,
  onClick,
  disabled,
  trailingIcon = 'chevron_right',
}: {
  icon?: string;
  iconClass?: string;
  label: string;
  detail?: string;
  value?: ReactNode;
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
  trailingIcon?: string;
}) {
  const className = `${row} w-full py-2 text-left active:bg-fill transition-colors disabled:opacity-50`;
  const content = (
    <>
      {icon && (
        <span className={`h-8 w-8 shrink-0 rounded-md flex items-center justify-center text-white ${iconClass}`}>
          <span className="material-symbols-outlined text-[20px]">{icon}</span>
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] leading-[22px] text-heading">{label}</span>
        {detail && <span className="block text-[13px] leading-[18px] text-muted">{detail}</span>}
      </span>
      {value && <span className="shrink-0 text-[15px] text-muted">{value}</span>}
      <span className="material-symbols-outlined text-[20px] text-muted">{trailingIcon}</span>
    </>
  );
  return href ? (
    <Link href={href} className={className}>
      {content}
    </Link>
  ) : (
    <button type="button" onClick={onClick} disabled={disabled} className={className}>
      {content}
    </button>
  );
}

/** Dato de sólo lectura en la misma retícula que los campos. */
export function ValueRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={`${row} justify-between py-2.5`}>
      <span className="shrink-0 text-[17px] leading-[22px] text-heading">{label}</span>
      <span className="min-w-0 text-right text-[17px] leading-[22px] text-muted break-words">{children}</span>
    </div>
  );
}

export function FormError({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="flex items-start gap-2 rounded-xl bg-danger/10 px-4 py-3 text-[15px] leading-5 text-danger">
      <span className="material-symbols-outlined text-[20px]">error</span>
      {children}
    </p>
  );
}

/** id estable para enlazar un <form> con el botón de confirmar de su hoja. */
export const useFormId = () => useId();
