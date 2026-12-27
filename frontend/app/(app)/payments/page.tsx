'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { PayPaymentModal } from '@/components/PayPaymentModal';
import { PaymentDetailModal } from '@/components/PaymentDetailModal';
import { ProofReviewModal } from '@/components/ProofReviewModal';
import { useAuth } from '@/hooks/useAuth';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import { useScreenState } from '@/hooks/useScreenState';
import { hasScreenState } from '@/lib/screenState';
import { useToast } from '@/components/ToastProvider';
import { useConfirm } from '@/components/ConfirmProvider';
import {
  rentPaymentsApi,
  paymentProofsApi,
  buildWhatsAppReminderUrl,
  shareReceiptOnWhatsApp,
  getBalance,
  getPaymentLabel,
  PendingProof,
  RentPayment,
} from '@/lib/api';
import { daysUntil, formatDate, todayIso } from '@/lib/formatDate';
import { formatMoney as money } from '@/lib/formatMoney';
import { BarButton, NavigationBar } from '@/components/ios/NavigationBar';
import { EmptyState, ListSkeleton, SearchField, SegmentedControl } from '@/components/ios/Controls';
import { FormError, FormSection, ListRow } from '@/components/ios/Form';
import { btnCompact, btnCompactPrimary } from '@/components/ios/buttons';

type Segment = 'overdue' | 'upcoming' | 'paid';
const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
// Un contrato terminado sigue contando: que acabe la vigencia no borra lo que se debe.
const isCollectable = (p: RentPayment) => p.contract?.status !== 'CANCELLED';
const overdueText = (dueDate: string) => {
  const days = -daysUntil(dueDate);
  return `Venció hace ${days} ${days === 1 ? 'día' : 'días'}`;
};

export default function PaymentsPage() {
  const { token } = useAuth();
  const { showToast } = useToast();
  const confirm = useConfirm();

  const [payments, setPayments] = useScreenState<RentPayment[]>('payments.list', []);
  const [isLoading, setIsLoading] = useState(() => !hasScreenState('payments.list'));
  const [error, setError] = useState('');
  const [segment, setSegment] = useScreenState<Segment>('payments.segment', 'upcoming');
  const [query, setQuery] = useScreenState('payments.query', '');
  const [proofs, setProofs] = useScreenState<PendingProof[]>('payments.proofs', []);
  const [reviewTarget, setReviewTarget] = useState<PendingProof | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [payTarget, setPayTarget] = useState<RentPayment | null>(null);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [revertingId, setRevertingId] = useState<string | null>(null);

  const loadPayments = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!token) return;
      if (!options?.silent) setIsLoading(true);
      setError('');
      try {
        const [paymentList, pendingProofs] = await Promise.all([rentPaymentsApi.list(token), paymentProofsApi.listPending(token)]);
        setPayments(paymentList);
        setProofs(pendingProofs);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error al cargar pagos');
      } finally {
        if (!options?.silent) setIsLoading(false);
      }
    },
    [token],
  );

  useEffect(() => {
    loadPayments({ silent: hasScreenState('payments.list') });
  }, [loadPayments]);
  usePullToRefresh(() => loadPayments({ silent: true }));

  const handleShareReceipt = async (payment: RentPayment) => {
    if (!token) return;
    setSharingId(payment.id);
    try {
      const result = await shareReceiptOnWhatsApp(payment, token);
      if (result === 'fallback') {
        showToast('El recibo se descargó — adjúntalo manualmente en la conversación de WhatsApp que se abrió.', 'info');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al compartir el recibo', 'error');
    } finally {
      setSharingId(null);
    }
  };

  const handleDownloadReceipt = async (payment: RentPayment) => {
    if (!token) return;
    try {
      await rentPaymentsApi.downloadReceipt(payment.id, token);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al descargar el recibo', 'error');
    }
  };

  const handleRevertPayment = async (payment: RentPayment) => {
    if (!token) return;
    const ok = await confirm({
      title: 'Revertir pago',
      message: `Se eliminarán los abonos de este pago (${money(payment.amountPaid)}) y volverá a quedar pendiente. Para corregir uno solo, abre el detalle.`,
      confirmLabel: 'Revertir',
    });
    if (!ok) return;
    setRevertingId(payment.id);
    try {
      await rentPaymentsApi.revert(payment.id, token);
      await loadPayments({ silent: true });
      showToast('Pago revertido.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al revertir el pago', 'error');
    } finally {
      setRevertingId(null);
    }
  };

  const overdue = useMemo(
    () => payments.filter((p) => p.status === 'OVERDUE' && isCollectable(p)).sort((a, b) => +new Date(a.dueDate) - +new Date(b.dueDate)),
    [payments],
  );
  const upcoming = useMemo(
    () => payments.filter((p) => p.status === 'PENDING' && isCollectable(p)).sort((a, b) => +new Date(a.dueDate) - +new Date(b.dueDate)),
    [payments],
  );
  const paid = useMemo(
    () => payments.filter((p) => p.status === 'PAID').sort((a, b) => +new Date(b.paidDate ?? b.dueDate) - +new Date(a.paidDate ?? a.dueDate)),
    [payments],
  );

  // Recaudación del mes en curso: lo cobrado vs. lo que vence este mes.
  const monthStats = useMemo(() => {
    const month = todayIso().slice(0, 7);
    const inMonth = payments.filter((p) => p.dueDate.slice(0, 7) === month && isCollectable(p));
    const expected = inMonth.reduce((s, p) => s + Number(p.amountDue), 0);
    const collected = inMonth.reduce((s, p) => s + Number(p.amountPaid || 0), 0);
    return {
      expected,
      collected,
      pct: expected > 0 ? Math.min(100, Math.round((collected / expected) * 100)) : 0,
      label: `${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`,
    };
  }, [payments]);

  const source = segment === 'overdue' ? overdue : segment === 'upcoming' ? upcoming : paid;
  const q = query.trim().toLowerCase();
  const list = q ? source.filter((p) => `${p.tenant?.fullName ?? ''} ${p.property?.name ?? ''}`.toLowerCase().includes(q)) : source;

  const segments: { value: Segment; label: string; count: number }[] = [
    { value: 'overdue', label: 'Vencidos', count: overdue.length },
    { value: 'upcoming', label: 'Próximos', count: upcoming.length },
    { value: 'paid', label: 'Pagados', count: paid.length },
  ];

  return (
    <ProtectedRoute requiredRole="ADMIN">
      <NavigationBar large showAccount title="Pagos" actions={<BarButton icon="bar_chart" label="Reportes financieros" href="/reports" />}>
        <section aria-label={`Cobranza de ${monthStats.label}`} className="mb-3 rounded-xl bg-surface p-4">
          <div className="flex items-baseline justify-between text-[13px] text-muted">
            <span>Cobranza de lo que vence en {monthStats.label}</span>
            <span className="tabular-nums">{monthStats.pct}%</span>
          </div>
          <p className="mt-0.5 text-[28px] leading-[34px] font-bold tracking-tight text-heading tabular-nums">
            {money(monthStats.collected)}
            <span className="text-[15px] font-normal tracking-normal text-muted"> de {money(monthStats.expected)}</span>
          </p>
          <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-fill">
            <div className="h-full rounded-full bg-accent-fill transition-[width] duration-500" style={{ width: `${monthStats.pct}%` }} />
          </div>
        </section>
        <div className="space-y-3 pb-2">
          <SearchField value={query} onChange={setQuery} placeholder="Inquilino o propiedad" />
          <SegmentedControl segments={segments} value={segment} onChange={setSegment} label="Estado de los pagos" />
        </div>
      </NavigationBar>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 pt-2 space-y-4">
        <FormError>{error}</FormError>

        {proofs.length > 0 && (
          <FormSection title="Comprobantes por revisar">
            {proofs.map((proof) => (
              <ListRow
                key={proof.id}
                icon="receipt_long"
                iconClass="bg-warning-fill"
                label={proof.payment.tenant.fullName}
                detail={`${proof.payment.property.name} · ${formatDate(proof.paidAt)}`}
                value={money(proof.amount)}
                onClick={() => setReviewTarget(proof)}
              />
            ))}
          </FormSection>
        )}

        {isLoading ? (
          <ListSkeleton />
        ) : list.length === 0 ? (
          <EmptyState
            icon={q ? 'search_off' : segment === 'overdue' ? 'task_alt' : 'payments'}
            title={
              q
                ? 'Sin resultados'
                : segment === 'overdue'
                  ? 'Sin pagos vencidos'
                  : segment === 'upcoming'
                    ? 'No hay pagos próximos'
                    : 'Aún no hay pagos registrados'
            }
          />
        ) : (
          <ul className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {list.map((p) => {
              const isOverdue = p.status === 'OVERDUE';
              const isPaid = p.status === 'PAID';
              const remaining = getBalance(p);
              const isPartial = !isPaid && Number(p.amountPaid) > 0;
              const folio = p.paymentNumber ? `Pago ${p.paymentNumber} de ${p.totalPaymentsInContract}` : getPaymentLabel(p);
              return (
                <li key={p.id} className="rounded-xl bg-surface p-4">
                  <button
                    type="button"
                    onClick={() => setDetailId(p.id)}
                    aria-label={`Ver detalle del pago de ${p.tenant?.fullName ?? 'inquilino'}`}
                    className="block w-full text-left"
                  >
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="truncate text-[17px] leading-[22px] font-semibold text-heading">{p.tenant?.fullName ?? '—'}</span>
                      <span className="shrink-0 text-[17px] leading-[22px] font-semibold text-heading tabular-nums">
                        {money(isPaid ? p.amountDue : remaining)}
                      </span>
                    </span>
                    <span className="block truncate text-[15px] leading-5 text-muted">
                      {p.property?.name ?? '—'} · {folio}
                    </span>
                    <span className={`mt-1 block text-[15px] leading-5 ${isPaid ? 'text-accent' : isOverdue ? 'text-danger' : 'text-subtle'}`}>
                      {isPaid ? `Pagado el ${formatDate(p.paidDate ?? p.dueDate)}` : isOverdue ? overdueText(p.dueDate) : `Vence el ${formatDate(p.dueDate)}`}
                      {isPartial && ` · abonó ${money(p.amountPaid)}`}
                    </span>
                  </button>

                  <div className="mt-3 flex gap-2">
                    {isPaid ? (
                      <>
                        <button type="button" onClick={() => handleShareReceipt(p)} disabled={sharingId === p.id} className={`${btnCompact} flex-1`}>
                          <span className="material-symbols-outlined text-[20px]">chat</span>
                          {sharingId === p.id ? 'Enviando…' : 'Enviar recibo'}
                        </button>
                        <button type="button" onClick={() => handleDownloadReceipt(p)} aria-label="Descargar recibo" className={btnCompact}>
                          <span className="material-symbols-outlined text-[20px]">download</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRevertPayment(p)}
                          disabled={revertingId === p.id}
                          aria-label="Revertir pago"
                          className={btnCompact}
                        >
                          <span className="material-symbols-outlined text-[20px] text-warning">undo</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <button type="button" onClick={() => window.open(buildWhatsAppReminderUrl(p), '_blank')} className={`${btnCompact} flex-1`}>
                          <span className="material-symbols-outlined text-[20px]">chat</span>
                          Recordar
                        </button>
                        <button type="button" onClick={() => setPayTarget(p)} className={`${btnCompactPrimary} flex-1`}>
                          Registrar pago
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </main>

      <PayPaymentModal payment={payTarget} isOpen={!!payTarget} onClose={() => setPayTarget(null)} onPaid={() => loadPayments({ silent: true })} />
      <PaymentDetailModal paymentId={detailId} onClose={() => setDetailId(null)} onChanged={() => loadPayments({ silent: true })} />
      <ProofReviewModal proof={reviewTarget} onClose={() => setReviewTarget(null)} onResolved={() => loadPayments({ silent: true })} />
    </ProtectedRoute>
  );
}
