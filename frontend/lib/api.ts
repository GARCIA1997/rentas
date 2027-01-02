// Import de sólo-tipo: se borra al compilar, así que no introduce un ciclo real con
// authContext (que sí importa este módulo en tiempo de ejecución).
import type { User } from './authContext';
import { ApiError } from './apiError';
import { daysUntil } from './formatDate';
import { legalUrl } from './legal/url';
import { receiptText, reminderText } from './whatsappMessages';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

interface RequestOptions extends RequestInit {
  token?: string;
}

// Devuelve `unknown`: cada wrapper de este archivo hace el cast al tipo concreto de su
// endpoint, así que tipar aquí como `any` sólo desactivaría el chequeo en la cadena.
export async function apiCall(
  endpoint: string,
  options: RequestOptions = {}
): Promise<unknown> {
  const { token, ...fetchOptions } = options;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(fetchOptions.headers as Record<string, string>),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_URL}${endpoint}`, {
    ...fetchOptions,
    headers,
    credentials: 'include',
  }).catch(() => {
    throw new Error('No hay conexión con el servidor. Revisa tu internet e intenta de nuevo.');
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    if (response.status === 401 && token && typeof window !== 'undefined') {
      localStorage.removeItem('accessToken');
      localStorage.removeItem('user');
      window.dispatchEvent(new Event('auth:expired'));
    }
    throw new ApiError(error, 'No se pudo completar la operación. Intenta de nuevo.');
  }

  if (response.status === 204) {
    return null;
  }

  return response.json();
}

export interface AuthResult {
  accessToken: string;
  user: User;
}

export async function login(phone: string, password: string) {
  return apiCall('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ phone, password }),
  }) as Promise<AuthResult>;
}

// ---- Invitaciones ----
// No hay registro público: toda cuenta nueva pasa por un link de invitación que un
// admin genera. `getInvite` valida el token y dice qué mostrar; `acceptInvite` lo
// consume y crea la cuenta.

export interface InviteDetails {
  role: 'ADMIN' | 'INQUILINO';
  // Presente sólo cuando role = INQUILINO: a qué persona corresponde el link, para
  // confirmárselo en pantalla antes de pedirle sólo la contraseña.
  tenant: { fullName: string; phone: string } | null;
}

export interface AdminInviteAcceptInput {
  phone: string;
  password: string;
  firstName: string;
  lastName: string;
  email?: string;
}

export interface TenantInviteAcceptInput {
  password: string;
}

export async function getInvite(token: string) {
  return apiCall(`/api/invites/${token}`) as Promise<InviteDetails>;
}

export async function acceptInvite(token: string, payload: AdminInviteAcceptInput | TenantInviteAcceptInput) {
  return apiCall(`/api/invites/${token}/accept`, {
    method: 'POST',
    body: JSON.stringify(payload),
  }) as Promise<AuthResult>;
}

// ---- Eliminar con todo su historial ----

export type DeletionKind = 'tenant' | 'contract' | 'payment';

/** Qué se borraría. Lo opcional depende de qué se elimina. */
export interface DeletionPreview {
  name: string;
  /** Hay historial: el servidor exige escribir el nombre. */
  needsName: boolean;
  /** Lo que hay que resolver antes; con alguno, no se puede eliminar. */
  blockers: string[];
  payments: number;
  collected: number;
  contracts?: number;
  activeContracts?: number;
  signedCopies?: number;
  handovers?: number;
  settlements?: number;
  /** Propiedades que quedarán disponibles. */
  freedProperties?: string[];
  /** Propiedad del contrato que terminó al firmar éste, en un cambio de propiedad. */
  endedProperty?: string | null;
  hasAccess?: boolean;
  hasInePhotos?: boolean;
  reports?: number;
  /** Importe del pago que se elimina. */
  amountDue?: string;
  lateFee?: string | null;
}

const DELETION_PATHS: Record<DeletionKind, string> = {
  tenant: '/api/tenants',
  contract: '/api/contracts',
  payment: '/api/rent-payments',
};

export const deletionsApi = {
  preview: (kind: DeletionKind, id: string, token: string) =>
    apiCall(`${DELETION_PATHS[kind]}/${id}/deletion`, { token }) as Promise<DeletionPreview>,
  remove: (kind: DeletionKind, id: string, confirmation: string, token: string) =>
    apiCall(`${DELETION_PATHS[kind]}/${id}`, { method: 'DELETE', body: JSON.stringify({ confirmation }), token }),
};

// ---- Contraseñas ----

export interface PasswordResetDetails {
  firstName: string;
  phone: string;
}

export const passwordsApi = {
  /** Cierra las demás sesiones; la respuesta trae la nueva para este dispositivo. */
  change: (data: { currentPassword: string; newPassword: string }, token: string) =>
    apiCall('/api/me/password', { method: 'PUT', body: JSON.stringify(data), token }) as Promise<AuthResult>,
  getReset: (resetToken: string) => apiCall(`/api/password-resets/${resetToken}`) as Promise<PasswordResetDetails>,
  reset: (resetToken: string, password: string) =>
    apiCall(`/api/password-resets/${resetToken}`, { method: 'POST', body: JSON.stringify({ password }) }) as Promise<AuthResult>,
};

export interface CreateInviteInput {
  role: 'ADMIN' | 'INQUILINO';
  // Requerido cuando role = INQUILINO: a qué Tenant se liga el link.
  tenantId?: string;
}

export interface CreatedInvite {
  token: string;
  link: string;
  role: 'ADMIN' | 'INQUILINO';
  expiresAt: string;
}

export const invitesApi = {
  create: (data: CreateInviteInput, token: string) =>
    apiCall('/api/invites', { method: 'POST', body: JSON.stringify(data), token }) as Promise<CreatedInvite>,
};

export async function refreshToken() {
  return apiCall('/api/auth/refresh', {
    method: 'POST',
  });
}

// ---- Properties ----

// Service area is currently limited to these two municipalities (mirrors
// backend VALID_CITIES in propertyController.js).
export const VALID_CITIES = ['Coahuayana de Hidalgo', 'Villa de Álvarez, Colima'] as const;

export interface PropertyActiveContract {
  id: string;
  tenant: { id: string; fullName: string };
}

export interface Property {
  id: string;
  ownerId: string;
  name: string;
  address: string;
  city: string;
  postalCode: string;
  propertyType: 'HOUSE' | 'LOCAL';
  status: 'OCUPADA' | 'LIBRE' | 'MANTENIMIENTO';
  rentalPrice: string;
  waterIncluded: boolean;
  bedrooms?: number | null;
  bathrooms?: number | null;
  maintenanceNotes?: string | null;
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  contracts?: PropertyActiveContract[];
}

export interface PropertyDetailContract extends Contract {
  tenant: { id: string; fullName: string; phone?: string | null };
}

export interface PropertyDetail extends Omit<Property, 'contracts'> {
  contracts: PropertyDetailContract[];
  activeContract: PropertyDetailContract | null;
}

export type PropertyInput = Omit<Property, 'id' | 'ownerId' | 'archivedAt' | 'createdAt' | 'updatedAt' | 'contracts'>;

export const propertiesApi = {
  list: (token: string) => apiCall('/api/properties', { token }) as Promise<Property[]>,
  listArchived: (token: string) => apiCall('/api/properties?archived=true', { token }) as Promise<Property[]>,
  get: (id: string, token: string) => apiCall(`/api/properties/${id}`, { token }) as Promise<Property>,
  getDetail: (id: string, token: string) => apiCall(`/api/properties/${id}/detail`, { token }) as Promise<PropertyDetail>,
  create: (data: PropertyInput, token: string) =>
    apiCall('/api/properties', { method: 'POST', body: JSON.stringify(data), token }),
  update: (id: string, data: Partial<PropertyInput>, token: string) =>
    apiCall(`/api/properties/${id}`, { method: 'PUT', body: JSON.stringify(data), token }),
  remove: (id: string, token: string) => apiCall(`/api/properties/${id}`, { method: 'DELETE', token }),
  setArchived: (id: string, archived: boolean, token: string) =>
    apiCall(`/api/properties/${id}/${archived ? 'archive' : 'unarchive'}`, { method: 'POST', token }),
};

// ---- Tenants ----

export interface TenantActiveContract {
  id: string;
  property: { id: string; name: string; city: string };
}

export interface Tenant {
  id: string;
  userId?: string | null;
  fullName: string;
  email?: string | null;
  phone?: string | null;
  idDocument?: string | null;
  status: 'ACTIVE' | 'EVICTED' | 'MOVED_OUT';
  notes?: string | null;
  address?: string | null;
  curp?: string | null;
  birthDate?: string | null;
  ineExpiryDate?: string | null;
  ineCic?: string | null;
  ineFrontUrl?: string | null;
  ineBackUrl?: string | null;
  whatsappOptInAt?: string | null;
  archivedAt?: string | null;
  /** Sólo en el detalle: estado de su cuenta del portal. */
  user?: { status: 'ACTIVE' | 'INACTIVE' } | null;
  createdAt: string;
  updatedAt: string;
  contracts?: TenantActiveContract[];
}

export type TenantInput = Omit<
  Tenant,
  'id' | 'userId' | 'user' | 'archivedAt' | 'createdAt' | 'updatedAt' | 'contracts' | 'ineFrontUrl' | 'ineBackUrl'
>;

export const tenantsApi = {
  list: (token: string) => apiCall('/api/tenants', { token }) as Promise<Tenant[]>,
  listArchived: (token: string) => apiCall('/api/tenants?archived=true', { token }) as Promise<Tenant[]>,
  get: (id: string, token: string) => apiCall(`/api/tenants/${id}`, { token }) as Promise<Tenant>,
  create: (data: TenantInput, token: string) =>
    apiCall('/api/tenants', { method: 'POST', body: JSON.stringify(data), token }) as Promise<Tenant>,
  // Variante para el wizard de escaneo de INE: además de los datos, sube las fotos de
  // frente/reverso como multipart. `express-validator` en el backend acepta los mismos
  // campos vía multipart que vía JSON (multer los deja en req.body).
  createWithIne: async (
    data: TenantInput,
    photos: { front?: File | null; back?: File | null },
    token: string
  ) => {
    const formData = new FormData();
    Object.entries(data).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        formData.append(key, String(value));
      }
    });
    if (photos.front) formData.append('ineFront', photos.front);
    if (photos.back) formData.append('ineBack', photos.back);

    const response = await fetch(`${API_URL}/api/tenants`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new ApiError(error, 'Error al crear inquilino');
    }
    return response.json() as Promise<Tenant>;
  },
  update: (id: string, data: Partial<TenantInput>, token: string) =>
    apiCall(`/api/tenants/${id}`, { method: 'PUT', body: JSON.stringify(data), token }),
  setArchived: (id: string, archived: boolean, token: string) =>
    apiCall(`/api/tenants/${id}/${archived ? 'archive' : 'unarchive'}`, { method: 'POST', token }),
  setAccess: (id: string, enabled: boolean, token: string) =>
    apiCall(`/api/tenants/${id}/access`, { method: 'PUT', body: JSON.stringify({ enabled }), token }),
  createPasswordReset: (id: string, token: string) =>
    apiCall(`/api/tenants/${id}/password-reset`, { method: 'POST', token }) as Promise<{ link: string; expiresAt: string }>,
  ineImageUrl: (tenantId: string, side: 'front' | 'back') => `${API_URL}/api/tenants/${tenantId}/ine-${side}`,
  setWhatsAppConsent: (id: string, optIn: boolean, token: string) =>
    apiCall(`/api/tenants/${id}/whatsapp-consent`, { method: 'PUT', body: JSON.stringify({ optIn }), token }) as Promise<Tenant>,
  getReports: (tenantId: string, token: string) =>
    apiCall(`/api/tenants/${tenantId}/reports`, { token }) as Promise<MaintenanceReport[]>,
};

// ---- Representatives ----

export interface Representative {
  id: string;
  fullName: string;
  position?: string | null;
  idDocument?: string | null;
  phone?: string | null;
  email?: string | null;
  signatureImageUrl?: string | null;
  /** Firma guardada, para no trazarla en cada contrato. Al guardar, null la quita. */
  signature?: [number, number][][] | null;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type RepresentativeInput = Omit<Representative, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>;

export const representativesApi = {
  list: (token: string) => apiCall('/api/representatives', { token }) as Promise<Representative[]>,
  get: (id: string, token: string) => apiCall(`/api/representatives/${id}`, { token }) as Promise<Representative>,
  create: (data: RepresentativeInput, token: string) =>
    apiCall('/api/representatives', { method: 'POST', body: JSON.stringify(data), token }),
  update: (id: string, data: Partial<RepresentativeInput>, token: string) =>
    apiCall(`/api/representatives/${id}`, { method: 'PUT', body: JSON.stringify(data), token }),
  remove: (id: string, token: string) => apiCall(`/api/representatives/${id}`, { method: 'DELETE', token }),
};

// ---- Contract Templates ----

export interface ContractTemplateSummary {
  id: string;
  name: string;
  isDefault: boolean;
  // Tipo de inmueble al que aplica la plantilla; null = sirve para cualquiera.
  propertyType: 'HOUSE' | 'LOCAL' | null;
  isFurnished: boolean;
}

export const contractTemplatesApi = {
  list: (token: string) => apiCall('/api/contract-templates', { token }) as Promise<ContractTemplateSummary[]>,
};

// ---- Datos legales ----

/** Responsable de los datos personales que publica el aviso de privacidad. */
export interface LegalProfile {
  responsibleName: string;
  address: string;
  email: string;
  phone?: string | null;
}

export const legalApi = {
  getProfile: () => apiCall('/api/legal/profile') as Promise<{ profile: LegalProfile | null }>,
  saveProfile: (data: LegalProfile, token: string) =>
    apiCall('/api/legal/profile', { method: 'PUT', body: JSON.stringify(data), token }) as Promise<{ profile: LegalProfile }>,
};

// ---- Contracts ----

export interface PenaltyRules {
  latePaymentPercentage?: number;
  maxDamageCharge?: number;
}

export interface DepositReturnPolicy {
  description?: string;
}

export type FurnitureCondition = 'Nuevo' | 'Bueno' | 'Regular';

export interface InventoryItem {
  name: string;
  quantity?: number;
  condition?: FurnitureCondition;
  value?: number;
  notes?: string;
}

export interface Contract {
  id: string;
  tenantId: string;
  propertyId: string;
  representativeId?: string | null;
  startDate: string;
  endDate?: string | null;
  durationMonths: number;
  paymentDay: number;
  monthlyRent: string;
  depositAmount: string;
  waterIncluded: boolean;
  hasParking: boolean;
  depositReturnPolicy?: DepositReturnPolicy | null;
  penaltyRules?: PenaltyRules | null;
  isFurnished: boolean;
  /** Parte de `monthlyRent` que corresponde a los muebles. */
  furnitureRent?: string | null;
  inventory?: InventoryItem[] | null;
  utilities?: Record<string, boolean | string> | null;
  convivanceRules?: string | null;
  witnessInfo?: { name?: string; phone?: string; signature?: string } | null;
  landlordsInfo?: { name?: string; phone?: string; email?: string } | null;
  templateUsed?: string | null;
  /** Sólo en el detalle. */
  templateName?: string | null;
  signedAt?: string | null;
  signedDigitallyPhone: boolean;
  documentUrl?: string | null;
  status: 'DRAFT' | 'ACTIVE' | 'EXPIRED' | 'AUTO_RENEWAL_PENDING' | 'CANCELLED';
  autoRenewal: boolean;
  /** Meses que se agregan en cada prórroga automática. */
  renewalPeriodMonths: number;
  cancellationReason?: string | null;
  cancelledAt?: string | null;
  createdAt: string;
  updatedAt: string;
  tenant?: { id: string; fullName: string; idDocument?: string | null; phone?: string | null };
  property?: { id: string; name: string; address: string; city: string; propertyType?: 'HOUSE' | 'LOCAL' };
  representative?: { id: string; fullName: string; position?: string | null } | null;
  // Incumplimientos de normas de orden público detectados por el backend (p. ej. depósito
  // mayor al tope de la ley inquilinaria). Informativos: no impiden guardar el contrato.
  legalWarnings?: string[];
  settlement?: { id: string; createdAt: string } | null;
  /** Firma electrónica, pendiente o hecha. Sin ella, el contrato se firma en papel. */
  signature?: { signedAt: string | null; expiresAt: string } | null;
  // Sólo en el portal del inquilino (/me/contracts).
  signedCopy?: SignedCopy | null;
  handovers?: { id: string; type: HandoverType; date: string }[];
  /** Contrato de la propiedad que deja el inquilino, si éste viene de un cambio. */
  transferredFrom?: { id: string; property: { name: string } } | null;
  /** Contratos de la propiedad a la que se cambia; a lo mucho uno. */
  transferredTo?: { id: string; startDate: string; signedAt: string | null; property: { name: string } }[];
}

/** Lo que pasará con el contrato anterior al firmar un cambio de propiedad. */
export interface TransferPreview {
  property: string;
  endDate: string;
  voidedRents: number;
  /** Renta ya cobrada en la propiedad anterior por días posteriores al cambio. */
  suggestedCredit: number;
  blockers: string[];
}

export interface ContractInput {
  transferredFromId?: string;
  tenantId: string;
  propertyId: string;
  representativeId?: string;
  templateId?: string;
  startDate: string;
  durationMonths: number;
  paymentDay: number;
  monthlyRent: number;
  depositAmount: number;
  waterIncluded: boolean;
  hasParking: boolean;
  autoRenewal: boolean;
  penaltyRules?: PenaltyRules;
  depositReturnPolicy?: DepositReturnPolicy;
  isFurnished?: boolean;
  furnitureRent?: number | null;
  inventory?: InventoryItem[];
  utilities?: Record<string, boolean | string>;
  convivanceRules?: string;
  witnessInfo?: { name?: string; phone?: string; signature?: string };
  landlordsInfo?: { name?: string; phone?: string; email?: string };
}

export interface ContractRenewalAlert {
  id: string;
  tenantId: string;
  propertyId: string;
  tenant: { id: string; fullName: string };
  property: { id: string; name: string };
  endDate: string;
  monthlyRent: string;
  depositAmount: string;
  paymentDay: number;
  daysUntilEnd: number;
  suggestedMonthlyRent: number;
}

export interface RenewalInput {
  monthlyRent: number;
  durationMonths: number;
  representativeId?: string;
}

export type LegalCheckInput = Pick<
  ContractInput,
  'propertyId' | 'durationMonths' | 'monthlyRent' | 'depositAmount' | 'isFurnished' | 'furnitureRent'
>;

export const contractsApi = {
  list: (token: string) => apiCall('/api/contracts', { token }) as Promise<Contract[]>,
  legalCheck: (data: LegalCheckInput, token: string) =>
    apiCall('/api/contracts/legal-check', { method: 'POST', body: JSON.stringify(data), token }) as Promise<{ legalWarnings: string[] }>,
  get: (id: string, token: string) => apiCall(`/api/contracts/${id}`, { token }) as Promise<Contract>,
  create: (data: ContractInput, token: string) =>
    apiCall('/api/contracts', { method: 'POST', body: JSON.stringify(data), token }) as Promise<Contract>,
  update: (id: string, data: Partial<ContractInput>, token: string) =>
    apiCall(`/api/contracts/${id}`, { method: 'PUT', body: JSON.stringify(data), token }) as Promise<Contract>,
  generatePdf: (id: string, token: string) =>
    apiCall(`/api/contracts/${id}/generate-pdf`, { method: 'POST', token }) as Promise<Contract>,
  getTransfer: (id: string, token: string) => apiCall(`/api/contracts/${id}/transfer`, { token }) as Promise<TransferPreview>,
  markSigned: (id: string, data: { signedDigitallyPhone: boolean; includeDeposit: boolean; rentCredit?: number; authorizesWhatsApp: boolean }, token: string) =>
    apiCall(`/api/contracts/${id}/mark-signed`, {
      method: 'POST',
      body: JSON.stringify(data),
      token,
    }) as Promise<Contract>,
  cancel: (id: string, reason: string, token: string) =>
    apiCall(`/api/contracts/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
      token,
    }) as Promise<Contract>,
  stopRenewal: (id: string, token: string) =>
    apiCall(`/api/contracts/${id}/stop-renewal`, { method: 'POST', token }) as Promise<Contract>,
  getRenewalAlerts: (token: string) =>
    apiCall('/api/contracts/renewal-alerts', { token }) as Promise<ContractRenewalAlert[]>,
  initiateRenewal: (id: string, data: RenewalInput, token: string) =>
    apiCall(`/api/contracts/${id}/renew`, {
      method: 'POST',
      body: JSON.stringify(data),
      token,
    }) as Promise<Contract>,
  downloadPdf: async (id: string, token: string) => {
    const response = await fetch(`${API_URL}/api/contracts/${id}/pdf`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      throw new Error('No se pudo descargar el PDF');
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `contrato-${id}.pdf`;
    link.click();
    URL.revokeObjectURL(url);
  },
};

// ---- Expediente del contrato: copia firmada y actas ----

export interface SignedCopy {
  id: string;
  createdAt: string;
}

export type HandoverType = 'ENTREGA' | 'DEVOLUCION';
export type ItemCondition = 'GOOD' | 'FAIR' | 'DAMAGED' | 'MISSING';

export const handoverLabels: Record<HandoverType, string> = { ENTREGA: 'Acta de entrega', DEVOLUCION: 'Acta de devolución' };
export const itemConditionLabels: Record<ItemCondition, string> = {
  GOOD: 'Bueno',
  FAIR: 'Con desgaste',
  DAMAGED: 'Dañado',
  MISSING: 'Falta',
};

export interface HandoverSummary {
  id: string;
  contractId: string;
  type: HandoverType;
  date: string;
  closedAt: string | null;
  _count: { photos: number };
}

export interface ContractRecords {
  signedCopy: SignedCopy | null;
  /** En una renovación es la del primer contrato de la cadena. */
  delivery: HandoverSummary | null;
  return: HandoverSummary | null;
  settlement: { refundAmount: string; refundedAt: string | null } | null;
}

export interface HandoverItem {
  name: string;
  condition: ItemCondition | null;
  notes: string;
}

export interface HandoverPhoto {
  id: string;
  area: string;
  createdAt: string;
}

export interface HandoverInput {
  date: string;
  keysCount: number | null;
  waterReading: string;
  powerReading: string;
  notes: string;
  items: HandoverItem[];
  depositDeduction: string | null;
  deductionReason: string;
}

export interface Handover {
  id: string;
  contractId: string;
  type: HandoverType;
  date: string;
  keysCount: number | null;
  waterReading: string | null;
  powerReading: string | null;
  notes: string | null;
  items: HandoverItem[];
  depositDeduction: string | null;
  deductionReason: string | null;
  closedAt: string | null;
  photos: HandoverPhoto[];
  contract: {
    id: string;
    depositAmount: string;
    tenant: { fullName: string };
    property: { name: string; propertyType: 'HOUSE' | 'LOCAL' };
  };
  /** Acta de entrega contra la que se compara una devolución. */
  delivery: { items: HandoverItem[]; date: string; photos: HandoverPhoto[] } | null;
}

const uploadForm = async (path: string, formData: FormData, token: string, errorMessage: string): Promise<unknown> => {
  const response = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  }).catch(() => {
    throw new Error('No hay conexión con el servidor. Revisa tu internet e intenta de nuevo.');
  });
  if (!response.ok) throw new ApiError(await response.json().catch(() => ({})), errorMessage);
  return response.json();
};

export const contractRecordsApi = {
  get: (contractId: string, token: string) => apiCall(`/api/contracts/${contractId}/records`, { token }) as Promise<ContractRecords>,
  /** Un PDF, o las fotos de las hojas en orden. */
  uploadSignedCopy: (contractId: string, files: File[], token: string) => {
    const formData = new FormData();
    files.forEach((file) => formData.append('files', file));
    return uploadForm(`/api/contracts/${contractId}/signed-copy`, formData, token, 'No se pudo guardar la copia') as Promise<SignedCopy>;
  },
  downloadSignedCopy: (contractId: string, token: string) =>
    downloadBlob(`${API_URL}/api/contracts/${contractId}/signed-copy`, token, `contrato-firmado-${contractId}.pdf`, 'No se pudo descargar la copia'),
  createHandover: (contractId: string, type: HandoverType, token: string) =>
    apiCall(`/api/contracts/${contractId}/handovers`, { method: 'POST', body: JSON.stringify({ type }), token }) as Promise<HandoverSummary>,
};

export const handoversApi = {
  get: (id: string, token: string) => apiCall(`/api/handovers/${id}`, { token }) as Promise<Handover>,
  update: (id: string, data: HandoverInput, token: string) =>
    apiCall(`/api/handovers/${id}`, { method: 'PUT', body: JSON.stringify(data), token }) as Promise<Handover>,
  close: (id: string, token: string) => apiCall(`/api/handovers/${id}/close`, { method: 'POST', token }) as Promise<Handover>,
  remove: (id: string, token: string) => apiCall(`/api/handovers/${id}`, { method: 'DELETE', token }),
  addPhoto: (id: string, area: string, file: File, token: string) => {
    const formData = new FormData();
    formData.append('area', area);
    formData.append('file', file);
    return uploadForm(`/api/handovers/${id}/photos`, formData, token, 'No se pudo subir la foto') as Promise<HandoverPhoto>;
  },
  removePhoto: (photoId: string, token: string) => apiCall(`/api/handovers/photos/${photoId}`, { method: 'DELETE', token }),
  getPhoto: async (photoId: string, isThumb: boolean, token: string) => {
    const response = await fetch(`${API_URL}/api/handovers/photos/${photoId}/file${isThumb ? '?thumb' : ''}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error('No se pudo abrir la foto');
    return response.blob();
  },
  downloadPdf: (id: string, type: HandoverType, token: string) =>
    downloadBlob(`${API_URL}/api/handovers/${id}/pdf`, token, `acta-${type.toLowerCase()}-${id}.pdf`, 'No se pudo descargar el acta'),
};

// ---- Firma electrónica ----

export interface SignatureRequest {
  /** null cuando ya se firmó. */
  link: string | null;
  createdAt: string;
  expiresAt: string;
  isExpired: boolean;
  documentOpenedAt: string | null;
  signedAt: string | null;
  tenantPhone: string;
  documentHash: string;
  signedHash: string | null;
  message: Pick<WhatsAppMessage, 'status' | 'lastError'> | null;
}

export interface ContractSignature {
  /** Lo que impide enviarlo a firma; vacío si se puede. */
  blockers: string[];
  isWhatsAppReady: boolean;
  legalNotice: string | null;
  request: SignatureRequest | null;
}

interface SigningTermsInput {
  includeDeposit: boolean;
  rentCredit?: number;
}

/** Lo que ve el inquilino con el enlace, sin sesión. */
export interface PublicSignature {
  tenantName: string;
  landlordName: string;
  /** Últimos cuatro dígitos del WhatsApp al que llega el código. */
  phoneHint: string;
  expiresAt: string;
  documentOpenedAt: string | null;
  signedAt: string | null;
  consentText: string;
  /** Falso si antes se dio de baja de los avisos. */
  suggestsWhatsApp: boolean;
  property: { name: string; address: string; city: string };
  startDate: string;
  endDate: string;
  monthlyRent: string;
  depositAmount: string;
  paymentDay: number;
}

export const signaturesApi = {
  get: (contractId: string, token: string) => apiCall(`/api/contracts/${contractId}/signature`, { token }) as Promise<ContractSignature>,
  request: (contractId: string, data: SigningTermsInput & { /** Sin trazo se usa la firma guardada del representante. */ strokes?: [number, number][][] }, token: string) =>
    apiCall(`/api/contracts/${contractId}/signature`, { method: 'POST', body: JSON.stringify(data), token }) as Promise<
      ContractSignature & { whatsappQueued: boolean }
    >,
  resend: (contractId: string, token: string) => apiCall(`/api/contracts/${contractId}/signature/resend`, { method: 'POST', token }),
  cancel: (contractId: string, token: string) => apiCall(`/api/contracts/${contractId}/signature`, { method: 'DELETE', token }),
  downloadDocument: (contractId: string, token: string) =>
    downloadBlob(`${API_URL}/api/contracts/${contractId}/signature/document`, token, `contrato-por-firmar-${contractId}.pdf`, 'No se pudo descargar el contrato'),

  // Públicas: la credencial es el token del enlace.
  getPublic: (linkToken: string) => apiCall(`/api/signatures/${encodeURIComponent(linkToken)}`) as Promise<PublicSignature>,
  /** Abrirla registra que el inquilino vio el contrato. */
  publicDocumentUrl: (linkToken: string) => `${API_URL}/api/signatures/${encodeURIComponent(linkToken)}/document`,
  sendCode: (linkToken: string) =>
    apiCall(`/api/signatures/${encodeURIComponent(linkToken)}/code`, { method: 'POST' }) as Promise<{ resendInSeconds: number }>,
  sign: (linkToken: string, data: { strokes: [number, number][][]; code: string; accepted: boolean; authorizesWhatsApp: boolean }) =>
    apiCall(`/api/signatures/${encodeURIComponent(linkToken)}`, { method: 'POST', body: JSON.stringify(data) }) as Promise<PublicSignature>,
};

// ---- Liquidación del depósito ----

export interface SettlementDeduction {
  concept: string;
  amount: number;
}

/** Cuentas del contrato antes de liquidar, de toda la cadena de renovaciones. */
export interface DepositStatement {
  returnDate: string;
  depositAgreed: string;
  /** null si la app no tiene registro del depósito: hay que preguntar cuánto se recibió. */
  depositHeld: number | null;
  /** Parte del depósito que no está registrada como recibida. */
  depositBalance: number;
  debts: { paymentId: string; concept: string; amount: number }[];
  suggestedDeductions: SettlementDeduction[];
  prepaidRent: number;
  voidedRents: number;
  blockers: string[];
  /** Contrato de la nueva propiedad, si el inquilino se cambió. `pending` es lo que falta de su depósito. */
  transfer: { contractId: string; property: string; pending: number } | null;
}

export interface DepositSettlement {
  id: string;
  depositHeld: string;
  appliedAmount: string;
  /** Lo que pasó al depósito de la nueva propiedad. */
  transferredAmount: string;
  refundAmount: string;
  remainingDebt: number;
  lines: { concept: string; amount: number; applied: number }[];
  refundedAt: string | null;
  refundMethod: PaymentMethod | null;
  refundNotes: string | null;
  refundDueDate: string | null;
  createdAt: string;
}

/** Trae `settlement` si ya se liquidó, o `statement` si falta. */
export interface DepositAccount {
  contract: { id: string; status: Contract['status']; tenant: string; property: string };
  settlement: DepositSettlement | null;
  statement: DepositStatement | null;
}

const settlementPath = (contractId: string) => `/api/contracts/${contractId}/deposit-settlement`;

export const depositSettlementApi = {
  get: (contractId: string, token: string) => apiCall(settlementPath(contractId), { token }) as Promise<DepositAccount>,
  create: (
    contractId: string,
    data: { depositHeld?: number; deductions: SettlementDeduction[]; expectedRefund: number; waivesDepositBalance: boolean; transfersDeposit: boolean },
    token: string
  ) => apiCall(settlementPath(contractId), { method: 'POST', body: JSON.stringify(data), token }) as Promise<DepositAccount>,
  undo: (contractId: string, token: string) => apiCall(settlementPath(contractId), { method: 'DELETE', token }),
  addRefund: (contractId: string, data: { refundedAt: string; method: PaymentMethod; notes: string }, token: string) =>
    apiCall(`${settlementPath(contractId)}/refund`, { method: 'POST', body: JSON.stringify(data), token }) as Promise<DepositAccount>,
  removeRefund: (contractId: string, token: string) =>
    apiCall(`${settlementPath(contractId)}/refund`, { method: 'DELETE', token }) as Promise<DepositAccount>,
  downloadPdf: (contractId: string, token: string) =>
    downloadBlob(`${API_URL}${settlementPath(contractId)}/pdf`, token, `liquidacion-deposito-${contractId}.pdf`, 'No se pudo descargar la liquidación'),
};

// ---- Rent Payments ----

export type PaymentMethod = 'MANUAL' | 'TRANSFERENCIA' | 'EFECTIVO' | 'CHEQUE';

export const paymentMethodLabels: Record<PaymentMethod, string> = {
  MANUAL: 'Manual',
  TRANSFERENCIA: 'Transferencia',
  EFECTIVO: 'Efectivo',
  CHEQUE: 'Cheque',
};

/** Además de los que se eligen al cobrar, los abonos que cubrió el depósito al liquidarlo. */
export type TransactionMethod = PaymentMethod | 'DEPOSITO';

export const transactionMethodLabels: Record<TransactionMethod, string> = {
  ...paymentMethodLabels,
  DEPOSITO: 'Cubierto con el depósito',
};

/** Un abono. amountPaid, paidDate y status del pago se derivan de estos en el backend. */
export interface PaymentTransaction {
  id: string;
  amount: string;
  method: TransactionMethod;
  paidAt: string;
  notes?: string | null;
}

export interface PaymentProof {
  id: string;
  amount: string;
  paidAt: string;
  createdAt: string;
  mimeType?: string;
  status?: 'PENDING' | 'APPROVED' | 'REJECTED';
  rejectionReason?: string | null;
}

export interface PendingProof extends PaymentProof {
  mimeType: string;
  payment: {
    id: string;
    amountDue: string;
    amountPaid: string;
    dueDate: string;
    paymentType: RentPayment['paymentType'];
    tenant: { id: string; fullName: string };
    property: { id: string; name: string };
  };
}

export interface RentPayment {
  id: string;
  contractId: string;
  tenantId: string;
  propertyId: string;
  amountDue: string;
  amountPaid: string;
  dueDate: string;
  /** Día en que quedó liquidado; null mientras tenga saldo. */
  paidDate?: string | null;
  paymentMethod: PaymentMethod;
  paymentType?: 'RENT' | 'DEPOSIT' | 'EXTRA';
  paymentNumber?: number | null;
  totalPaymentsInContract?: number | null;
  notes?: string | null;
  status: 'PENDING' | 'PAID' | 'OVERDUE';
  createdAt: string;
  updatedAt: string;
  tenant?: { id: string; fullName: string; phone?: string | null };
  property?: { id: string; name: string; address: string; city: string };
  contract?: { id: string; penaltyRules?: PenaltyRules | null; status?: Contract['status'] };
  /** Presente si este cobro es el recargo por mora de otra renta. */
  lateFeeForId?: string | null;
  /** En un EXTRA, el descuento que creó la liquidación del depósito. */
  settlementId?: string | null;
  lateFee?: { id: string; amountDue: string; status?: RentPayment['status'] } | null;
  proofs?: PaymentProof[];
  // Sólo en el detalle (GET /rent-payments/:id) y en el portal del inquilino.
  transactions?: PaymentTransaction[];
  suggestedLateFee?: { amount: number; months: number; percentage: number } | null;
  /** Sólo en la respuesta que liquida el pago: el worker ya tiene el recibo en cola. */
  whatsappQueued?: boolean;
}

export interface RentPaymentInput {
  contractId: string;
  dueDate: string;
  amountDue: number;
  paymentMethod: RentPayment['paymentMethod'];
  notes?: string;
}

export const paymentTypeLabels: Record<NonNullable<RentPayment['paymentType']>, string> = {
  RENT: 'Renta',
  DEPOSIT: 'Depósito',
  EXTRA: 'Extra',
};

export const getPaymentLabel = (payment: RentPayment) => {
  if (payment.lateFeeForId) return 'Recargo por mora';
  if (payment.settlementId && payment.paymentType === 'EXTRA') return 'Cargo al terminar el contrato';
  return paymentTypeLabels[payment.paymentType ?? 'RENT'];
};

export const getBalance = (payment: Pick<RentPayment, 'amountDue' | 'amountPaid'>) =>
  Number(payment.amountDue) - Number(payment.amountPaid || 0);

// Every payment that isn't fully paid yet (overdue or still pending, any due
// date), oldest first — the "Programados" bucket used by both the tenant
// profile and the main payments page. Cancelled contracts are excluded; expired ones
// are not — a contract reaching its end date doesn't erase what is still owed.
export function getPendingPayments(payments: RentPayment[]): RentPayment[] {
  return payments
    .filter((p) => p.status !== 'PAID')
    .filter((p) => p.contract?.status !== 'CANCELLED')
    .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());
}

export function getPaymentsDue(payments: RentPayment[]): RentPayment[] {
  return payments
    .filter((p) => p.status !== 'PAID')
    .filter((p) => p.contract?.status !== 'CANCELLED')
    .filter((p) => daysUntil(p.dueDate) <= 7)
    .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());
}

export function getScheduledPayments(payments: RentPayment[]): RentPayment[] {
  return payments
    .filter((p) => p.status !== 'PAID')
    .filter((p) => p.contract?.status !== 'CANCELLED')
    .filter((p) => daysUntil(p.dueDate) > 7)
    .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());
}

// RentPayment.status sólo se recalcula en el backend al escribir el registro
// (computeStatus en rentPaymentService.js), así que en producción hay pagos ya vencidos
// que siguen guardados como PENDING. La UI deriva el estado real por fecha — mismo
// criterio que el cron de recordatorios (paymentReminderService) — en vez de confiar en
// el campo guardado. No requiere migración ni tocar datos existentes.
export const withEffectiveStatus = (p: RentPayment): RentPayment => {
  // Misma regla que computeStatus() del backend, evaluada hoy y no al último guardado.
  let status: RentPayment['status'];
  if (p.paidDate && Number(p.amountPaid) >= Number(p.amountDue)) status = 'PAID';
  else if (daysUntil(p.dueDate) < 0) status = 'OVERDUE';
  else status = 'PENDING';
  return status === p.status ? p : { ...p, status };
};
const normalizePayments = (list: RentPayment[]) => list.map(withEffectiveStatus);

export const rentPaymentsApi = {
  list: (token: string) => (apiCall('/api/rent-payments', { token }) as Promise<RentPayment[]>).then(normalizePayments),
  get: (id: string, token: string) => (apiCall(`/api/rent-payments/${id}`, { token }) as Promise<RentPayment>).then(withEffectiveStatus),
  create: (data: RentPaymentInput, token: string) =>
    apiCall('/api/rent-payments', { method: 'POST', body: JSON.stringify(data), token }) as Promise<RentPayment>,
  update: (id: string, data: Partial<RentPaymentInput>, token: string) =>
    apiCall(`/api/rent-payments/${id}`, { method: 'PUT', body: JSON.stringify(data), token }) as Promise<RentPayment>,
  addTransaction: (
    id: string,
    data: { amount: number; method: PaymentMethod; paidAt: string; notes?: string },
    token: string,
  ) =>
    (
      apiCall(`/api/rent-payments/${id}/transactions`, { method: 'POST', body: JSON.stringify(data), token }) as Promise<RentPayment>
    ).then(withEffectiveStatus),
  removeTransaction: (id: string, transactionId: string, token: string) =>
    apiCall(`/api/rent-payments/${id}/transactions/${transactionId}`, { method: 'DELETE', token }) as Promise<RentPayment>,
  revert: (id: string, token: string) =>
    apiCall(`/api/rent-payments/${id}/transactions`, { method: 'DELETE', token }) as Promise<RentPayment>,
  chargeLateFee: (id: string, token: string) =>
    apiCall(`/api/rent-payments/${id}/late-fee`, { method: 'POST', body: '{}', token }) as Promise<RentPayment>,
  markPaid: (id: string, paymentMethod: RentPayment['paymentMethod'], token: string) =>
    apiCall(`/api/rent-payments/${id}/mark-paid`, {
      method: 'POST',
      body: JSON.stringify({ paymentMethod }),
      token,
    }) as Promise<RentPayment>,
  getOverdue: (token: string) => apiCall('/api/rent-payments/filter/overdue', { token }) as Promise<RentPayment[]>,
  getUpcoming: (token: string, daysAhead: number = 7) =>
    apiCall(`/api/rent-payments/filter/upcoming?days=${daysAhead}`, { token }) as Promise<RentPayment[]>,
  downloadReceipt: async (id: string, token: string) => {
    const response = await fetch(`${API_URL}/api/rent-payments/${id}/receipt`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      throw new Error('No se pudo descargar el recibo');
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `recibo-${id}.pdf`;
    link.click();
    URL.revokeObjectURL(url);
  },
  getReceiptBlob: async (id: string, token: string) => {
    const response = await fetch(`${API_URL}/api/rent-payments/${id}/receipt`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      throw new Error('No se pudo generar el recibo');
    }
    return response.blob();
  },
};

export const paymentProofsApi = {
  listPending: (token: string) => apiCall('/api/payment-proofs', { token }) as Promise<PendingProof[]>,
  approve: (id: string, token: string) =>
    apiCall(`/api/payment-proofs/${id}/approve`, { method: 'POST', token }) as Promise<RentPayment>,
  reject: (id: string, reason: string, token: string) =>
    apiCall(`/api/payment-proofs/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }), token }),
  getFile: async (id: string, token: string) => {
    const response = await fetch(`${API_URL}/api/payment-proofs/${id}/file`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error('No se pudo abrir el comprobante');
    return response.blob();
  },
};

// ---- Bitácora ----

export interface AuditEntry {
  id: string;
  createdAt: string;
  actorName: string;
  action: string;
  entityType: string;
  summary: string;
}

export const auditApi = {
  list: (token: string, cursor?: string) =>
    apiCall(`/api/audit${cursor ? `?cursor=${cursor}` : ''}`, { token }) as Promise<{ items: AuditEntry[]; nextCursor: string | null }>,
};

// ---- Gastos ----

export type ExpenseCategory = 'MANTENIMIENTO' | 'SERVICIOS' | 'PREDIAL' | 'SEGURO' | 'COMISION' | 'OTRO';

export const expenseCategoryLabels: Record<ExpenseCategory, string> = {
  MANTENIMIENTO: 'Mantenimiento',
  SERVICIOS: 'Servicios',
  PREDIAL: 'Predial',
  SEGURO: 'Seguro',
  COMISION: 'Comisión',
  OTRO: 'Otro',
};

export interface Expense {
  id: string;
  propertyId: string;
  category: ExpenseCategory;
  amount: string;
  date: string;
  description?: string | null;
  property?: { id: string; name: string };
}

export interface ExpenseInput {
  propertyId: string;
  category: ExpenseCategory;
  amount: number;
  date: string;
  description: string;
}

export const expensesApi = {
  list: (filters: { propertyId?: string; from?: string }, token: string) =>
    apiCall(`/api/expenses?${new URLSearchParams(filters)}`, { token }) as Promise<Expense[]>,
  create: (data: ExpenseInput, token: string) =>
    apiCall('/api/expenses', { method: 'POST', body: JSON.stringify(data), token }) as Promise<Expense>,
  update: (id: string, data: ExpenseInput, token: string) =>
    apiCall(`/api/expenses/${id}`, { method: 'PUT', body: JSON.stringify(data), token }) as Promise<Expense>,
  remove: (id: string, token: string) => apiCall(`/api/expenses/${id}`, { method: 'DELETE', token }),
};

export function buildWhatsAppReminderUrl(payment: RentPayment): string {
  const phone = payment.tenant?.phone?.replace(/\D/g, '') ?? '';
  // `status` sólo se recalcula al guardar el pago: la fecha es la que dice si ya venció.
  const message = reminderText(payment, { daysLeft: daysUntil(payment.dueDate), legalUrl: legalUrl() });
  return `https://wa.me/52${phone}?text=${encodeURIComponent(message)}`;
}

// Shares the paid receipt as a PDF via the native share sheet (WhatsApp is
// one of the apps the user can pick there) so the file arrives attached
// instead of just a text link. Falls back to downloading the PDF and
// opening a pre-filled WhatsApp chat when the browser can't share files, the
// share sheet fails for any reason other than the user backing out, or the
// fetch needed to build the file cost enough time that the browser no
// longer considers this call "user-initiated" (both share() and a blocked
// window.open rely on that) — the admin then attaches the PDF manually.
export async function shareReceiptOnWhatsApp(payment: RentPayment, token: string): Promise<'shared' | 'cancelled' | 'fallback'> {
  const blob = await rentPaymentsApi.getReceiptBlob(payment.id, token);
  const fileName = `recibo-${payment.id.slice(-8).toUpperCase()}.pdf`;
  const file = new File([blob], fileName, { type: 'application/pdf' });
  const text = receiptText(payment, legalUrl());

  if (typeof navigator !== 'undefined' && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text, title: 'Recibo de pago' });
      return 'shared';
    } catch (err) {
      // The user closing the share sheet without picking an app is not a
      // failure — respect it and stop, don't force a download on them.
      if (err instanceof Error && err.name === 'AbortError') {
        return 'cancelled';
      }
      // Any other failure (unsupported target, expired activation, etc.)
      // falls through to the manual-attach fallback below.
    }
  }

  const url = URL.createObjectURL(blob);
  // Anchor.click() navigations aren't subject to popup-blocker rules the
  // way window.open() is, so this stays reliable even after the async
  // fetch above may have used up the click's "user activation".
  const downloadLink = document.createElement('a');
  downloadLink.href = url;
  downloadLink.download = fileName;
  downloadLink.click();
  URL.revokeObjectURL(url);

  const phone = payment.tenant?.phone?.replace(/\D/g, '') ?? '';
  const waLink = document.createElement('a');
  waLink.href = `https://wa.me/52${phone}?text=${encodeURIComponent(text)}`;
  waLink.target = '_blank';
  waLink.rel = 'noopener';
  waLink.click();

  return 'fallback';
}

// ---- WhatsApp (envío automático) ----

export interface WhatsAppStatus {
  workerOnline: boolean;
  isBusy: boolean;
  enabled: boolean;
  status: 'UNLINKED' | 'PAIRING' | 'CONNECTING' | 'CONNECTED' | 'LOGGED_OUT' | 'BLOCKED';
  phone: string | null;
  pairingCode: string | null;
  qrImage: string | null;
  lastError: string | null;
  authorizedTenants: number;
  /** Activos sin copia con firmas: a sus inquilinos no se les avisa. */
  unsignedContracts: number;
  pending: number;
}

export interface WhatsAppMessage {
  id: string;
  kind:
    | 'PAYMENT_UPCOMING'
    | 'PAYMENT_DUE'
    | 'PAYMENT_OVERDUE'
    | 'PAYMENT_RECEIPT'
    | 'CONTRACT_SIGNED'
    | 'CONTRACT_EXPIRING'
    | 'REPORT_UPDATE'
    | 'SIGNATURE_REQUEST'
    | 'SIGNATURE_CODE'
    | 'TEST';
  body: string;
  status: 'QUEUED' | 'SENDING' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED' | 'UNCONFIRMED' | 'CANCELLED';
  lastError: string | null;
  hasDocument: boolean;
  createdAt: string;
  sentAt: string | null;
  tenant: { id: string; fullName: string } | null;
}

export const whatsappApi = {
  status: (token: string) => apiCall('/api/whatsapp/status', { token }) as Promise<WhatsAppStatus>,
  /** Con teléfono se vincula por código; sin él, por QR. */
  link: (phone: string | null, token: string) =>
    apiCall('/api/whatsapp/link', { method: 'POST', body: JSON.stringify({ phone }), token }) as Promise<WhatsAppStatus>,
  unlink: (token: string) => apiCall('/api/whatsapp/unlink', { method: 'POST', token }) as Promise<WhatsAppStatus>,
  setEnabled: (enabled: boolean, token: string) =>
    apiCall('/api/whatsapp/settings', { method: 'PUT', body: JSON.stringify({ enabled }), token }) as Promise<WhatsAppStatus>,
  sendTest: (token: string) => apiCall('/api/whatsapp/test', { method: 'POST', token }),
  messages: (token: string) => apiCall('/api/whatsapp/messages', { token }) as Promise<WhatsAppMessage[]>,
  retry: (id: string, token: string) => apiCall(`/api/whatsapp/messages/${id}/retry`, { method: 'POST', token }),
};

// ---- Me (tenant portal) ----

export interface MyTenant {
  id: string;
  fullName: string;
  phone?: string | null;
  email?: string | null;
  idDocument?: string | null;
  status: 'ACTIVE' | 'EVICTED' | 'MOVED_OUT';
  currentProperty: { id: string; name: string; address: string; city: string; propertyType: 'HOUSE' | 'LOCAL' } | null;
}

const downloadBlob = async (url: string, token: string, filename: string, errorMessage: string) => {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) {
    throw new Error(errorMessage);
  }
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(objectUrl);
};

export const meApi = {
  getTenant: (token: string) => apiCall('/api/me/tenant', { token }) as Promise<MyTenant | null>,
  getContracts: (token: string) => apiCall('/api/me/contracts', { token }) as Promise<Contract[]>,
  getPayments: (token: string) => (apiCall('/api/me/payments', { token }) as Promise<RentPayment[]>).then(normalizePayments),
  downloadContractPdf: (id: string, token: string) =>
    downloadBlob(`${API_URL}/api/me/contracts/${id}/pdf`, token, `contrato-${id}.pdf`, 'No se pudo descargar el contrato'),
  downloadSignedCopy: (contractId: string, token: string) =>
    downloadBlob(`${API_URL}/api/me/contracts/${contractId}/signed-copy`, token, `contrato-firmado-${contractId}.pdf`, 'No se pudo descargar la copia'),
  downloadHandover: (id: string, token: string) =>
    downloadBlob(`${API_URL}/api/me/handovers/${id}/pdf`, token, `acta-${id}.pdf`, 'No se pudo descargar el acta'),
  downloadSettlement: (contractId: string, token: string) =>
    downloadBlob(`${API_URL}/api/me/contracts/${contractId}/deposit-settlement/pdf`, token, `liquidacion-deposito-${contractId}.pdf`, 'No se pudo descargar la liquidación'),
  downloadReceipt: (id: string, token: string) =>
    downloadBlob(`${API_URL}/api/me/payments/${id}/receipt`, token, `recibo-${id}.pdf`, 'No se pudo descargar el recibo'),
  submitProof: async (paymentId: string, data: { file: File; amount: string; paidAt: string }, token: string) => {
    const formData = new FormData();
    formData.append('amount', data.amount);
    formData.append('paidAt', data.paidAt);
    formData.append('file', data.file);
    const response = await fetch(`${API_URL}/api/me/payments/${paymentId}/proofs`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new ApiError(error, 'No se pudo enviar el comprobante');
    }
    return response.json() as Promise<PaymentProof>;
  },
  createReport: (description: string, token: string) =>
    apiCall('/api/me/reports', { method: 'POST', body: JSON.stringify({ description }), token }) as Promise<MaintenanceReport>,
  getMyReports: (token: string) => apiCall('/api/me/reports', { token }) as Promise<MaintenanceReport[]>,
  getMyReportDetail: (id: string, token: string) =>
    apiCall(`/api/me/reports/${id}`, { token }) as Promise<MaintenanceReport>,
  addMyReportMessage: (id: string, body: string, token: string) =>
    apiCall(`/api/me/reports/${id}/messages`, { method: 'POST', body: JSON.stringify({ body }), token }) as Promise<ReportMessage>,
  getNotifications: (token: string) => apiCall('/api/me/notifications', { token }) as Promise<Notification[]>,
  getUnreadNotificationCount: (token: string) =>
    apiCall('/api/me/notifications/unread-count', { token }) as Promise<{ count: number }>,
  markNotificationsAsRead: (token: string) =>
    apiCall('/api/me/notifications/read-all', { method: 'PUT', token }),
  subscribePush: (subscription: PushSubscriptionJSON, token: string) =>
    apiCall('/api/me/push-subscriptions', { method: 'POST', body: JSON.stringify(subscription), token }),
  unsubscribePush: (endpoint: string, token: string) =>
    apiCall('/api/me/push-subscriptions', { method: 'DELETE', body: JSON.stringify({ endpoint }), token }),
};

// ---- Reportes de mantenimiento (conversación tenant ↔ admin) ----

export type MaintenanceReportStatus = 'REPORTED' | 'IN_PROGRESS' | 'CLOSED';

export const maintenanceReportStatusLabels: Record<MaintenanceReportStatus, string> = {
  REPORTED: 'Reportado',
  IN_PROGRESS: 'En progreso',
  CLOSED: 'Cerrado',
};

export interface ReportMessage {
  id: string;
  reportId: string;
  senderId: string;
  body: string;
  createdAt: string;
  sender?: { id: string; firstName: string; lastName: string; role: 'ADMIN' | 'INQUILINO' };
}

export interface MaintenanceReport {
  id: string;
  tenantId: string;
  propertyId?: string | null;
  description: string;
  status: MaintenanceReportStatus;
  reportedDate: string;
  completedDate?: string | null;
  createdAt: string;
  tenant?: { id: string; fullName: string; phone?: string | null; userId?: string | null };
  property?: { id: string; name: string } | null;
  // Sólo presente en el detalle (GET .../reports/:id), no en los listados.
  messages?: ReportMessage[];
}

export const reportsApi = {
  list: (token: string) => apiCall('/api/reports', { token }) as Promise<MaintenanceReport[]>,
  getDetail: (id: string, token: string) => apiCall(`/api/reports/${id}`, { token }) as Promise<MaintenanceReport>,
  addMessage: (id: string, body: string, token: string) =>
    apiCall(`/api/reports/${id}/messages`, { method: 'POST', body: JSON.stringify({ body }), token }) as Promise<ReportMessage>,
  updateStatus: (id: string, status: MaintenanceReportStatus, token: string) =>
    apiCall(`/api/reports/${id}/status`, { method: 'PUT', body: JSON.stringify({ status }), token }) as Promise<MaintenanceReport>,
};

// ---- Notificaciones in-app ----

export interface Notification {
  id: string;
  notificationType: 'PAYMENT_REMINDER' | 'PAYMENT_CONFIRMED' | 'CONTRACT_SIGNED' | 'REPORT_STATUS_CHANGED' | 'MAINTENANCE_REPORT' | 'PAYMENT_PROOF' | 'CONTRACT_EXPIRED';
  whatsappMessage: string;
  sentAt: string;
  readAt?: string | null;
}

// ---- Dashboard ----

export interface DashboardStats {
  properties: {
    total: number;
    ocupada: number;
    libre: number;
    mantenimiento: number;
  };
  activeTenants: number;
  activeRepresentatives: number;
}

export interface MonthlyIncome {
  month: string;
  total: number;
}

export interface PaymentStats {
  totalOverdue: number;
  totalUpcoming: number;
  thisMonthPaid: number;
  propertiesWithMostOverdue: Array<{
    propertyId: string;
    propertyName: string;
    overdueCount: number;
    overdueAmount: number;
  }>;
}

export const dashboardApi = {
  stats: (token: string) => apiCall('/api/dashboard/stats', { token }) as Promise<DashboardStats>,
  income: (token: string) => apiCall('/api/dashboard/income', { token }) as Promise<MonthlyIncome[]>,
  paymentStats: (token: string) => apiCall('/api/dashboard/payment-stats', { token }) as Promise<PaymentStats>,
};
