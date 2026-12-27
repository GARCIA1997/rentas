'use client';

import {
  createContext,
  FormEvent,
  InputHTMLAttributes,
  KeyboardEvent,
  ReactNode,
  RefObject,
  TextareaHTMLAttributes,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import Link from 'next/link';
import { ApiError } from '@/lib/apiError';
import { formatDate } from '@/lib/formatDate';
import { cleanAmount, formatMoney, groupAmount } from '@/lib/formatMoney';
import { Switch } from './Controls';

// Formularios en lista agrupada, como Ajustes de iOS: etiqueta a la izquierda y valor a la
// derecha en la misma fila. Los campos van a 17px: por debajo de 16px Safari hace zoom al
// enfocar, y por eso la app tenía bloqueado el zoom del usuario.

const row = 'flex min-h-13 items-center gap-3 px-4';
const control = 'min-w-0 bg-transparent text-[17px] leading-[22px] text-heading placeholder:text-muted/70 outline-none';

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const FormContext = createContext<{ errors: Record<string, string>; clearError: (name: string) => void }>({
  errors: {},
  clearError: () => {},
});

const controlsOf = (form: HTMLFormElement) =>
  [...form.elements].filter((el): el is Control => el.matches('input, select, textarea') && !(el as Control).disabled);

const opensKeyboard = (el: Control) =>
  el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !['date', 'file', 'checkbox', 'radio'].includes(el.type));

const describeLimit = (el: HTMLInputElement, limit: string) => (el.type === 'date' ? formatDate(limit) : limit);

function describeProblem(el: Control): string | null {
  const { validity } = el;
  if (el.required && !el.value.trim()) return el instanceof HTMLSelectElement ? 'Elige una opción.' : 'Falta este dato.';
  if (validity.valid) return null;
  if (validity.customError) return el.validationMessage;
  if (el instanceof HTMLInputElement) {
    if (validity.typeMismatch) return 'Escribe un correo válido.';
    if (validity.tooShort) return `Usa al menos ${el.minLength} caracteres.`;
    if (validity.rangeUnderflow) return `No puede ser menor a ${describeLimit(el, el.min)}.`;
    if (validity.rangeOverflow) return `No puede ser ${el.type === 'date' ? 'posterior' : 'mayor'} a ${describeLimit(el, el.max)}.`;
  }
  return 'Revisa este dato.';
}

/**
 * Formulario con el error bajo cada campo. Las reglas son los atributos nativos (`required`,
 * `min`, `type`…) más el `validate` del campo; al fallar enfoca el primero equivocado. Si
 * `onSubmit` lanza, el error del servidor va al campo con ese `name` o, si no hay, arriba.
 */
export function Form({
  id,
  onSubmit,
  className = 'space-y-6',
  children,
}: {
  id?: string;
  onSubmit: () => Promise<unknown> | void;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');

  // Tecla del teclado: "siguiente" mientras haya otro campo de texto; en el último, "ir".
  useEffect(() => {
    if (!ref.current) return;
    const controls = controlsOf(ref.current);
    controls.forEach((el, i) => {
      if (!(el instanceof HTMLInputElement) || !opensKeyboard(el)) return;
      const rest = controls.slice(i + 1);
      el.enterKeyHint = rest.some(opensKeyboard) ? 'next' : rest.length ? 'done' : 'go';
    });
  });

  const showErrors = (found: Record<string, string>, form: HTMLFormElement) => {
    setErrors(found);
    const first = controlsOf(form).find((el) => found[el.name]);
    first?.focus({ preventScroll: true });
    first?.scrollIntoView({ block: 'center' });
    return Boolean(first);
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    setFormError('');
    const found: Record<string, string> = {};
    for (const el of controlsOf(form)) {
      const problem = describeProblem(el);
      if (problem) found[el.name] = problem;
    }
    if (showErrors(found, form)) return;
    try {
      await onSubmit();
    } catch (err) {
      if (err instanceof ApiError && showErrors(err.fields, form)) return;
      setFormError(err instanceof Error ? err.message : 'No se pudo guardar. Intenta de nuevo.');
    }
  };

  // En el teléfono, la tecla de avanzar pasa al siguiente campo en vez de enviar a medias.
  const handleKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    const target = e.target as Control;
    if (e.key !== 'Enter' || !(target instanceof HTMLInputElement) || !window.matchMedia('(pointer: coarse)').matches) return;
    const controls = controlsOf(e.currentTarget);
    const rest = controls.slice(controls.indexOf(target) + 1);
    if (!rest.length) return;
    e.preventDefault();
    const next = rest.find(opensKeyboard);
    if (next) next.focus();
    else target.blur();
  };

  const clearError = (name: string) => setErrors((current) => ({ ...current, [name]: '' }));

  return (
    <FormContext value={{ errors, clearError }}>
      <form ref={ref} id={id} noValidate onSubmit={handleSubmit} onKeyDown={handleKeyDown} className={className}>
        {formError && <FormError isScrolledTo>{formError}</FormError>}
        {children}
      </form>
    </FormContext>
  );
}

/** Conecta un campo con el `Form` que lo contiene: su error, su regla propia y sus atributos. */
function useField<T extends Control>(name: string | undefined, problem = '') {
  const id = useId();
  const key = name ?? id;
  const ref = useRef<T>(null);
  const { errors, clearError } = useContext(FormContext);
  const error = errors[key];

  useEffect(() => ref.current?.setCustomValidity(problem), [problem]);

  return {
    error: error && (
      <p id={`${id}-error`} role="alert" className="px-4 pb-3 text-[13px] leading-[18px] text-danger">
        {error}
      </p>
    ),
    clear: () => error && clearError(key),
    control: {
      ref: ref as RefObject<T>,
      name: key,
      'aria-invalid': error ? true : undefined,
      'aria-describedby': error ? `${id}-error` : undefined,
    },
  };
}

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

/** Regla propia de un campo ya lleno: devuelve el mensaje, o nada si está bien. */
type Validate = (value: string) => string | undefined;

export function TextField({
  label,
  value,
  onChange,
  prefix,
  suffix,
  badge,
  accessory,
  validate,
  name,
  ...input
}: NativeInput & {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  prefix?: string;
  suffix?: string;
  badge?: ReactNode;
  /** Botón al final de la fila, fuera de la etiqueta. */
  accessory?: ReactNode;
  validate?: Validate;
}) {
  const field = useField<HTMLInputElement>(name, value === '' ? '' : validate?.(String(value)));
  return (
    <div className="focus-within:bg-accent/10">
      <div className="flex items-center">
        <label className={`${row} min-w-0 flex-1`}>
          <span className={`shrink-0 max-w-[55%] text-[17px] leading-[22px] ${field.error ? 'text-danger' : 'text-heading'}`}>
            {label}
            {badge}
          </span>
          <span className="flex min-w-0 flex-1 items-center justify-end gap-1 text-[17px] text-muted">
            {prefix}
            <input
              {...input}
              {...field.control}
              value={value}
              onChange={(e) => {
                field.clear();
                onChange(e.target.value);
              }}
              className={`${control} h-13 text-right ${prefix ? 'field-sizing-content min-w-4' : input.type === 'date' ? 'min-w-32' : 'flex-1'}`}
            />
            {suffix}
          </span>
        </label>
        {accessory}
      </div>
      {field.error}
    </div>
  );
}

export function PasswordField(props: Omit<Parameters<typeof TextField>[0], 'type' | 'accessory'>) {
  const [isVisible, setIsVisible] = useState(false);
  return (
    <TextField
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      {...props}
      type={isVisible ? 'text' : 'password'}
      accessory={
        <button
          type="button"
          onClick={() => setIsVisible((v) => !v)}
          aria-label={isVisible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          className="flex h-13 w-12 shrink-0 items-center justify-center text-muted active:bg-fill"
        >
          <span className="material-symbols-outlined text-[22px]">{isVisible ? 'visibility_off' : 'visibility'}</span>
        </button>
      }
    />
  );
}

/**
 * Monto en pesos con separador de miles. Es de texto y no `number` porque ése no admite
 * comas al pegar ni al mostrar, y cambia de valor con la rueda del ratón.
 */
export function MoneyField({
  value,
  onChange,
  min = 0,
  max,
  ...props
}: Omit<Parameters<typeof TextField>[0], 'type' | 'prefix' | 'suffix' | 'inputMode' | 'validate' | 'step' | 'onBlur'>) {
  // Lo tecleado tal cual ("12."), que se perdería si quien usa el campo guarda un número.
  const [draft, setDraft] = useState<string | null>(null);
  const isDraftCurrent = draft !== null && Number(draft) === Number(value);
  // Al enfocar no se reescribe: se perdería la selección y lo tecleado se sumaría al monto.
  const shown = isDraftCurrent ? draft : groupAmount(value);

  return (
    <TextField
      placeholder="0"
      autoComplete="off"
      {...props}
      type="text"
      inputMode="decimal"
      prefix="$"
      value={shown}
      onBlur={() => setDraft(null)}
      onChange={(next) => {
        const amount = cleanAmount(next, shown);
        setDraft(amount);
        onChange(amount);
      }}
      validate={() => {
        const amount = Number(value);
        if (amount < Number(min)) return Number(min) <= 0.01 ? 'Debe ser mayor a cero.' : `El mínimo es ${formatMoney(min)}.`;
        if (max !== undefined && amount > Number(max)) return `El máximo es ${formatMoney(max)}.`;
      }}
    />
  );
}

/** Sin `maxLength`: recortaría un número pegado con guiones antes de limpiarlo. */
export function PhoneField(props: Omit<Parameters<typeof TextField>[0], 'type' | 'inputMode' | 'maxLength' | 'validate'>) {
  return (
    <TextField
      placeholder="10 dígitos"
      autoComplete="off"
      {...props}
      type="tel"
      inputMode="numeric"
      validate={(v) => (v.length === 10 ? undefined : `Faltan dígitos: van ${v.length} de 10.`)}
      onChange={(v) => {
        const digits = v.replace(/\D/g, '');
        // Los contactos suelen copiarse con la lada del país: +52 312…
        props.onChange((digits.length > 10 ? digits.replace(/^521?(?=\d{10})/, '') : digits).slice(0, 10));
      }}
    />
  );
}

export function TextAreaField({
  label,
  value,
  onChange,
  hideLabel = false,
  badge,
  validate,
  name,
  ...textarea
}: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange' | 'value' | 'className'> & {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hideLabel?: boolean;
  badge?: ReactNode;
  validate?: Validate;
}) {
  const field = useField<HTMLTextAreaElement>(name, value && validate?.(value));
  return (
    <div className="focus-within:bg-accent/10">
      <label className="block px-4 py-3.5">
        <span className={hideLabel ? 'sr-only' : `mb-1 block text-[13px] ${field.error ? 'text-danger' : 'text-muted'}`}>
          {label}
          {badge}
        </span>
        <textarea
          rows={2}
          {...textarea}
          {...field.control}
          value={value}
          onChange={(e) => {
            field.clear();
            onChange(e.target.value);
          }}
          className={`${control} block w-full resize-none field-sizing-content`}
        />
      </label>
      {field.error}
    </div>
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
  name,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
  required?: boolean;
  name?: string;
}) {
  const field = useField<HTMLSelectElement>(name);
  return (
    <div className="focus-within:bg-accent/10">
      <label className={`${row} relative`}>
        <span className={`shrink-0 max-w-[50%] text-[17px] leading-[22px] ${field.error ? 'text-danger' : 'text-heading'}`}>{label}</span>
        <select
          {...field.control}
          value={value}
          onChange={(e) => {
            field.clear();
            onChange(e.target.value);
          }}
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
      {field.error}
    </div>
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

const scrollToError = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' });

export function FormError({ children, isScrolledTo = false }: { children?: ReactNode; isScrolledTo?: boolean }) {
  if (!children) return null;
  return (
    <p
      role="alert"
      // El error va arriba y el botón puede estar al pie: sin esto no se vería al fallar.
      ref={isScrolledTo ? scrollToError : undefined}
      className="flex items-start gap-2 rounded-xl bg-danger/10 px-4 py-3 text-[15px] leading-5 text-danger"
    >
      <span className="material-symbols-outlined text-[20px]">error</span>
      {children}
    </p>
  );
}

/** id estable para enlazar un <form> con el botón de confirmar de su hoja. */
export const useFormId = () => useId();
