'use client';

import Link from 'next/link';
import { MaintenanceReport, MaintenanceReportStatus, maintenanceReportStatusLabels } from '@/lib/api';
import { formatDate } from '@/lib/formatDate';

// Tarjeta de reporte. La usan el inbox
// global del admin, el perfil del inquilino (lado admin) y el portal del inquilino.
export const reportStatusBadge: Record<MaintenanceReportStatus, string> = {
  REPORTED: 'bg-warning/12 text-warning',
  IN_PROGRESS: 'bg-info/12 text-info',
  CLOSED: 'bg-accent/15 text-accent',
};

export const reportFolio = (r: MaintenanceReport) => `#REP-${r.id.slice(-4).toUpperCase()}`;

export function ReportCard({ report, href, showTenant = true }: { report: MaintenanceReport; href: string; showTenant?: boolean }) {
  return (
    <Link href={href} className="flex items-center gap-3 rounded-xl bg-surface p-4 active:bg-fill transition-colors">
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className="truncate text-[17px] leading-[22px] font-semibold text-heading">
            {showTenant ? report.tenant?.fullName ?? '—' : `Reporte ${reportFolio(report)}`}
          </span>
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[13px] font-semibold ${reportStatusBadge[report.status]}`}>
            {maintenanceReportStatusLabels[report.status]}
          </span>
        </span>
        <span className="mt-0.5 line-clamp-2 text-[15px] leading-5 text-subtle">{report.description}</span>
        <span className="mt-1 block truncate text-[13px] leading-[18px] text-muted">
          {report.property?.name ?? 'Sin propiedad'} · {formatDate(report.createdAt)}
        </span>
      </span>
      <span className="material-symbols-outlined text-[20px] text-muted">chevron_right</span>
    </Link>
  );
}
