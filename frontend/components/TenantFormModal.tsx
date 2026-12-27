'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Modal } from './Modal';
import { FormError, FormSection, PhoneField, SelectField, TextAreaField, TextField, useFormId } from './ios/Form';
import { useAuth } from '@/hooks/useAuth';
import { tenantsApi, Tenant, TenantInput } from '@/lib/api';

const emptyForm: TenantInput = {
  fullName: '',
  email: '',
  phone: '',
  idDocument: '',
  status: 'ACTIVE',
  notes: '',
  address: '',
  curp: '',
  birthDate: '',
  ineExpiryDate: '',
};

export function TenantFormModal({
  isOpen,
  onClose,
  tenant,
  onSaved,
}: {
  isOpen: boolean;
  onClose: () => void;
  tenant?: Tenant | null;
  onSaved: () => void;
}) {
  const { token } = useAuth();
  const formId = useFormId();
  const [form, setForm] = useState<TenantInput>(emptyForm);
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setForm(
      tenant
        ? {
            fullName: tenant.fullName,
            email: tenant.email ?? '',
            phone: tenant.phone ?? '',
            idDocument: tenant.idDocument ?? '',
            status: tenant.status,
            notes: tenant.notes ?? '',
            address: tenant.address ?? '',
            curp: tenant.curp ?? '',
            birthDate: tenant.birthDate ? tenant.birthDate.slice(0, 10) : '',
            ineExpiryDate: tenant.ineExpiryDate ? tenant.ineExpiryDate.slice(0, 10) : '',
          }
        : emptyForm
    );
  }, [isOpen, tenant]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setError('');
    setIsSaving(true);
    try {
      if (tenant) {
        await tenantsApi.update(tenant.id, form, token);
      } else {
        await tenantsApi.create(form, token);
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={tenant ? 'Editar inquilino' : 'Nuevo inquilino'}
      action={{ label: isSaving ? 'Guardando…' : 'Guardar', formId, disabled: isSaving }}
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-6">
        <FormError>{error}</FormError>

        <FormSection>
          <TextField
            label="Nombre"
            placeholder="Nombre completo"
            value={form.fullName}
            onChange={(fullName) => setForm({ ...form, fullName })}
            autoCapitalize="words"
            autoComplete="off"
            enterKeyHint="next"
            required
          />
          <PhoneField label="Teléfono" value={form.phone ?? ''} onChange={(phone) => setForm({ ...form, phone })} />
          <TextField
            label="Email"
            type="email"
            placeholder="Opcional"
            value={form.email ?? ''}
            onChange={(email) => setForm({ ...form, email })}
            autoCapitalize="none"
            autoComplete="off"
          />
          <SelectField
            label="Estado"
            value={form.status ?? 'ACTIVE'}
            onChange={(v) => setForm({ ...form, status: v as TenantInput['status'] })}
            options={[
              { value: 'ACTIVE', label: 'Activo' },
              { value: 'EVICTED', label: 'Desalojado' },
              { value: 'MOVED_OUT', label: 'Mudanza' },
            ]}
          />
        </FormSection>

        <FormSection title="Identificación">
          <TextField
            label="CURP"
            placeholder="18 caracteres"
            value={form.curp ?? ''}
            onChange={(v) => setForm({ ...form, curp: v.toUpperCase() })}
            maxLength={18}
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
          />
          <TextField
            label="Clave de elector"
            value={form.idDocument ?? ''}
            onChange={(v) => setForm({ ...form, idDocument: v.toUpperCase() })}
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
          />
          <TextField label="Nacimiento" type="date" value={form.birthDate ?? ''} onChange={(birthDate) => setForm({ ...form, birthDate })} />
          <TextField
            label="Vigencia del INE"
            type="date"
            value={form.ineExpiryDate ?? ''}
            onChange={(ineExpiryDate) => setForm({ ...form, ineExpiryDate })}
          />
          <TextAreaField label="Domicilio" value={form.address ?? ''} onChange={(address) => setForm({ ...form, address })} />
        </FormSection>

        <FormSection title="Notas internas" footer="El inquilino no las ve.">
          <TextAreaField label="Notas internas" hideLabel rows={3} value={form.notes ?? ''} onChange={(notes) => setForm({ ...form, notes })} />
        </FormSection>
      </form>
    </Modal>
  );
}
