'use client';

import { useEffect, useState, FormEvent } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { Modal } from '@/components/Modal';
import { ChoiceRow, FormError, FormSection, MoneyField, SelectField, SwitchField, TextAreaField, TextField, ValueRow, useFormId } from '@/components/ios/Form';
import { ListSkeleton } from '@/components/ios/Controls';
import { btnDestructive, btnNeutral, btnPrimary } from '@/components/ios/buttons';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/components/ToastProvider';
import { useConfirm } from '@/components/ConfirmProvider';
import {
  contractsApi,
  rentPaymentsApi,
  RentPayment,
  representativesApi,
  contractTemplatesApi,
  Contract,
  Representative,
  ContractTemplateSummary,
} from '@/lib/api';
import { termEnd } from '@/lib/contractTerm';
import { daysUntil, formatDate } from '@/lib/formatDate';
import { BarButton, NavigationBar } from '@/components/ios/NavigationBar';
import { ContractRecordsSection } from '@/components/ContractRecordsSection';
import { useAppNavigation } from '@/hooks/useAppNavigation';

const contractFolio = (c: Contract) => `CTR-${c.id.slice(-6).toUpperCase()}`;
const money = (v: string | number) => `$${Number(v).toLocaleString('es-MX')}`;
const monthShort = (iso: string) => new Date(iso).toLocaleDateString('es-MX', { month: 'short', timeZone: 'UTC' }).replace('.', '');
const waLink = (phone: string) => `https://wa.me/52${phone.replace(/\D/g, '').slice(-10)}`;

// Elegible para renovar: ACTIVE y termina dentro de 2 meses, contando el último día (mismo
// criterio que el backend).
function isRenewable(contract: Contract) {
  if (contract.status !== 'ACTIVE' || !contract.endDate) return false;
  const limit = new Date();
  limit.setMonth(limit.getMonth() + 2);
  return daysUntil(contract.endDate) >= 0 && new Date(contract.endDate) <= limit;
}

const statusLabels: Record<Contract['status'], string> = {
  DRAFT: 'Borrador',
  ACTIVE: 'Activo',
  EXPIRED: 'Expirado',
  AUTO_RENEWAL_PENDING: 'Renovación pendiente',
  CANCELLED: 'Cancelado',
};

interface EditFormState {
  representativeId: string;
  templateId: string;
  startDate: string;
  durationMonths: string;
  paymentDay: string;
  monthlyRent: string;
  depositAmount: string;
  waterIncluded: boolean;
  hasParking: boolean;
  autoRenewal: boolean;
  latePaymentPercentage: string;
  maxDamageCharge: string;
  depositReturnDescription: string;
}

function ContractEditModal({
  contract,
  isOpen,
  onClose,
  onSaved,
}: {
  contract: Contract;
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { token } = useAuth();
  const { showToast } = useToast();
  const formId = useFormId();
  const [representatives, setRepresentatives] = useState<Representative[]>([]);
  const [templates, setTemplates] = useState<ContractTemplateSummary[]>([]);
  const [form, setForm] = useState<EditFormState | null>(null);
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen || !token) return;
    setError('');
    setForm({
      representativeId: contract.representativeId ?? '',
      templateId: contract.templateUsed ?? '',
      startDate: contract.startDate.slice(0, 10),
      durationMonths: String(contract.durationMonths),
      paymentDay: String(contract.paymentDay),
      monthlyRent: contract.monthlyRent,
      depositAmount: contract.depositAmount,
      waterIncluded: contract.waterIncluded,
      hasParking: contract.hasParking,
      autoRenewal: contract.autoRenewal,
      latePaymentPercentage: contract.penaltyRules?.latePaymentPercentage?.toString() ?? '',
      maxDamageCharge: contract.penaltyRules?.maxDamageCharge?.toString() ?? '',
      depositReturnDescription: contract.depositReturnPolicy?.description ?? '',
    });
    Promise.all([representativesApi.list(token), contractTemplatesApi.list(token)]).then(([reps, tpls]) => {
      setRepresentatives(reps.filter((r) => r.isActive));
      setTemplates(tpls);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, token, contract.id]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !form) return;
    setError('');
    setIsSaving(true);
    try {
      const payload = {
        representativeId: form.representativeId || undefined,
        templateId: form.templateId || undefined,
        startDate: form.startDate,
        durationMonths: Number(form.durationMonths),
        paymentDay: Number(form.paymentDay),
        monthlyRent: Number(form.monthlyRent),
        depositAmount: Number(form.depositAmount),
        waterIncluded: form.waterIncluded,
        hasParking: form.hasParking,
        autoRenewal: form.autoRenewal,
        penaltyRules: {
          latePaymentPercentage: form.latePaymentPercentage ? Number(form.latePaymentPercentage) : undefined,
          maxDamageCharge: form.maxDamageCharge ? Number(form.maxDamageCharge) : undefined,
        },
        depositReturnPolicy: { description: form.depositReturnDescription || undefined },
      };
      await contractsApi.update(contract.id, payload, token);
      showToast('Contrato actualizado.', 'success');
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Editar contrato"
      action={{ label: isSaving ? 'Guardando…' : 'Guardar', formId, disabled: isSaving || !form }}
    >
      {form && (
        <form id={formId} onSubmit={handleSubmit} className="space-y-6">
          <FormError>{error}</FormError>

          <FormSection title="Firma">
            <SelectField
              label="Representante"
              value={form.representativeId}
              onChange={(representativeId) => setForm({ ...form, representativeId })}
              placeholder="Sin asignar"
              options={representatives.map((r) => ({ value: r.id, label: r.position ? `${r.fullName} — ${r.position}` : r.fullName }))}
            />
            <SelectField
              label="Plantilla"
              value={form.templateId}
              onChange={(templateId) => setForm({ ...form, templateId })}
              placeholder="Sin plantilla"
              options={templates.map((t) => ({ value: t.id, label: t.name }))}
            />
          </FormSection>

          <FormSection
            title="Vigencia"
            footer={
              form.startDate && Number(form.durationMonths) > 0
                ? `Termina el ${formatDate(termEnd(form.startDate, Number(form.durationMonths)))}. Al guardar hay que volver a generar el PDF.`
                : undefined
            }
          >
            <TextField label="Inicio" type="date" value={form.startDate} onChange={(startDate) => setForm({ ...form, startDate })} required />
            <TextField
              label="Duración"
              type="number"
              inputMode="numeric"
              min={1}
              max={360}
              suffix="meses"
              value={form.durationMonths}
              onChange={(durationMonths) => setForm({ ...form, durationMonths })}
              required
            />
            <TextField
              label="Día de pago"
              type="number"
              inputMode="numeric"
              min={1}
              max={31}
              value={form.paymentDay}
              onChange={(paymentDay) => setForm({ ...form, paymentDay })}
              required
            />
          </FormSection>

          <FormSection title="Montos">
            <MoneyField label="Renta mensual" value={form.monthlyRent} onChange={(monthlyRent) => setForm({ ...form, monthlyRent })} required />
            <MoneyField label="Depósito" value={form.depositAmount} onChange={(depositAmount) => setForm({ ...form, depositAmount })} required />
          </FormSection>

          <FormSection title="Condiciones">
            <SwitchField label="Agua incluida" checked={form.waterIncluded} onChange={(waterIncluded) => setForm({ ...form, waterIncluded })} />
            {contract.property?.propertyType === 'HOUSE' && (
              <SwitchField label="Estacionamiento" checked={form.hasParking} onChange={(hasParking) => setForm({ ...form, hasParking })} />
            )}
            <SwitchField label="Renovación automática" checked={form.autoRenewal} onChange={(autoRenewal) => setForm({ ...form, autoRenewal })} />
          </FormSection>

          <FormSection title="Penalizaciones">
            <TextField
              label="Por retraso"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.1"
              placeholder="0"
              suffix="%"
              value={form.latePaymentPercentage}
              onChange={(latePaymentPercentage) => setForm({ ...form, latePaymentPercentage })}
            />
            <MoneyField label="Máximo por daños" value={form.maxDamageCharge} onChange={(maxDamageCharge) => setForm({ ...form, maxDamageCharge })} />
            <TextAreaField
              label="Devolución del depósito"
              value={form.depositReturnDescription}
              onChange={(depositReturnDescription) => setForm({ ...form, depositReturnDescription })}
            />
          </FormSection>
        </form>
      )}
    </Modal>
  );
}

function ContractCancelModal({
  contract,
  isOpen,
  onClose,
  onCancelled,
}: {
  contract: Contract;
  isOpen: boolean;
  onClose: () => void;
  onCancelled: () => void;
}) {
  const { token } = useAuth();
  const { showToast } = useToast();
  const formId = useFormId();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setReason('');
      setError('');
    }
  }, [isOpen]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !reason.trim()) return;
    setError('');
    setIsSaving(true);
    try {
      await contractsApi.cancel(contract.id, reason.trim(), token);
      showToast('Contrato cancelado.', 'success');
      onCancelled();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cancelar el contrato');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Cancelar contrato"
      subtitle={contractFolio(contract)}
      action={{ label: isSaving ? 'Cancelando…' : 'Cancelar', formId, disabled: isSaving || !reason.trim(), destructive: true }}
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-6">
        <FormError>{error}</FormError>
        <p className="flex items-start gap-2.5 rounded-xl bg-danger/10 px-4 py-3 text-[15px] leading-5 text-danger">
          <span className="material-symbols-outlined text-[20px]">warning</span>
          Se eliminarán los pagos pendientes futuros y la propiedad quedará libre. Los pagos ya registrados se conservan.
        </p>
        <FormSection title="Motivo" footer={`${reason.length} de 1000 caracteres`}>
          <TextAreaField
            label="Motivo de la cancelación"
            hideLabel
            rows={4}
            maxLength={1000}
            value={reason}
            onChange={setReason}
            placeholder="Acuerdo mutuo, entrega del inmueble, incumplimiento…"
          />
        </FormSection>
        <FormSection title="Contrato" footer="Las penalizaciones se aplican a mano al liquidar el depósito; el sistema no las cobra.">
          <ValueRow label="Inquilino">{contract.tenant?.fullName ?? '—'}</ValueRow>
          <ValueRow label="Propiedad">{contract.property?.name ?? '—'}</ValueRow>
          <ValueRow label="Vigente hasta">{contract.endDate ? formatDate(contract.endDate) : '—'}</ValueRow>
          <ValueRow label="Por retraso">{contract.penaltyRules?.latePaymentPercentage ? `${contract.penaltyRules.latePaymentPercentage}%` : 'Sin definir'}</ValueRow>
          <ValueRow label="Máximo por daños">{contract.penaltyRules?.maxDamageCharge ? money(contract.penaltyRules.maxDamageCharge) : 'Sin definir'}</ValueRow>
        </FormSection>
      </form>
    </Modal>
  );
}

function SignedModal({
  contract,
  isOpen,
  onClose,
  onSigned,
}: {
  contract: Contract;
  isOpen: boolean;
  onClose: () => void;
  onSigned: () => void;
}) {
  const { token } = useAuth();
  const { showToast } = useToast();
  const [digital, setDigital] = useState(true);
  const [includeDeposit, setIncludeDeposit] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const submit = async () => {
    if (!token) return;
    setIsSaving(true);
    try {
      await contractsApi.markSigned(contract.id, digital, token, includeDeposit);
      showToast('Contrato marcado como firmado.', 'success');
      onSigned();
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al marcar como firmado', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="¿Cómo se firmó?"
      action={{ label: isSaving ? 'Guardando…' : 'Confirmar', onClick: submit, disabled: isSaving }}
    >
      <div className="space-y-6">
        <FormSection>
          <ChoiceRow label="Digital, por teléfono" detail="El inquilino firmó desde su teléfono" selected={digital} onSelect={() => setDigital(true)} />
          <ChoiceRow label="Física, en papel" detail="Ambas partes firmaron el documento impreso" selected={!digital} onSelect={() => setDigital(false)} />
        </FormSection>
        <FormSection footer={`Al confirmar se genera el calendario completo de ${contract.durationMonths} pagos.`}>
          <SwitchField
            label="Cobrar depósito"
            detail={`Crea un pago por ${money(contract.depositAmount)}`}
            checked={includeDeposit}
            onChange={setIncludeDeposit}
          />
        </FormSection>
      </div>
    </Modal>
  );
}

export default function ContractDetailPage() {
  const { token } = useAuth();
  const router = useRouter();
  const { finishTo } = useAppNavigation();
  const params = useParams();
  const contractId = params?.id as string;
  const { showToast } = useToast();
  const confirm = useConfirm();

  const [contract, setContract] = useState<Contract | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isCancelOpen, setIsCancelOpen] = useState(false);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSignedOpen, setIsSignedOpen] = useState(false);
  const [isStoppingRenewal, setIsStoppingRenewal] = useState(false);
  const [payments, setPayments] = useState<RentPayment[]>([]);

  const loadContract = async (options?: { silent?: boolean }) => {
    if (!token || !contractId) return;
    if (!options?.silent) setIsLoading(true);
    setError('');
    try {
      setContract(await contractsApi.get(contractId, token));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar el contrato');
    } finally {
      if (!options?.silent) setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!token || !contractId) return;
    rentPaymentsApi
      .list(token)
      .then((all) => setPayments(all.filter((p) => p.contractId === contractId)))
      .catch(() => setPayments([]));
  }, [token, contractId, contract?.signedAt]);

  useEffect(() => {
    loadContract();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, contractId]);

  const handleGeneratePdf = async () => {
    if (!token) return;
    setIsGeneratingPdf(true);
    try {
      await contractsApi.generatePdf(contractId, token);
      await loadContract({ silent: true });
      showToast('PDF generado.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al generar el PDF', 'error');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!token) return;
    try {
      await contractsApi.downloadPdf(contractId, token);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al descargar el PDF', 'error');
    }
  };

  const handleDelete = async () => {
    if (!token || !contract) return;
    const confirmed = await confirm({
      title: 'Eliminar contrato',
      message: '¿Eliminar este contrato? Esta acción no se puede deshacer.',
      confirmLabel: 'Eliminar',
      destructive: true,
    });
    if (!confirmed) return;
    setIsDeleting(true);
    try {
      await contractsApi.remove(contract.id, token);
      showToast('Contrato eliminado.', 'success');
      finishTo('/contracts');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al eliminar', 'error');
      setIsDeleting(false);
    }
  };

  const handleStopRenewal = async () => {
    if (!token || !contract) return;
    const confirmed = await confirm({
      title: 'No prorrogar',
      message: `El contrato terminará el ${contract.endDate ? formatDate(contract.endDate) : 'día previsto'} en vez de prorrogarse solo. Esto no le avisa al inquilino.`,
      confirmLabel: 'No prorrogar',
      destructive: true,
    });
    if (!confirmed) return;
    setIsStoppingRenewal(true);
    try {
      await contractsApi.stopRenewal(contract.id, token);
      await loadContract({ silent: true });
      showToast('El contrato ya no se prorrogará.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al detener la prórroga', 'error');
    } finally {
      setIsStoppingRenewal(false);
    }
  };

  if (isLoading) {
    return (
      <ProtectedRoute requiredRole="ADMIN">
        <NavigationBar title="Contrato" backHref="/contracts" />
        <div className="px-4 pt-2 w-full max-w-2xl mx-auto">
          <ListSkeleton />
        </div>
      </ProtectedRoute>
    );
  }

  if (!contract) {
    return (
      <ProtectedRoute requiredRole="ADMIN">
        <NavigationBar title="Contrato" backHref="/contracts" />
        <div className="px-4 pt-4 max-w-md mx-auto">
          <div className="bg-danger/10 border border-danger/30 rounded-lg p-3.5 text-xs text-danger">{error || 'No se pudo cargar el contrato'}</div>
        </div>
      </ProtectedRoute>
    );
  }

  const canEdit = !contract.signedAt;
  const canCancel = contract.status === 'ACTIVE';
  const canDelete = contract.status === 'DRAFT';
  const canRenew = isRenewable(contract);

  const rentPayments = payments
    .filter((p) => p.paymentType !== 'DEPOSIT' && !p.lateFeeForId)
    .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());
  const paidCount = rentPayments.filter((p) => p.status === 'PAID').length;
  const totalDue = rentPayments.reduce((sum, p) => sum + Number(p.amountDue), 0);
  const totalPaid = rentPayments.reduce((sum, p) => sum + Number(p.amountPaid || 0), 0);
  const progress = totalDue > 0 ? (totalPaid / totalDue) * 100 : 0;
  const nextPendingId = rentPayments.find((p) => p.status !== 'PAID')?.id;
  const depositOver = contract.legalWarnings?.some((w) => w.toLowerCase().includes('depósito'));

  const statusBadge: Record<Contract['status'], string> = {
    DRAFT: 'bg-neutral/20 text-muted',
    ACTIVE: 'bg-accent/15 text-accent',
    EXPIRED: 'bg-danger/10 text-danger',
    AUTO_RENEWAL_PENDING: 'bg-warning/12 text-warning',
    CANCELLED: 'bg-danger/10 text-danger',
  };
  const statusDot: Record<Contract['status'], string> = {
    DRAFT: 'bg-neutral',
    ACTIVE: 'bg-accent-fill',
    EXPIRED: 'bg-danger-fill',
    AUTO_RENEWAL_PENDING: 'bg-warning-fill',
    CANCELLED: 'bg-danger-fill',
  };

  const shareWhatsApp = () => {
    const phone = contract.tenant?.phone;
    const text = `Hola ${contract.tenant?.fullName ?? ''}, te comparto la información de tu contrato ${contractFolio(contract)} de ${contract.property?.name ?? ''}. Puedes descargarlo desde tu portal de KsaRed.`;
    const url = phone ? `${waLink(phone)}?text=${encodeURIComponent(text)}` : `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const card = 'bg-surface rounded-xl p-4';
  const cardHead = 'flex items-center justify-between pb-2 mb-3 border-b border-line';
  const chip = 'inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[12px] font-medium bg-fill text-heading';

  return (
    <ProtectedRoute requiredRole="ADMIN">
      <NavigationBar
        title={contract.tenant?.fullName ?? 'Contrato'}
        subtitle={contractFolio(contract)}
        backHref="/contracts"
        actions={canEdit && <BarButton icon="edit" label="Editar contrato" onClick={() => setIsEditOpen(true)} />}
      />

      <div className="w-full max-w-2xl mx-auto flex flex-col">
        <main className="px-4 pt-2 space-y-4 flex-1">
          <span className={`inline-flex items-center px-3 py-1 rounded-full text-[15px] font-semibold ${statusBadge[contract.status]}`}>
            <span className={`w-2 h-2 rounded-full mr-1.5 ${statusDot[contract.status]}`}></span>
            {statusLabels[contract.status]}
          </span>
          {contract.status === 'CANCELLED' && (
            <article className="bg-danger/10 border border-danger/30 rounded-lg p-3.5 flex items-start gap-3">
              <span className="material-symbols-outlined text-danger text-[22px] flex-shrink-0 mt-0.5 fill">cancel</span>
              <div className="flex-1">
                <h2 className="text-label-lg font-sans text-danger font-bold">
                  Cancelado el {contract.cancelledAt ? formatDate(contract.cancelledAt) : '—'}
                </h2>
                {contract.cancellationReason && <p className="text-body-sm font-sans text-danger mt-0.5 leading-snug">{contract.cancellationReason}</p>}
              </div>
            </article>
          )}

          {!canEdit && contract.status !== 'CANCELLED' && (
            <article className="bg-fill border border-line rounded-lg p-3 flex items-start gap-2.5">
              <span className="material-symbols-outlined text-heading text-[18px] flex-shrink-0 mt-0.5">lock</span>
              <p className="text-body-sm font-sans text-subtle leading-snug">
                Este contrato ya está firmado y no puede editarse. Si necesitas cambiar sus condiciones, cancélalo y crea uno nuevo.
              </p>
            </article>
          )}

          {/* Aviso Legal Ámbar */}
          {contract.legalWarnings && contract.legalWarnings.length > 0 && (
            <article className="bg-warning/12 border border-warning/30 rounded-lg p-3.5 shadow-card flex items-start gap-3">
              <span className="material-symbols-outlined text-warning text-[22px] flex-shrink-0 mt-0.5 fill">warning</span>
              <div className="flex-1">
                <h2 className="text-label-lg font-sans text-warning font-bold">
                  {contract.legalWarnings.length === 1 ? 'Observación Jurídica Detectada' : `${contract.legalWarnings.length} Observaciones Jurídicas`}
                </h2>
                {contract.legalWarnings.map((w) => (
                  <p key={w} className="text-body-sm font-sans text-warning mt-0.5 leading-snug">
                    {w}
                  </p>
                ))}
              </div>
            </article>
          )}

          {/* Partes del Contrato */}
          <article className={card}>
            <div className={cardHead}>
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-heading text-[20px]">groups</span>
                <h2 className="text-label-lg font-sans text-heading">Partes del Contrato</h2>
              </div>
              <span className="text-label-sm font-sans text-muted">2 Personas</span>
            </div>
            <div className="space-y-3.5">
              <div className="flex items-start justify-between bg-fill/60 rounded-md p-2.5 border border-line">
                <div className="flex items-start gap-2.5">
                  <div className="w-9 h-9 rounded-lg bg-primary text-white flex items-center justify-center font-bold text-xs">KS</div>
                  <div>
                    <span className="text-[11px] uppercase font-bold tracking-wider text-muted">Arrendador / Apoderado</span>
                    <p className="text-body-md font-sans font-semibold text-heading">{contract.representative?.fullName ?? 'Sin representante asignado'}</p>
                    <p className="text-body-sm font-sans text-subtle text-[12px]">KsaRed</p>
                  </div>
                </div>
              </div>
              <div className="flex items-start justify-between bg-fill/60 rounded-md p-2.5 border border-line">
                <Link href={`/tenants/${contract.tenantId}/profile`} className="flex items-start gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-accent-fill text-white flex items-center justify-center font-bold text-xs flex-shrink-0">
                    {(contract.tenant?.fullName ?? '?')
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((w) => w[0])
                      .join('')
                      .toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <span className="text-[11px] uppercase font-bold tracking-wider text-accent">Inquilino Titular</span>
                    <p className="text-body-md font-sans font-semibold text-heading truncate">{contract.tenant?.fullName ?? '—'}</p>
                    {contract.tenant?.phone && <p className="text-body-sm font-sans text-subtle text-[12px]">{contract.tenant.phone}</p>}
                  </div>
                </Link>
                {contract.tenant?.phone && (
                  <div className="flex items-center gap-1">
                    <a aria-label="WhatsApp inquilino" className="p-1 text-accent hover:bg-fill rounded-md" href={waLink(contract.tenant.phone)} target="_blank" rel="noopener noreferrer">
                      <span className="material-symbols-outlined text-[18px]">chat</span>
                    </a>
                    <a aria-label="Llamar a inquilino" className="p-1 text-heading hover:bg-fill rounded-md" href={`tel:${contract.tenant.phone}`}>
                      <span className="material-symbols-outlined text-[18px]">call</span>
                    </a>
                  </div>
                )}
              </div>
            </div>
          </article>

          {/* Inmueble Arrendado */}
          <Link href={`/properties/${contract.propertyId}`} className={`block ${card}`}>
            <div className={cardHead}>
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-heading text-[20px]">apartment</span>
                <h2 className="text-label-lg font-sans text-heading">Inmueble Arrendado</h2>
              </div>
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-accent/15 text-accent">
                {contract.property?.propertyType === 'LOCAL' ? 'Comercial' : 'Habitacional'}
              </span>
            </div>
            <div className="flex gap-3">
              <div className="w-20 h-20 rounded-lg overflow-hidden flex-shrink-0 bg-primary border border-line flex items-center justify-center">
                <span className="material-symbols-outlined text-[32px] text-white/80">{contract.property?.propertyType === 'LOCAL' ? 'storefront' : 'home'}</span>
              </div>
              <div className="flex-1 flex flex-col justify-between">
                <div>
                  <h3 className="text-body-md font-sans font-bold text-heading">{contract.property?.name ?? '—'}</h3>
                  <p className="text-body-sm font-sans text-subtle flex items-center gap-1 mt-0.5">
                    <span className="material-symbols-outlined text-[14px] text-muted">location_on</span>
                    {[contract.property?.address, contract.property?.city].filter(Boolean).join(', ')}
                  </p>
                </div>
              </div>
            </div>
          </Link>

          {/* Términos del Arrendamiento */}
          <article className={card}>
            <div className={cardHead}>
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-heading text-[20px]">contract</span>
                <h2 className="text-label-lg font-sans text-heading">Términos del Arrendamiento</h2>
              </div>
              <span className="text-label-sm font-sans text-muted">{contract.durationMonths} meses</span>
            </div>
            <div className="grid grid-cols-2 gap-3 mb-3.5">
              <div className="p-2.5 rounded-md bg-fill border border-line">
                <span className="text-[11px] font-medium text-muted block">Renta mensual</span>
                <span className="text-headline-sm font-sans font-bold text-heading">{money(contract.monthlyRent)}</span>
                <span className="text-[11px] text-muted block">MXN / mes</span>
              </div>
              <div className="p-2.5 rounded-md bg-fill border border-line">
                <span className="text-[11px] font-medium text-muted block">Depósito en garantía</span>
                <span className={`text-headline-sm font-sans font-bold ${depositOver ? 'text-warning' : 'text-heading'}`}>{money(contract.depositAmount)}</span>
                <span className={`text-[11px] block ${depositOver ? 'text-warning font-medium' : 'text-muted'}`}>
                  {depositOver ? 'En revisión' : 'MXN'}
                </span>
              </div>
            </div>
            <dl className="space-y-2 text-body-sm font-sans">
              {[
                ['event_available', 'Fecha de inicio', formatDate(contract.startDate)],
                ['event_busy', 'Fecha de término', contract.endDate ? formatDate(contract.endDate) : '—'],
                ['today', 'Día de corte y pago', `Día ${String(contract.paymentDay).padStart(2, '0')} de cada mes`],
                ['badge', 'Plantilla', contract.templateUsed],
                ['history_edu', 'Firma', contract.signedAt ? `${formatDate(contract.signedAt)} · ${contract.signedDigitallyPhone ? 'Digital' : 'Física'}` : 'Pendiente'],
              ].map(([icon, label, value]) => (
                <div key={label} className="flex justify-between py-1 border-b border-line gap-3">
                  <dt className="text-subtle flex items-center gap-1.5 whitespace-nowrap">
                    <span className="material-symbols-outlined text-[15px] text-muted">{icon}</span>
                    {label}
                  </dt>
                  <dd className="font-semibold text-heading text-right truncate">{value}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-3.5 pt-3 border-t border-line">
              <span className="text-[12px] font-bold uppercase tracking-wider text-muted block mb-2">Servicios y Cláusulas Clave</span>
              <div className="flex flex-wrap gap-1.5">
                <span className={chip}>
                  <span className={`material-symbols-outlined text-[14px] ${contract.waterIncluded ? 'text-accent' : 'text-muted'}`}>
                    {contract.waterIncluded ? 'check_circle' : 'cancel'}
                  </span>
                  {contract.waterIncluded ? 'Agua incluida' : 'Agua no incluida'}
                </span>
                {contract.property?.propertyType === 'HOUSE' && (
                  <span className={chip}>
                    <span className={`material-symbols-outlined text-[14px] ${contract.hasParking ? 'text-accent' : 'text-muted'}`}>
                      {contract.hasParking ? 'check_circle' : 'cancel'}
                    </span>
                    {contract.hasParking ? 'Estacionamiento (1 cajón)' : 'Sin estacionamiento'}
                  </span>
                )}
                {contract.autoRenewal && (
                  <span className={chip}>
                    <span className="material-symbols-outlined text-[14px] text-accent">autorenew</span>
                    Renovación automática activada
                  </span>
                )}
                {contract.penaltyRules?.latePaymentPercentage ? (
                  <span className={chip}>
                    <span className="material-symbols-outlined text-[14px] text-warning">gavel</span>
                    Atraso: {contract.penaltyRules.latePaymentPercentage}%
                  </span>
                ) : null}
                {contract.penaltyRules?.maxDamageCharge ? (
                  <span className={chip}>
                    <span className="material-symbols-outlined text-[14px] text-warning">gavel</span>
                    Daños máx. {money(contract.penaltyRules.maxDamageCharge)}
                  </span>
                ) : null}
              </div>
              {contract.depositReturnPolicy?.description && (
                <p className="text-[12px] text-subtle mt-2.5 leading-snug">
                  <span className="font-bold text-heading">Devolución del depósito: </span>
                  {contract.depositReturnPolicy.description}
                </p>
              )}
            </div>
          </article>

          {/* Calendario de Pagos */}
          {rentPayments.length > 0 && (
            <article className={card}>
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-line">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-heading text-[20px]">payments</span>
                  <h2 className="text-label-lg font-sans text-heading">Calendario de Pagos</h2>
                </div>
                <span className="text-label-sm font-sans font-semibold text-accent">
                  {paidCount} de {rentPayments.length} meses pagados
                </span>
              </div>
              <div className="my-3">
                <div className="flex justify-between text-[12px] font-medium text-muted mb-1.5">
                  <span>Progreso del ciclo</span>
                  <span className="font-bold text-heading">
                    {progress.toFixed(1)}% ({money(totalPaid)} / {money(totalDue)} MXN)
                  </span>
                </div>
                <div className="w-full h-2.5 bg-line rounded-full overflow-hidden">
                  <div className="h-full bg-accent-fill rounded-full" style={{ width: `${Math.min(progress, 100)}%` }}></div>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-2 pt-1">
                {rentPayments.map((p) => {
                  const m = monthShort(p.dueDate);
                  const label = m.charAt(0).toUpperCase() + m.slice(1);
                  if (p.status === 'PAID')
                    return (
                      <div key={p.id} className="flex flex-col items-center justify-center p-2 rounded-md border border-accent/30 bg-accent/5">
                        <span className="text-[12px] font-bold text-heading">{label}</span>
                        <span className="text-[11px] font-semibold text-accent mt-0.5">Pagado</span>
                      </div>
                    );
                  if (p.status === 'OVERDUE')
                    return (
                      <div key={p.id} className="flex flex-col items-center justify-center p-2 rounded-md border border-danger/30 bg-danger/10">
                        <span className="text-[12px] font-bold text-danger">{label}</span>
                        <span className="text-[11px] font-bold text-danger mt-0.5">Vencido</span>
                      </div>
                    );
                  if (p.id === nextPendingId)
                    return (
                      <div key={p.id} className="flex flex-col items-center justify-center p-2 rounded-md border border-warning bg-warning/12 relative">
                        <span className="text-[12px] font-bold text-warning">{label}</span>
                        <span className="text-[11px] font-bold text-warning mt-0.5">Próximo</span>
                      </div>
                    );
                  return (
                    <div key={p.id} className="flex flex-col items-center justify-center p-2 rounded-md border border-line bg-fill">
                      <span className="text-[12px] font-medium text-muted">{label}</span>
                      <span className="text-[11px] text-muted mt-0.5">Pendiente</span>
                    </div>
                  );
                })}
              </div>
            </article>
          )}

          {contract.signedAt && <ContractRecordsSection contractId={contract.id} />}

          <section aria-label="Acciones" className="flex flex-col gap-3">
            {!contract.signedAt && contract.status !== 'CANCELLED' && (
              <button type="button" onClick={() => setIsSignedOpen(true)} className={btnPrimary}>
                Marcar como firmado
              </button>
            )}
            {canRenew && (
              <button type="button" onClick={() => router.push(`/contracts/${contract.id}/renew`)} className={contract.signedAt ? btnPrimary : btnNeutral}>
                Renovar contrato
              </button>
            )}
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={contract.documentUrl ? handleDownloadPdf : handleGeneratePdf}
                disabled={isGeneratingPdf}
                className={btnNeutral}
              >
                <span className="material-symbols-outlined text-[22px]">{contract.documentUrl ? 'download' : 'picture_as_pdf'}</span>
                {isGeneratingPdf ? 'Generando…' : contract.documentUrl ? 'PDF' : 'Generar PDF'}
              </button>
              <button type="button" onClick={shareWhatsApp} className={btnNeutral}>
                <span className="material-symbols-outlined text-[22px]">chat</span>
                WhatsApp
              </button>
            </div>
            {contract.documentUrl && (
              <button type="button" onClick={handleGeneratePdf} disabled={isGeneratingPdf} className={btnNeutral}>
                Regenerar PDF
              </button>
            )}
            {contract.status === 'ACTIVE' && contract.autoRenewal && (
              <button type="button" onClick={handleStopRenewal} disabled={isStoppingRenewal} className={btnNeutral}>
                No prorrogar
              </button>
            )}
            {canCancel && (
              <button type="button" onClick={() => setIsCancelOpen(true)} className={btnDestructive}>
                Cancelar contrato
              </button>
            )}
            {canDelete && (
              <button type="button" onClick={handleDelete} disabled={isDeleting} className={btnDestructive}>
                Eliminar contrato
              </button>
            )}
          </section>

          <div className="text-center py-2 text-[12px] text-muted">Última modificación: {formatDate(contract.updatedAt)}</div>
        </main>
      </div>

      <ContractEditModal contract={contract} isOpen={isEditOpen} onClose={() => setIsEditOpen(false)} onSaved={() => loadContract({ silent: true })} />
      <ContractCancelModal
        contract={contract}
        isOpen={isCancelOpen}
        onClose={() => setIsCancelOpen(false)}
        onCancelled={() => loadContract({ silent: true })}
      />
      <SignedModal contract={contract} isOpen={isSignedOpen} onClose={() => setIsSignedOpen(false)} onSigned={() => loadContract({ silent: true })} />
    </ProtectedRoute>
  );
}
