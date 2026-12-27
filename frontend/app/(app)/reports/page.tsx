'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import { dashboardApi, expensesApi, Expense, getPaymentLabel, MonthlyIncome, rentPaymentsApi, RentPayment } from '@/lib/api';
import { formatDate, todayIso } from '@/lib/formatDate';
import { formatMoney as money } from '@/lib/formatMoney';
import { BarButton, NavigationBar } from '@/components/ios/NavigationBar';
import { ListSkeleton, SegmentedControl } from '@/components/ios/Controls';
import { FormSection, SelectField, TextField, ValueRow } from '@/components/ios/Form';
import { useToast } from '@/components/ToastProvider';

export default function ReportsPage() {
  const { token } = useAuth();
  const { showToast } = useToast();
  const [payments, setPayments] = useState<RentPayment[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [income, setIncome] = useState<MonthlyIncome[]>([]);
  const [filtered, setFiltered] = useState<RentPayment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [period, setPeriod] = useState<'month' | 'quarter' | 'year'>('month');
  const [filters, setFilters] = useState({
    tenant: '',
    property: '',
    status: 'all' as string,
    type: 'all' as string,
  });

  const load = async () => {
    if (!token) return;
    await Promise.all([rentPaymentsApi.list(token), expensesApi.list({ from: `${todayIso().slice(0, 4)}-01-01` }, token), dashboardApi.income(token)])
      .then(([paymentList, expenseList, monthlyIncome]) => {
        setPayments(paymentList);
        setExpenses(expenseList);
        setIncome(monthlyIncome);
      });
  };

  useEffect(() => {
    load()
      .catch(() => {})
      .finally(() => setIsLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);
  usePullToRefresh(load);

  useEffect(() => {
    let result = payments;

    if (filters.tenant) {
      result = result.filter(p =>
        p.tenant?.fullName.toLowerCase().includes(filters.tenant.toLowerCase())
      );
    }

    if (filters.property) {
      result = result.filter(p =>
        p.property?.name.toLowerCase().includes(filters.property.toLowerCase())
      );
    }

    if (filters.status !== 'all') {
      result = result.filter(p => p.status === filters.status);
    }

    if (filters.type !== 'all') {
      result = result.filter(p => p.paymentType === filters.type);
    }

    setFiltered(result);
  }, [payments, filters]);

  const handleExportCSV = async () => {
    if (!token) return;
    setIsExporting(true);
    try {
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000'}/api/rent-payments/export/csv`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error('No se pudo descargar el CSV');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `pagos-${todayIso()}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al descargar', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  // Las fechas se guardan como día de calendario: se comparan como texto, sin zona horaria.
  const today = todayIso();
  const [year, month] = today.split('-');
  const firstMonth = { month: Number(month), quarter: Math.floor((Number(month) - 1) / 3) * 3 + 1, year: 1 }[period];
  const periodStart = `${year}-${String(firstMonth).padStart(2, '0')}-01`;
  const isInPeriod = (date: string) => date.slice(0, 10) >= periodStart && date.slice(0, 10) <= today;
  const inPeriod = filtered.filter((p) => p.contract?.status !== 'CANCELLED' && isInPeriod(p.dueDate));
  const collected = inPeriod.reduce((sum, p) => sum + Number(p.amountPaid || 0), 0);
  const pendingList = inPeriod.filter((p) => p.status !== 'PAID');
  const overdueList = inPeriod.filter((p) => p.status === 'OVERDUE');
  const pending = pendingList.reduce((sum, p) => sum + Number(p.amountDue) - Number(p.amountPaid || 0), 0);
  const overdue = overdueList.reduce((sum, p) => sum + Number(p.amountDue) - Number(p.amountPaid || 0), 0);
  const overdueTenants = new Set(overdueList.map((p) => p.tenantId)).size;
  const totalDue = inPeriod.reduce((sum, p) => sum + Number(p.amountDue), 0);
  const rate = totalDue > 0 ? Math.round((collected / totalDue) * 100) : 0;

  // El depósito en garantía se devuelve: no es ingreso.
  const earned = inPeriod.filter((p) => p.paymentType !== 'DEPOSIT').reduce((sum, p) => sum + Number(p.amountPaid || 0), 0);
  // Los gastos son por propiedad: sólo ese filtro les aplica.
  const spent = expenses
    .filter((e) => isInPeriod(e.date) && (e.property?.name ?? '').toLowerCase().includes(filters.property.toLowerCase()))
    .reduce((sum, e) => sum + Number(e.amount), 0);

  const months = income.map(({ month: label, total }) => ({ label: label.slice(0, 3), total }));
  const maxMonth = Math.max(1, ...months.map((m) => m.total));
  const sixTotal = months.reduce((sum, m) => sum + m.total, 0);
  const k = (n: number) => (n >= 1000 ? `$${(n / 1000).toFixed(1)}k` : `$${n.toLocaleString('es-MX')}`);

  const statusBadge: Record<string, string> = {
    PENDING: 'bg-warning/12 text-warning',
    PAID: 'bg-accent/15 text-accent',
    OVERDUE: 'bg-danger/15 text-danger',
  };
  const statusLabels: Record<string, string> = { PENDING: 'Pendiente', PAID: 'Pagado', OVERDUE: 'Vencido' };
  const kpi = 'bg-surface p-3.5 rounded-xl flex flex-col justify-between';
  const hasFilters = filters.tenant || filters.property || filters.status !== 'all' || filters.type !== 'all';

  return (
    <>
      <NavigationBar
        title="Reportes financieros"
        backHref="/settings"
        actions={<BarButton icon={isExporting ? 'hourglass_top' : 'download'} label="Descargar CSV" onClick={handleExportCSV} disabled={isExporting} />}
      />

      <main className="max-w-3xl mx-auto w-full px-4 pt-2 space-y-4">
        {isLoading ? (
          <ListSkeleton />
        ) : (
          <>
            <SegmentedControl
              segments={[
                { value: 'month', label: 'Mes' },
                { value: 'quarter', label: 'Trimestre' },
                { value: 'year', label: 'Año' },
              ]}
              value={period}
              onChange={setPeriod}
              label="Periodo"
            />

            <section className="grid grid-cols-2 gap-3">
              <div className={kpi}>
                <div className="flex items-start justify-between">
                  <span className="font-sans text-label-sm text-subtle font-medium">Ingresos cobrados</span>
                  <span className="material-symbols-outlined text-accent text-[20px]">payments</span>
                </div>
                <div className="mt-2">
                  <span className="font-sans text-headline-sm font-bold text-heading block tracking-tight">{money(collected)}</span>
                  <span className="inline-flex items-center text-[11px] font-semibold text-accent bg-accent/15 px-1.5 py-0.5 rounded-full mt-1">
                    {rate}% de lo esperado
                  </span>
                </div>
              </div>
              <div className={kpi}>
                <div className="flex items-start justify-between">
                  <span className="font-sans text-label-sm text-subtle font-medium">Por cobrar</span>
                  <span className="material-symbols-outlined text-warning text-[20px]">schedule</span>
                </div>
                <div className="mt-2">
                  <span className="font-sans text-headline-sm font-bold text-heading block tracking-tight">{money(pending)}</span>
                  <span className="inline-flex items-center text-[11px] font-semibold text-warning bg-warning/15 px-1.5 py-0.5 rounded-full mt-1">
                    {pendingList.length} {pendingList.length === 1 ? 'pago' : 'pagos'}
                  </span>
                </div>
              </div>
              <div className={kpi}>
                <div className="flex items-start justify-between">
                  <span className="font-sans text-label-sm text-subtle font-medium">Vencido</span>
                  <span className="material-symbols-outlined text-danger text-[20px]">warning</span>
                </div>
                <div className="mt-2">
                  <span className="font-sans text-headline-sm font-bold text-danger block tracking-tight">{money(overdue)}</span>
                  <span className="inline-flex items-center text-[11px] font-semibold text-danger bg-danger/15 px-1.5 py-0.5 rounded-full mt-1">
                    {overdueTenants} {overdueTenants === 1 ? 'inquilino' : 'inquilinos'}
                  </span>
                </div>
              </div>
              <div className={kpi}>
                <div className="flex items-start justify-between">
                  <span className="font-sans text-label-sm text-subtle font-medium">Esperado</span>
                  <span className="material-symbols-outlined text-heading text-[20px]">account_balance</span>
                </div>
                <div className="mt-2">
                  <span className="font-sans text-headline-sm font-bold text-heading block tracking-tight">{money(totalDue)}</span>
                  <span className="inline-flex items-center text-[11px] font-semibold text-heading bg-heading/10 px-1.5 py-0.5 rounded-full mt-1">
                    {inPeriod.length} {inPeriod.length === 1 ? 'pago' : 'pagos'} del periodo
                  </span>
                </div>
              </div>
            </section>

            {!filters.tenant && filters.status === 'all' && filters.type === 'all' && (
              <FormSection title="Resultado del periodo" footer="Lo cobrado de los pagos que vencieron en el periodo, menos los gastos de esas fechas.">
                <ValueRow label="Cobrado sin depósitos">{money(earned)}</ValueRow>
                <ValueRow label="Gastos">{money(spent)}</ValueRow>
                <ValueRow label="Neto">
                  <strong className={earned - spent < 0 ? 'text-danger' : 'text-heading'}>{money(earned - spent)}</strong>
                </ValueRow>
              </FormSection>
            )}

            <section className="bg-surface p-4 rounded-xl">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h2 className="font-sans text-label-lg font-semibold text-heading">Evolución de Ingresos</h2>
                  <p className="font-sans text-body-sm text-muted">Últimos 6 meses (MXN)</p>
                </div>
                <span className="font-sans text-label-sm font-semibold text-accent bg-accent/10 px-2 py-0.5 rounded-full">{k(sixTotal)} Total</span>
              </div>
              <div className="h-40 flex items-end justify-between pt-6 pb-2 px-1 border-b border-line gap-2">
                {months.map((m, idx) => (
                  <div key={idx} className="flex-1 flex flex-col items-center h-full justify-end group">
                    <span className="font-sans text-[11px] text-muted mb-1 font-medium">{k(m.total)}</span>
                    <div
                      className={`w-full rounded-t transition-colors ${idx === months.length - 1 ? 'bg-accent-fill' : 'bg-neutral/30 group-hover:bg-neutral'}`}
                      style={{ height: `${Math.max(2, (m.total / maxMonth) * 75)}%` }}
                    ></div>
                    <span className="font-sans text-[11px] text-subtle mt-2 font-medium capitalize">{m.label}</span>
                  </div>
                ))}
              </div>
            </section>

            <FormSection title="Filtrar pagos">
              <TextField label="Inquilino" placeholder="Todos" value={filters.tenant} onChange={(tenant) => setFilters({ ...filters, tenant })} />
              <TextField label="Propiedad" placeholder="Todas" value={filters.property} onChange={(property) => setFilters({ ...filters, property })} />
              <SelectField
                label="Estado"
                value={filters.status}
                onChange={(status) => setFilters({ ...filters, status })}
                options={[
                  { value: 'all', label: 'Todos' },
                  { value: 'PENDING', label: 'Pendiente' },
                  { value: 'PAID', label: 'Pagado' },
                  { value: 'OVERDUE', label: 'Vencido' },
                ]}
              />
              <SelectField
                label="Tipo"
                value={filters.type}
                onChange={(type) => setFilters({ ...filters, type })}
                options={[
                  { value: 'all', label: 'Todos' },
                  { value: 'RENT', label: 'Renta' },
                  { value: 'DEPOSIT', label: 'Depósito' },
                  { value: 'EXTRA', label: 'Extra' },
                ]}
              />
            </FormSection>

            <section className="bg-surface p-4 rounded-xl space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-sans text-label-lg font-semibold text-heading">Detalle de pagos</h2>
                {hasFilters && (
                  <button
                    onClick={() => setFilters({ tenant: '', property: '', status: 'all', type: 'all' })}
                    className="min-h-11 px-2 text-[15px] font-semibold text-accent"
                    type="button"
                  >
                    Limpiar filtros
                  </button>
                )}
              </div>
              {inPeriod.length === 0 ? (
                <p className="text-xs text-muted text-center py-6">No hay pagos en este periodo con los filtros seleccionados.</p>
              ) : (
                <div className="divide-y divide-line">
                  {inPeriod.map((p) => (
                    <div key={p.id} className="flex items-center justify-between py-2.5 gap-2">
                      <div className="min-w-0">
                        <p className="text-[0.8125rem] font-semibold text-heading truncate">{p.tenant?.fullName}</p>
                        <p className="text-[12px] text-muted truncate">
                          {p.property?.name} · {getPaymentLabel(p)} · {formatDate(p.dueDate)}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-[0.8125rem] font-bold text-heading">{money(Number(p.amountDue))}</p>
                        <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${statusBadge[p.status]}`}>{statusLabels[p.status]}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </>
  );
}
