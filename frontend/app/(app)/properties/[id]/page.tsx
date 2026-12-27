'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { ExpenseFormModal } from '@/components/ExpenseFormModal';
import { PropertyFormModal } from '@/components/PropertyFormModal';
import { useAuth } from '@/hooks/useAuth';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import { useTabParam } from '@/hooks/useTabParam';
import {
  propertiesApi,
  PropertyDetail,
  Contract,
  rentPaymentsApi,
  RentPayment,
  expensesApi,
  expenseCategoryLabels,
  Expense,
  getPaymentLabel,
} from '@/lib/api';
import { daysUntil, formatDate } from '@/lib/formatDate';
import { formatMoney as money } from '@/lib/formatMoney';
import { useToast } from '@/components/ToastProvider';
import { useConfirm } from '@/components/ConfirmProvider';
import { BarButton, NavigationBar } from '@/components/ios/NavigationBar';
import { useAppNavigation } from '@/hooks/useAppNavigation';
import { ListSkeleton, SegmentedControl } from '@/components/ios/Controls';
import { FormSection, ListRow } from '@/components/ios/Form';
import { btnDestructive, btnNeutral } from '@/components/ios/buttons';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
const contractStatusLabels: Record<Contract['status'], string> = {
  DRAFT: 'Borrador',
  ACTIVE: 'Activo',
  EXPIRED: 'Expirado',
  AUTO_RENEWAL_PENDING: 'Por renovar',
  CANCELLED: 'Cancelado',
};
const contractBadge: Record<Contract['status'], string> = {
  DRAFT: 'bg-warning/12 text-warning',
  ACTIVE: 'bg-accent/12 text-accent',
  EXPIRED: 'bg-fill text-muted',
  AUTO_RENEWAL_PENDING: 'bg-warning/12 text-warning',
  CANCELLED: 'bg-danger/10 text-danger',
};

const SECTIONS = ['resumen', 'contratos', 'pagos', 'gastos'] as const;

export default function PropertyDetailPage() {
  const { token } = useAuth();
  const params = useParams();
  const { finishTo } = useAppNavigation();
  const id = params.id as string;
  const { showToast } = useToast();
  const confirm = useConfirm();
  const [property, setProperty] = useState<PropertyDetail | null>(null);
  const [payments, setPayments] = useState<RentPayment[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [expenseForm, setExpenseForm] = useState<{ expense: Expense | null } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);
  const [tab, setTab] = useTabParam(SECTIONS, 'resumen');

  const loadProperty = async (options?: { silent?: boolean }) => {
    if (!token || !id) return;
    if (!options?.silent) setIsLoading(true);
    return Promise.all([propertiesApi.getDetail(id, token), rentPaymentsApi.list(token), expensesApi.list({ propertyId: id }, token)])
      .then(([prop, pays, propertyExpenses]) => {
        setError('');
        setExpenses(propertyExpenses);
        setProperty(prop);
        setPayments(pays.filter((p) => p.propertyId === id).sort((a, b) => +new Date(b.dueDate) - +new Date(a.dueDate)));
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Error al cargar la propiedad'))
      .finally(() => {
        if (!options?.silent) setIsLoading(false);
      });
  };

  useEffect(() => {
    loadProperty();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, id]);
  usePullToRefresh(() => loadProperty({ silent: true }));

  const handleDelete = async () => {
    if (!token || !property) return;
    const ok = await confirm({
      title: 'Eliminar propiedad',
      message: `¿Eliminar ${property.name}? Esta acción no se puede deshacer.`,
      confirmLabel: 'Eliminar',
      destructive: true,
    });
    if (!ok) return;
    setIsDeleting(true);
    try {
      await propertiesApi.remove(property.id, token);
      finishTo('/properties');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al eliminar', 'error');
      setIsDeleting(false);
    }
  };

  const handleArchive = async (archived: boolean) => {
    if (!token || !property) return;
    if (archived) {
      const confirmed = await confirm({
        title: 'Archivar propiedad',
        message: `${property.name} saldrá de las listas. Sus contratos y pagos se conservan y puedes restaurarla cuando quieras.`,
        confirmLabel: 'Archivar',
      });
      if (!confirmed) return;
    }
    setIsArchiving(true);
    try {
      await propertiesApi.setArchived(property.id, archived, token);
      showToast(archived ? 'Propiedad archivada.' : 'Propiedad restaurada.', 'success');
      if (archived) finishTo('/properties');
      else loadProperty({ silent: true });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al archivar', 'error');
    } finally {
      setIsArchiving(false);
    }
  };

  const active = property?.activeContract ?? null;
  const overdue = payments.filter((p) => p.status === 'OVERDUE').length;

  return (
    <ProtectedRoute requiredRole="ADMIN">
      <NavigationBar
        title={property?.name ?? 'Propiedad'}
        subtitle={property?.archivedAt ? 'Archivada' : property?.city}
        backHref="/properties"
        actions={property && <BarButton icon="edit" label="Editar propiedad" onClick={() => setIsEditOpen(true)} />}
      />

      <main className="flex-1 px-4 pt-2 space-y-4 max-w-3xl mx-auto w-full">
        {isLoading ? (
          <ListSkeleton />
        ) : error || !property ? (
          <p className="text-xs text-danger">{error || 'Propiedad no encontrada.'}</p>
        ) : (
          <>
            {/* Hero Card */}
            <section className="bg-surface overflow-hidden rounded-xl">
              <div className="relative w-full h-32 bg-primary overflow-hidden">
                <div className="absolute -left-8 top-10 w-36 h-36 bg-primary-pressed rotate-45"></div>
                <div className="absolute left-24 -top-12 w-36 h-36 bg-fill/15 rotate-45"></div>
                <div className="absolute right-8 -bottom-16 w-40 h-40 bg-accent/70 rotate-45"></div>
                <div className="absolute top-3 left-3 flex items-center gap-1.5">
                  {property.status === 'OCUPADA' ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-label-md font-sans bg-surface text-accent">
                      <span className="w-2 h-2 rounded-full bg-accent-fill"></span>
                      Ocupada
                    </span>
                  ) : property.status === 'LIBRE' ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-label-md font-sans bg-surface text-subtle">
                      <span className="w-2 h-2 rounded-full bg-neutral"></span>
                      Libre
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-label-md font-sans bg-surface text-warning">
                      <span className="w-2 h-2 rounded-full bg-warning-fill"></span>
                      Mantenimiento
                    </span>
                  )}
                  <span className="inline-flex items-center px-2 py-1 rounded-full text-label-sm font-sans bg-surface text-subtle font-medium">
                    {property.propertyType === 'HOUSE' ? 'Casa habitación' : 'Local comercial'}
                  </span>
                </div>
              </div>
              <div className="p-space-md space-y-space-sm">
                <div>
                  <h1 className="text-headline-md font-sans text-heading tracking-tight">{property.name}</h1>
                  <p className="text-body-sm font-sans text-muted flex items-center gap-1 mt-0.5">
                    <span className="material-symbols-outlined text-[15px] text-muted">location_on</span>
                    {property.address}, C.P. {property.postalCode}
                  </p>
                </div>
                <div className="pt-1 pb-1 flex items-baseline justify-between border-b border-line">
                  <div>
                    <span className="text-headline-lg font-sans text-heading tracking-tight">{money(active?.monthlyRent ?? property.rentalPrice)}</span>
                    <span className="text-body-md font-sans text-subtle font-medium"> MXN / mes</span>
                  </div>
                  {active &&
                    (overdue > 0 ? (
                      <span className="text-label-sm font-sans text-danger bg-danger/10 px-2 py-0.5 rounded-full font-semibold">
                        {overdue} vencido{overdue > 1 ? 's' : ''}
                      </span>
                    ) : (
                      <span className="text-label-sm font-sans text-accent bg-accent/12 px-2 py-0.5 rounded-full font-semibold">Renta puntual</span>
                    ))}
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                  <div className="bg-fill p-2 rounded-lg border border-line flex flex-col items-center">
                    <span className="material-symbols-outlined text-[20px] text-heading">bed</span>
                    <span className="text-label-lg font-sans text-heading mt-0.5">{property.bedrooms ?? '—'}</span>
                    <span className="text-label-sm font-sans text-muted">Recám.</span>
                  </div>
                  <div className="bg-fill p-2 rounded-lg border border-line flex flex-col items-center">
                    <span className="material-symbols-outlined text-[20px] text-heading">bathtub</span>
                    <span className="text-label-lg font-sans text-heading mt-0.5">{property.bathrooms ?? '—'}</span>
                    <span className="text-label-sm font-sans text-muted">Baños</span>
                  </div>
                  <div className="bg-fill p-2 rounded-lg border border-line flex flex-col items-center">
                    <span className="material-symbols-outlined text-[20px] text-heading">water_drop</span>
                    <span className="text-label-lg font-sans text-heading mt-0.5">{property.waterIncluded ? 'Sí' : 'No'}</span>
                    <span className="text-label-sm font-sans text-muted">Agua incl.</span>
                  </div>
                </div>
              </div>
            </section>

            {/* Section Tabs */}
            <SegmentedControl
              segments={[
                { value: 'resumen', label: 'Resumen' },
                { value: 'contratos', label: 'Contratos' },
                { value: 'pagos', label: 'Pagos' },
                { value: 'gastos', label: 'Gastos' },
              ]}
              value={tab}
              onChange={setTab}
              label="Secciones de la propiedad"
            />

            {tab === 'resumen' && (
              <>
                {/* Card 1: Inquilino Actual */}
                <section className="bg-surface p-space-md rounded-xl space-y-space-sm">
                  <div className="flex items-center justify-between pb-1 border-b border-line">
                    <div className="flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-[20px] text-heading">person</span>
                      <h2 className="text-headline-sm font-sans text-heading">Inquilino actual</h2>
                    </div>
                    {active && (
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-label-sm font-sans font-semibold ${
                          overdue > 0 ? 'bg-danger/10 text-danger' : 'bg-accent/12 text-accent'
                        }`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${overdue > 0 ? 'bg-danger-fill' : 'bg-accent-fill'}`}></span>
                        {overdue > 0 ? 'Con adeudo' : 'Al corriente'}
                      </span>
                    )}
                  </div>
                  {active ? (
                    <>
                      <div className="flex items-center justify-between pt-1">
                        <div className="flex items-center gap-space-sm">
                          <div className="w-11 h-11 rounded-full bg-primary text-white flex items-center justify-center font-sans text-body-lg font-bold border-2 border-accent">
                            {initials(active.tenant.fullName)}
                          </div>
                          <div>
                            <p className="text-body-md font-sans font-semibold text-heading">{active.tenant.fullName}</p>
                            <p className="text-body-sm font-sans text-muted">{active.tenant.phone ?? 'Sin teléfono'}</p>
                          </div>
                        </div>
                        {active.tenant.phone && (
                          <div className="flex items-center gap-1.5">
                            <a
                              aria-label="Llamar inquilino"
                              className="w-11 h-11 rounded-full bg-fill flex items-center justify-center text-heading hover:bg-fill active:scale-95 transition-all"
                              href={`tel:${active.tenant.phone}`}
                            >
                              <span className="material-symbols-outlined text-[20px]">call</span>
                            </a>
                            <a
                              aria-label="WhatsApp"
                              className="w-11 h-11 rounded-full bg-accent/12 flex items-center justify-center text-accent hover:bg-accent/12 active:scale-95 transition-all"
                              href={`https://wa.me/52${active.tenant.phone.replace(/\D/g, '').slice(-10)}`}
                              rel="noopener noreferrer"
                              target="_blank"
                            >
                              <span className="material-symbols-outlined text-[20px]">chat</span>
                            </a>
                          </div>
                        )}
                      </div>
                      <Link
                        href={`/tenants/${active.tenant.id}/profile`}
                        className="w-full mt-2 h-11 px-4 bg-fill text-heading rounded-full text-[15px] font-semibold flex items-center justify-center gap-1 active:scale-[0.98] transition-transform"
                      >
                        <span>Ver perfil</span>
                        <span className="material-symbols-outlined text-[18px]">chevron_right</span>
                      </Link>
                    </>
                  ) : (
                    <div className="pt-1 flex items-center justify-between">
                      <p className="text-body-sm font-sans text-muted">Sin inquilino asignado.</p>
                      <Link href="/contracts/new" className="text-label-lg font-sans text-accent font-semibold">
                        Asignar contrato
                      </Link>
                    </div>
                  )}
                </section>

                {/* Card 2: Contrato Vigente */}
                {active && (
                  <section className="bg-surface p-space-md rounded-xl space-y-space-sm">
                    <div className="flex items-center justify-between pb-1 border-b border-line">
                      <div className="flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-[20px] text-heading">description</span>
                        <h2 className="text-headline-sm font-sans text-heading">Contrato vigente</h2>
                      </div>
                      <span className="text-label-sm font-sans font-mono text-muted bg-fill px-2 py-0.5 rounded-md">
                        {active.durationMonths} meses
                      </span>
                    </div>
                    {active.endDate && (
                      <div
                        className={`border-l-4 p-2.5 rounded-r-lg flex items-center justify-between ${
                          daysUntil(active.endDate) <= 60 ? 'bg-warning/12 border-warning' : 'bg-fill border-accent'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span className={`material-symbols-outlined text-[20px] ${daysUntil(active.endDate) <= 60 ? 'text-warning' : 'text-accent'}`}>
                            event_upcoming
                          </span>
                          <div className="text-body-sm font-sans">
                            <p className="font-semibold text-heading">
                              {formatDate(active.startDate)} – {formatDate(active.endDate)}
                            </p>
                            {daysUntil(active.endDate) <= 60 && (
                              <p className="font-medium text-warning">Vence en {daysUntil(active.endDate)} días</p>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-2 pt-1 text-body-sm font-sans">
                      <div className="p-2 bg-fill rounded-md border border-line">
                        <span className="text-label-sm font-sans text-muted block">Renta acordada</span>
                        <span className="text-body-md font-sans font-semibold text-heading">{money(active.monthlyRent)} MXN</span>
                      </div>
                      <div className="p-2 bg-fill rounded-md border border-line">
                        <span className="text-label-sm font-sans text-muted block">Depósito garantía</span>
                        <span className="text-body-md font-sans font-semibold text-heading">{money(active.depositAmount)} MXN</span>
                      </div>
                    </div>
                    <div className="pt-1">
                      <Link
                        className="inline-flex items-center text-label-lg font-sans text-heading hover:text-accent font-semibold transition-colors"
                        href={`/contracts/${active.id}`}
                      >
                        <span>Ver contrato</span>
                        <span className="material-symbols-outlined text-[16px] ml-1">arrow_forward</span>
                      </Link>
                    </div>
                  </section>
                )}

                {/* Card 3: Datos Técnicos */}
                <section className="bg-surface p-space-md rounded-xl space-y-space-sm">
                  <div className="flex items-center justify-between pb-1 border-b border-line">
                    <div className="flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-[20px] text-heading">domain</span>
                      <h2 className="text-headline-sm font-sans text-heading">Datos técnicos del inmueble</h2>
                    </div>
                    <span className="material-symbols-outlined text-[18px] text-muted">info</span>
                  </div>
                  <dl className="space-y-2 text-body-sm font-sans">
                    <div className="flex justify-between py-1 border-b border-line">
                      <dt className="text-muted">Tipo de propiedad</dt>
                      <dd className="font-medium text-heading text-right">{property.propertyType === 'HOUSE' ? 'Casa habitación' : 'Local comercial'}</dd>
                    </div>
                    <div className="flex justify-between py-1 border-b border-line">
                      <dt className="text-muted">Ciudad</dt>
                      <dd className="font-medium text-heading text-right">{property.city}</dd>
                    </div>
                    <div className="flex justify-between py-1 border-b border-line">
                      <dt className="text-muted">Código Postal</dt>
                      <dd className="font-medium text-heading text-right">C.P. {property.postalCode}</dd>
                    </div>
                    <div className="flex justify-between py-1 border-b border-line">
                      <dt className="text-muted">Precio de lista</dt>
                      <dd className="font-medium text-heading text-right">{money(property.rentalPrice)} / mes</dd>
                    </div>
                    <div className="flex justify-between pt-1">
                      <dt className="text-muted">Notas de mantenimiento</dt>
                      <dd className="font-medium text-heading text-right">{property.maintenanceNotes || '—'}</dd>
                    </div>
                  </dl>
                </section>
              </>
            )}

            {tab === 'contratos' && (
              <section className="bg-surface rounded-xl divide-y divide-line">
                {property.contracts.length === 0 ? (
                  <p className="p-space-md text-body-sm font-sans text-muted">Sin contratos registrados.</p>
                ) : (
                  property.contracts.map((c) => (
                    <Link key={c.id} href={`/contracts/${c.id}`} className="flex items-center justify-between p-space-md">
                      <div className="min-w-0">
                        <p className="text-body-md font-sans font-semibold text-heading truncate">{c.tenant?.fullName ?? '—'}</p>
                        <p className="text-body-sm font-sans text-muted">
                          {formatDate(c.startDate)} – {c.endDate ? formatDate(c.endDate) : '—'}
                        </p>
                      </div>
                      <span className={`text-label-sm font-sans px-2 py-0.5 rounded-full font-semibold shrink-0 ${contractBadge[c.status]}`}>
                        {contractStatusLabels[c.status]}
                      </span>
                    </Link>
                  ))
                )}
              </section>
            )}

            {tab === 'pagos' && (
              <section className="bg-surface rounded-xl divide-y divide-line">
                {payments.length === 0 ? (
                  <p className="p-space-md text-body-sm font-sans text-muted">Sin pagos registrados.</p>
                ) : (
                  payments.map((p) => (
                    <div key={p.id} className="flex items-center justify-between p-space-md">
                      <div className="min-w-0">
                        <p className="text-body-md font-sans font-semibold text-heading truncate">{p.tenant?.fullName ?? '—'}</p>
                        <p className="text-body-sm font-sans text-muted">{getPaymentLabel(p)} · {formatDate(p.dueDate)}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-body-md font-sans font-semibold text-heading">{money(p.amountDue)}</p>
                        <span
                          className={`text-label-sm font-sans px-2 py-0.5 rounded-full font-semibold ${
                            p.status === 'PAID'
                              ? 'bg-accent/12 text-accent'
                              : p.status === 'OVERDUE'
                              ? 'bg-danger/10 text-danger'
                              : 'bg-warning/12 text-warning'
                          }`}
                        >
                          {p.status === 'PAID' ? 'Pagado' : p.status === 'OVERDUE' ? 'Vencido' : 'Próximo'}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </section>
            )}

            {tab === 'gastos' && (
              <FormSection
                footer={
                  expenses.length > 0
                    ? `Total registrado: ${money(expenses.reduce((sum, e) => sum + Number(e.amount), 0))}`
                    : 'Reparaciones, predial, seguro… Se restan de lo cobrado en los reportes.'
                }
              >
                <ListRow icon="add" iconClass="bg-accent-fill" label="Registrar gasto" onClick={() => setExpenseForm({ expense: null })} />
                {expenses.map((e) => (
                  <ListRow
                    key={e.id}
                    label={e.description || expenseCategoryLabels[e.category]}
                    detail={e.description ? `${expenseCategoryLabels[e.category]} · ${formatDate(e.date)}` : formatDate(e.date)}
                    value={money(e.amount)}
                    onClick={() => setExpenseForm({ expense: e })}
                  />
                ))}
              </FormSection>
            )}

            {property.archivedAt ? (
              <button type="button" onClick={() => handleArchive(false)} disabled={isArchiving} className={`${btnNeutral} w-full`}>
                Restaurar propiedad
              </button>
            ) : property.contracts.length > 0 || expenses.length > 0 ? (
              <button type="button" onClick={() => handleArchive(true)} disabled={isArchiving} className={`${btnNeutral} w-full`}>
                Archivar propiedad
              </button>
            ) : (
              <button type="button" onClick={handleDelete} disabled={isDeleting} className={`${btnDestructive} w-full`}>
                Eliminar propiedad
              </button>
            )}
          </>
        )}
      </main>

      <ExpenseFormModal
        isOpen={!!expenseForm}
        propertyId={id}
        expense={expenseForm?.expense ?? null}
        onClose={() => setExpenseForm(null)}
        onSaved={() => loadProperty({ silent: true })}
      />
      <PropertyFormModal isOpen={isEditOpen} onClose={() => setIsEditOpen(false)} property={property} onSaved={() => loadProperty({ silent: true })} />
    </ProtectedRoute>
  );
}
