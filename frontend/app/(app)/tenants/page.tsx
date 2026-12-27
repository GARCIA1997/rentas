'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { useAuth } from '@/hooks/useAuth';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import { useScreenState } from '@/hooks/useScreenState';
import { hasScreenState } from '@/lib/screenState';
import { tenantsApi, Tenant } from '@/lib/api';
import { BarButton, NavigationBar } from '@/components/ios/NavigationBar';
import { EmptyState, FilterChips, ListSkeleton, SearchField } from '@/components/ios/Controls';
import { FormError } from '@/components/ios/Form';

type Filter = 'ALL' | 'CONTRACT' | 'NO_PORTAL' | 'ARCHIVED';
const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
const waLink = (phone: string) => `https://wa.me/52${phone.replace(/\D/g, '').slice(-10)}`;

export default function TenantsPage() {
  const { token } = useAuth();
  const [tenants, setTenants] = useScreenState<Tenant[]>('tenants.list', []);
  const [archived, setArchived] = useScreenState<Tenant[]>('tenants.archived', []);
  const [isLoading, setIsLoading] = useState(() => !hasScreenState('tenants.list'));
  const [error, setError] = useState('');
  const [filter, setFilter] = useScreenState<Filter>('tenants.filter', 'ALL');
  const [query, setQuery] = useScreenState('tenants.query', '');

  const load = async () => {
    if (!token) return;
    await Promise.all([tenantsApi.list(token), tenantsApi.listArchived(token)])
      .then(([current, old]) => {
        setError('');
        setTenants(current);
        setArchived(old);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Error al cargar inquilinos'))
      .finally(() => setIsLoading(false));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);
  usePullToRefresh(load);

  const withContract = tenants.filter((t) => (t.contracts?.length ?? 0) > 0);
  const noPortal = tenants.filter((t) => !t.userId);
  const chips: { value: Filter; label: string; count: number }[] = [
    { value: 'ALL', label: 'Todos', count: tenants.length },
    { value: 'CONTRACT', label: 'Con contrato', count: withContract.length },
    { value: 'NO_PORTAL', label: 'Sin portal', count: noPortal.length },
    ...(archived.length > 0 ? [{ value: 'ARCHIVED' as const, label: 'Archivados', count: archived.length }] : []),
  ];

  const q = query.trim().toLowerCase();
  const listByFilter: Record<Filter, Tenant[]> = { ALL: tenants, CONTRACT: withContract, NO_PORTAL: noPortal, ARCHIVED: archived };
  const list = listByFilter[filter].filter((t) =>
    q ? `${t.fullName} ${t.phone ?? ''} ${t.contracts?.[0]?.property?.name ?? ''}`.toLowerCase().includes(q) : true
  );

  return (
    <ProtectedRoute requiredRole="ADMIN">
      <NavigationBar
        large
        showAccount
        title="Inquilinos"
        actions={<BarButton isProminent icon="add" label="Nuevo inquilino" href="/tenants/new" />}
      >
        <div className="space-y-2 pb-2">
          <SearchField value={query} onChange={setQuery} placeholder="Nombre, teléfono o propiedad" />
          <FilterChips options={chips} value={filter} onChange={setFilter} label="Filtrar inquilinos" />
        </div>
      </NavigationBar>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 pt-2 space-y-4">
        <FormError>{error}</FormError>
        {isLoading ? (
          <ListSkeleton />
        ) : list.length === 0 ? (
          tenants.length === 0 && archived.length === 0 ? (
            <EmptyState icon="group" title="Aún no hay inquilinos">Toca + para registrar al primero con su INE.</EmptyState>
          ) : (
            <EmptyState icon="search_off" title="Sin resultados">Prueba con otro filtro o búsqueda.</EmptyState>
          )
        ) : (
          <ul className="overflow-hidden rounded-xl bg-surface divide-y divide-line">
            {list.map((t) => (
              <TenantRow key={t.id} tenant={t} />
            ))}
          </ul>
        )}
      </main>
    </ProtectedRoute>
  );
}

const STATUS_NOTE: Record<Tenant['status'], string | null> = { ACTIVE: null, EVICTED: 'Desalojado', MOVED_OUT: 'Finalizado' };

/** Toda la fila abre el perfil; llamar y WhatsApp quedan como blancos aparte, no anidados. */
function TenantRow({ tenant: t }: { tenant: Tenant }) {
  const notes = [STATUS_NOTE[t.status], t.userId ? null : 'Sin portal'].filter(Boolean).join(' · ');
  const action = 'h-11 w-11 shrink-0 rounded-full flex items-center justify-center active:bg-fill';
  return (
    <li className="flex items-center pr-2">
      <Link href={`/tenants/${t.id}/profile`} className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-2 active:bg-fill transition-colors">
        <span
          className={`h-11 w-11 shrink-0 rounded-full flex items-center justify-center text-[15px] font-semibold text-white ${
            t.status === 'ACTIVE' ? 'bg-primary' : 'bg-neutral'
          }`}
        >
          {initials(t.fullName)}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[17px] leading-[22px] font-semibold text-heading">{t.fullName}</span>
          <span className="block truncate text-[15px] leading-5 text-muted">{t.contracts?.[0]?.property?.name ?? 'Sin contrato activo'}</span>
          {notes && <span className="block text-[13px] leading-[18px] text-warning">{notes}</span>}
        </span>
      </Link>
      {t.phone && (
        <>
          <a href={`tel:${t.phone}`} aria-label={`Llamar a ${t.fullName}`} className={`${action} text-heading`}>
            <span className="material-symbols-outlined text-[22px]">call</span>
          </a>
          <a href={waLink(t.phone)} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp a ${t.fullName}`} className={`${action} text-accent`}>
            <span className="material-symbols-outlined text-[22px]">chat</span>
          </a>
        </>
      )}
    </li>
  );
}
