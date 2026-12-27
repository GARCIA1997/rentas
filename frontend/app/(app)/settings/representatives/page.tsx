'use client';

import { useEffect, useState, FormEvent } from 'react';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { Modal } from '@/components/Modal';
import { BarButton, NavigationBar } from '@/components/ios/NavigationBar';
import { EmptyState, ListSkeleton } from '@/components/ios/Controls';
import { FormError, FormSection, PhoneField, SwitchField, TextField, useFormId } from '@/components/ios/Form';
import { btnDestructive } from '@/components/ios/buttons';
import { useAuth } from '@/hooks/useAuth';
import { representativesApi, Representative, RepresentativeInput } from '@/lib/api';
import { useToast } from '@/components/ToastProvider';
import { useConfirm } from '@/components/ConfirmProvider';

const emptyForm: RepresentativeInput = {
  fullName: '',
  position: '',
  idDocument: '',
  phone: '',
  email: '',
  signatureImageUrl: '',
  isActive: true,
};

export default function RepresentativesPage() {
  const { token } = useAuth();
  const { showToast } = useToast();
  const confirm = useConfirm();
  const formId = useFormId();
  const [representatives, setRepresentatives] = useState<Representative[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<RepresentativeInput>(emptyForm);
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const loadData = async () => {
    if (!token) return;
    setIsLoading(true);
    try {
      const data = await representativesApi.list(token);
      setRepresentatives(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar representantes');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const openCreateModal = () => {
    setEditingId(null);
    setForm(emptyForm);
    setError('');
    setIsModalOpen(true);
  };

  const openEditModal = (representative: Representative) => {
    setEditingId(representative.id);
    setForm({
      fullName: representative.fullName,
      position: representative.position ?? '',
      idDocument: representative.idDocument ?? '',
      phone: representative.phone ?? '',
      email: representative.email ?? '',
      signatureImageUrl: representative.signatureImageUrl ?? '',
      isActive: representative.isActive,
    });
    setError('');
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setError('');
    setIsSaving(true);

    try {
      if (editingId) {
        await representativesApi.update(editingId, form, token);
      } else {
        await representativesApi.create(form, token);
      }
      setIsModalOpen(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!token) return;
    const confirmed = await confirm({
      title: 'Eliminar representante',
      message: '¿Eliminar este representante? Si tiene contratos asociados, considera desactivarlo en su lugar.',
      confirmLabel: 'Eliminar',
      destructive: true,
    });
    if (!confirmed) return;
    try {
      await representativesApi.remove(id, token);
      setIsModalOpen(false);
      await loadData();
      showToast('Representante eliminado.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al eliminar', 'error');
    }
  };

  return (
    <ProtectedRoute requiredRole="ADMIN">
      <NavigationBar
        title="Representantes"
        backHref="/settings"
        actions={<BarButton isProminent icon="add" label="Nuevo representante" onClick={openCreateModal} />}
      />

      <main className="w-full max-w-2xl mx-auto px-4 pt-2 space-y-6">
        {!isModalOpen && <FormError>{error}</FormError>}

        {isLoading ? (
          <ListSkeleton rows={2} />
        ) : representatives.length === 0 ? (
          <EmptyState icon="badge" title="Sin representantes">Agrega al menos uno: sin él no se puede generar el PDF de un contrato.</EmptyState>
        ) : (
          <FormSection footer="Firman los contratos como arrendador, a título personal. El elegido aparece en el proemio, las declaraciones y la firma.">
            {representatives.map((rep) => (
              <button
                key={rep.id}
                type="button"
                onClick={() => openEditModal(rep)}
                className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-fill transition-colors"
              >
                <span
                  className={`h-11 w-11 shrink-0 rounded-full text-white flex items-center justify-center text-[15px] font-semibold ${rep.isActive ? 'bg-primary' : 'bg-neutral'}`}
                >
                  {rep.fullName
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((w) => w[0])
                    .join('')
                    .toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[17px] leading-[22px] font-semibold text-heading">{rep.fullName}</span>
                  <span className="block truncate text-[15px] leading-5 text-muted">{[rep.position, rep.phone].filter(Boolean).join(' · ') || 'Sin cargo'}</span>
                </span>
                {!rep.isActive && <span className="text-[15px] text-muted">Inactivo</span>}
                <span className="material-symbols-outlined text-[20px] text-muted">chevron_right</span>
              </button>
            ))}
          </FormSection>
        )}
      </main>

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingId ? 'Editar representante' : 'Nuevo representante'}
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
            <TextField label="Cargo" placeholder="Administrador" value={form.position ?? ''} onChange={(position) => setForm({ ...form, position })} />
            <TextField
              label="INE o CURP"
              value={form.idDocument ?? ''}
              onChange={(idDocument) => setForm({ ...form, idDocument })}
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
            />
          </FormSection>
          <FormSection title="Contacto">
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
          </FormSection>
          <FormSection>
            <SwitchField
              label="Activo"
              detail="Disponible para elegir en contratos nuevos"
              checked={form.isActive ?? true}
              onChange={(isActive) => setForm({ ...form, isActive })}
            />
          </FormSection>
          {editingId && (
            <button type="button" onClick={() => handleDelete(editingId)} className={`${btnDestructive} w-full`}>
              Eliminar representante
            </button>
          )}
        </form>
      </Modal>
    </ProtectedRoute>
  );
}
