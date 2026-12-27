'use client';

import { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { Form, FormSection, MoneyField, SelectField, SwitchField, TextAreaField, TextField, useFormId } from './ios/Form';
import { useAuth } from '@/hooks/useAuth';
import { propertiesApi, Property, PropertyInput, VALID_CITIES } from '@/lib/api';

const emptyForm: PropertyInput = {
  name: '',
  address: '',
  city: VALID_CITIES[0],
  postalCode: '',
  propertyType: 'HOUSE',
  status: 'LIBRE',
  rentalPrice: '' as unknown as string,
  waterIncluded: false,
  bedrooms: null,
  bathrooms: null,
  maintenanceNotes: '',
};

// Campos que el formulario necesita leer/editar. Se acepta este subconjunto (en vez de
// `Property` completo) para que tanto la lista como el perfil de propiedad puedan pasar
// el objeto que ya tengan cargado (`Property` o `PropertyDetail`) sin conversiones.
type EditableProperty = Pick<
  Property,
  | 'id'
  | 'name'
  | 'address'
  | 'city'
  | 'postalCode'
  | 'propertyType'
  | 'status'
  | 'rentalPrice'
  | 'waterIncluded'
  | 'bedrooms'
  | 'bathrooms'
  | 'maintenanceNotes'
>;

export function PropertyFormModal({
  isOpen,
  onClose,
  property,
  onSaved,
}: {
  isOpen: boolean;
  onClose: () => void;
  property?: EditableProperty | null;
  onSaved: () => void;
}) {
  const { token } = useAuth();
  const formId = useFormId();
  const [form, setForm] = useState<PropertyInput>(emptyForm);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setForm(
      property
        ? {
            name: property.name,
            address: property.address,
            city: property.city,
            postalCode: property.postalCode,
            propertyType: property.propertyType,
            status: property.status,
            rentalPrice: property.rentalPrice,
            waterIncluded: property.waterIncluded,
            bedrooms: property.bedrooms ?? null,
            bathrooms: property.bathrooms ?? null,
            maintenanceNotes: property.maintenanceNotes ?? '',
          }
        : emptyForm
    );
  }, [isOpen, property]);

  const handleSubmit = async () => {
    if (!token) return;
    setIsSaving(true);

    try {
      const payload = { ...form, rentalPrice: Number(form.rentalPrice) as unknown as string };
      if (property) {
        await propertiesApi.update(property.id, payload, token);
      } else {
        await propertiesApi.create(payload, token);
      }
      onSaved();
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const count = (value: string) => (value ? Number(value) : null);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={property ? 'Editar propiedad' : 'Nueva propiedad'}
      action={{ label: isSaving ? 'Guardando…' : 'Guardar', formId, disabled: isSaving }}
    >
      <Form id={formId} onSubmit={handleSubmit}>
        <FormSection>
          <TextField
            label="Nombre"
            placeholder="Casa Los Pinos"
            name="name"
            value={form.name}
            onChange={(name) => setForm({ ...form, name })}
            autoCapitalize="words"
            required
          />
          <SelectField
            label="Tipo"
            value={form.propertyType}
            onChange={(v) => setForm({ ...form, propertyType: v as PropertyInput['propertyType'] })}
            options={[
              { value: 'HOUSE', label: 'Casa habitación' },
              { value: 'LOCAL', label: 'Local comercial' },
            ]}
          />
          <SelectField
            label="Estado"
            value={form.status ?? 'LIBRE'}
            onChange={(v) => setForm({ ...form, status: v as PropertyInput['status'] })}
            options={[
              { value: 'LIBRE', label: 'Libre' },
              { value: 'OCUPADA', label: 'Ocupada' },
              { value: 'MANTENIMIENTO', label: 'Mantenimiento' },
            ]}
          />
        </FormSection>

        <FormSection title="Ubicación">
          <TextField
            label="Dirección"
            placeholder="Calle y número"
            name="address"
            value={form.address}
            onChange={(address) => setForm({ ...form, address })}
            autoCapitalize="words"
            required
          />
          <SelectField
            label="Ciudad"
            value={form.city}
            onChange={(city) => setForm({ ...form, city })}
            options={VALID_CITIES.map((city) => ({ value: city, label: city }))}
            required
          />
          <TextField
            label="Código postal"
            placeholder="28970"
            name="postalCode"
            value={form.postalCode}
            onChange={(v) => setForm({ ...form, postalCode: v.replace(/\D/g, '').slice(0, 5) })}
            inputMode="numeric"
            validate={(v) => (/^\d{5}$/.test(v) ? undefined : 'Son 5 dígitos.')}
            required
          />
        </FormSection>

        <FormSection
          title="Renta"
          footer="Es el precio de referencia. La renta pactada de cada contrato se define al generarlo."
        >
          <MoneyField
            label="Precio de lista"
            min="0.01"
            name="rentalPrice"
            value={form.rentalPrice}
            onChange={(v) => setForm({ ...form, rentalPrice: v as unknown as string })}
            required
          />
          <SwitchField label="Agua incluida" checked={form.waterIncluded} onChange={(waterIncluded) => setForm({ ...form, waterIncluded })} />
        </FormSection>

        <FormSection title="Detalles">
          <TextField
            label="Cuartos"
            type="number"
            inputMode="numeric"
            min="0"
            max="20"
            placeholder="0"
            name="bedrooms"
            value={form.bedrooms ?? ''}
            onChange={(v) => setForm({ ...form, bedrooms: count(v) })}
          />
          <TextField
            label="Baños"
            type="number"
            inputMode="numeric"
            min="0"
            max="20"
            placeholder="0"
            name="bathrooms"
            value={form.bathrooms ?? ''}
            onChange={(v) => setForm({ ...form, bathrooms: count(v) })}
          />
          <TextAreaField
            label="Notas de mantenimiento"
            name="maintenanceNotes"
            value={form.maintenanceNotes ?? ''}
            onChange={(maintenanceNotes) => setForm({ ...form, maintenanceNotes })}
          />
        </FormSection>
      </Form>
    </Modal>
  );
}
