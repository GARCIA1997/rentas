'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { useConfirm } from '@/components/ConfirmProvider';
import { HandoverArea } from '@/components/HandoverPhotos';
import { ActionBar } from '@/components/ios/ActionBar';
import { btnDestructive, btnNeutral, btnPrimary } from '@/components/ios/buttons';
import { ListSkeleton } from '@/components/ios/Controls';
import { Form, FormError, FormSection, ListRow, MoneyField, SelectField, TextAreaField, TextField, useFormId, ValueRow } from '@/components/ios/Form';
import { BarButton, NavigationBar } from '@/components/ios/NavigationBar';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { useToast } from '@/components/ToastProvider';
import { useAppNavigation } from '@/hooks/useAppNavigation';
import { useAuth } from '@/hooks/useAuth';
import {
  Handover,
  HandoverInput,
  HandoverItem,
  handoverLabels,
  HandoverPhoto,
  handoversApi,
  ItemCondition,
  itemConditionLabels,
} from '@/lib/api';
import { compressPhoto } from '@/lib/compressPhoto';
import { formatDate, todayIso } from '@/lib/formatDate';
import { formatMoney } from '@/lib/formatMoney';

const AREAS = {
  HOUSE: ['Fachada', 'Sala y comedor', 'Cocina', 'Recámaras', 'Baños', 'Patio', 'Medidores'],
  LOCAL: ['Fachada', 'Interior', 'Baño', 'Medidores'],
};

const conditionOptions = Object.entries(itemConditionLabels).map(([value, label]) => ({ value, label }));

const toInput = (handover: Handover): HandoverInput => ({
  date: handover.date.slice(0, 10),
  keysCount: handover.keysCount,
  waterReading: handover.waterReading ?? '',
  powerReading: handover.powerReading ?? '',
  notes: handover.notes ?? '',
  items: handover.items,
  depositDeduction: handover.depositDeduction,
  deductionReason: handover.deductionReason ?? '',
});

export default function HandoverPage() {
  const { token } = useAuth();
  const { id: contractId, handoverId } = useParams<{ id: string; handoverId: string }>();
  const { goBack, finishTo } = useAppNavigation();
  const { showToast } = useToast();
  const confirm = useConfirm();
  const formId = useFormId();

  const [handover, setHandover] = useState<Handover | null>(null);
  const [form, setForm] = useState<HandoverInput | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [uploading, setUploading] = useState('');
  const [newItem, setNewItem] = useState('');
  const [newArea, setNewArea] = useState('');
  const [extraAreas, setExtraAreas] = useState<string[]>([]);

  const show = useCallback((next: Handover) => {
    setHandover(next);
    setForm(toInput(next));
    setIsDirty(false);
  }, []);

  useEffect(() => {
    if (!token) return;
    handoversApi
      .get(handoverId, token)
      .then(show)
      .catch((err) => setError(err instanceof Error ? err.message : 'No se pudo cargar el acta'));
  }, [token, handoverId, show]);

  const backHref = `/contracts/${contractId}`;

  const handleBack = async () => {
    if (isDirty) {
      const discard = await confirm({
        title: '¿Salir sin guardar?',
        message: 'Las fotos ya están guardadas, pero se perderán los demás cambios.',
        confirmLabel: 'Salir',
        cancelLabel: 'Seguir editando',
        destructive: true,
      });
      if (!discard) return;
    }
    goBack(backHref);
  };

  if (!handover || !form || !token) {
    return (
      <ProtectedRoute requiredRole="ADMIN">
        <NavigationBar title="Acta" backHref={backHref} />
        <div className="mx-auto w-full max-w-xl px-4 pt-2">{error ? <FormError>{error}</FormError> : <ListSkeleton />}</div>
      </ProtectedRoute>
    );
  }

  const isReturn = handover.type === 'DEVOLUCION';
  const isClosed = Boolean(handover.closedAt);
  const conditionBefore = new Map(handover.delivery?.items.map((item) => [item.name, item.condition]));

  const change = (changes: Partial<HandoverInput>) => {
    setForm({ ...form, ...changes });
    setIsDirty(true);
  };
  const changeItem = (index: number, changes: Partial<HandoverItem>) =>
    change({ items: form.items.map((item, i) => (i === index ? { ...item, ...changes } : item)) });

  const addItem = () => {
    const name = newItem.trim();
    if (!name) return;
    if (form.items.some((item) => item.name.toLowerCase() === name.toLowerCase())) {
      showToast('Ese concepto ya está en la lista.', 'error');
      return;
    }
    change({ items: [...form.items, { name, condition: null, notes: '' }] });
    setNewItem('');
  };

  const areas = [
    ...new Set([
      ...(isClosed ? [] : AREAS[handover.contract.property.propertyType]),
      ...(handover.delivery?.photos ?? []).map((photo) => photo.area),
      ...handover.photos.map((photo) => photo.area),
      ...extraAreas,
    ]),
  ];

  const addArea = () => {
    const name = newArea.trim();
    if (name) setExtraAreas((current) => [...current, name]);
    setNewArea('');
  };

  // Una por una: con señal débil, si falla una no se pierden las que ya subieron.
  const addPhotos = async (area: string, files: File[]) => {
    try {
      for (const [i, file] of files.entries()) {
        setUploading(`Subiendo foto ${i + 1} de ${files.length}…`);
        const photo = await handoversApi.addPhoto(handover.id, area, await compressPhoto(file, 1600, 'foto.jpg'), token);
        setHandover((current) => current && { ...current, photos: [...current.photos, photo] });
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo subir la foto', 'error');
    } finally {
      setUploading('');
    }
  };

  const removePhoto = async (photo: HandoverPhoto) => {
    try {
      await handoversApi.removePhoto(photo.id, token);
      setHandover((current) => current && { ...current, photos: current.photos.filter(({ id }) => id !== photo.id) });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo eliminar la foto', 'error');
    }
  };

  const save = async () => {
    setIsSaving(true);
    try {
      show(await handoversApi.update(handover.id, form, token));
      showToast('Borrador guardado.', 'success');
    } finally {
      setIsSaving(false);
    }
  };

  const run = async (action: () => Promise<void>) => {
    setIsSaving(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la operación');
      window.scrollTo({ top: 0 });
    } finally {
      setIsSaving(false);
    }
  };

  const close = async () => {
    const accepted = await confirm({
      title: 'Cerrar acta',
      message: 'Una vez cerrada ya no se puede modificar, y el inquilino podrá descargarla desde su cuenta.',
      confirmLabel: 'Cerrar acta',
    });
    if (!accepted) return;
    await run(async () => {
      if (isDirty) await handoversApi.update(handover.id, form, token);
      show(await handoversApi.close(handover.id, token));
      showToast('Acta cerrada.', 'success');
    });
  };

  const remove = async () => {
    const accepted = await confirm({
      title: 'Eliminar borrador',
      message: 'Se eliminarán también sus fotos.',
      confirmLabel: 'Eliminar',
      destructive: true,
    });
    if (!accepted) return;
    await run(async () => {
      await handoversApi.remove(handover.id, token);
      finishTo(backHref);
    });
  };

  const photosSection = (
    <FormSection title="Fotos" footer={uploading || (isClosed ? undefined : 'Hasta 40 fotos. Se guardan al momento de agregarlas.')}>
      {areas.map((area) => (
        <HandoverArea
          key={area}
          area={area}
          photos={handover.photos.filter((photo) => photo.area === area)}
          previousPhotos={handover.delivery?.photos.filter((photo) => photo.area === area)}
          isUploading={Boolean(uploading)}
          onAdd={isClosed ? undefined : (files) => addPhotos(area, files)}
          onRemove={removePhoto}
        />
      ))}
      {!isClosed && (
        <TextField
          label="Otra área"
          value={newArea}
          onChange={setNewArea}
          maxLength={60}
          placeholder="Cochera"
          accessory={<AddButton label="Agregar área" onClick={addArea} disabled={!newArea.trim()} />}
        />
      )}
    </FormSection>
  );

  return (
    <ProtectedRoute requiredRole="ADMIN">
      <NavigationBar
        title={handoverLabels[handover.type]}
        subtitle={handover.contract.property.name}
        onBack={handleBack}
        actions={
          <BarButton
            icon="picture_as_pdf"
            label="Descargar PDF"
            disabled={isSaving || isDirty}
            onClick={() => run(() => handoversApi.downloadPdf(handover.id, handover.type, token))}
          />
        }
      />
      <main className="mx-auto w-full max-w-xl space-y-6 px-4 pb-6 pt-2">
        <FormError>{error}</FormError>

        {isClosed ? (
          <>
            <FormSection footer={`Cerrada el ${formatDate(handover.closedAt!)}. Ya no se puede modificar.`}>
              <ValueRow label="Inquilino">{handover.contract.tenant.fullName}</ValueRow>
              <ValueRow label="Fecha">{formatDate(handover.date)}</ValueRow>
              {handover.keysCount !== null && <ValueRow label="Llaves">{handover.keysCount}</ValueRow>}
              {handover.waterReading && <ValueRow label="Medidor de agua">{handover.waterReading}</ValueRow>}
              {handover.powerReading && <ValueRow label="Medidor de luz">{handover.powerReading}</ValueRow>}
              {handover.notes && <ValueRow label="Notas">{handover.notes}</ValueRow>}
            </FormSection>
            {handover.items.length > 0 && (
              <FormSection title="Inventario">
                {handover.items.map((item) => (
                  <ValueRow key={item.name} label={item.name}>
                    {item.condition && itemConditionLabels[item.condition]}
                    {item.notes && <span className="block text-[13px]">{item.notes}</span>}
                  </ValueRow>
                ))}
              </FormSection>
            )}
            {isReturn && (
              <FormSection title="Depósito">
                <ValueRow label="Depósito pactado">{formatMoney(handover.contract.depositAmount)}</ValueRow>
                <ValueRow label="Descuento propuesto">{formatMoney(handover.depositDeduction ?? 0)}</ValueRow>
                {handover.deductionReason && <ValueRow label="Motivo">{handover.deductionReason}</ValueRow>}
                <ListRow icon="account_balance_wallet" label="Liquidación del depósito" href={`/contracts/${contractId}/settlement`} />
              </FormSection>
            )}
            {photosSection}
          </>
        ) : (
          <>
            <Form id={formId} onSubmit={save}>
              <FormSection>
                <TextField label="Fecha" name="date" type="date" max={todayIso()} value={form.date} onChange={(date) => change({ date })} required />
                <TextField
                  label="Llaves"
                  name="keysCount"
                  inputMode="numeric"
                  placeholder="Cuántas"
                  value={form.keysCount ?? ''}
                  onChange={(value) => {
                    const digits = value.replace(/\D/g, '').slice(0, 2);
                    change({ keysCount: digits ? Number(digits) : null });
                  }}
                />
                <TextField
                  label="Medidor de agua"
                  name="waterReading"
                  inputMode="decimal"
                  maxLength={40}
                  placeholder="Lectura"
                  value={form.waterReading}
                  onChange={(waterReading) => change({ waterReading })}
                />
                <TextField
                  label="Medidor de luz"
                  name="powerReading"
                  inputMode="decimal"
                  maxLength={40}
                  placeholder="Lectura"
                  value={form.powerReading}
                  onChange={(powerReading) => change({ powerReading })}
                />
              </FormSection>

              <FormSection title="Inventario" footer="Revisa el estado de cada concepto antes de cerrar el acta.">
                {form.items.map((item, i) => {
                  const before = conditionBefore.get(item.name);
                  return (
                    <div key={item.name}>
                      <SelectField
                        label={item.name}
                        value={item.condition ?? ''}
                        onChange={(value) => changeItem(i, { condition: (value || null) as ItemCondition | null })}
                        options={conditionOptions}
                        placeholder="Sin revisar"
                      />
                      {before && <p className="px-4 pb-1 text-[13px] text-muted">Al entregar: {itemConditionLabels[before]}</p>}
                      <TextField
                        label="Detalle"
                        aria-label={`Detalle de ${item.name}`}
                        maxLength={300}
                        placeholder="Opcional"
                        value={item.notes}
                        onChange={(notes) => changeItem(i, { notes })}
                        accessory={
                          <button
                            type="button"
                            aria-label={`Quitar ${item.name}`}
                            onClick={() => change({ items: form.items.filter((_, index) => index !== i) })}
                            className="flex h-13 w-12 shrink-0 items-center justify-center text-muted active:bg-fill"
                          >
                            <span className="material-symbols-outlined text-[20px]">delete</span>
                          </button>
                        }
                      />
                    </div>
                  );
                })}
                <TextField
                  label="Agregar"
                  value={newItem}
                  onChange={setNewItem}
                  maxLength={120}
                  placeholder="Estufa, puerta, pintura…"
                  accessory={<AddButton label="Agregar concepto" onClick={addItem} disabled={!newItem.trim()} />}
                />
              </FormSection>

              <FormSection title="Observaciones">
                <TextAreaField label="Observaciones" hideLabel name="notes" maxLength={2000} value={form.notes} onChange={(notes) => change({ notes })} placeholder="Opcional" />
              </FormSection>

              {isReturn && (
                <FormSection title="Depósito" footer="Queda por escrito en el acta. El dinero se ajusta después, al liquidar el depósito.">
                  <ValueRow label="Depósito pactado">{formatMoney(handover.contract.depositAmount)}</ValueRow>
                  <MoneyField
                    label="Descuento propuesto"
                    name="depositDeduction"
                    value={form.depositDeduction ?? ''}
                    onChange={(value) => change({ depositDeduction: value || null })}
                  />
                  <TextAreaField
                    label="Motivo del descuento"
                    name="deductionReason"
                    maxLength={1000}
                    value={form.deductionReason}
                    onChange={(deductionReason) => change({ deductionReason })}
                  />
                </FormSection>
              )}
            </Form>
            {photosSection}
            <button type="button" onClick={remove} disabled={isSaving} className={`${btnDestructive} w-full`}>
              Eliminar borrador
            </button>
          </>
        )}
      </main>

      {!isClosed && (
        <ActionBar>
          <button type="submit" form={formId} disabled={isSaving || !isDirty} className={`${btnNeutral} flex-1`}>
            Guardar
          </button>
          <button type="button" onClick={close} disabled={isSaving || Boolean(uploading)} className={`${btnPrimary} flex-1`}>
            Cerrar acta
          </button>
        </ActionBar>
      )}
    </ProtectedRoute>
  );
}

function AddButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="flex h-13 w-12 shrink-0 items-center justify-center text-accent active:bg-fill disabled:opacity-40"
    >
      <span className="material-symbols-outlined text-[24px]">add_circle</span>
    </button>
  );
}
