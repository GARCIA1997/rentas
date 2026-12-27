'use client';

import { Suspense, useEffect, useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import { useScreenState } from '@/hooks/useScreenState';
import { hasScreenState } from '@/lib/screenState';
import { useTabParam } from '@/hooks/useTabParam';
import { handoverLabels, meApi, MyTenant, Contract, RentPayment, MaintenanceReport, getBalance, getPaymentLabel, getPaymentsDue, getScheduledPayments } from '@/lib/api';
import { currentContract } from '@/lib/contractTerm';
import { formatDate } from '@/lib/formatDate';
import { useToast } from '@/components/ToastProvider';
import { formatMoney } from '@/lib/formatMoney';
import { Modal } from '@/components/Modal';
import { SubmitProofModal } from '@/components/SubmitProofModal';
import { BarButton, NavigationBar } from '@/components/ios/NavigationBar';
import { EmptyState, ListSkeleton, SegmentedControl } from '@/components/ios/Controls';
import { FormSection, ListRow, TextAreaField } from '@/components/ios/Form';
import { btnCompact, btnNeutral } from '@/components/ios/buttons';
import { ReportCard } from '@/components/ReportCard';

const SECTIONS = ['perfil', 'reportes'] as const;

function TenantProfile() {
  const { token } = useAuth();
  const router = useRouter();
  const { showToast } = useToast();
  // ?tab=reportes: atajo "Reportar" del inicio y regreso del chat a la lista.
  const [tab, setTab] = useTabParam(SECTIONS, 'perfil');
  const [tenant, setTenant] = useScreenState<MyTenant | null | undefined>('me.tenant', undefined);
  const [contracts, setContracts] = useScreenState<Contract[]>('me.contracts', []);
  const [payments, setPayments] = useScreenState<RentPayment[]>('me.payments', []);
  const [isLoading, setIsLoading] = useState(() => !hasScreenState('me.contracts'));
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadingReceiptId, setDownloadingReceiptId] = useState<string | null>(null);
  const [paymentSegment, setPaymentSegment] = useState<'pending' | 'paid' | 'scheduled'>('pending');
  const [proofTarget, setProofTarget] = useState<RentPayment | null>(null);
  const [reports, setReports] = useScreenState<MaintenanceReport[]>('me.reports', []);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [reportDescription, setReportDescription] = useState('');
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);

  const loadReports = (authToken: string) => meApi.getMyReports(authToken).then(setReports);

  const load = async () => {
    if (!token) return;
    await Promise.all([meApi.getTenant(token), meApi.getContracts(token), meApi.getPayments(token), loadReports(token)])
      .then(([tenantData, contractsData, paymentsData]) => {
        setTenant(tenantData);
        setContracts(contractsData);
        setPayments(paymentsData);
      });
  };

  useEffect(() => {
    load()
      .catch(() => {})
      .finally(() => setIsLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);
  usePullToRefresh(load);

  const handleSubmitReport = async () => {
    if (!token || !reportDescription.trim()) return;
    setIsSubmittingReport(true);
    try {
      const created = await meApi.createReport(reportDescription.trim(), token);
      setReportDescription('');
      setIsReportModalOpen(false);
      showToast('Incidencia reportada. El administrador fue notificado.', 'success');
      router.push(`/profile/reports/${created.id}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al reportar la incidencia', 'error');
    } finally {
      setIsSubmittingReport(false);
    }
  };

  const handleDownload = async (key: string, download: (token: string) => Promise<void>) => {
    if (!token) return;
    setDownloadingId(key);
    try {
      await download(token);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al descargar', 'error');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadReceipt = async (id: string) => {
    if (!token) return;
    setDownloadingReceiptId(id);
    try {
      await meApi.downloadReceipt(id, token);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al descargar el recibo', 'error');
    } finally {
      setDownloadingReceiptId(null);
    }
  };

  // Calculate punctuality: % of payments that were paid on or before due date
  const paidPayments = useMemo(() => payments.filter((p) => p.status === 'PAID'), [payments]);
  const punctualPayments = useMemo(
    () =>
      paidPayments.filter((p) => {
        if (!p.paidDate) return false;
        return p.paidDate.slice(0, 10) <= p.dueDate.slice(0, 10);
      }),
    [paidPayments],
  );
  const punctualityPercent = useMemo(
    () => (paidPayments.length > 0 ? Math.round((punctualPayments.length / paidPayments.length) * 100) : 0),
    [paidPayments, punctualPayments],
  );

  // Filter payments by segment
  const pendingPayments = useMemo(() => getPaymentsDue(payments), [payments]);
  const scheduledPayments = useMemo(() => getScheduledPayments(payments), [payments]);
  const displayedPayments = useMemo(
    () =>
      paymentSegment === 'pending'
        ? pendingPayments
        : paymentSegment === 'paid'
          ? [...paidPayments].sort((a, b) => new Date(b.paidDate ?? b.dueDate).getTime() - new Date(a.paidDate ?? a.dueDate).getTime())
          : scheduledPayments,
    [paymentSegment, pendingPayments, scheduledPayments, paidPayments],
  );

  const activeContract = currentContract(contracts) ?? contracts[0];
  // De todos los contratos: tras renovar, el acta de entrega se queda en el primero.
  const documents = contracts.flatMap((contract) => [
    ...(contract.signedCopy
      ? [
          {
            key: contract.signedCopy.id,
            label: 'Contrato con firmas',
            detail: `Inicia el ${formatDate(contract.startDate)}`,
            download: (t: string) => meApi.downloadSignedCopy(contract.id, t),
          },
        ]
      : []),
    ...(contract.handovers ?? []).map(({ id, type, date }) => ({
      key: id,
      label: handoverLabels[type],
      detail: formatDate(date),
      download: (t: string) => meApi.downloadHandover(id, t),
    })),
    ...(contract.settlement
      ? [
          {
            key: contract.settlement.id,
            label: 'Liquidación del depósito',
            detail: formatDate(contract.settlement.createdAt),
            download: (t: string) => meApi.downloadSettlement(contract.id, t),
          },
        ]
      : []),
  ]);
  const openReports = reports.filter((r) => r.status !== 'CLOSED').length;

  const card = 'bg-surface rounded-xl p-4';

  return (
    <>
      <NavigationBar
        large
        showAccount
        title="Mi renta"
        subtitle={tenant?.currentProperty?.name}
        actions={tenant && tab === 'reportes' && <BarButton isProminent icon="add" label="Reportar incidencia" onClick={() => setIsReportModalOpen(true)} />}
      >
        <SegmentedControl
          segments={[
            { value: 'perfil', label: 'Contrato y pagos' },
            { value: 'reportes', label: 'Reportes', count: openReports },
          ]}
          value={tab}
          onChange={setTab}
          label="Secciones"
        />
      </NavigationBar>

      <main className="w-full max-w-5xl mx-auto px-4 pt-4 space-y-4">
        {isLoading ? (
          <ListSkeleton />
        ) : !tenant ? (
          <div className={`${card} text-center`}>
            <span className="material-symbols-outlined text-[36px] text-muted">link_off</span>
            <p className="text-xs text-subtle mt-1">
              Tu cuenta aún no está vinculada a ningún contrato. Contacta al administrador si crees que esto es un error.
            </p>
          </div>
        ) : tab === 'perfil' ? (
          <>
            <section className={card}>
              <div className="flex items-center gap-3 pb-3 mb-2 border-b border-line">
                <div className="w-12 h-12 rounded-full bg-accent-fill text-white flex items-center justify-center font-bold text-sm">
                  {tenant.fullName
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((w) => w[0])
                    .join('')
                    .toUpperCase()}
                </div>
                <div className="min-w-0">
                  <h2 className="text-[0.95rem] font-bold text-heading truncate">{tenant.fullName}</h2>
                  <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-accent bg-accent/10 px-2 py-0.5 rounded-full">
                    <span className="w-1.5 h-1.5 rounded-full bg-accent-fill"></span>
                    Inquilino activo
                  </span>
                </div>
              </div>
              <InfoRow icon="call" label="Teléfono" value={tenant.phone ?? '—'} />
              <InfoRow icon="mail" label="Email" value={tenant.email ?? '—'} />
              <InfoRow icon="badge" label="Identificación" value={tenant.idDocument ?? '—'} />
            </section>

            {tenant.currentProperty && (
              <section className={card}>
                <SectionHead icon="apartment" title="Mi propiedad" right={tenant.currentProperty.propertyType === 'HOUSE' ? 'Casa' : 'Local'} />
                <p className="text-[0.875rem] font-bold text-heading">{tenant.currentProperty.name}</p>
                <p className="text-[0.75rem] text-subtle flex items-center gap-1 mt-0.5">
                  <span className="material-symbols-outlined text-[14px] text-muted">location_on</span>
                  {tenant.currentProperty.address}, {tenant.currentProperty.city}
                </p>
              </section>
            )}

            <section className={card}>
              <SectionHead icon="contract" title="Mi contrato" right={activeContract ? `${activeContract.durationMonths} meses` : undefined} />
              {activeContract ? (
                <>
                  <div className="grid grid-cols-2 gap-3 mb-3">
                    <div className="p-2.5 rounded-md bg-fill border border-line">
                      <span className="text-[11px] font-medium text-muted block">Renta mensual</span>
                      <span className="text-headline-sm font-sans font-bold text-heading">${Number(activeContract.monthlyRent).toLocaleString('es-MX')}</span>
                    </div>
                    <div className="p-2.5 rounded-md bg-fill border border-line">
                      <span className="text-[11px] font-medium text-muted block">Depósito</span>
                      <span className="text-headline-sm font-sans font-bold text-heading">${Number(activeContract.depositAmount).toLocaleString('es-MX')}</span>
                    </div>
                  </div>
                  <InfoRow
                    icon="date_range"
                    label="Vigencia"
                    value={`${formatDate(activeContract.startDate)} — ${activeContract.endDate ? formatDate(activeContract.endDate) : '—'}`}
                  />
                  <InfoRow icon="water_drop" label="Agua incluida" value={activeContract.waterIncluded ? 'Sí' : 'No'} />
                  <InfoRow icon="person" label="Representante" value={activeContract.representative?.fullName ?? '—'} />
                  <InfoRow icon="history_edu" label="Firmado" value={activeContract.signedAt ? formatDate(activeContract.signedAt) : 'Pendiente'} />
                  {activeContract.documentUrl && (
                    <button
                      onClick={() => handleDownload(activeContract.id, (t) => meApi.downloadContractPdf(activeContract.id, t))}
                      disabled={downloadingId === activeContract.id}
                      className={`${btnNeutral} mt-3 w-full`}
                      type="button"
                    >
                      <span className="material-symbols-outlined text-[20px]">download</span>
                      {downloadingId === activeContract.id ? 'Descargando...' : 'Descargar contrato PDF'}
                    </button>
                  )}
                  {documents.length > 0 && (
                    <div className="mt-3 overflow-hidden rounded-xl bg-fill/60 divide-y divide-line">
                      {documents.map(({ key, label, detail, download }) => (
                        <ListRow
                          key={key}
                          label={label}
                          detail={detail}
                          trailingIcon="download"
                          disabled={downloadingId === key}
                          onClick={() => handleDownload(key, download)}
                        />
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <p className="text-xs text-muted">Aún no tienes un contrato registrado.</p>
              )}
            </section>

            {payments.length > 0 && (
              <div className="grid grid-cols-2 gap-3">
                <div className={card}>
                  <span className="text-[12px] font-semibold text-muted uppercase tracking-wide">Puntualidad</span>
                  <p className="text-accent font-bold text-2xl mt-0.5">{punctualityPercent}%</p>
                  <p className="text-[12px] text-muted">
                    {punctualPayments.length} de {paidPayments.length} pagos puntuales
                  </p>
                </div>
                <div className={card}>
                  <span className="text-[12px] font-semibold text-muted uppercase tracking-wide">Pagos totales</span>
                  <p className="text-heading font-bold text-2xl mt-0.5">{paidPayments.length}</p>
                  <p className="text-[12px] text-muted">de {payments.length} registrados</p>
                </div>
              </div>
            )}

            {payments.length > 0 && (
              <section className={card}>
                <SectionHead icon="payments" title="Historial de pagos" />
                <div className="mb-3">
                  <SegmentedControl
                    segments={[
                      { value: 'pending', label: 'Por pagar', count: pendingPayments.length },
                      { value: 'paid', label: 'Pagados', count: paidPayments.length },
                      { value: 'scheduled', label: 'Futuros', count: scheduledPayments.length },
                    ]}
                    value={paymentSegment}
                    onChange={setPaymentSegment}
                    label="Estado de los pagos"
                  />
                </div>
                {displayedPayments.length === 0 ? (
                  <p className="text-xs text-muted text-center py-6">
                    {paymentSegment === 'pending'
                      ? 'No hay pagos por pagar. ¡Felicidades!'
                      : paymentSegment === 'paid'
                        ? 'Aún no hay pagos registrados.'
                        : 'No hay pagos programados.'}
                  </p>
                ) : (
                  <div className="divide-y divide-line">
                    {displayedPayments.map((payment) => {
                      const overdue = payment.status === 'OVERDUE';
                      const badge =
                        paymentSegment === 'paid'
                          ? ['bg-accent/15 text-accent', 'Pagado']
                          : overdue
                            ? ['bg-danger/10 text-danger', 'Vencido']
                            : paymentSegment === 'scheduled'
                              ? ['bg-info/12 text-heading', 'Programado']
                              : ['bg-warning/12 text-warning', 'Próximo'];
                      return (
                        <div key={payment.id} className="py-2.5">
                          <div className="flex items-center justify-between">
                            <div>
                              <p className="text-[0.8125rem] font-semibold text-heading">
                                {formatDate(paymentSegment === 'paid' ? (payment.paidDate ?? payment.dueDate) : payment.dueDate)}
                              </p>
                              <p className="text-[12px] text-muted">
                                {getPaymentLabel(payment)} · {formatMoney(payment.amountDue)}
                                {payment.paymentNumber ? ` · ${payment.paymentNumber}/${payment.totalPaymentsInContract}` : ''}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className={`px-2 py-0.5 rounded-full text-[12px] font-semibold ${badge[0]}`}>{badge[1]}</span>
                              {Number(payment.amountPaid) > 0 && (
                                <button
                                  onClick={() => handleDownloadReceipt(payment.id)}
                                  disabled={downloadingReceiptId === payment.id}
                                  aria-label="Descargar recibo"
                                  className="h-11 w-11 -mr-2 flex items-center justify-center text-heading rounded-full active:bg-fill disabled:opacity-50"
                                  type="button"
                                >
                                  <span className="material-symbols-outlined text-[18px]">receipt_long</span>
                                </button>
                              )}
                            </div>
                          </div>
                          {payment.status !== 'PAID' && <ProofStatus payment={payment} onSend={() => setProofTarget(payment)} />}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
          </>
        ) : (
          <>
            {reports.length === 0 ? (
              <EmptyState icon="build" title="Sin reportes">
                ¿Algo no funciona? Toca + para avisar al administrador.
              </EmptyState>
            ) : (
              <div className="space-y-3">
                {reports.map((report) => (
                  <ReportCard key={report.id} report={report} href={`/profile/reports/${report.id}`} showTenant={false} />
                ))}
              </div>
            )}
          </>
        )}
      </main>

      <SubmitProofModal payment={proofTarget} onClose={() => setProofTarget(null)} onSent={() => token && meApi.getPayments(token).then(setPayments)} />

      <Modal
        isOpen={isReportModalOpen}
        onClose={() => setIsReportModalOpen(false)}
        title="Reportar incidencia"
        subtitle={tenant?.currentProperty?.name}
        action={{
          label: isSubmittingReport ? 'Enviando…' : 'Enviar',
          onClick: handleSubmitReport,
          disabled: isSubmittingReport || !reportDescription.trim(),
        }}
      >
        <FormSection title="¿Qué pasa?" footer={`El administrador recibe un aviso y te responde aquí mismo. ${reportDescription.length} de 500.`}>
          <TextAreaField
            label="Descripción de la incidencia"
            hideLabel
            rows={5}
            maxLength={500}
            value={reportDescription}
            onChange={setReportDescription}
            placeholder="El calentador no enciende desde el sábado"
          />
        </FormSection>
      </Modal>
    </>
  );
}

/** Abonado, saldo y el comprobante más reciente de un pago sin liquidar. */
function ProofStatus({ payment, onSend }: { payment: RentPayment; onSend: () => void }) {
  if (payment.contract?.status === 'CANCELLED') return null;
  const latest = payment.proofs?.[0];
  return (
    <div className="mt-2 space-y-2">
      {Number(payment.amountPaid) > 0 && (
        <p className="text-[13px] leading-[18px] text-subtle">
          Abonaste {formatMoney(payment.amountPaid)}. Te falta {formatMoney(getBalance(payment))}.
        </p>
      )}
      {latest?.status === 'REJECTED' && <p className="text-[13px] leading-[18px] text-danger">Comprobante rechazado: {latest.rejectionReason}</p>}
      {latest?.status === 'PENDING' ? (
        <p className="text-[13px] leading-[18px] text-warning">Comprobante de {formatMoney(latest.amount)} en revisión.</p>
      ) : (
        <button type="button" onClick={onSend} className={`${btnCompact} w-full`}>
          <span className="material-symbols-outlined text-[20px]">upload_file</span>
          Enviar comprobante
        </button>
      )}
    </div>
  );
}

function InfoRow({ icon, label, value }: { icon: string; label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between py-1.5 border-b border-line last:border-0 gap-3 text-[0.75rem]">
      <span className="text-subtle flex items-center gap-1.5 whitespace-nowrap">
        <span className="material-symbols-outlined text-[15px] text-muted">{icon}</span>
        {label}
      </span>
      <span className="font-semibold text-heading text-right truncate">{value}</span>
    </div>
  );
}

function SectionHead({ icon, title, right }: { icon: string; title: string; right?: string }) {
  return (
    <div className="flex items-center justify-between pb-2 mb-3 border-b border-line">
      <div className="flex items-center gap-2">
        <span className="material-symbols-outlined text-heading text-[20px]">{icon}</span>
        <h2 className="text-label-lg font-sans text-heading">{title}</h2>
      </div>
      {right && <span className="text-label-sm font-sans text-muted">{right}</span>}
    </div>
  );
}

// El admin no tiene portal propio: su "perfil" es Ajustes.
export default function ProfilePage() {
  const { user } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (user?.role === 'ADMIN') router.replace('/settings');
  }, [user?.role, router]);
  if (user?.role === 'ADMIN') return null;
  return (
    <Suspense>
      <TenantProfile />
    </Suspense>
  );
}
