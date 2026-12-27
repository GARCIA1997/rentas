'use client';

import { useState } from 'react';
import { useConfirm } from '@/components/ConfirmProvider';
import { ActionBar } from '@/components/ios/ActionBar';
import { btnPrimary } from '@/components/ios/buttons';
import { Form, FormSection, ListRow, MoneyField, SwitchField, TextField, useFormId, ValueRow } from '@/components/ios/Form';
import { useToast } from '@/components/ToastProvider';
import { useAuth } from '@/hooks/useAuth';
import { DepositAccount, depositSettlementApi, DepositStatement } from '@/lib/api';
import { formatDate } from '@/lib/formatDate';
import { formatMoney } from '@/lib/formatMoney';
import { settleDeposit, splitRefund } from '@/lib/settleDeposit';
import { ChargeRow } from './ChargeRow';

interface Deduction {
  key: number;
  concept: string;
  amount: string;
}

/** Cuentas antes de liquidar: el depósito, lo que se debe y los descuentos que se le aplican. */
export function SettlementForm({
  contractId,
  statement,
  tenant,
  onDirty,
  onReload,
  onSettled,
}: {
  contractId: string;
  statement: DepositStatement;
  tenant: string;
  onDirty: () => void;
  onReload: () => Promise<void>;
  onSettled: (account: DepositAccount) => void;
}) {
  const { token } = useAuth();
  const { showToast } = useToast();
  const confirm = useConfirm();
  const formId = useFormId();
  const [depositHeld, setDepositHeld] = useState('');
  const [waivesBalance, setWaivesBalance] = useState(false);
  const [transfersDeposit, setTransfersDeposit] = useState(true);
  const [deductions, setDeductions] = useState<Deduction[]>(() =>
    statement.suggestedDeductions.map(({ concept, amount }, key) => ({ key, concept, amount: String(amount) }))
  );
  const [isSaving, setIsSaving] = useState(false);

  const needsDeposit = statement.depositHeld === null;
  const held = statement.depositHeld ?? depositHeld;
  const { refund: surplus, remainingDebt } = settleDeposit(held, [...statement.debts, ...deductions]);
  const { transfer } = statement;
  const canTransfer = transfer !== null && transfer.pending > 0;
  const { transferred, refund } = splitRefund(surplus, canTransfer && transfersDeposit ? transfer.pending : 0);
  const nextDepositDue = transfer ? transfer.pending - transferred : 0;
  const isBlocked = statement.blockers.length > 0 || (statement.depositBalance > 0 && !waivesBalance);

  const change = (next: Deduction[]) => {
    setDeductions(next);
    onDirty();
  };
  const changeOne = (key: number, changes: Partial<Deduction>) =>
    change(deductions.map((item) => (item.key === key ? { ...item, ...changes } : item)));
  const add = () => change([...deductions, { key: Math.max(-1, ...deductions.map(({ key }) => key)) + 1, concept: '', amount: '' }]);

  const submit = async () => {
    if (!token) return;
    const accepted = await confirm({
      title: 'Liquidar depósito',
      message: `${transferred > 0 ? `Pasarán ${formatMoney(transferred)} al depósito de ${transfer?.property}. ` : ''}${refund > 0 ? `Quedarán ${formatMoney(refund)} por devolver a ${tenant}.` : `No habrá dinero que devolver a ${tenant}.`} El contrato termina y la propiedad queda libre.`,
      confirmLabel: 'Liquidar',
    });
    if (!accepted) return;
    setIsSaving(true);
    try {
      const account = await depositSettlementApi.create(
        contractId,
        {
          ...(needsDeposit && { depositHeld: Number(depositHeld) }),
          deductions: deductions.map(({ concept, amount }) => ({ concept: concept.trim(), amount: Number(amount) })),
          expectedRefund: refund,
          waivesDepositBalance: waivesBalance,
          transfersDeposit: canTransfer && transfersDeposit,
        },
        token
      );
      showToast('Depósito liquidado.', 'success');
      onSettled(account);
    } catch (err) {
      // Si un pago cambió entretanto, el formulario debe mostrar ya las cuentas nuevas.
      await onReload();
      throw err;
    } finally {
      setIsSaving(false);
    }
  };

  const consequences = [
    'Al liquidar, el contrato termina y la propiedad queda libre.',
    statement.voidedRents > 0 &&
      `Se ${statement.voidedRents === 1 ? 'elimina la renta' : `eliminan las ${statement.voidedRents} rentas`} sin pagar posteriores a la salida.`,
    transfer && nextDepositDue > 0 && `Quedan ${formatMoney(nextDepositDue)} por cobrar del depósito de ${transfer.property}.`,
    remainingDebt > 0 && 'Lo que el depósito no cubre queda en Pagos para cobrarse.',
  ].filter(Boolean);

  return (
    <>
      <main className="mx-auto w-full max-w-xl space-y-6 px-4 pb-6 pt-2">
        {statement.blockers.length > 0 && (
          <section role="status" className="space-y-1.5 rounded-xl bg-warning/12 px-4 py-3 text-[15px] leading-5 text-warning">
            <h2 className="font-semibold">Falta resolver antes de liquidar</h2>
            {statement.blockers.map((blocker) => (
              <p key={blocker}>{blocker}</p>
            ))}
          </section>
        )}

        <Form id={formId} onSubmit={submit}>
          <FormSection footer={needsDeposit ? 'La app no tiene registrado el depósito. Escribe cuánto recibiste, o 0 si no hubo.' : undefined}>
            <ValueRow label="Inquilino">{tenant}</ValueRow>
            <ValueRow label="Entregó el inmueble">{formatDate(statement.returnDate)}</ValueRow>
            <ValueRow label="Depósito pactado">{formatMoney(statement.depositAgreed)}</ValueRow>
            {needsDeposit ? (
              <MoneyField
                label="Depósito recibido"
                name="depositHeld"
                value={depositHeld}
                onChange={(value) => {
                  setDepositHeld(value);
                  onDirty();
                }}
                required
              />
            ) : (
              <ValueRow label="Depósito recibido">{formatMoney(held)}</ValueRow>
            )}
          </FormSection>

          {statement.depositBalance > 0 && (
            <FormSection
              title={`Faltan ${formatMoney(statement.depositBalance)} del depósito`}
              footer="Si ya los recibiste, regístralos en Pagos antes de liquidar."
            >
              <SwitchField
                label="No los recibí"
                detail="Se quitan de los pagos por cobrar"
                checked={waivesBalance}
                onChange={setWaivesBalance}
              />
            </FormSection>
          )}

          <FormSection
            title="Adeudos"
            footer={
              statement.prepaidRent > 0
                ? `Hay ${formatMoney(statement.prepaidRent)} de rentas pagadas posteriores a la salida. No se devuelven solas: si las vas a regresar, revierte ese pago.`
                : undefined
            }
          >
            {statement.debts.length === 0 ? (
              <p className="px-4 py-4 text-[15px] leading-5 text-muted">No debe rentas ni cargos.</p>
            ) : (
              statement.debts.map(({ paymentId, concept, amount }) => (
                <ChargeRow key={paymentId} concept={concept} amount={amount} />
              ))
            )}
          </FormSection>

          <FormSection title="Descuentos" footer="Daños, servicios sin pagar o penalizaciones pactadas en el contrato.">
            {deductions.map(({ key, concept, amount }, i) => (
              <div key={key}>
                <TextField
                  label="Concepto"
                  name={`deductions[${i}].concept`}
                  maxLength={1000}
                  placeholder="Pintura, recibo de luz…"
                  value={concept}
                  onChange={(value) => changeOne(key, { concept: value })}
                  required
                  accessory={
                    <button
                      type="button"
                      aria-label={concept ? `Quitar ${concept}` : 'Quitar descuento'}
                      onClick={() => change(deductions.filter((item) => item.key !== key))}
                      className="flex h-13 w-12 shrink-0 items-center justify-center text-muted active:bg-fill"
                    >
                      <span className="material-symbols-outlined text-[20px]">delete</span>
                    </button>
                  }
                />
                <MoneyField
                  label="Importe"
                  name={`deductions[${i}].amount`}
                  min="0.01"
                  value={amount}
                  onChange={(value) => changeOne(key, { amount: value })}
                  required
                />
              </div>
            ))}
            <ListRow icon="add" label="Agregar descuento" trailingIcon="" onClick={add} />
          </FormSection>

          {canTransfer && (
            <FormSection title="Cambio de propiedad" footer={`A ${transfer.property} le faltan ${formatMoney(transfer.pending)} de depósito.`}>
              <SwitchField
                label="Pasar el depósito"
                detail={`Lo que sobre se abona al de ${transfer.property}`}
                checked={transfersDeposit}
                onChange={(value) => {
                  setTransfersDeposit(value);
                  onDirty();
                }}
              />
            </FormSection>
          )}

          <FormSection title="Resultado" footer={consequences.join(' ')}>
            {transferred > 0 && (
              <ValueRow label="Pasa al nuevo depósito">
                <span className="font-semibold text-heading tabular-nums">{formatMoney(transferred)}</span>
              </ValueRow>
            )}
            <ValueRow label="Por devolver">
              <span className="font-semibold text-heading tabular-nums">{formatMoney(refund)}</span>
            </ValueRow>
            {remainingDebt > 0 && (
              <ValueRow label="Queda debiendo">
                <span className="font-semibold text-danger tabular-nums">{formatMoney(remainingDebt)}</span>
              </ValueRow>
            )}
          </FormSection>
        </Form>
      </main>
      <ActionBar>
        <button type="submit" form={formId} disabled={isSaving || isBlocked} className={`${btnPrimary} flex-1`}>
          {isSaving ? 'Liquidando…' : 'Liquidar depósito'}
        </button>
      </ActionBar>
    </>
  );
}
