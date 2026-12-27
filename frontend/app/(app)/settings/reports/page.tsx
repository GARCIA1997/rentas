'use client';

import { useEffect, useState } from 'react';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { useAuth } from '@/hooks/useAuth';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import { reportsApi, MaintenanceReport, MaintenanceReportStatus } from '@/lib/api';
import { NavigationBar } from '@/components/ios/NavigationBar';
import { EmptyState, FilterChips, ListSkeleton, SearchField } from '@/components/ios/Controls';
import { ReportCard, reportFolio } from '@/components/ReportCard';

type Filter = 'OPEN' | MaintenanceReportStatus | 'ALL';

// Listado global — la vía principal para llegar a la conversación de un tenant es
// desde su propio perfil (/tenants/[id]/profile → Reportes), pero este inbox sirve
// para ver de un vistazo qué necesita atención en todos los tenants a la vez.
export default function ReportsInboxPage() {
  const { token } = useAuth();
  const [reports, setReports] = useState<MaintenanceReport[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>('OPEN');
  const [query, setQuery] = useState('');

  const load = async () => {
    if (token) setReports(await reportsApi.list(token));
  };

  useEffect(() => {
    load()
      .catch(() => {})
      .finally(() => setIsLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);
  usePullToRefresh(load);

  const matches = (r: MaintenanceReport, f: Filter) =>
    f === 'ALL' ? true : f === 'OPEN' ? r.status !== 'CLOSED' : r.status === f;
  const pending = reports.filter((r) => r.status === 'REPORTED').length;
  const options: [Filter, string][] = [
    ['OPEN', 'Abiertos'],
    ['IN_PROGRESS', 'En progreso'],
    ['CLOSED', 'Cerrados'],
    ['ALL', 'Todos'],
  ];
  const chips = options.map(([value, label]) => ({ value, label, count: reports.filter((r) => matches(r, value)).length }));
  const q = query.trim().toLowerCase();
  const list = reports
    .filter((r) => matches(r, filter))
    .filter((r) => (q ? `${r.tenant?.fullName ?? ''} ${r.property?.name ?? ''} ${reportFolio(r)} ${r.description}`.toLowerCase().includes(q) : true));

  return (
    <ProtectedRoute requiredRole="ADMIN">
      <NavigationBar title="Reportes de inquilinos" subtitle={pending > 0 ? `${pending} sin atender` : undefined} backHref="/settings">
        <div className="space-y-2 pt-1 pb-2">
          <SearchField value={query} onChange={setQuery} placeholder="Inquilino, propiedad o folio" />
          <FilterChips options={chips} value={filter} onChange={setFilter} label="Filtrar reportes" />
        </div>
      </NavigationBar>
      <main className="w-full max-w-5xl mx-auto px-4 pt-2 space-y-3">
        {isLoading ? (
          <ListSkeleton />
        ) : list.length === 0 ? (
          <EmptyState icon="inbox" title={reports.length === 0 ? 'No hay reportes' : 'Sin resultados'} />
        ) : (
          list.map((r) => <ReportCard key={r.id} report={r} href={`/tenants/${r.tenantId}/reports/${r.id}`} />)
        )}
      </main>
    </ProtectedRoute>
  );
}
