'use client';

import { Dispatch, SetStateAction } from 'react';
import { ContractTemplateSummary, Property, Representative } from '@/lib/api';
import { ContractTerms } from '@/lib/contractTerms';
import { FormSection, MoneyField, PhoneField, SelectField, SwitchField, TextAreaField, TextField } from '@/components/ios/Form';

// Campos del contrato por tema. Los comparten el asistente, que los reparte en pasos, y la
// hoja de edición, que los muestra juntos. El `name` es el que valida el backend.

export interface TermsProps {
  terms: ContractTerms;
  setTerms: Dispatch<SetStateAction<ContractTerms>>;
}

const useSetter =
  (setTerms: TermsProps['setTerms']) =>
  <K extends keyof ContractTerms>(key: K) =>
  (value: ContractTerms[K]) =>
    setTerms((prev) => ({ ...prev, [key]: value }));

export function PeriodFields({ terms, setTerms }: TermsProps) {
  const set = useSetter(setTerms);
  return (
    <FormSection title="Plazo" footer="La primera renta vence el día de inicio; las demás, el día de pago de cada mes.">
      <TextField label="Inicio" name="startDate" type="date" value={terms.startDate} onChange={set('startDate')} required />
      <TextField
        label="Duración"
        name="durationMonths"
        type="number"
        inputMode="numeric"
        min="1"
        max="180"
        suffix="meses"
        value={terms.durationMonths}
        onChange={set('durationMonths')}
        required
      />
      <TextField
        label="Día de pago"
        name="paymentDay"
        type="number"
        inputMode="numeric"
        min="1"
        max="31"
        value={terms.paymentDay}
        onChange={set('paymentDay')}
        required
      />
    </FormSection>
  );
}

export function KindFields({
  terms,
  setTerms,
  propertyType,
  templates,
}: TermsProps & { propertyType?: Property['propertyType']; templates: ContractTemplateSummary[] }) {
  const set = useSetter(setTerms);
  return (
    <FormSection
      title="Tipo de contrato"
      footer={terms.isFurnished ? 'El contrato incluye el inventario de muebles, que ambas partes firman.' : undefined}
    >
      {propertyType === 'HOUSE' && (
        <SwitchField label="Se renta amueblada" checked={terms.isFurnished} onChange={set('isFurnished')} />
      )}
      {templates.length > 1 && (
        <SelectField
          label="Plantilla"
          name="templateId"
          value={terms.templateId}
          onChange={set('templateId')}
          options={templates.map((t) => ({ value: t.id, label: t.name }))}
        />
      )}
    </FormSection>
  );
}

export function AmountFields({ terms, setTerms, listPrice }: TermsProps & { listPrice?: string }) {
  const set = useSetter(setTerms);
  return (
    <>
      <FormSection footer={listPrice && `El precio de lista es ${listPrice}.`}>
        <MoneyField
          label={terms.isFurnished ? 'Renta total' : 'Renta mensual'}
          name="monthlyRent"
          min="0.01"
          value={terms.monthlyRent}
          onChange={set('monthlyRent')}
          required
        />
        <MoneyField label="Depósito" name="depositAmount" value={terms.depositAmount} onChange={set('depositAmount')} required />
      </FormSection>
      {terms.isFurnished && (
        <FormSection footer="Es parte de la renta total, no un cobro extra. En Michoacán la ley pide un contrato aparte para los muebles, y ahí aparece este monto.">
          <MoneyField
            label="Por los muebles"
            name="furnitureRent"
            max={Math.max(0, Number(terms.monthlyRent) - 0.01)}
            value={terms.furnitureRent}
            onChange={set('furnitureRent')}
          />
        </FormSection>
      )}
    </>
  );
}

export function ConditionFields({
  terms,
  setTerms,
  propertyType,
  isDetailed,
}: TermsProps & { propertyType?: Property['propertyType']; isDetailed: boolean }) {
  const set = useSetter(setTerms);
  return (
    <>
      <FormSection title="Incluye" footer="Con renovación automática, al terminar el plazo sigue mes a mes con la misma renta.">
        <SwitchField label="Agua incluida" checked={terms.waterIncluded} onChange={set('waterIncluded')} />
        {propertyType === 'HOUSE' && (
          <SwitchField label="Estacionamiento" detail="Un cajón" checked={terms.hasParking} onChange={set('hasParking')} />
        )}
        <SwitchField label="Renovación automática" checked={terms.autoRenewal} onChange={set('autoRenewal')} />
      </FormSection>
      <FormSection title="Penalizaciones" footer="El recargo se calcula por cada mes o fracción de atraso.">
        <TextField
          label="Recargo por atraso"
          name="latePaymentPercentage"
          type="number"
          inputMode="decimal"
          min="0"
          max="100"
          step="0.1"
          placeholder="Sin recargo"
          suffix="%"
          value={terms.latePaymentPercentage}
          onChange={set('latePaymentPercentage')}
        />
        <MoneyField
          label="Máximo por daños"
          name="maxDamageCharge"
          placeholder="Sin límite"
          value={terms.maxDamageCharge}
          onChange={set('maxDamageCharge')}
        />
      </FormSection>
      <FormSection title="Devolución del depósito" footer="Si lo dejas vacío, se devuelve en 30 días, menos daños y adeudos.">
        <TextAreaField
          label="Devolución del depósito"
          hideLabel
          name="depositReturnDescription"
          rows={3}
          value={terms.depositReturnDescription}
          onChange={set('depositReturnDescription')}
          placeholder="Opcional"
        />
      </FormSection>
      {isDetailed && (
        <>
          <FormSection title="Reglas de convivencia" footer="Si las dejas vacías, se usan las reglas estándar.">
            <TextAreaField
              label="Reglas de convivencia"
              hideLabel
              name="convivanceRules"
              rows={3}
              maxLength={4000}
              value={terms.convivanceRules}
              onChange={set('convivanceRules')}
              placeholder="Opcional"
            />
          </FormSection>
          <FormSection title="Testigo">
            <TextField
              label="Nombre"
              name="witnessInfo.name"
              autoComplete="off"
              autoCapitalize="words"
              placeholder="Opcional"
              value={terms.witnessName}
              onChange={set('witnessName')}
            />
            <PhoneField label="Teléfono" name="witnessInfo.phone" placeholder="Opcional" value={terms.witnessPhone} onChange={set('witnessPhone')} />
          </FormSection>
        </>
      )}
    </>
  );
}

export function RepresentativeField({ terms, setTerms, representatives }: TermsProps & { representatives: Representative[] }) {
  const set = useSetter(setTerms);
  const isEmpty = representatives.length === 0;
  return (
    <FormSection
      title="Firma"
      footer={
        isEmpty ? (
          <span className="text-warning">No hay representantes activos. Agrégalos en Ajustes › Representantes antes de generar el PDF.</span>
        ) : (
          'Firma como arrendador.'
        )
      }
    >
      <SelectField
        label="Representante"
        name="representativeId"
        value={terms.representativeId}
        onChange={set('representativeId')}
        placeholder={isEmpty ? 'Sin representantes' : 'Elegir'}
        options={representatives.map((r) => ({ value: r.id, label: r.position ? `${r.fullName} — ${r.position}` : r.fullName }))}
        required={!isEmpty}
      />
    </FormSection>
  );
}
