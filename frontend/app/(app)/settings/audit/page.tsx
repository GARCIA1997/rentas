'use client';

import { useCallback, useEffect, useState } from 'react';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { btnNeutral } from '@/components/ios/buttons';
import { EmptyState, ListSkeleton } from '@/components/ios/Controls';
import { FormError } from '@/components/ios/Form';
import { NavigationBar } from '@/components/ios/NavigationBar';
import { useAuth } from '@/hooks/useAuth';
import { auditApi, AuditEntry } from '@/lib/api';

const formatMoment = (iso: string) =>
  new Date(iso).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Mexico_City' });

export default function AuditPage() {
  const { token } = useAuth();
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(
    async (cursor?: string) => {
      if (!token) return;
      setIsLoading(true);
      setError('');
      try {
        const page = await auditApi.list(token, cursor);
        setEntries((current) => (cursor ? [...current, ...page.items] : page.items));
        setNextCursor(page.nextCursor);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error al cargar la bitácora');
      } finally {
        setIsLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    load();
  }, [load]);

  return (
    <ProtectedRoute requiredRole="ADMIN">
      <NavigationBar title="Bitácora" backHref="/settings" />
      <main className="w-full max-w-2xl mx-auto px-4 pt-2 space-y-4">
        <FormError>{error}</FormError>
        {entries.length > 0 && (
          <ul className="overflow-hidden rounded-xl bg-surface divide-y divide-line">
            {entries.map((entry) => (
              <li key={entry.id} className="px-4 py-3">
                <p className="text-[17px] leading-[22px] text-heading">{entry.summary}</p>
                <p className="mt-0.5 text-[13px] leading-[18px] text-muted">
                  {entry.actorName} · {formatMoment(entry.createdAt)}
                </p>
              </li>
            ))}
          </ul>
        )}
        {isLoading && entries.length === 0 && <ListSkeleton />}
        {!isLoading && !error && entries.length === 0 && (
          <EmptyState icon="history" title="Sin movimientos">
            Aquí quedan los borrados, cancelaciones, pagos corregidos y cambios de acceso.
          </EmptyState>
        )}
        {nextCursor && (
          <button type="button" onClick={() => load(nextCursor)} disabled={isLoading} className={`${btnNeutral} w-full`}>
            {isLoading ? 'Cargando…' : 'Ver anteriores'}
          </button>
        )}
      </main>
    </ProtectedRoute>
  );
}
