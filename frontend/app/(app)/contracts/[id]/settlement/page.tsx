'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { useConfirm } from '@/components/ConfirmProvider';
import { ListSkeleton } from '@/components/ios/Controls';
import { FormError } from '@/components/ios/Form';
import { BarButton, NavigationBar } from '@/components/ios/NavigationBar';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { SettledDeposit } from '@/components/settlement/SettledDeposit';
import { SettlementForm } from '@/components/settlement/SettlementForm';
import { useToast } from '@/components/ToastProvider';
import { useAppNavigation } from '@/hooks/useAppNavigation';
import { useAuth } from '@/hooks/useAuth';
import { DepositAccount, depositSettlementApi } from '@/lib/api';

export default function SettlementPage() {
  const { token } = useAuth();
  const { id: contractId } = useParams<{ id: string }>();
  const { goBack } = useAppNavigation();
  const { showToast } = useToast();
  const confirm = useConfirm();
  const [account, setAccount] = useState<DepositAccount | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setAccount(await depositSettlementApi.get(contractId, token));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar las cuentas del contrato');
    }
  }, [contractId, token]);

  useEffect(() => {
    load();
  }, [load]);

  const handleBack = async () => {
    if (isDirty) {
      const discard = await confirm({
        title: '¿Salir sin liquidar?',
        message: 'Los descuentos que cambiaste no se guardan.',
        confirmLabel: 'Salir',
        cancelLabel: 'Seguir editando',
        destructive: true,
      });
      if (!discard) return;
    }
    goBack(`/contracts/${contractId}`);
  };

  const downloadPdf = async () => {
    if (!token) return;
    try {
      await depositSettlementApi.downloadPdf(contractId, token);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo descargar la liquidación', 'error');
    }
  };

  return (
    <ProtectedRoute requiredRole="ADMIN">
      <NavigationBar
        title="Liquidación del depósito"
        subtitle={account?.contract.property}
        onBack={handleBack}
        actions={account?.settlement && <BarButton icon="picture_as_pdf" label="Descargar PDF" onClick={downloadPdf} />}
      />
      {account?.settlement ? (
        <SettledDeposit contractId={contractId} settlement={account.settlement} tenant={account.contract.tenant} onChanged={load} />
      ) : account?.statement ? (
        <SettlementForm
          contractId={contractId}
          statement={account.statement}
          tenant={account.contract.tenant}
          onDirty={() => setIsDirty(true)}
          onReload={load}
          onSettled={(next) => {
            setIsDirty(false);
            setAccount(next);
            window.scrollTo({ top: 0 });
          }}
        />
      ) : (
        <main className="mx-auto w-full max-w-xl px-4 pt-2">{error ? <FormError>{error}</FormError> : <ListSkeleton />}</main>
      )}
    </ProtectedRoute>
  );
}
