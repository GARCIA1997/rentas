'use client';

import { ReactNode, useEffect, useRef, useState } from 'react';
import { MaintenanceReport, maintenanceReportStatusLabels } from '@/lib/api';
import { formatDate } from '@/lib/formatDate';
import { reportFolio, reportStatusBadge } from '@/components/ReportCard';
import { NavigationBar } from '@/components/ios/NavigationBar';

const time = (iso: string) => new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });

interface Bubble {
  id: string;
  body: string;
  createdAt: string;
  fromViewer: boolean;
  fromAdmin: boolean;
}

/**
 * Vista de chat compartida entre el inquilino (/profile/reports/[id]) y el admin
 * (/tenants/[id]/reports/[reportId]) — mismo hilo, sólo cambia quién es "yo" (viewerRole)
 * y qué controles extra ve cada quien (headerExtra, para los botones de estatus del admin).
 */
export function ReportConversation({
  report,
  viewerRole,
  onSend,
  headerExtra,
  backHref,
}: {
  report: MaintenanceReport;
  viewerRole: 'ADMIN' | 'INQUILINO';
  onSend: (body: string) => Promise<void>;
  headerExtra?: ReactNode;
  backHref: string;
}) {
  const [draft, setDraft] = useState('');
  const [isSending, setIsSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const isClosed = report.status === 'CLOSED';

  // El primer mensaje del hilo siempre es el reporte original — lo escribió el
  // inquilino, así que nunca "es del visor" cuando quien mira es el admin, y sí lo es
  // cuando quien mira es el propio inquilino.
  const bubbles: Bubble[] = [
    { id: 'description', body: report.description, createdAt: report.createdAt, fromViewer: viewerRole === 'INQUILINO', fromAdmin: false },
    ...(report.messages ?? []).map((message) => ({
      id: message.id,
      body: message.body,
      createdAt: message.createdAt,
      fromViewer: message.sender?.role === viewerRole,
      fromAdmin: message.sender?.role === 'ADMIN',
    })),
  ];

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [bubbles.length]);

  const handleSend = async () => {
    if (!draft.trim() || isSending) return;
    setIsSending(true);
    try {
      await onSend(draft.trim());
      setDraft('');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="w-full h-[100dvh] flex flex-col">
      <NavigationBar
        title={viewerRole === 'ADMIN' ? report.tenant?.fullName ?? 'Reporte' : 'Administración'}
        subtitle={`${reportFolio(report)} · ${report.property?.name ?? 'Sin propiedad'}`}
        backHref={backHref}
        actions={
          // El administrador ya ve el estatus en el selector de abajo.
          viewerRole === 'INQUILINO' && <span className={`rounded-full px-2.5 py-1 text-[13px] font-semibold ${reportStatusBadge[report.status]}`}>
            {maintenanceReportStatusLabels[report.status]}
          </span>
        }
      />

      <div className="flex-1 overflow-y-auto no-scrollbar">
        <div className="max-w-2xl mx-auto px-4 py-3.5 space-y-3">
          {headerExtra}

          {bubbles.map((bubble, i) => {
            const showDay = i === 0 || new Date(bubbles[i - 1].createdAt).toDateString() !== new Date(bubble.createdAt).toDateString();
            return (
              <div key={bubble.id} className="space-y-4">
                {showDay && (
                  <div className="flex justify-center my-2">
                    <span className="text-[13px] text-muted first-letter:uppercase">{dayLabel(bubble.createdAt)}</span>
                  </div>
                )}
                <div className={`flex flex-col ${bubble.fromViewer ? 'items-end' : 'items-start'}`}>
                  <p
                    className={`max-w-[80%] whitespace-pre-wrap break-words rounded-[1.25rem] px-3.5 py-2 text-[17px] leading-[22px] ${
                      bubble.fromViewer ? 'rounded-br-md bg-accent-fill text-white' : 'rounded-bl-md bg-surface text-heading'
                    }`}
                  >
                    {bubble.body}
                  </p>
                  <span className="mt-1 px-1 text-[12px] leading-4 text-muted">{time(bubble.createdAt)}</span>
                </div>
              </div>
            );
          })}
          <div ref={endRef} />
        </div>
      </div>

      <footer data-bottom-bar className="shrink-0 px-3 pt-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)]">
        {isClosed ? (
          <p className="mx-auto max-w-2xl rounded-xl bg-fill px-4 py-3 text-center text-[15px] leading-5 text-muted">
            Conversación cerrada.{' '}
            {viewerRole === 'INQUILINO' ? 'Si necesitas ayuda otra vez, crea un reporte nuevo.' : 'Cambia el estatus para responder.'}
          </p>
        ) : (
          <div className="mx-auto flex max-w-2xl items-end gap-2">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={1}
              aria-label="Mensaje"
              placeholder="Mensaje"
              className="max-h-32 min-h-11 flex-1 resize-none field-sizing-content rounded-[1.375rem] border-[0.5px] border-line bg-surface px-4 py-[0.6875rem] text-[17px] leading-[22px] text-heading placeholder:text-muted outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
            <button
              type="button"
              onClick={handleSend}
              disabled={isSending || !draft.trim()}
              aria-label={isSending ? 'Enviando' : 'Enviar'}
              className="h-11 w-11 shrink-0 rounded-full bg-accent-fill text-white flex items-center justify-center active:scale-95 transition-transform disabled:opacity-40"
            >
              <span className="material-symbols-outlined text-[24px]">arrow_upward</span>
            </button>
          </div>
        )}
      </footer>
    </div>
  );
}
