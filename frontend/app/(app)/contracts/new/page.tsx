'use client';

import { useEffect, useState } from 'react';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { useAuth } from '@/hooks/useAuth';
import {
  tenantsApi,
  propertiesApi,
  representativesApi,
  contractTemplatesApi,
  contractsApi,
  Tenant,
  TenantInput,
  Property,
  Representative,
  ContractTemplateSummary,
} from '@/lib/api';
import { useToast } from '@/components/ToastProvider';
import { useAppNavigation } from '@/hooks/useAppNavigation';
import { NavigationBar } from '@/components/ios/NavigationBar';
import { ActionBar } from '@/components/ios/ActionBar';
import { EmptyState, ListSkeleton, SearchField } from '@/components/ios/Controls';
import { ChoiceRow, FormError, FormSection, ListRow, MoneyField, PhoneField, SelectField, SwitchField, TextAreaField, TextField, ValueRow } from '@/components/ios/Form';
import { btnNeutral, btnPrimary } from '@/components/ios/buttons';
import { formatDate } from '@/lib/formatDate';

const STEP_LABELS = ['Inquilino', 'Propiedad y fechas', 'Renta y depósito', 'Firma y plantilla', 'Condiciones', 'Revisión'];

interface WizardState {
  tenantId: string;
  propertyId: string;
  startDate: string;
  durationMonths: string;
  paymentDay: string;
  monthlyRent: string;
  depositAmount: string;
  waterIncluded: boolean;
  hasParking: boolean;
  representativeId: string;
  templateId: string;
  autoRenewal: boolean;
  latePaymentPercentage: string;
  maxDamageCharge: string;
  depositReturnDescription: string;
}

const emptyState: WizardState = {
  tenantId: '',
  propertyId: '',
  startDate: '',
  durationMonths: '12',
  paymentDay: '1',
  monthlyRent: '',
  depositAmount: '',
  waterIncluded: false,
  hasParking: false,
  representativeId: '',
  templateId: '',
  autoRenewal: false,
  latePaymentPercentage: '',
  maxDamageCharge: '',
  depositReturnDescription: '',
};

const emptyTenantForm: TenantInput = { fullName: '', phone: '', email: '', idDocument: '', status: 'ACTIVE' };

export default function NewContractWizardPage() {
  const { token } = useAuth();
  const { goBack, finishTo } = useAppNavigation();
  const { showToast } = useToast();

  const [step, setStep] = useState(0);
  const [form, setForm] = useState<WizardState>(emptyState);

  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [properties, setProperties] = useState<Property[]>([]);
  const [representatives, setRepresentatives] = useState<Representative[]>([]);
  const [templates, setTemplates] = useState<ContractTemplateSummary[]>([]);
  const [isLoadingData, setIsLoadingData] = useState(true);

  const [tenantSearch, setTenantSearch] = useState('');
  const [showNewTenantForm, setShowNewTenantForm] = useState(false);
  const [newTenant, setNewTenant] = useState<TenantInput>(emptyTenantForm);
  const [isCreatingTenant, setIsCreatingTenant] = useState(false);

  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createdContractId, setCreatedContractId] = useState<string | null>(null);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

  useEffect(() => {
    if (!token) return;
    Promise.all([
      tenantsApi.list(token),
      propertiesApi.list(token),
      representativesApi.list(token),
      contractTemplatesApi.list(token),
    ])
      .then(([tenantsData, propertiesData, representativesData, templatesData]) => {
        setTenants(tenantsData);
        setProperties(propertiesData);
        setRepresentatives(representativesData.filter((r) => r.isActive));
        setTemplates(templatesData);
      })
      .finally(() => setIsLoadingData(false));
  }, [token]);

  const selectedTenant = tenants.find((t) => t.id === form.tenantId);
  const selectedProperty = properties.find((p) => p.id === form.propertyId);
  const selectedRepresentative = representatives.find((r) => r.id === form.representativeId);
  const selectedTemplate = templates.find((t) => t.id === form.templateId);

  const filteredTenants = tenants.filter((t) =>
    t.fullName.toLowerCase().includes(tenantSearch.toLowerCase()) || (t.phone ?? '').includes(tenantSearch)
  );

  const canProceed = () => {
    switch (step) {
      case 0:
        return !!form.tenantId;
      case 1:
        return (
          !!form.propertyId &&
          !!form.startDate &&
          Number(form.durationMonths) > 0 &&
          Number(form.paymentDay) >= 1 &&
          Number(form.paymentDay) <= 31
        );
      case 2:
        return Number(form.monthlyRent) > 0 && Number(form.depositAmount) >= 0;
      default:
        return true;
    }
  };

  const handleSelectProperty = (propertyId: string) => {
    const property = properties.find((p) => p.id === propertyId);
    setForm((prev) => ({
      ...prev,
      propertyId,
      monthlyRent: property ? property.rentalPrice : prev.monthlyRent,
      waterIncluded: property ? property.waterIncluded : prev.waterIncluded,
    }));
  };

  const handleCreateTenant = async () => {
    if (!token || !newTenant.fullName) return;
    setIsCreatingTenant(true);
    setError('');
    try {
      const created = await tenantsApi.create(newTenant, token);
      setTenants((prev) => [created, ...prev]);
      setForm((prev) => ({ ...prev, tenantId: created.id }));
      setShowNewTenantForm(false);
      setNewTenant(emptyTenantForm);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al crear inquilino');
    } finally {
      setIsCreatingTenant(false);
    }
  };

  const handleSubmit = async () => {
    if (!token) return;
    setError('');
    setIsSubmitting(true);
    try {
      const contract = await contractsApi.create(
        {
          tenantId: form.tenantId,
          propertyId: form.propertyId,
          startDate: form.startDate,
          durationMonths: Number(form.durationMonths),
          paymentDay: Number(form.paymentDay),
          monthlyRent: Number(form.monthlyRent),
          depositAmount: Number(form.depositAmount),
          waterIncluded: form.waterIncluded,
          hasParking: form.hasParking,
          representativeId: form.representativeId || undefined,
          templateId: form.templateId || undefined,
          autoRenewal: form.autoRenewal,
          penaltyRules: {
            latePaymentPercentage: form.latePaymentPercentage ? Number(form.latePaymentPercentage) : undefined,
            maxDamageCharge: form.maxDamageCharge ? Number(form.maxDamageCharge) : undefined,
          },
          depositReturnPolicy: { description: form.depositReturnDescription || undefined },
        },
        token
      );
      setCreatedContractId(contract.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al crear el contrato');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGeneratePdfNow = async () => {
    if (!token || !createdContractId) return;
    setIsGeneratingPdf(true);
    try {
      await contractsApi.generatePdf(createdContractId, token);
      finishTo(`/contracts/${createdContractId}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al generar el PDF', 'error');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleBack = () => {
    if (showNewTenantForm) setShowNewTenantForm(false);
    else if (step > 0) setStep(step - 1);
    else goBack('/contracts');
  };

  if (createdContractId) {
    return (
      <ProtectedRoute requiredRole="ADMIN">
        <main className="flex min-h-[100dvh] flex-col items-center justify-center px-4 text-center">
          <span className="material-symbols-outlined fill text-accent text-[72px]">check_circle</span>
          <h1 className="mt-4 text-[28px] leading-[34px] font-bold text-heading">Contrato creado</h1>
          <p className="mt-2 max-w-sm text-[17px] leading-[22px] text-muted">
            {form.templateId ? 'Genera el PDF para imprimirlo y firmarlo.' : 'Para generar el PDF, elige una plantilla desde el detalle.'}
          </p>
          <div className="mt-8 flex w-full max-w-sm flex-col gap-3">
            {form.templateId && (
              <button type="button" onClick={handleGeneratePdfNow} disabled={isGeneratingPdf} className={btnPrimary}>
                {isGeneratingPdf ? 'Generando…' : 'Generar PDF'}
              </button>
            )}
            <button type="button" onClick={() => finishTo(`/contracts/${createdContractId}`)} className={btnNeutral}>
              Ver contrato
            </button>
          </div>
        </main>
      </ProtectedRoute>
    );
  }

  const isLastStep = step === STEP_LABELS.length - 1;

  return (
    <ProtectedRoute requiredRole="ADMIN">
      <div className="min-h-[100dvh] flex flex-col">
        <NavigationBar title="Nuevo contrato" subtitle={`Paso ${step + 1} de ${STEP_LABELS.length}`} onBack={handleBack} />
        <div
          role="progressbar"
          aria-label="Progreso del contrato"
          aria-valuemin={1}
          aria-valuemax={STEP_LABELS.length}
          aria-valuenow={step + 1}
          className="mx-auto flex w-full max-w-xl gap-1.5 px-4 pt-1"
        >
          {STEP_LABELS.map((label, i) => (
            <span key={label} className={`h-1 flex-1 rounded-full transition-colors ${i <= step ? 'bg-accent-fill' : 'bg-neutral/40'}`} />
          ))}
        </div>

        <main className="flex-1 w-full max-w-xl mx-auto px-4 py-5 space-y-6">
          <h2 className="text-[28px] leading-[34px] font-bold tracking-tight text-heading">
            {step === 0 && showNewTenantForm ? 'Inquilino nuevo' : STEP_LABELS[step]}
          </h2>

          {isLoadingData ? <ListSkeleton /> : renderStep()}
          <FormError>{error}</FormError>
        </main>

        <ActionBar>
          {step === 0 && showNewTenantForm ? (
            <button type="button" onClick={handleCreateTenant} disabled={!newTenant.fullName || isCreatingTenant} className={`${btnPrimary} flex-1`}>
              {isCreatingTenant ? 'Creando…' : 'Crear y seleccionar'}
            </button>
          ) : (
            <button
              type="button"
              onClick={isLastStep ? handleSubmit : () => setStep(step + 1)}
              disabled={isLastStep ? isSubmitting : !canProceed()}
              className={`${btnPrimary} flex-1`}
            >
              {isLastStep ? (isSubmitting ? 'Creando…' : 'Crear contrato') : 'Continuar'}
            </button>
          )}
        </ActionBar>
      </div>
    </ProtectedRoute>
  );

  function renderStep() {
    switch (step) {
      case 0:
        return showNewTenantForm ? renderNewTenant() : renderTenantPicker();
      case 1:
        return (
          <>
            <FormSection
              footer={
                selectedProperty?.status === 'OCUPADA' ? (
                  <span className="text-warning">Ya figura como ocupada. Verifica que no tenga otro contrato vigente.</span>
                ) : undefined
              }
            >
              <SelectField
                label="Propiedad"
                value={form.propertyId}
                onChange={handleSelectProperty}
                placeholder="Elegir"
                options={properties.map((p) => ({ value: p.id, label: p.status === 'OCUPADA' ? `${p.name} (ocupada)` : p.name }))}
              />
            </FormSection>
            <FormSection title="Fechas" footer="Los pagos vencen ese día de cada mes.">
              <TextField label="Inicio" type="date" value={form.startDate} onChange={(startDate) => setForm({ ...form, startDate })} />
              <TextField
                label="Duración"
                type="number"
                inputMode="numeric"
                min="1"
                suffix="meses"
                value={form.durationMonths}
                onChange={(durationMonths) => setForm({ ...form, durationMonths })}
              />
              <TextField
                label="Día de pago"
                type="number"
                inputMode="numeric"
                min="1"
                max="31"
                value={form.paymentDay}
                onChange={(paymentDay) => setForm({ ...form, paymentDay })}
              />
            </FormSection>
          </>
        );
      case 2:
        return (
          <FormSection
            footer={
              selectedProperty &&
              `El precio de lista de ${selectedProperty.name} es $${Number(selectedProperty.rentalPrice).toLocaleString('es-MX')}. Se creará un pago pendiente por la renta pactada en cada mes del contrato.`
            }
          >
            <MoneyField label="Renta mensual" value={form.monthlyRent} onChange={(monthlyRent) => setForm({ ...form, monthlyRent })} />
            <MoneyField label="Depósito" value={form.depositAmount} onChange={(depositAmount) => setForm({ ...form, depositAmount })} />
            <SwitchField label="Agua incluida" checked={form.waterIncluded} onChange={(waterIncluded) => setForm({ ...form, waterIncluded })} />
          </FormSection>
        );
      case 3:
        return (
          <FormSection
            footer={
              representatives.length === 0
                ? 'No hay representantes activos. Agrégalos en Ajustes › Representantes.'
                : 'Sin representante o sin plantilla el contrato se guarda, pero no se puede generar el PDF.'
            }
          >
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
        );
      case 4:
        return (
          <>
            <FormSection>
              <SwitchField
                label="Renovación automática"
                detail="Al terminar el plazo"
                checked={form.autoRenewal}
                onChange={(autoRenewal) => setForm({ ...form, autoRenewal })}
              />
              {selectedProperty?.propertyType === 'HOUSE' && (
                <SwitchField
                  label="Estacionamiento"
                  detail="Asigna un cajón en el contrato"
                  checked={form.hasParking}
                  onChange={(hasParking) => setForm({ ...form, hasParking })}
                />
              )}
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
            </FormSection>
            <FormSection title="Devolución del depósito">
              <TextAreaField
                label="Política de devolución del depósito"
                hideLabel
                rows={3}
                value={form.depositReturnDescription}
                onChange={(depositReturnDescription) => setForm({ ...form, depositReturnDescription })}
                placeholder="100% si se entrega en buen estado, 50% con daños menores, 0% con daños mayores."
              />
            </FormSection>
          </>
        );
      default:
        return renderReview();
    }
  }

  function renderTenantPicker() {
    return (
      <>
        <SearchField value={tenantSearch} onChange={setTenantSearch} placeholder="Nombre o teléfono" />
        <FormSection>
          <ListRow icon="person_add" iconClass="bg-accent-fill" label="Inquilino nuevo" onClick={() => setShowNewTenantForm(true)} />
        </FormSection>
        {filteredTenants.length === 0 ? (
          <EmptyState icon="search_off" title="Sin resultados" />
        ) : (
          <FormSection>
            {filteredTenants.map((t) => (
              <ChoiceRow
                key={t.id}
                label={t.fullName}
                detail={t.phone || 'Sin teléfono'}
                selected={form.tenantId === t.id}
                onSelect={() => setForm((prev) => ({ ...prev, tenantId: t.id }))}
              />
            ))}
          </FormSection>
        )}
      </>
    );
  }

  function renderNewTenant() {
    return (
      <FormSection>
        <TextField
          label="Nombre"
          placeholder="Nombre completo"
          value={newTenant.fullName}
          onChange={(fullName) => setNewTenant({ ...newTenant, fullName })}
          autoCapitalize="words"
          autoComplete="off"
        />
        <PhoneField label="Teléfono" value={newTenant.phone ?? ''} onChange={(phone) => setNewTenant({ ...newTenant, phone })} />
        <TextField
          label="Email"
          type="email"
          placeholder="Opcional"
          value={newTenant.email ?? ''}
          onChange={(email) => setNewTenant({ ...newTenant, email })}
          autoCapitalize="none"
          autoComplete="off"
        />
        <TextField
          label="INE o CURP"
          value={newTenant.idDocument ?? ''}
          onChange={(idDocument) => setNewTenant({ ...newTenant, idDocument })}
          autoCapitalize="characters"
          autoCorrect="off"
        />
      </FormSection>
    );
  }

  function renderReview() {
    const endDate = new Date(form.startDate);
    endDate.setMonth(endDate.getMonth() + Number(form.durationMonths));
    const pesos = (value: string) => `$${Number(value || 0).toLocaleString('es-MX')}`;
    return (
      <>
        <FormSection>
          <ValueRow label="Inquilino">{selectedTenant?.fullName ?? '—'}</ValueRow>
          <ValueRow label="Propiedad">{selectedProperty?.name ?? '—'}</ValueRow>
        </FormSection>
        <FormSection title="Plazo">
          <ValueRow label="Inicio">{formatDate(form.startDate)}</ValueRow>
          <ValueRow label="Término">{formatDate(endDate.toISOString())}</ValueRow>
          <ValueRow label="Duración">{form.durationMonths} meses</ValueRow>
          <ValueRow label="Día de pago">{form.paymentDay} de cada mes</ValueRow>
        </FormSection>
        <FormSection title="Montos">
          <ValueRow label="Renta mensual">{pesos(form.monthlyRent)}</ValueRow>
          <ValueRow label="Depósito">{pesos(form.depositAmount)}</ValueRow>
        </FormSection>
        <FormSection title="Condiciones">
          <ValueRow label="Agua incluida">{form.waterIncluded ? 'Sí' : 'No'}</ValueRow>
          {selectedProperty?.propertyType === 'HOUSE' && <ValueRow label="Estacionamiento">{form.hasParking ? '1 cajón' : 'No'}</ValueRow>}
          <ValueRow label="Renovación automática">{form.autoRenewal ? 'Sí' : 'No'}</ValueRow>
        </FormSection>
        <FormSection title="Firma">
          <ValueRow label="Representante">{selectedRepresentative?.fullName ?? 'Sin asignar'}</ValueRow>
          <ValueRow label="Plantilla">{selectedTemplate?.name ?? 'Sin plantilla'}</ValueRow>
        </FormSection>
      </>
    );
  }
}
