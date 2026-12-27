'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/components/ToastProvider';
import { contractsApi, Contract, representativesApi, Representative } from '@/lib/api';
import { formatDate } from '@/lib/formatDate';
import { NavigationBar } from '@/components/ios/NavigationBar';
import { ActionBar } from '@/components/ios/ActionBar';
import { ListSkeleton } from '@/components/ios/Controls';
import { FormSection, ListRow, MoneyField, SelectField, TextField, ValueRow } from '@/components/ios/Form';
import { btnPrimary } from '@/components/ios/buttons';
import { useAppNavigation } from '@/hooks/useAppNavigation';

const calculateSuggestedRent = (currentRent: number): number => {
  const increased = currentRent * 1.07;
  return Math.ceil(increased / 10) * 10;
};

export default function ContractRenewalPage() {
  const { finishTo } = useAppNavigation();
  const { id } = useParams() as { id: string };
  const { token } = useAuth();
  const { showToast } = useToast();

  const [contract, setContract] = useState<Contract | null>(null);
  const [representatives, setRepresentatives] = useState<Representative[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [durationMonths, setDurationMonths] = useState<number>(12);
  const [monthlyRent, setMonthlyRent] = useState<number>(0);
  const [suggestedRent, setSuggestedRent] = useState<number>(0);
  const [representativeId, setRepresentativeId] = useState<string>('');

  useEffect(() => {
    if (!token || !id) return;
    Promise.all([
      contractsApi.get(id, token),
      representativesApi.list(token)
    ])
      .then(([data, reps]) => {
        setContract(data);
        setRepresentatives(reps);
        const suggested = calculateSuggestedRent(Number(data.monthlyRent));
        setMonthlyRent(Number(data.monthlyRent));
        setSuggestedRent(suggested);
        if (reps.length > 0) {
          setRepresentativeId(reps[0].id);
        }
      })
      .catch((err) => {
        showToast(err instanceof Error ? err.message : 'Error al cargar los datos', 'error');
        finishTo('/contracts');
      })
      .finally(() => setIsLoading(false));
  }, [token, id, finishTo, showToast]);

  const handleAcceptSuggestion = () => {
    setMonthlyRent(suggestedRent);
  };

  const handleRenew = async () => {
    if (!contract || !token) return;
    if (durationMonths < 1 || durationMonths > 360) {
      showToast('La duración debe estar entre 1 y 360 meses', 'error');
      return;
    }
    if (monthlyRent <= 0) {
      showToast('La renta debe ser mayor a 0', 'error');
      return;
    }

    setIsSubmitting(true);
    try {
      const newContract = await contractsApi.initiateRenewal(id, {
        monthlyRent,
        durationMonths,
        representativeId: representativeId || undefined,
      }, token);

      showToast('Contrato de renovación creado. Ahora debes generar y firmar el PDF.', 'success');
      finishTo(`/contracts/${newContract.id}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al renovar el contrato', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading || !contract) {
    return (
      <>
        <NavigationBar title="Renovar contrato" backHref={`/contracts/${id}`} />
        <div className="w-full max-w-xl mx-auto px-4 pt-2">
          {isLoading ? <ListSkeleton /> : <p className="text-[17px] text-muted">Contrato no encontrado.</p>}
        </div>
      </>
    );
  }

  const day = 24 * 60 * 60 * 1000;
  const prevEnd = new Date(contract.endDate || new Date());
  const newStart = new Date(prevEnd.getTime() + day);
  const newEndDate = new Date(newStart);
  newEndDate.setMonth(newEndDate.getMonth() + (durationMonths || 0));
  newEndDate.setDate(newEndDate.getDate() - 1);
  const rentIncrease = monthlyRent - Number(contract.monthlyRent);
  const rentIncreasePercent = ((rentIncrease / Number(contract.monthlyRent)) * 100).toFixed(1);
  const pesos = (value: number | string) => `$${Number(value).toLocaleString('es-MX')}`;

  return (
    <div className="min-h-[100dvh] flex flex-col">
      <NavigationBar title="Renovar contrato" subtitle={contract.tenant?.fullName} backHref={`/contracts/${id}`} />

      <main className="flex-1 w-full max-w-xl mx-auto px-4 pt-2 pb-6 space-y-6">
        <FormSection title="Contrato vigente">
          <ValueRow label="Propiedad">{contract.property?.name ?? '—'}</ValueRow>
          <ValueRow label="Termina">{contract.endDate ? formatDate(contract.endDate) : '—'}</ValueRow>
          <ValueRow label="Renta actual">{pesos(contract.monthlyRent)}</ValueRow>
          <ValueRow label="Depósito">{pesos(contract.depositAmount)}</ValueRow>
        </FormSection>

        <FormSection
          title="Nuevo periodo"
          footer={`Del ${formatDate(newStart.toISOString())} al ${formatDate(newEndDate.toISOString())}, con pago el día ${contract.paymentDay} de cada mes.`}
        >
          <TextField
            label="Duración"
            type="number"
            inputMode="numeric"
            min={1}
            max={360}
            suffix="meses"
            value={durationMonths || ''}
            onChange={(v) => setDurationMonths(Number(v))}
          />
          <MoneyField label="Renta mensual" min="0.01" value={monthlyRent || ''} onChange={(v) => setMonthlyRent(Number(v))} />
          {monthlyRent !== suggestedRent && (
            <ListRow
              icon="trending_up"
              iconClass="bg-accent-fill"
              label={`Usar ${pesos(suggestedRent)}`}
              detail="7% más, redondeado a la decena"
              onClick={handleAcceptSuggestion}
              trailingIcon="add_circle"
            />
          )}
        </FormSection>
        {rentIncrease !== 0 && monthlyRent > 0 && (
          <p className="px-4 -mt-4 text-[13px] leading-[18px] text-muted">
            {rentIncrease > 0 ? '+' : ''}
            {rentIncreasePercent}% respecto a la renta actual
          </p>
        )}

        <FormSection title="Firma" footer="La renovación crea un contrato nuevo en borrador. El depósito original sigue en garantía.">
          <SelectField
            label="Representante"
            value={representativeId}
            onChange={setRepresentativeId}
            placeholder="Elegir"
            options={representatives.map((r) => ({ value: r.id, label: r.position ? `${r.fullName} — ${r.position}` : r.fullName }))}
          />
        </FormSection>
      </main>

      <ActionBar>
        <button type="button" onClick={handleRenew} disabled={isSubmitting || !representativeId} className={`${btnPrimary} flex-1`}>
          {isSubmitting ? 'Creando…' : 'Crear renovación'}
        </button>
      </ActionBar>
    </div>
  );
}
