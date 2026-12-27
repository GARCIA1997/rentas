'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { PropertyFormModal } from '@/components/PropertyFormModal';
import { useAuth } from '@/hooks/useAuth';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import { useScreenState } from '@/hooks/useScreenState';
import { hasScreenState } from '@/lib/screenState';
import { propertiesApi, Property } from '@/lib/api';
import { BarButton, NavigationBar } from '@/components/ios/NavigationBar';
import { EmptyState, FilterChips, ListSkeleton, SearchField } from '@/components/ios/Controls';
import { FormError } from '@/components/ios/Form';

type Filter = 'ALL' | 'HOUSE' | 'LOCAL' | 'OCUPADA' | 'LIBRE' | 'ARCHIVED';
const money = (n: number | string) => `$${Number(n).toLocaleString('es-MX')}`;

const STATUS: Record<Property['status'], { label: string; dot: string; text: string }> = {
  OCUPADA: { label: 'Ocupada', dot: 'bg-accent', text: 'text-accent' },
  LIBRE: { label: 'Libre', dot: 'bg-neutral', text: 'text-muted' },
  MANTENIMIENTO: { label: 'Mantenimiento', dot: 'bg-warning', text: 'text-warning' },
};

export default function PropertiesPage() {
  const { token } = useAuth();
  const [properties, setProperties] = useScreenState<Property[]>('properties.list', []);
  const [archived, setArchived] = useScreenState<Property[]>('properties.archived', []);
  const [isLoading, setIsLoading] = useState(() => !hasScreenState('properties.list'));
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useScreenState<Filter>('properties.filter', 'ALL');
  const [query, setQuery] = useScreenState('properties.query', '');

  const loadProperties = async () => {
    if (!token) return;
    try {
      const [current, old] = await Promise.all([propertiesApi.list(token), propertiesApi.listArchived(token)]);
      setProperties(current);
      setArchived(old);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar propiedades');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadProperties();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);
  usePullToRefresh(loadProperties);

  const occupied = properties.filter((p) => p.status === 'OCUPADA').length;
  const free = properties.filter((p) => p.status === 'LIBRE').length;

  const chips: { value: Filter; label: string; count: number }[] = [
    { value: 'ALL', label: 'Todas', count: properties.length },
    { value: 'HOUSE', label: 'Casas', count: properties.filter((p) => p.propertyType === 'HOUSE').length },
    { value: 'LOCAL', label: 'Locales', count: properties.filter((p) => p.propertyType === 'LOCAL').length },
    { value: 'OCUPADA', label: 'Ocupadas', count: occupied },
    { value: 'LIBRE', label: 'Libres', count: free },
    ...(archived.length > 0 ? [{ value: 'ARCHIVED' as const, label: 'Archivadas', count: archived.length }] : []),
  ];

  const q = query.trim().toLowerCase();
  const list = (filter === 'ARCHIVED' ? archived : properties)
    .filter((p) =>
      filter === 'ALL' || filter === 'ARCHIVED' ? true : filter === 'HOUSE' || filter === 'LOCAL' ? p.propertyType === filter : p.status === filter
    )
    .filter((p) =>
      q ? `${p.name} ${p.address} ${p.city} ${p.contracts?.[0]?.tenant.fullName ?? ''}`.toLowerCase().includes(q) : true
    );

  return (
    <ProtectedRoute requiredRole="ADMIN">
      <NavigationBar
        large
        showAccount
        title="Propiedades"
        subtitle={isLoading ? undefined : `${occupied} ocupadas · ${free} libres`}
        actions={<BarButton isProminent icon="add" label="Nueva propiedad" onClick={() => setIsModalOpen(true)} />}
      >
        <div className="space-y-2 pb-2">
          <SearchField value={query} onChange={setQuery} placeholder="Propiedad, inquilino o dirección" />
          <FilterChips options={chips} value={filter} onChange={setFilter} label="Filtrar propiedades" />
        </div>
      </NavigationBar>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 pt-2 space-y-4">
        <FormError>{error}</FormError>
        {isLoading ? (
          <ListSkeleton />
        ) : list.length === 0 ? (
          properties.length === 0 && archived.length === 0 ? (
            <EmptyState icon="apartment" title="Aún no hay propiedades">Toca + para dar de alta la primera.</EmptyState>
          ) : (
            <EmptyState icon="search_off" title="Sin resultados">Prueba con otro filtro o búsqueda.</EmptyState>
          )
        ) : (
          <ul className="overflow-hidden rounded-xl bg-surface divide-y divide-line">
            {list.map((p) => {
              const status = STATUS[p.status];
              return (
                <li key={p.id}>
                  <Link href={`/properties/${p.id}`} className="flex items-center gap-3 px-4 py-3 active:bg-fill transition-colors">
                    <span className="h-11 w-11 shrink-0 rounded-md bg-primary text-white flex items-center justify-center">
                      <span className="material-symbols-outlined text-[24px]">{p.propertyType === 'HOUSE' ? 'home' : 'storefront'}</span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[17px] leading-[22px] font-semibold text-heading">{p.name}</span>
                        <span className="shrink-0 text-[15px] text-heading tabular-nums">{money(p.rentalPrice)}</span>
                      </span>
                      <span className="block truncate text-[15px] leading-5 text-muted">{p.contracts?.[0]?.tenant.fullName ?? `${p.address}, ${p.city}`}</span>
                      <span className={`mt-0.5 flex items-center gap-1.5 text-[13px] leading-[18px] ${status.text}`}>
                        <span className={`h-2 w-2 rounded-full ${status.dot}`} />
                        {status.label}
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

      <PropertyFormModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} onSaved={loadProperties} />
    </ProtectedRoute>
  );
}
