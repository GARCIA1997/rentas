import type { Contract, ContractInput, ContractTemplateSummary, FurnitureCondition, InventoryItem, Property, Representative } from './api';

export interface InventoryRow {
  id: string;
  name: string;
  quantity: string;
  condition: FurnitureCondition;
  value: string;
  notes: string;
}

/** Condiciones que se capturan igual al crear y al editar un contrato, como texto del formulario. */
export interface ContractTerms {
  representativeId: string;
  templateId: string;
  startDate: string;
  durationMonths: string;
  paymentDay: string;
  isFurnished: boolean;
  inventory: InventoryRow[];
  furnitureRent: string;
  monthlyRent: string;
  depositAmount: string;
  waterIncluded: boolean;
  hasParking: boolean;
  autoRenewal: boolean;
  latePaymentPercentage: string;
  maxDamageCharge: string;
  depositReturnDescription: string;
  convivanceRules: string;
  witnessName: string;
  witnessPhone: string;
}

export const emptyTerms: ContractTerms = {
  representativeId: '',
  templateId: '',
  startDate: '',
  durationMonths: '12',
  paymentDay: '1',
  isFurnished: false,
  inventory: [],
  furnitureRent: '',
  monthlyRent: '',
  depositAmount: '',
  waterIncluded: false,
  hasParking: false,
  autoRenewal: false,
  latePaymentPercentage: '',
  maxDamageCharge: '',
  depositReturnDescription: '',
  convivanceRules: '',
  witnessName: '',
  witnessPhone: '',
};

let lastRowId = 0;

export const newInventoryRow = (item: Partial<InventoryItem> = {}): InventoryRow => ({
  id: `item-${++lastRowId}`,
  name: item.name ?? '',
  quantity: String(item.quantity ?? 1),
  condition: item.condition ?? 'Bueno',
  value: item.value?.toString() ?? '',
  notes: item.notes ?? '',
});

export const termsFromContract = (contract: Contract): ContractTerms => ({
  representativeId: contract.representativeId ?? '',
  templateId: contract.templateUsed ?? '',
  startDate: contract.startDate.slice(0, 10),
  durationMonths: String(contract.durationMonths),
  paymentDay: String(contract.paymentDay),
  isFurnished: contract.isFurnished,
  inventory: (contract.inventory ?? []).map(newInventoryRow),
  furnitureRent: contract.furnitureRent ?? '',
  monthlyRent: contract.monthlyRent,
  depositAmount: contract.depositAmount,
  waterIncluded: contract.waterIncluded,
  hasParking: contract.hasParking,
  autoRenewal: contract.autoRenewal,
  latePaymentPercentage: contract.penaltyRules?.latePaymentPercentage?.toString() ?? '',
  maxDamageCharge: contract.penaltyRules?.maxDamageCharge?.toString() ?? '',
  depositReturnDescription: contract.depositReturnPolicy?.description ?? '',
  convivanceRules: contract.convivanceRules ?? '',
  witnessName: contract.witnessInfo?.name ?? '',
  witnessPhone: contract.witnessInfo?.phone ?? '',
});

/**
 * Condiciones para el contrato de la nueva propiedad. Se conserva lo pactado con el inquilino; lo
 * que depende del inmueble (renta, muebles, plantilla) se captura de nuevo.
 */
export const termsForTransfer = (previous: Contract, representatives: Representative[]): ContractTerms => {
  const terms = termsFromContract(previous);
  const keepsRepresentative = representatives.some(({ id }) => id === terms.representativeId);
  return {
    ...emptyTerms,
    representativeId: keepsRepresentative ? terms.representativeId : representatives.length === 1 ? representatives[0].id : '',
    durationMonths: terms.durationMonths,
    paymentDay: terms.paymentDay,
    autoRenewal: terms.autoRenewal,
    latePaymentPercentage: terms.latePaymentPercentage,
    maxDamageCharge: terms.maxDamageCharge,
    depositReturnDescription: terms.depositReturnDescription,
  };
};

const optionalNumber = (value: string) => (value ? Number(value) : undefined);

export const termsToPayload = (terms: ContractTerms): Omit<ContractInput, 'tenantId' | 'propertyId'> => ({
  representativeId: terms.representativeId || undefined,
  templateId: terms.templateId || undefined,
  startDate: terms.startDate,
  durationMonths: Number(terms.durationMonths),
  paymentDay: Number(terms.paymentDay),
  isFurnished: terms.isFurnished,
  furnitureRent: terms.isFurnished ? (optionalNumber(terms.furnitureRent) ?? null) : null,
  inventory: terms.inventory
    .filter(({ name }) => name.trim())
    .map(({ name, quantity, condition, value, notes }) => ({
      name: name.trim(),
      quantity: Number(quantity) || 1,
      condition,
      value: optionalNumber(value),
      notes: notes.trim() || undefined,
    })),
  monthlyRent: Number(terms.monthlyRent),
  depositAmount: Number(terms.depositAmount),
  waterIncluded: terms.waterIncluded,
  hasParking: terms.hasParking,
  autoRenewal: terms.autoRenewal,
  penaltyRules: {
    latePaymentPercentage: optionalNumber(terms.latePaymentPercentage),
    maxDamageCharge: optionalNumber(terms.maxDamageCharge),
  },
  depositReturnPolicy: { description: terms.depositReturnDescription || undefined },
  convivanceRules: terms.convivanceRules.trim(),
  witnessInfo: { name: terms.witnessName.trim(), phone: terms.witnessPhone },
});

/** Las plantillas que el backend aceptaría para esta propiedad; la primera es la sugerida. */
export const fittingTemplates = (
  templates: ContractTemplateSummary[],
  propertyType: Property['propertyType'] | undefined,
  isFurnished: boolean
) =>
  templates
    .filter((t) => t.isFurnished === isFurnished && (!t.propertyType || t.propertyType === propertyType))
    .sort((a, b) => Number(Boolean(b.propertyType)) - Number(Boolean(a.propertyType)));

/** La elegida si sigue sirviendo tras cambiar de propiedad o de mobiliario; si no, la sugerida. */
export const resolveTemplate = (fitting: ContractTemplateSummary[], templateId: string) =>
  fitting.find((t) => t.id === templateId) ?? fitting[0];

/** Sólo la plantilla detallada, que sirve a cualquier inmueble, imprime testigo, reglas propias y equipo. */
export const isDetailedTemplate = (template?: ContractTemplateSummary) => template?.propertyType === null;
