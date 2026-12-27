'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { useAuth } from '@/hooks/useAuth';
import {
  tenantsApi,
  propertiesApi,
  representativesApi,
  contractTemplatesApi,
  contractsApi,
  legalApi,
  Contract,
  Tenant,
  TenantInput,
  Property,
  Representative,
  ContractTemplateSummary,
} from '@/lib/api';
import { emptyTerms, fittingTemplates, isDetailedTemplate, resolveTemplate, termsForTransfer, termsToPayload } from '@/lib/contractTerms';
import { useToast } from '@/components/ToastProvider';
import { useAppNavigation } from '@/hooks/useAppNavigation';
import { NavigationBar } from '@/components/ios/NavigationBar';
import { ActionBar } from '@/components/ios/ActionBar';
import { EmptyState, ListSkeleton, SearchField } from '@/components/ios/Controls';
import { ChoiceRow, Form, FormError, FormSection, ListRow, PhoneField, SelectField, TextField, useFormId, ValueRow } from '@/components/ios/Form';
import { AmountFields, ConditionFields, KindFields, PeriodFields, RepresentativeField } from '@/components/contracts/ContractFields';
import { InventoryFields } from '@/components/contracts/InventoryFields';
import { LegalWarnings } from '@/components/contracts/LegalWarnings';
import { btnNeutral, btnPrimary } from '@/components/ios/buttons';
import { termEnd } from '@/lib/contractTerm';
import { formatDate } from '@/lib/formatDate';
import { formatMoney } from '@/lib/formatMoney';

const STEP_TITLES = {
  tenant: 'Inquilino',
  property: 'Propiedad y plazo',
  inventory: 'Mobiliario',
  amounts: 'Renta y depósito',
  conditions: 'Condiciones',
  review: 'Revisión',
};
type Step = keyof typeof STEP_TITLES;

const emptyTenantForm: TenantInput = { fullName: '', phone: '', email: '', idDocument: '', status: 'ACTIVE' };

export default function NewContractPage() {
  return (
    <Suspense>
      <NewContractWizard />
    </Suspense>
  );
}

function NewContractWizard() {
  // En un cambio de propiedad el inquilino ya se conoce y las condiciones parten de su contrato.
  const previousId = useSearchParams().get('from');
  const { token } = useAuth();
  const { goBack, finishTo } = useAppNavigation();
  const { showToast } = useToast();
  const formId = useFormId();

  const [step, setStep] = useState<Step>(previousId ? 'property' : 'tenant');
  const [previous, setPrevious] = useState<Contract | null>(null);
  const [tenantId, setTenantId] = useState('');
  const [propertyId, setPropertyId] = useState('');
  const [terms, setTerms] = useState(emptyTerms);

  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [properties, setProperties] = useState<Property[]>([]);
  const [representatives, setRepresentatives] = useState<Representative[]>([]);
  const [templates, setTemplates] = useState<ContractTemplateSummary[]>([]);
  const [isLoadingData, setIsLoadingData] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [tenantSearch, setTenantSearch] = useState('');
  const [showNewTenantForm, setShowNewTenantForm] = useState(false);
  const [newTenant, setNewTenant] = useState<TenantInput>(emptyTenantForm);

  const [legalWarnings, setLegalWarnings] = useState<string[]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const [createdContractId, setCreatedContractId] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    Promise.all([
      tenantsApi.list(token),
      propertiesApi.list(token),
      representativesApi.list(token),
      contractTemplatesApi.list(token),
      previousId ? contractsApi.get(previousId, token) : null,
    ])
      .then(([tenantsData, propertiesData, representativesData, templatesData, previousData]) => {
        const active = representativesData.filter((r) => r.isActive);
        setTenants(tenantsData);
        setProperties(propertiesData);
        setRepresentatives(active);
        setTemplates(templatesData);
        if (previousData) {
          setPrevious(previousData);
          setTenantId(previousData.tenantId);
          setTerms(termsForTransfer(previousData, active));
        } else if (active.length === 1) {
          setTerms((prev) => ({ ...prev, representativeId: active[0].id }));
        }
      })
      .catch((err: Error) => setLoadError(err.message))
      .finally(() => setIsLoadingData(false));
  }, [token, previousId]);

  const tenant = tenants.find((t) => t.id === tenantId);
  const property = properties.find((p) => p.id === propertyId);
  const representative = representatives.find((r) => r.id === terms.representativeId);
  const fitting = fittingTemplates(templates, property?.propertyType, terms.isFurnished);
  const template = resolveTemplate(fitting, terms.templateId);
  const isDetailed = isDetailedTemplate(template);
  const fields = { terms: { ...terms, templateId: template?.id ?? '' }, setTerms };
  const payload = { tenantId, propertyId, transferredFromId: previous?.id, ...termsToPayload(fields.terms) };

  const steps: Step[] = [
    ...(previousId ? [] : (['tenant'] as const)),
    'property',
    ...(terms.isFurnished || isDetailed ? (['inventory'] as const) : []),
    'amounts',
    'conditions',
    'review',
  ];
  const position = steps.indexOf(step);
  const isCreatingTenant = step === 'tenant' && showNewTenantForm;

  const filteredTenants = tenants.filter(
    (t) => t.fullName.toLowerCase().includes(tenantSearch.toLowerCase()) || (t.phone ?? '').includes(tenantSearch)
  );

  const goTo = (next: Step) => {
    setStep(next);
    window.scrollTo(0, 0);
  };

  const handleSelectProperty = (id: string) => {
    const next = properties.find((p) => p.id === id);
    setPropertyId(id);
    if (!next) return;
    setTerms((prev) => ({
      ...prev,
      monthlyRent: next.rentalPrice,
      // Un mes es el tope de depósito para vivienda en Michoacán y lo usual en lo demás.
      depositAmount: next.rentalPrice,
      waterIncluded: next.waterIncluded,
      isFurnished: next.propertyType === 'HOUSE' && prev.isFurnished,
      hasParking: next.propertyType === 'HOUSE' && prev.hasParking,
    }));
  };

  const createTenant = async () => {
    if (!token) return;
    const created = await tenantsApi.create(newTenant, token);
    setTenants((prev) => [created, ...prev]);
    setTenantId(created.id);
    setShowNewTenantForm(false);
    setNewTenant(emptyTenantForm);
  };

  // Antes de la revisión se consulta la ley del estado, para ver los avisos sin haber creado nada.
  const loadWarnings = async () => {
    if (!token) return;
    const [{ legalWarnings: warnings }, { profile }] = await Promise.all([contractsApi.legalCheck(payload, token), legalApi.getProfile()]);
    setLegalWarnings(
      profile ? warnings : [...warnings, 'Falta el responsable de los datos personales. Captúralo en Ajustes › Datos legales antes de generar el PDF.']
    );
  };

  const advance = async () => {
    if (isCreatingTenant) return createTenant();
    if (step === 'tenant' && !tenantId) throw new Error('Elige un inquilino para continuar.');
    if (step === 'inventory' && terms.isFurnished && payload.inventory?.length === 0) {
      throw new Error('Agrega al menos un mueble al inventario.');
    }
    if (step === 'review') {
      if (!token) return;
      const contract = await contractsApi.create(payload, token);
      setCreatedContractId(contract.id);
      return;
    }
    const next = steps[position + 1];
    if (next === 'review') await loadWarnings();
    goTo(next);
  };

  const handleSubmit = async () => {
    setIsBusy(true);
    try {
      await advance();
    } finally {
      setIsBusy(false);
    }
  };

  const handleGeneratePdfNow = async () => {
    if (!token || !createdContractId) return;
    setIsBusy(true);
    try {
      await contractsApi.generatePdf(createdContractId, token);
      finishTo(`/contracts/${createdContractId}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al generar el PDF', 'error');
    } finally {
      setIsBusy(false);
    }
  };

  const handleBack = () => {
    if (isCreatingTenant) setShowNewTenantForm(false);
    else if (position > 0) goTo(steps[position - 1]);
    else goBack(previousId ? `/contracts/${previousId}` : '/contracts');
  };

  if (createdContractId) {
    return (
      <ProtectedRoute requiredRole="ADMIN">
        <main className="flex min-h-[100dvh] flex-col items-center justify-center px-4 text-center">
          <span className="material-symbols-outlined fill text-accent text-[72px]">check_circle</span>
          <h1 className="mt-4 text-[28px] leading-[34px] font-bold text-heading">Contrato creado</h1>
          <p className="mt-2 max-w-sm text-[17px] leading-[22px] text-muted">
            {previous
              ? `Genera el PDF para firmarlo. El contrato de ${previous.property?.name} sigue igual hasta que marques éste como firmado.`
              : 'Genera el PDF para imprimirlo y firmarlo.'}
          </p>
          <div className="mt-8 flex w-full max-w-sm flex-col gap-3">
            <button type="button" onClick={handleGeneratePdfNow} disabled={isBusy} className={btnPrimary}>
              {isBusy ? 'Generando…' : 'Generar PDF'}
            </button>
            <button type="button" onClick={() => finishTo(`/contracts/${createdContractId}`)} className={btnNeutral}>
              Ver contrato
            </button>
          </div>
        </main>
      </ProtectedRoute>
    );
  }

  const actionLabel = isCreatingTenant
    ? isBusy
      ? 'Creando…'
      : 'Crear y seleccionar'
    : step === 'review'
      ? isBusy
        ? 'Creando…'
        : 'Crear contrato'
      : 'Continuar';

  return (
    <ProtectedRoute requiredRole="ADMIN">
      <div className="min-h-[100dvh] flex flex-col">
        <NavigationBar title={previousId ? 'Cambio de propiedad' : 'Nuevo contrato'} subtitle={`Paso ${position + 1} de ${steps.length}`} onBack={handleBack} />
        <div
          role="progressbar"
          aria-label="Progreso del contrato"
          aria-valuemin={1}
          aria-valuemax={steps.length}
          aria-valuenow={position + 1}
          className="mx-auto flex w-full max-w-xl gap-1.5 px-4 pt-1"
        >
          {steps.map((name, i) => (
            <span key={name} className={`h-1 flex-1 rounded-full transition-colors ${i <= position ? 'bg-accent-fill' : 'bg-neutral/40'}`} />
          ))}
        </div>

        <main className="flex-1 w-full max-w-xl mx-auto px-4 py-5 space-y-6">
          <h2 className="text-[28px] leading-[34px] font-bold tracking-tight text-heading">
            {isCreatingTenant ? 'Inquilino nuevo' : STEP_TITLES[step]}
          </h2>

          {loadError && <FormError>{loadError}</FormError>}
          {isLoadingData ? (
            <ListSkeleton />
          ) : (
            // La `key` limpia los errores al cambiar de paso.
            <Form key={isCreatingTenant ? 'new-tenant' : step} id={formId} onSubmit={handleSubmit}>
              {renderStep()}
            </Form>
          )}
        </main>

        <ActionBar>
          <button type="submit" form={formId} disabled={isBusy || isLoadingData} className={`${btnPrimary} flex-1`}>
            {actionLabel}
          </button>
        </ActionBar>
      </div>
    </ProtectedRoute>
  );

  function renderStep() {
    switch (step) {
      case 'tenant':
        return isCreatingTenant ? renderNewTenant() : renderTenantPicker();
      case 'property':
        return (
          <>
            {previous && (
              <FormSection>
                <ValueRow label="Inquilino">{tenant?.fullName}</ValueRow>
                <ValueRow label="Deja">{previous.property?.name}</ValueRow>
              </FormSection>
            )}
            <FormSection
              footer={
                property?.status === 'OCUPADA' ? (
                  <span className="text-warning">Ya figura como ocupada. Verifica que no tenga otro contrato vigente.</span>
                ) : undefined
              }
            >
              <SelectField
                label={previous ? 'Se cambia a' : 'Propiedad'}
                name="propertyId"
                value={propertyId}
                onChange={handleSelectProperty}
                placeholder="Elegir"
                options={properties.filter(({ id }) => id !== previous?.propertyId).map((p) => ({ value: p.id, label: p.status === 'OCUPADA' ? `${p.name} (ocupada)` : p.name }))}
                required
              />
            </FormSection>
            {property && <KindFields {...fields} propertyType={property.propertyType} templates={fitting} />}
            <PeriodFields {...fields} />
          </>
        );
      case 'inventory':
        return <InventoryFields {...fields} />;
      case 'amounts':
        return <AmountFields {...fields} listPrice={property && formatMoney(property.rentalPrice)} />;
      case 'conditions':
        return (
          <>
            <RepresentativeField {...fields} representatives={representatives} />
            <ConditionFields {...fields} propertyType={property?.propertyType} isDetailed={isDetailed} />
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
                selected={tenantId === t.id}
                onSelect={() => setTenantId(t.id)}
              />
            ))}
          </FormSection>
        )}
      </>
    );
  }

  function renderNewTenant() {
    return (
      <FormSection footer="Para leer estos datos de la credencial, da de alta al inquilino desde Inquilinos.">
        <TextField
          label="Nombre"
          name="fullName"
          placeholder="Nombre completo"
          value={newTenant.fullName}
          onChange={(fullName) => setNewTenant({ ...newTenant, fullName })}
          autoCapitalize="words"
          autoComplete="off"
          required
        />
        <PhoneField label="Teléfono" name="phone" value={newTenant.phone ?? ''} onChange={(phone) => setNewTenant({ ...newTenant, phone })} required />
        <TextField
          label="Email"
          name="email"
          type="email"
          placeholder="Opcional"
          value={newTenant.email ?? ''}
          onChange={(email) => setNewTenant({ ...newTenant, email })}
          autoCapitalize="none"
          autoComplete="off"
        />
        <TextField
          label="INE o CURP"
          name="idDocument"
          value={newTenant.idDocument ?? ''}
          onChange={(idDocument) => setNewTenant({ ...newTenant, idDocument })}
          autoCapitalize="characters"
          autoCorrect="off"
        />
      </FormSection>
    );
  }

  function renderReview() {
    return (
      <>
        <LegalWarnings warnings={legalWarnings} />
        <FormSection>
          <ValueRow label="Inquilino">{tenant?.fullName}</ValueRow>
          {previous && <ValueRow label="Deja">{previous.property?.name}</ValueRow>}
          <ValueRow label={previous ? 'Se cambia a' : 'Propiedad'}>{property?.name}</ValueRow>
          <ValueRow label="Contrato">{template?.name}</ValueRow>
          <ValueRow label="Representante">{representative?.fullName ?? 'Sin asignar'}</ValueRow>
        </FormSection>
        <FormSection title="Plazo">
          <ValueRow label="Inicio">{formatDate(terms.startDate)}</ValueRow>
          <ValueRow label="Término">{formatDate(termEnd(terms.startDate, Number(terms.durationMonths)))}</ValueRow>
          <ValueRow label="Duración">{terms.durationMonths} meses</ValueRow>
          <ValueRow label="Día de pago">{terms.paymentDay} de cada mes</ValueRow>
        </FormSection>
        <FormSection title="Montos">
          <ValueRow label="Renta mensual">{formatMoney(terms.monthlyRent)}</ValueRow>
          {payload.furnitureRent ? <ValueRow label="De eso, muebles">{formatMoney(payload.furnitureRent)}</ValueRow> : null}
          <ValueRow label="Depósito">{formatMoney(terms.depositAmount)}</ValueRow>
        </FormSection>
        <FormSection title="Condiciones">
          {payload.inventory && payload.inventory.length > 0 && (
            <ValueRow label={terms.isFurnished ? 'Muebles' : 'Equipo'}>{payload.inventory.map(({ name }) => name).join(', ')}</ValueRow>
          )}
          <ValueRow label="Agua incluida">{terms.waterIncluded ? 'Sí' : 'No'}</ValueRow>
          {property?.propertyType === 'HOUSE' && <ValueRow label="Estacionamiento">{terms.hasParking ? '1 cajón' : 'No'}</ValueRow>}
          <ValueRow label="Renovación automática">{terms.autoRenewal ? 'Sí' : 'No'}</ValueRow>
          <ValueRow label="Recargo por atraso">{terms.latePaymentPercentage ? `${terms.latePaymentPercentage}% mensual` : 'No'}</ValueRow>
        </FormSection>
      </>
    );
  }
}
