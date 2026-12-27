'use client';

import { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { useConfirm } from './ConfirmProvider';
import { useToast } from './ToastProvider';
import { Form, FormSection, MoneyField, SelectField, TextAreaField, TextField, useFormId } from './ios/Form';
import { btnDestructive } from './ios/buttons';
import { useAuth } from '@/hooks/useAuth';
import { expenseCategoryLabels, expensesApi, Expense, ExpenseCategory } from '@/lib/api';
import { todayIso } from '@/lib/formatDate';

const categoryOptions = Object.entries(expenseCategoryLabels).map(([value, label]) => ({ value, label }));

export function ExpenseFormModal({
  isOpen,
  propertyId,
  expense,
  onClose,
  onSaved,
}: {
  isOpen: boolean;
  propertyId: string;
  expense: Expense | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { token } = useAuth();
  const confirm = useConfirm();
  const { showToast } = useToast();
  const formId = useFormId();
  const [category, setCategory] = useState<ExpenseCategory>('MANTENIMIENTO');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState('');
  const [description, setDescription] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setCategory(expense?.category ?? 'MANTENIMIENTO');
    setAmount(expense ? String(Number(expense.amount)) : '');
    setDate(expense?.date.slice(0, 10) ?? todayIso());
    setDescription(expense?.description ?? '');
  }, [isOpen, expense]);

  const save = async (action: () => Promise<unknown>) => {
    setIsSaving(true);
    try {
      await action();
      onSaved();
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmit = async () => {
    if (!token) return;
    const data = { propertyId, category, amount: Number(amount), date, description: description.trim() };
    await save(() => (expense ? expensesApi.update(expense.id, data, token) : expensesApi.create(data, token)));
  };

  const handleDelete = async () => {
    if (!token || !expense) return;
    const ok = await confirm({
      title: 'Eliminar gasto',
      message: 'Dejará de contar en los reportes. Esta acción no se puede deshacer.',
      confirmLabel: 'Eliminar',
      destructive: true,
    });
    if (!ok) return;
    await save(() => expensesApi.remove(expense.id, token)).catch((err) =>
      showToast(err instanceof Error ? err.message : 'No se pudo eliminar el gasto', 'error'),
    );
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={expense ? 'Editar gasto' : 'Nuevo gasto'}
      action={{ label: isSaving ? 'Guardando…' : 'Guardar', formId, disabled: isSaving }}
    >
      <Form id={formId} onSubmit={handleSubmit}>
        <FormSection>
          <MoneyField label="Monto" name="amount" min="0.01" value={amount} onChange={setAmount} required />
          <SelectField label="Categoría" value={category} onChange={(v) => setCategory(v as ExpenseCategory)} options={categoryOptions} />
          <TextField label="Fecha" name="date" type="date" max={todayIso()} value={date} onChange={setDate} required />
          <TextAreaField label="Descripción" name="description" maxLength={300} value={description} onChange={setDescription} placeholder="Opcional" />
        </FormSection>
        {expense && (
          <button type="button" onClick={handleDelete} disabled={isSaving} className={`${btnDestructive} w-full`}>
            Eliminar gasto
          </button>
        )}
      </Form>
    </Modal>
  );
}
