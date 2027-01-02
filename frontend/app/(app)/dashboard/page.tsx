'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/hooks/useAuth';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import { useScreenState } from '@/hooks/useScreenState';
import { hasScreenState } from '@/lib/screenState';
import {
  dashboardApi,
  DashboardStats,
  PaymentStats,
  meApi,
  MyTenant,
  RentPayment,
  Contract,
  contractsApi,
  ContractRenewalAlert,
  rentPaymentsApi,
  buildWhatsAppReminderUrl,
  getBalance,
  getPaymentLabel,
} from '@/lib/api';
import { daysUntil, formatDate } from '@/lib/formatDate';
import { formatMoney as money } from '@/lib/formatMoney';
import { useToast } from '@/components/ToastProvider';
import { PushPrompt } from '@/components/PushPrompt';
import { NavigationBar } from '@/components/ios/NavigationBar';
import { EmptyState, ListSkeleton } from '@/components/ios/Controls';
import { FormSection, ValueRow } from '@/components/ios/Form';
import { btnCompact, btnNeutral, btnPrimary } from '@/components/ios/buttons';

const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const currentPeriod = () => {
  const d = new Date();
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

/** Dato que además es el atajo a su sección. */
function Kpi({ href, label, value, note, noteClass = 'text-muted' }: { href: string; label: string; value: string | number; note: string; noteClass?: string }) {
  return (
    <Link href={href} className="rounded-xl bg-surface p-4 active:bg-fill transition-colors">
      <span className="flex items-center justify-between text-[15px] leading-5 text-muted">
        {label}
        <span className="material-symbols-outlined text-[18px]">chevron_right</span>
      </span>
      <span className="mt-1 block text-[28px] leading-[34px] font-bold tracking-tight text-heading tabular-nums">{value}</span>
      <span className={`block text-[13px] leading-[18px] ${noteClass}`}>{note}</span>
    </Link>
  );
}

function SectionTitle({ title, href, linkLabel }: { title: string; href?: string; linkLabel?: string }) {
  return (
    <div className="flex items-center justify-between pl-1">
      <h2 className="text-[22px] leading-7 font-bold tracking-tight text-heading">{title}</h2>
      {href && (
        <Link href={href} className="flex min-h-11 items-center text-[17px] text-accent">
          {linkLabel}
        </Link>
      )}
    </div>
  );
}

function AdminDashboard() {
  const { token, user } = useAuth();
  const [stats, setStats] = useScreenState<DashboardStats | null>('home.stats', null);
  const [paymentStats, setPaymentStats] = useScreenState<PaymentStats | null>('home.paymentStats', null);
  const [renewalAlerts, setRenewalAlerts] = useScreenState<ContractRenewalAlert[]>('home.renewalAlerts', []);
  const [payments, setPayments] = useScreenState<RentPayment[]>('home.payments', []);
  const [activeContracts, setActiveContracts] = useScreenState('home.activeContracts', 0);
  const [isLoading, setIsLoading] = useState(() => !hasScreenState('home.stats'));

  const load = async () => {
    if (!token) return;
    await Promise.all([
      dashboardApi.stats(token),
      dashboardApi.paymentStats(token),
      contractsApi.getRenewalAlerts(token),
      rentPaymentsApi.list(token),
      contractsApi.list(token),
    ])
      .then(([s, ps, alerts, pays, contracts]) => {
        setStats(s);
        setPaymentStats(ps);
        setRenewalAlerts(alerts);
        setPayments(pays);
        setActiveContracts(contracts.filter((c) => c.status === 'ACTIVE').length);
      });
  };

  useEffect(() => {
    load()
      .catch(() => {})
      .finally(() => setIsLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);
  usePullToRefresh(load);

  // Próximos cobros: los pendientes más cercanos (vencidos primero) + lo pagado más reciente.
  const upcoming = payments
    .filter((p) => p.status !== 'PAID' && p.contract?.status !== 'CANCELLED')
    .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())
    .slice(0, 4);

  const occupancy = stats && stats.properties.total > 0 ? Math.round((stats.properties.ocupada / stats.properties.total) * 100) : 0;

  return (
    <>
      <NavigationBar large showAccount title={`Hola, ${user?.firstName ?? ''}`} subtitle={currentPeriod()} />

      <main className="w-full max-w-5xl mx-auto px-4 pt-2 flex-1 space-y-6">
        <PushPrompt />
        {isLoading ? (
          <ListSkeleton />
        ) : !stats ? (
          <EmptyState icon="cloud_off" title="No se pudo cargar el resumen">Revisa tu conexión y vuelve a abrir la app.</EmptyState>
        ) : (
          <>
            <section aria-label="Resumen" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Kpi
                href="/payments"
                label="Cobrado"
                value={money(paymentStats?.thisMonthPaid ?? 0)}
                note={paymentStats && paymentStats.totalOverdue > 0 ? `${money(paymentStats.totalOverdue)} vencido` : 'Sin vencidos'}
                noteClass={paymentStats && paymentStats.totalOverdue > 0 ? 'text-danger' : 'text-accent'}
              />
              <Kpi href="/properties" label="Propiedades" value={stats.properties.total} note={`${occupancy}% ocupadas`} />
              <Kpi href="/tenants" label="Inquilinos" value={stats.activeTenants} note="Activos" />
              <Kpi
                href="/contracts"
                label="Contratos"
                value={activeContracts}
                note={renewalAlerts.length > 0 ? `${renewalAlerts.length} por renovar` : 'Al día'}
                noteClass={renewalAlerts.length > 0 ? 'text-warning' : 'text-muted'}
              />
            </section>

            <section className="space-y-2">
              <SectionTitle title="Por cobrar" href="/payments" linkLabel="Ver todos" />
              {upcoming.length === 0 ? (
                <EmptyState icon="task_alt" title="No hay pagos pendientes" />
              ) : (
                <ul className="overflow-hidden rounded-xl bg-surface divide-y divide-line">
                  {upcoming.map((p) => {
                    const overdue = p.status === 'OVERDUE';
                    return (
                      <li key={p.id} className="flex items-center gap-3 py-3 pl-4 pr-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[17px] leading-[22px] font-semibold text-heading">{p.tenant?.fullName ?? '—'}</p>
                          <p className="truncate text-[15px] leading-5 text-muted">
                            {getPaymentLabel(p)} · {p.property?.name ?? '—'}
                          </p>
                          <p className={`text-[13px] leading-[18px] ${overdue ? 'text-danger' : 'text-muted'}`}>
                            {overdue ? 'Venció' : 'Vence'} el {formatDate(p.dueDate)}
                          </p>
                        </div>
                        <span className="text-[17px] font-semibold text-heading tabular-nums">{money(getBalance(p))}</span>
                        <button
                          type="button"
                          onClick={() => window.open(buildWhatsAppReminderUrl(p), '_blank')}
                          aria-label={`Enviar recordatorio a ${p.tenant?.fullName ?? 'inquilino'}`}
                          className="h-11 w-11 shrink-0 rounded-full flex items-center justify-center text-accent active:bg-fill"
                        >
                          <span className="material-symbols-outlined text-[22px]">chat</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {renewalAlerts.length > 0 && (
              <section className="space-y-2">
                <SectionTitle title="Por renovar" />
                <ul className="overflow-hidden rounded-xl bg-surface divide-y divide-line">
                  {renewalAlerts.slice(0, 3).map((a) => (
                    <li key={a.id}>
                      <Link href={`/contracts/${a.id}`} className="flex items-center gap-3 px-4 py-3 active:bg-fill transition-colors">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[17px] leading-[22px] font-semibold text-heading">{a.tenant.fullName}</span>
                          <span className="block truncate text-[15px] leading-5 text-muted">{a.property.name}</span>
                        </span>
                        <span className="shrink-0 text-[15px] text-warning">En {a.daysUntilEnd} días</span>
                        <span className="material-symbols-outlined text-[20px] text-muted">chevron_right</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </main>
    </>
  );
}

function TenantDashboard() {
  const { token, user } = useAuth();
  const { showToast } = useToast();
  const [tenant, setTenant] = useScreenState<MyTenant | null | undefined>('me.tenant', undefined);
  const [payments, setPayments] = useScreenState<RentPayment[]>('me.payments', []);
  const [contract, setContract] = useScreenState<Contract | null>('me.contract', null);
  const [isLoading, setIsLoading] = useState(() => !hasScreenState('me.contract'));
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const load = async () => {
    if (!token) return;
    await Promise.all([meApi.getTenant(token), meApi.getPayments(token), meApi.getContracts(token)])
      .then(([t, p, c]) => {
        setTenant(t);
        setPayments(p);
        setContract(c.find((x) => x.status === 'ACTIVE') ?? null);
      });
  };

  useEffect(() => {
    load()
      .catch(() => {})
      .finally(() => setIsLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);
  usePullToRefresh(load);

  const handleDownloadReceipt = async (id: string) => {
    if (!token) return;
    setDownloadingId(id);
    try {
      await meApi.downloadReceipt(id, token);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al descargar el recibo', 'error');
    } finally {
      setDownloadingId(null);
    }
  };

  const nextPayment = payments
    .filter((p) => p.status !== 'PAID' && p.contract?.status !== 'CANCELLED')
    .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())[0];
  const recentPayments = payments
    .filter((p) => p.status === 'PAID')
    .sort((a, b) => new Date(b.paidDate ?? b.dueDate).getTime() - new Date(a.paidDate ?? a.dueDate).getTime())
    .slice(0, 3);

  const isOverdue = nextPayment?.status === 'OVERDUE';
  const daysLeft = nextPayment ? daysUntil(nextPayment.dueDate) : 0;

  return (
    <>
      <NavigationBar large showAccount title={`Hola, ${user?.firstName ?? ''}`} subtitle={tenant?.currentProperty?.name} />

      <main className="w-full max-w-5xl mx-auto flex-1 px-4 pt-2 space-y-6">
        <PushPrompt />
        {isLoading ? (
          <ListSkeleton />
        ) : !tenant ? (
          <EmptyState icon="link_off" title="Tu cuenta aún no tiene contrato">Contacta al administrador si crees que es un error.</EmptyState>
        ) : (
          <>
            <section className="rounded-xl bg-surface p-4">
              {nextPayment ? (
                <>
                  <p className="text-[15px] leading-5 text-muted">Próximo pago</p>
                  <p className="mt-1 text-[34px] leading-[41px] font-bold tracking-tight text-heading tabular-nums">{money(getBalance(nextPayment))}</p>
                  <p className={`text-[15px] leading-5 ${isOverdue ? 'text-danger' : 'text-subtle'}`}>
                    {isOverdue ? 'Venció' : 'Vence'} el {formatDate(nextPayment.dueDate)}
                    {!isOverdue && (daysLeft === 0 ? ' · hoy' : ` · en ${daysLeft} ${daysLeft === 1 ? 'día' : 'días'}`)}
                  </p>
                </>
              ) : (
                <p className="flex items-center gap-2 text-[17px] font-semibold text-heading">
                  <span className="material-symbols-outlined fill text-accent">check_circle</span>
                  Estás al corriente
                </p>
              )}
              <div className="mt-4 grid grid-cols-2 gap-3">
                <Link href="/profile" className={btnPrimary}>
                  Mis pagos
                </Link>
                <Link href="/profile?tab=reportes" className={btnNeutral}>
                  Reportar
                </Link>
              </div>
            </section>

            {contract && (
              <FormSection title="Mi contrato">
                <ValueRow label="Vigencia">
                  {formatDate(contract.startDate)} – {contract.endDate ? formatDate(contract.endDate) : '—'}
                </ValueRow>
                <ValueRow label="Renta">{money(contract.monthlyRent)} al mes</ValueRow>
                <ValueRow label="Depósito">{money(contract.depositAmount)}</ValueRow>
              </FormSection>
            )}

            <section className="space-y-2">
              <SectionTitle title="Pagos recientes" href="/profile" linkLabel="Historial" />
              {recentPayments.length === 0 ? (
                <EmptyState icon="receipt_long" title="Aún no hay pagos" />
              ) : (
                <ul className="overflow-hidden rounded-xl bg-surface divide-y divide-line">
                  {recentPayments.map((p) => (
                    <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-[17px] leading-[22px] font-semibold text-heading tabular-nums">{money(p.amountDue)}</p>
                        <p className="truncate text-[15px] leading-5 text-muted">
                          {getPaymentLabel(p)} · {formatDate(p.paidDate ?? p.dueDate)}
                        </p>
                      </div>
                      <button type="button" onClick={() => handleDownloadReceipt(p.id)} disabled={downloadingId === p.id} className={btnCompact}>
                        <span className="material-symbols-outlined text-[20px]">download</span>
                        {downloadingId === p.id ? 'Bajando…' : 'Recibo'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </main>
    </>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  return user?.role === 'ADMIN' ? <AdminDashboard /> : <TenantDashboard />;
}
