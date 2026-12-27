'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { TenantFormModal } from '@/components/TenantFormModal';
import { PayPaymentModal } from '@/components/PayPaymentModal';
import { PaymentDetailModal } from '@/components/PaymentDetailModal';
import { useAuth } from '@/hooks/useAuth';
import {
  tenantsApi,
  contractsApi,
  rentPaymentsApi,
  invitesApi,
  buildWhatsAppReminderUrl,
  shareReceiptOnWhatsApp,
  getBalance,
  getPaymentLabel,
  getPaymentsDue,
  getScheduledPayments,
  maintenanceReportStatusLabels,
  Tenant,
  Contract,
  RentPayment,
  MaintenanceReport,
} from '@/lib/api';
import { daysUntil, formatDate } from '@/lib/formatDate';
import { formatMoney as money } from '@/lib/formatMoney';
import { useToast } from '@/components/ToastProvider';
import { useConfirm } from '@/components/ConfirmProvider';
import { BarButton, NavigationBar } from '@/components/ios/NavigationBar';
import { useAppNavigation } from '@/hooks/useAppNavigation';
import { ListSkeleton, SegmentedControl } from '@/components/ios/Controls';
import { FormSection, SwitchField } from '@/components/ios/Form';
import { btnCompact, btnCompactPrimary, btnDestructive } from '@/components/ios/buttons';

const contractStatusLabels: Record<Contract['status'], string> = {
  DRAFT: 'Borrador',
  ACTIVE: 'Activo',
  EXPIRED: 'Expirado',
  AUTO_RENEWAL_PENDING: 'Renovación pendiente',
  CANCELLED: 'Cancelado',
};

export default function TenantProfilePage() {
  const { token } = useAuth();
  const { finishTo } = useAppNavigation();
  const params = useParams();
  const tenantId = params?.id as string;
  const { showToast } = useToast();
  const confirm = useConfirm();

  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [payments, setPayments] = useState<RentPayment[]>([]);
  const [reports, setReports] = useState<MaintenanceReport[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [inePhotos, setInePhotos] = useState<{ front?: string; back?: string }>({});

  const [tab, setTab] = useState<'resumen' | 'pagos' | 'contratos' | 'reportes'>('resumen');
  const [segment, setSegment] = useState<'pending' | 'paid' | 'scheduled'>('pending');
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [payTarget, setPayTarget] = useState<RentPayment | null>(null);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [revertingId, setRevertingId] = useState<string | null>(null);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [isCreatingInvite, setIsCreatingInvite] = useState(false);
  const [isSavingConsent, setIsSavingConsent] = useState(false);

  useEffect(() => {
    if (!token || !tenantId) return;
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, tenantId]);

  // Las fotos del INE se sirven por una ruta autenticada de admin, no una URL pública —
  // hay que traerlas como blob con el header de auth y armar un object URL, igual que
  // la descarga de PDFs/recibos.
  useEffect(() => {
    if (!token || !tenant) return;
    const objectUrls: string[] = [];

    const loadPhoto = async (side: 'front' | 'back', hasPhoto: boolean) => {
      if (!hasPhoto) return;
      try {
        const res = await fetch(tenantsApi.ineImageUrl(tenant.id, side), {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        objectUrls.push(url);
        setInePhotos((prev) => ({ ...prev, [side]: url }));
      } catch {
        // Sin bloquear el resto del perfil si una foto no carga
      }
    };

    loadPhoto('front', !!tenant.ineFrontUrl);
    loadPhoto('back', !!tenant.ineBackUrl);

    return () => objectUrls.forEach((url) => URL.revokeObjectURL(url));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, tenant?.id, tenant?.ineFrontUrl, tenant?.ineBackUrl]);

  // `silent` skips the full-page "Cargando..." replacement — used when
  // refreshing after an in-place action (paying, reverting, editing) so we
  // don't unmount the whole tree (and the open modal with it) mid-flow.
  const loadData = async (options?: { silent?: boolean }) => {
    if (!options?.silent) setIsLoading(true);
    setError('');
    try {
      const [tenantData, contractsData, paymentsData, reportsData] = await Promise.all([
        tenantsApi.get(tenantId, token!),
        contractsApi.list(token!),
        rentPaymentsApi.list(token!),
        tenantsApi.getReports(tenantId, token!),
      ]);
      setTenant(tenantData);
      setContracts(contractsData.filter((c) => c.tenantId === tenantId));
      setPayments(paymentsData.filter((p) => p.tenantId === tenantId));
      setReports(reportsData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar datos');
    } finally {
      if (!options?.silent) setIsLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!token || !tenant) return;
    const confirmed = await confirm({
      title: 'Eliminar inquilino',
      message: `¿Eliminar a ${tenant.fullName}? Esta acción no se puede deshacer.`,
      confirmLabel: 'Eliminar',
      destructive: true,
    });
    if (!confirmed) return;
    setIsDeleting(true);
    try {
      await tenantsApi.remove(tenant.id, token);
      finishTo('/tenants');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al eliminar', 'error');
      setIsDeleting(false);
    }
  };

  const handleReminder = (payment: RentPayment) => {
    window.open(buildWhatsAppReminderUrl(payment), '_blank');
  };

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

  const handleRevertPayment = async (payment: RentPayment) => {
    if (!token) return;
    const confirmed = await confirm('Se eliminarán todos los abonos de este pago y volverá a quedar pendiente. Para corregir uno solo, abre el detalle.');
    if (!confirmed) return;
    setRevertingId(payment.id);
    try {
      await rentPaymentsApi.revert(payment.id, token);
      await loadData({ silent: true });
      showToast('Pago revertido.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al revertir el pago', 'error');
    } finally {
      setRevertingId(null);
    }
  };

  const handleWhatsAppConsent = async (optIn: boolean) => {
    if (!token || !tenant) return;
    setIsSavingConsent(true);
    try {
      const { whatsappOptInAt } = await tenantsApi.setWhatsAppConsent(tenant.id, optIn, token);
      setTenant((current) => current && { ...current, whatsappOptInAt });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al guardar la autorización', 'error');
    } finally {
      setIsSavingConsent(false);
    }
  };

  const handleCreateInvite = async () => {
    if (!token || !tenant) return;
    setIsCreatingInvite(true);
    try {
      const invite = await invitesApi.create({ role: 'INQUILINO', tenantId: tenant.id }, token);
      setInviteLink(invite.link);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al generar el link de registro', 'error');
    } finally {
      setIsCreatingInvite(false);
    }
  };

  const handleCopyInviteLink = async () => {
    if (!inviteLink) return;
    await navigator.clipboard.writeText(inviteLink);
    showToast('Link copiado', 'success');
  };

  const handleDownloadReceipt = async (payment: RentPayment) => {
    if (!token) return;
    try {
      await rentPaymentsApi.downloadReceipt(payment.id, token);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al descargar el recibo', 'error');
    }
  };

  if (isLoading) {
    return (
      <ProtectedRoute requiredRole="ADMIN">
        <NavigationBar title="Inquilino" backHref="/tenants" />
        <div className="px-4 pt-2">
          <ListSkeleton />
        </div>
      </ProtectedRoute>
    );
  }

  if (!tenant) {
    return (
      <ProtectedRoute requiredRole="ADMIN">
        <NavigationBar title="Inquilino" backHref="/tenants" />
        <div className="p-4">
          <div className="bg-danger/10 border border-danger/30 rounded-lg p-3 text-xs text-danger">{error || 'No se pudo cargar el inquilino'}</div>
        </div>
      </ProtectedRoute>
    );
  }

  const activeContract = contracts.find((c) => c.status === 'ACTIVE');

  const paidPayments = payments.filter((p) => p.status === 'PAID');
  const punctualPayments = paidPayments.filter((p) => p.paidDate && p.paidDate.slice(0, 10) <= p.dueDate.slice(0, 10));
  const punctualityPercent = paidPayments.length > 0 ? Math.round((punctualPayments.length / paidPayments.length) * 100) : 0;

  const pendingPayments = getPaymentsDue(payments);
  const scheduledPayments = getScheduledPayments(payments);
  const paidHistory = [...paidPayments].sort((a, b) => new Date(b.paidDate ?? b.dueDate).getTime() - new Date(a.paidDate ?? a.dueDate).getTime());

  const listToShow = segment === 'pending' ? pendingPayments : segment === 'paid' ? paidHistory : scheduledPayments;
  const sortedContracts = [...contracts].sort((a, b) => new Date(b.startDate).getTime() - new Date(a.startDate).getTime());
  const openReportsCount = reports.filter((r) => r.status !== 'CLOSED').length;

  const initials = tenant.fullName
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
  const nextPayment = [...pendingPayments, ...scheduledPayments].sort((a, b) => +new Date(a.dueDate) - +new Date(b.dueDate))[0];
  const hasOverdue = payments.some((p) => p.status === 'OVERDUE');
  const statusBadge: Record<Contract['status'], string> = {
    DRAFT: 'bg-warning/10 text-warning',
    ACTIVE: 'bg-accent/10 text-accent',
    EXPIRED: 'bg-fill text-muted',
    AUTO_RENEWAL_PENDING: 'bg-warning/10 text-warning',
    CANCELLED: 'bg-danger/10 text-danger',
  };
  const reportBadge: Record<MaintenanceReport['status'], string> = {
    REPORTED: 'bg-warning/10 text-warning',
    IN_PROGRESS: 'bg-heading/10 text-heading',
    CLOSED: 'bg-fill text-muted',
  };
  const TABS = [
    { value: 'resumen' as const, label: 'Resumen' },
    { value: 'pagos' as const, label: 'Pagos', count: pendingPayments.length },
    { value: 'contratos' as const, label: 'Contratos' },
    { value: 'reportes' as const, label: 'Reportes', count: openReportsCount },
  ];

  return (
    <ProtectedRoute requiredRole="ADMIN">
      <NavigationBar
        title={tenant.fullName}
        backHref="/tenants"
        actions={<BarButton icon="edit" label="Editar inquilino" onClick={() => setIsEditOpen(true)} />}
      />

      <main className="w-full max-w-3xl mx-auto px-4 pt-2 flex-1 flex flex-col gap-4">
        {error && <div className="bg-danger/10 border border-danger/30 rounded-lg p-3 text-xs text-danger">{error}</div>}

        {/* Ficha centrada, como en Contactos */}
        <section className="flex flex-col items-center text-center">
          <span className="h-20 w-20 rounded-full bg-primary text-white flex items-center justify-center text-[30px] font-semibold">{initials}</span>
          <h2 className="mt-3 text-[22px] leading-7 font-bold text-heading">{tenant.fullName}</h2>
          <p className="text-[15px] leading-5 text-muted">
            {activeContract?.property?.name ?? 'Sin contrato activo'}
            {tenant.status !== 'ACTIVE' && ` · ${tenant.status === 'EVICTED' ? 'Desalojado' : 'Finalizado'}`}
          </p>
          {tenant.phone && (
            <div className="mt-4 grid w-full max-w-sm grid-cols-2 gap-3">
              <a href={`tel:${tenant.phone}`} className={btnCompact}>
                <span className="material-symbols-outlined text-[20px]">call</span>
                Llamar
              </a>
              <a href={`https://wa.me/52${tenant.phone.replace(/\D/g, '').slice(-10)}`} target="_blank" rel="noopener noreferrer" className={btnCompact}>
                <span className="material-symbols-outlined text-[20px]">chat</span>
                WhatsApp
              </a>
            </div>
          )}
        </section>

        <SegmentedControl segments={TABS} value={tab} onChange={setTab} label="Secciones del inquilino" />

        {tab === 'resumen' && (
          <div className="flex flex-col gap-3.5">
            {/* Datos personales */}
            <section className="card-ksared p-4">
              <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-line">
                <div className="flex items-center gap-2">
                  <span className="flex items-center justify-center w-7 h-7 rounded-lg bg-heading/10 text-heading">
                    <span className="material-symbols-outlined text-base text-heading">badge</span>
                  </span>
                  <h3 className="font-sans font-semibold text-sm text-heading">Datos personales</h3>
                </div>
                {tenant.ineFrontUrl && (
                  <span className="text-[12px] font-medium text-accent flex items-center gap-0.5">
                    <span className="material-symbols-outlined text-xs fill">verified</span> INE capturado
                  </span>
                )}
              </div>
              <div className="space-y-3 text-xs">
                {[
                  { icon: 'phone_iphone', label: 'Teléfono', value: tenant.phone, copy: true },
                  { icon: 'mail', label: 'Correo electrónico', value: tenant.email },
                  { icon: 'fingerprint', label: 'Clave de elector', value: tenant.idDocument },
                  { icon: 'id_card', label: 'CURP', value: tenant.curp },
                  { icon: 'cake', label: 'Fecha de nacimiento', value: tenant.birthDate ? formatDate(tenant.birthDate) : null },
                  {
                    icon: 'event_available',
                    label: 'Vigencia del INE',
                    value: tenant.ineExpiryDate ? `${formatDate(tenant.ineExpiryDate)}${daysUntil(tenant.ineExpiryDate) < 0 ? ' · vencida' : ''}` : null,
                  },
                  { icon: 'home_pin', label: 'Domicilio', value: tenant.address },
                ].map((row) => (
                  <div key={row.label} className="flex items-center justify-between py-0.5 gap-3">
                    <div className="text-muted flex items-center gap-1.5 shrink-0">
                      <span className="material-symbols-outlined text-sm text-muted">{row.icon}</span>
                      <span>{row.label}</span>
                    </div>
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-semibold text-heading truncate text-right">{row.value || '—'}</span>
                      {row.copy && row.value && (
                        <button
                          aria-label="Copiar teléfono"
                          onClick={() => {
                            navigator.clipboard.writeText(row.value as string);
                            showToast('Teléfono copiado', 'success');
                          }}
                          className="text-muted hover:text-accent active:scale-90 transition-transform"
                          type="button"
                        >
                          <span className="material-symbols-outlined text-sm">content_copy</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <FormSection footer="Actívalo sólo si el inquilino aceptó recibirlos. Puede salirse respondiendo BAJA.">
              <SwitchField
                label="Avisos por WhatsApp"
                detail={tenant.phone ? 'Recibos, recordatorios y contrato' : 'Registra primero su teléfono'}
                checked={Boolean(tenant.whatsappOptInAt)}
                disabled={isSavingConsent || !tenant.phone}
                onChange={handleWhatsAppConsent}
              />
            </FormSection>

            {/* Detalles del arrendamiento */}
            {activeContract && (
              <section className="card-ksared p-4">
                <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-line">
                  <div className="flex items-center gap-2">
                    <span className="flex items-center justify-center w-7 h-7 rounded-lg bg-accent/10 text-accent">
                      <span className="material-symbols-outlined text-base text-accent">apartment</span>
                    </span>
                    <h3 className="font-sans font-semibold text-sm text-heading">Detalles del arrendamiento</h3>
                  </div>
                  {hasOverdue ? (
                    <span className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 text-[12px] font-semibold text-danger bg-danger/10 px-2 py-0.5 rounded-md">
                      <span className="w-1.5 h-1.5 rounded-full bg-danger-fill"></span> Con adeudo
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-accent bg-accent/10 px-2 py-0.5 rounded-md">
                      <span className="w-1.5 h-1.5 rounded-full bg-accent-fill"></span> Al corriente
                    </span>
                  )}
                </div>
                <div className="space-y-2.5 text-xs">
                  <div>
                    <div className="text-[12px] text-muted font-medium">Inmueble asignado</div>
                    <div className="font-semibold text-heading text-sm mt-0.5">{activeContract.property?.name ?? '—'}</div>
                    {activeContract.property?.city && <div className="text-[12px] text-muted">{activeContract.property.city}</div>}
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-line">
                    <div className="bg-fill p-2.5 rounded-lg">
                      <div className="text-[11px] text-muted uppercase font-bold tracking-wider">Renta Mensual</div>
                      <div className="text-sm font-bold text-heading mt-0.5">
                        {money(activeContract.monthlyRent)} <span className="text-[11px] font-medium text-muted">MXN</span>
                      </div>
                      <div className="text-[11px] text-accent font-medium mt-0.5 flex items-center gap-0.5">
                        <span className="material-symbols-outlined text-[11px]">event_available</span> Día {activeContract.paymentDay} c/mes
                      </div>
                    </div>
                    <div className="bg-fill p-2.5 rounded-lg">
                      <div className="text-[11px] text-muted uppercase font-bold tracking-wider">Próximo Cobro</div>
                      <div className="text-sm font-bold text-heading mt-0.5">{nextPayment ? formatDate(nextPayment.dueDate) : '—'}</div>
                      {nextPayment && (
                        <div className="text-[11px] text-heading/80 font-medium mt-0.5 flex items-center gap-0.5">
                          <span className="material-symbols-outlined text-[11px] text-heading">schedule</span>
                          {daysUntil(nextPayment.dueDate) >= 0 ? `En ${daysUntil(nextPayment.dueDate)} días` : `Hace ${-daysUntil(nextPayment.dueDate)} días`}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-1 text-[12px]">
                    <span className="text-muted">Depósito en garantía:</span>
                    <span className="font-semibold text-heading">{money(activeContract.depositAmount)} MXN</span>
                  </div>
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="text-muted">Vigencia de contrato:</span>
                    <span className="font-semibold text-heading">
                      {formatDate(activeContract.startDate)} – {activeContract.endDate ? formatDate(activeContract.endDate) : '—'}
                    </span>
                  </div>
                </div>
              </section>
            )}

            {/* Notas de administración */}
            <section className="card-ksared p-4 bg-surface">
              <div className="flex items-center justify-between pb-2 mb-2">
                <div className="flex items-center gap-2">
                  <span className="flex items-center justify-center w-7 h-7 rounded-lg bg-heading/10 text-heading">
                    <span className="material-symbols-outlined text-base">sticky_note_2</span>
                  </span>
                  <h3 className="font-sans font-semibold text-sm text-heading">Notas de administración</h3>
                </div>
                <button
                  onClick={() => setIsEditOpen(true)}
                  className="text-xs font-semibold text-accent hover:text-heading flex items-center gap-0.5 transition-colors"
                  type="button"
                >
                  <span className="material-symbols-outlined text-sm">{tenant.notes ? 'edit' : 'add'}</span> {tenant.notes ? 'Editar nota' : 'Añadir nota'}
                </button>
              </div>
              <div className="bg-fill p-3 rounded-lg border border-line">
                <p className="text-xs text-heading/90 leading-relaxed font-normal whitespace-pre-wrap">
                  {tenant.notes || 'Sin notas registradas. Usa este espacio para observaciones internas sobre el inquilino.'}
                </p>
              </div>
            </section>

            {/* Fotografías del INE */}
            {(tenant.ineFrontUrl || tenant.ineBackUrl) && (
              <section className="card-ksared p-4">
                <div className="flex items-center gap-2 mb-3">
                  <span className="flex items-center justify-center w-7 h-7 rounded-lg bg-heading/10 text-heading">
                    <span className="material-symbols-outlined text-base">id_card</span>
                  </span>
                  <h3 className="font-sans font-semibold text-sm text-heading">Fotografías del INE</h3>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(['front', 'back'] as const).map(
                    (side) =>
                      inePhotos[side] && (
                        <a key={side} href={inePhotos[side]} target="_blank" rel="noopener noreferrer" className="block">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={inePhotos[side]}
                            alt={side === 'front' ? 'Frente del INE' : 'Reverso del INE'}
                            className="w-full rounded-lg border border-line"
                          />
                          <p className="text-[11px] text-muted text-center mt-1">{side === 'front' ? 'Frente' : 'Reverso'}</p>
                        </a>
                      ),
                  )}
                </div>
              </section>
            )}

            {/* Acceso al portal */}
            <section className="card-ksared p-4">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <span className="flex items-center justify-center w-7 h-7 rounded-lg bg-accent/10 text-accent">
                    <span className="material-symbols-outlined text-base text-accent">vpn_key</span>
                  </span>
                  <h3 className="font-sans font-semibold text-sm text-heading">Acceso al portal inquilino</h3>
                </div>
                <span className={`w-2.5 h-2.5 rounded-full ring-4 ${tenant.userId ? 'bg-accent-fill ring-accent/20' : 'bg-neutral ring-line'}`}></span>
              </div>
              {tenant.userId ? (
                <p className="text-xs text-heading/80">
                  Estado: <strong className="text-accent">Activo</strong> • Inicia sesión con su teléfono.
                </p>
              ) : !tenant.phone ? (
                <p className="text-xs text-heading/80">Agrega un teléfono al inquilino antes de generar su link de registro.</p>
              ) : (
                <>
                  <p className="text-xs text-heading/80">
                    Estado: <strong className="text-warning">Sin cuenta</strong> • Genera un link de un solo uso para que se registre.
                  </p>
                  {inviteLink ? (
                    <div className="mt-3 flex items-center gap-2 bg-fill rounded-lg px-3 py-2 border border-line">
                      <p className="text-xs text-heading truncate flex-1">{inviteLink}</p>
                      <button onClick={handleCopyInviteLink} className="text-accent text-xs font-semibold shrink-0">
                        Copiar
                      </button>
                    </div>
                  ) : (
                    <div className="mt-3 flex gap-2">
                      <button onClick={handleCreateInvite} disabled={isCreatingInvite} className={`${btnCompactPrimary} flex-1`} type="button">
                        <span className="material-symbols-outlined text-sm">link</span> {isCreatingInvite ? 'Generando...' : 'Generar link de registro'}
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>

            <button type="button" onClick={handleDelete} disabled={isDeleting} className={btnDestructive}>
              Eliminar inquilino
            </button>
          </div>
        )}

        {tab === 'pagos' && (
          <div className="flex flex-col gap-3.5">
            <div className="grid grid-cols-2 gap-2">
              <div className="card-ksared p-3">
                <div className="text-[11px] text-muted uppercase font-bold tracking-wider">Puntualidad</div>
                <div className="text-xl font-bold text-heading mt-0.5">{punctualityPercent}%</div>
                <div className="text-[11px] text-accent font-medium">
                  {punctualPayments.length}/{paidPayments.length} puntuales
                </div>
              </div>
              <div className="card-ksared p-3">
                <div className="text-[11px] text-muted uppercase font-bold tracking-wider">Pagos</div>
                <div className="text-xl font-bold text-heading mt-0.5">{paidPayments.length}</div>
                <div className="text-[11px] text-muted font-medium">de {payments.length} registrados</div>
              </div>
            </div>

            <SegmentedControl
              segments={[
                { value: 'pending', label: 'Por pagar', count: pendingPayments.length },
                { value: 'scheduled', label: 'Programados', count: scheduledPayments.length },
                { value: 'paid', label: 'Pagados', count: paidHistory.length },
              ]}
              value={segment}
              onChange={setSegment}
              label="Estado de los pagos"
            />

            {listToShow.length === 0 ? (
              <div className="card-ksared p-6 text-center text-xs text-muted">
                {segment === 'paid' ? 'Aún no hay pagos registrados.' : 'Sin pagos en esta sección.'}
              </div>
            ) : (
              listToShow.map((payment) => {
                const isOverdue = payment.status === 'OVERDUE';
                const isPaid = payment.status === 'PAID';
                const remaining = getBalance(payment);
                return (
                  <article key={payment.id} className={`card-ksared p-3.5 relative overflow-hidden ${isOverdue ? 'border-danger/30' : ''}`}>
                    <button
                      type="button"
                      onClick={() => setDetailId(payment.id)}
                      aria-label="Ver detalle del pago"
                      className="flex w-full items-start justify-between gap-2 text-left"
                    >
                      <div>
                        <p className="text-sm font-bold text-heading">{formatDate(isPaid ? (payment.paidDate ?? payment.dueDate) : payment.dueDate)}</p>
                        <p className="text-[12px] text-muted">
                          {getPaymentLabel(payment)}
                          {payment.paymentNumber && ` · ${payment.paymentNumber}/${payment.totalPaymentsInContract}`}
                          {!isPaid && Number(payment.amountPaid) > 0 && ` · abonado ${money(payment.amountPaid)}`}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className={`text-sm font-bold ${isPaid ? 'text-accent' : isOverdue ? 'text-danger' : 'text-heading'}`}>{money(payment.amountDue)}</p>
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-lg text-[11px] font-bold ${
                            isPaid ? 'bg-accent/12 text-accent' : isOverdue ? 'bg-danger/10 text-danger' : 'bg-warning/12 text-warning'
                          }`}
                        >
                          {isPaid ? 'Pagado' : isOverdue ? 'Vencido' : 'Próximo'}
                        </span>
                      </div>
                    </button>
                    {isPaid ? (
                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleShareReceipt(payment)}
                          disabled={sharingId === payment.id}
                          className={`${btnCompact} flex-1`}
                        >
                          <span className="material-symbols-outlined text-[20px]">chat</span>
                          {sharingId === payment.id ? 'Enviando…' : 'Enviar recibo'}
                        </button>
                        <button type="button" onClick={() => handleDownloadReceipt(payment)} aria-label="Descargar recibo" className={btnCompact}>
                          <span className="material-symbols-outlined text-[20px]">download</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRevertPayment(payment)}
                          disabled={revertingId === payment.id}
                          aria-label="Revertir pago"
                          className={btnCompact}
                        >
                          <span className="material-symbols-outlined text-[20px] text-warning">undo</span>
                        </button>
                      </div>
                    ) : (
                      <div className="mt-3 flex gap-2">
                        <button type="button" onClick={() => handleReminder(payment)} className={`${btnCompact} flex-1`}>
                          <span className="material-symbols-outlined text-[20px]">chat</span>
                          Recordar
                        </button>
                        <button type="button" onClick={() => setPayTarget(payment)} className={`${btnCompactPrimary} flex-1`}>
                          {remaining < Number(payment.amountDue) ? `Cobrar ${money(remaining)}` : 'Registrar pago'}
                        </button>
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        )}

        {tab === 'contratos' && (
          <div className="flex flex-col gap-3.5">
            {sortedContracts.length === 0 ? (
              <div className="card-ksared p-6 text-center text-xs text-muted">Sin contratos registrados todavía.</div>
            ) : (
              sortedContracts.map((c) => (
                <Link key={c.id} href={`/contracts/${c.id}`} className="card-ksared p-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-[16px] text-heading">description</span>
                      <p className="text-sm font-bold text-heading truncate">{c.property?.name ?? '—'}</p>
                    </div>
                    <p className="text-[12px] text-muted mt-0.5">
                      {formatDate(c.startDate)} – {c.endDate ? formatDate(c.endDate) : '—'} · {money(c.monthlyRent)}/mes
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className={`px-2 py-0.5 rounded-md text-[12px] font-semibold ${statusBadge[c.status]}`}>{contractStatusLabels[c.status]}</span>
                    <span className="material-symbols-outlined text-[18px] text-muted">chevron_right</span>
                  </div>
                </Link>
              ))
            )}
          </div>
        )}

        {tab === 'reportes' && (
          <div className="flex flex-col gap-3.5">
            {reports.length === 0 ? (
              <div className="card-ksared p-6 text-center text-xs text-muted">Sin incidencias reportadas.</div>
            ) : (
              reports.map((report) => (
                <Link key={report.id} href={`/tenants/${tenantId}/reports/${report.id}`} className="card-ksared p-3.5 flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-heading font-medium truncate">{report.description}</p>
                    <div className="flex items-center gap-2 mt-1">
                      <span className={`px-2 py-0.5 rounded-md text-[12px] font-semibold ${reportBadge[report.status]}`}>
                        {maintenanceReportStatusLabels[report.status]}
                      </span>
                      <span className="text-[12px] text-muted">{formatDate(report.createdAt)}</span>
                    </div>
                  </div>
                  <span className="material-symbols-outlined text-[18px] text-muted shrink-0">chevron_right</span>
                </Link>
              ))
            )}
          </div>
        )}
      </main>

      <TenantFormModal isOpen={isEditOpen} onClose={() => setIsEditOpen(false)} tenant={tenant} onSaved={() => loadData({ silent: true })} />
      <PayPaymentModal payment={payTarget} isOpen={!!payTarget} onClose={() => setPayTarget(null)} onPaid={() => loadData({ silent: true })} />
      <PaymentDetailModal paymentId={detailId} onClose={() => setDetailId(null)} onChanged={() => loadData({ silent: true })} />
    </ProtectedRoute>
  );
}
