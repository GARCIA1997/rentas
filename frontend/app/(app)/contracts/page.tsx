'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { useAuth } from '@/hooks/useAuth';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import { useScreenState } from '@/hooks/useScreenState';
import { hasScreenState } from '@/lib/screenState';
import { contractsApi, Contract, ContractRenewalAlert } from '@/lib/api';
import { formatDate } from '@/lib/formatDate';
import { BarButton, NavigationBar } from '@/components/ios/NavigationBar';
import { EmptyState, FilterChips, ListSkeleton, SearchField } from '@/components/ios/Controls';
import { FormError } from '@/components/ios/Form';

type Filter = 'ALL' | 'ACTIVE' | 'RENEW' | 'DRAFT' | 'FINISHED' | 'CANCELLED';
const money = (n: number | string) => `$${Number(n).toLocaleString('es-MX')}`;
const contractFolio = (c: Pick<Contract, 'id'>) => `CTR-${c.id.slice(-6).toUpperCase()}`;

const badge: Record<Contract['status'], { label: string; cls: string }> = {
  DRAFT: { label: 'Borrador', cls: 'bg-warning/12 text-warning' },
  ACTIVE: { label: 'Activo', cls: 'bg-accent/12 text-accent' },
  EXPIRED: { label: 'Finalizado', cls: 'bg-fill text-subtle' },
  AUTO_RENEWAL_PENDING: { label: 'Por renovar', cls: 'bg-warning/12 text-warning' },
  CANCELLED: { label: 'Cancelado', cls: 'bg-danger/10 text-danger' },
};

export default function ContractsPage() {
  const { token } = useAuth();
  const [contracts, setContracts] = useScreenState<Contract[]>('contracts.list', []);
  const [renewalAlerts, setRenewalAlerts] = useScreenState<ContractRenewalAlert[]>('contracts.renewalAlerts', []);
  const [isLoading, setIsLoading] = useState(() => !hasScreenState('contracts.list'));
  const [error, setError] = useState('');
  const [filter, setFilter] = useScreenState<Filter>('contracts.filter', 'ALL');
  const [query, setQuery] = useScreenState('contracts.query', '');

  const load = async () => {
    if (!token) return;
    await Promise.all([contractsApi.list(token), contractsApi.getRenewalAlerts(token)])
      .then(([c, a]) => {
        setError('');
        setContracts(c);
        setRenewalAlerts(a);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Error al cargar contratos'))
      .finally(() => setIsLoading(false));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);
  usePullToRefresh(load);

  const renewIds = new Set(renewalAlerts.map((a) => a.id));
  const daysById = new Map(renewalAlerts.map((a) => [a.id, a.daysUntilEnd]));
  const isRenew = (c: Contract) => renewIds.has(c.id) || c.status === 'AUTO_RENEWAL_PENDING';
  const matches: Record<Filter, (c: Contract) => boolean> = {
    ALL: () => true,
    ACTIVE: (c) => c.status === 'ACTIVE',
    RENEW: isRenew,
    DRAFT: (c) => c.status === 'DRAFT',
    FINISHED: (c) => c.status === 'EXPIRED',
    CANCELLED: (c) => c.status === 'CANCELLED',
  };
  const options: [Filter, string][] = [
    ['ALL', 'Todos'],
    ['ACTIVE', 'Activos'],
    ['RENEW', 'Por renovar'],
    ['DRAFT', 'Borrador'],
    ['FINISHED', 'Finalizados'],
    ['CANCELLED', 'Cancelados'],
  ];
  const chips = options.map(([value, label]) => ({ value, label, count: contracts.filter(matches[value]).length }));

  const q = query.trim().toLowerCase();
  const list = contracts
    .filter(matches[filter])
    .filter((c) => (q ? `${c.tenant?.fullName ?? ''} ${c.property?.name ?? ''} ${contractFolio(c)}`.toLowerCase().includes(q) : true));
  const activeCount = contracts.filter((c) => c.status === 'ACTIVE').length;

  return (
    <ProtectedRoute requiredRole="ADMIN">
      <NavigationBar
        large
        showAccount
        title="Contratos"
        subtitle={isLoading ? undefined : `${activeCount} ${activeCount === 1 ? 'activo' : 'activos'} de ${contracts.length}`}
        actions={<BarButton isProminent icon="add" label="Nuevo contrato" href="/contracts/new" />}
      >
        <div className="space-y-2 pb-2">
          <SearchField value={query} onChange={setQuery} placeholder="Inquilino, propiedad o folio" />
          <FilterChips options={chips} value={filter} onChange={setFilter} label="Filtrar contratos" />
        </div>
      </NavigationBar>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 pt-2 space-y-4">
        <FormError>{error}</FormError>

        {renewalAlerts.length > 0 && filter !== 'RENEW' && (
          <button
            type="button"
            onClick={() => setFilter('RENEW')}
            className="flex w-full items-center gap-3 rounded-xl bg-warning/12 px-4 py-3 text-left active:opacity-80"
          >
            <span className="material-symbols-outlined text-warning text-[24px]">schedule</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] leading-5 font-semibold text-warning">
                {renewalAlerts.length} contrato{renewalAlerts.length > 1 ? 's' : ''} por renovar
              </span>
              <span className="block text-[13px] leading-[18px] text-subtle">Vencen en los próximos 2 meses</span>
            </span>
            <span className="material-symbols-outlined text-[20px] text-warning">chevron_right</span>
          </button>
        )}

        {isLoading ? (
          <ListSkeleton />
        ) : list.length === 0 ? (
          contracts.length === 0 ? (
            <EmptyState icon="description" title="Aún no hay contratos">Toca + para crear el primero.</EmptyState>
          ) : (
            <EmptyState icon="search_off" title="Sin resultados">Prueba con otro filtro o búsqueda.</EmptyState>
          )
        ) : (
          <ul className="overflow-hidden rounded-xl bg-surface divide-y divide-line">
            {list.map((c) => {
              const renew = isRenew(c);
              const b = renew && c.status === 'ACTIVE' ? badge.AUTO_RENEWAL_PENDING : badge[c.status];
              const days = daysById.get(c.id);
              return (
                <li key={c.id}>
                  <Link href={`/contracts/${c.id}`} className="flex items-center gap-3 px-4 py-3 active:bg-fill transition-colors">
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[17px] leading-[22px] font-semibold text-heading">{c.tenant?.fullName ?? 'Pendiente'}</span>
                        <span className="shrink-0 text-[15px] text-heading tabular-nums">{money(c.monthlyRent)}</span>
                      </span>
                      <span className="block truncate text-[15px] leading-5 text-muted">{c.property?.name ?? '—'}</span>
                      <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-[18px] text-muted">
                        <span className={`rounded-full px-2 py-0.5 font-semibold ${b.cls}`}>{b.label}</span>
                        {renew && days !== undefined ? (
                          <span className="text-warning">Vence en {days} días</span>
                        ) : (
                          <span>
                            {formatDate(c.startDate)} – {c.endDate ? formatDate(c.endDate) : '—'}
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="material-symbols-outlined text-[20px] text-muted">chevron_right</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </ProtectedRoute>
  );
}
