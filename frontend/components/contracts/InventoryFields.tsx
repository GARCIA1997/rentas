'use client';

import { useState } from 'react';
import { FurnitureCondition } from '@/lib/api';
import { InventoryRow, newInventoryRow } from '@/lib/contractTerms';
import { formatMoney } from '@/lib/formatMoney';
import { FormSection, ListRow, MoneyField, SelectField, TextField } from '@/components/ios/Form';
import { btnCompact } from '@/components/ios/buttons';
import type { TermsProps } from './ContractFields';

const COMMON_FURNITURE = ['Refrigerador', 'Estufa', 'Lavadora', 'Cama', 'Colchón', 'Sala', 'Comedor', 'Ropero', 'Boiler', 'Aire acondicionado', 'Ventilador', 'Televisión'];
const CONDITIONS: FurnitureCondition[] = ['Nuevo', 'Bueno', 'Regular'];

const describe = ({ quantity, condition, value }: InventoryRow) =>
  [`${quantity || 1} pza.`, condition, value && formatMoney(value)].filter(Boolean).join(' · ');

/** Inventario de muebles: se agregan de un toque y el detalle se edita abriendo cada uno. */
export function InventoryFields({ terms, setTerms }: TermsProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  const { inventory } = terms;

  const setInventory = (update: (rows: InventoryRow[]) => InventoryRow[]) =>
    setTerms((prev) => ({ ...prev, inventory: update(prev.inventory) }));

  const edit = (id: string, changes: Partial<InventoryRow>) =>
    setInventory((rows) => rows.map((row) => (row.id === id ? { ...row, ...changes } : row)));

  const add = (name = '') => {
    const row = newInventoryRow({ name });
    setInventory((rows) => [...rows, row]);
    if (!name) setOpenId(row.id);
  };

  const remove = (id: string) => {
    setInventory((rows) => rows.filter((row) => row.id !== id));
    setOpenId(null);
  };

  const missing = COMMON_FURNITURE.filter((name) => !inventory.some((row) => row.name === name));

  return (
    <div className="space-y-6">
      {inventory.length > 0 && (
        <FormSection title={`Inventario (${inventory.length})`} footer="Toca un mueble para cambiar cantidad, estado o valor. El valor sirve si se pierde o se daña.">
          {inventory.map((row, i) =>
            row.id === openId ? (
              <div key={row.id} className="divide-y divide-line bg-accent/5">
                <TextField
                  label="Mueble"
                  name={`inventory[${i}].name`}
                  autoCapitalize="sentences"
                  autoFocus={!row.name}
                  maxLength={120}
                  value={row.name}
                  onChange={(name) => edit(row.id, { name })}
                  required
                />
                <TextField
                  label="Cantidad"
                  name={`inventory[${i}].quantity`}
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="999"
                  value={row.quantity}
                  onChange={(quantity) => edit(row.id, { quantity })}
                  required
                />
                <SelectField
                  label="Estado"
                  name={`inventory[${i}].condition`}
                  value={row.condition}
                  onChange={(condition) => edit(row.id, { condition: condition as FurnitureCondition })}
                  options={CONDITIONS.map((value) => ({ value, label: value }))}
                />
                <MoneyField
                  label="Valor aproximado"
                  name={`inventory[${i}].value`}
                  placeholder="Opcional"
                  value={row.value}
                  onChange={(value) => edit(row.id, { value })}
                />
                <TextField
                  label="Detalles"
                  name={`inventory[${i}].notes`}
                  placeholder="Marca, color, daños"
                  maxLength={200}
                  value={row.notes}
                  onChange={(notes) => edit(row.id, { notes })}
                />
                <div className="flex justify-between gap-3 px-4 py-3">
                  <button type="button" onClick={() => remove(row.id)} className={`${btnCompact} text-danger`}>
                    Quitar
                  </button>
                  <button type="button" onClick={() => setOpenId(null)} disabled={!row.name.trim()} className={btnCompact}>
                    Listo
                  </button>
                </div>
              </div>
            ) : (
              <ListRow key={row.id} label={row.name || 'Sin nombre'} detail={describe(row)} onClick={() => setOpenId(row.id)} trailingIcon="edit" />
            )
          )}
        </FormSection>
      )}

      <section>
        <h3 className="px-4 pb-1.5 text-[15px] font-semibold text-subtle">Agregar</h3>
        <div className="flex flex-wrap gap-2">
          {missing.map((name) => (
            <button key={name} type="button" onClick={() => add(name)} className={btnCompact}>
              <span aria-hidden className="material-symbols-outlined text-[18px]">
                add
              </span>
              {name}
            </button>
          ))}
          <button type="button" onClick={() => add()} className={`${btnCompact} text-accent`}>
            <span aria-hidden className="material-symbols-outlined text-[18px]">
              edit
            </span>
            Otro
          </button>
        </div>
      </section>
    </div>
  );
}
