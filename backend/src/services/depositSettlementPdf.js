import { escapeHtml } from '../utils/escapeHtml.js';
import { documentRow, documentStyles } from './handoverPdf.js';
import { formatCurrency, formatDate } from './pdfService.js';

const METHODS = { TRANSFERENCIA: 'Transferencia', EFECTIVO: 'Efectivo', CHEQUE: 'Cheque', MANUAL: 'Otro' };

const chargesTable = (lines) => {
  if (lines.length === 0) return '<p>No hubo adeudos ni descuentos.</p>';
  const rows = lines.map(
    ({ concept, amount, applied }) =>
      `<tr><td>${escapeHtml(concept)}</td><td class="amount">${formatCurrency(amount)}</td><td class="amount">${formatCurrency(applied)}</td></tr>`
  );
  return `<table class="grid"><tr><th>Concepto</th><th class="amount">Importe</th><th class="amount">Cubierto con el depósito</th></tr>${rows.join('')}</table>`;
};

export const buildSettlementHtml = ({ settlement, contract, returnDate }) => {
  const { tenant, property, representative } = contract;
  return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><style>
    ${documentStyles}
    .amount { text-align: right; white-space: nowrap; }
    .total th, .total td { font-size: 13pt; font-weight: 700; color: #173a5f; }
  </style></head><body>
  <h1>Liquidación del depósito en garantía</h1>
  <table class="data">
    ${documentRow('Inmueble', `${property.name}, ${property.address}, ${property.city}`)}
    ${documentRow('Arrendatario', tenant.fullName)}
    ${documentRow('Representante del arrendador', representative?.fullName)}
    ${documentRow('Devolución del inmueble', formatDate(returnDate))}
  </table>
  <h2>Adeudos y descuentos</h2>
  ${chargesTable(settlement.lines)}
  <h2>Resultado</h2>
  <table>
    <tr><th>Depósito recibido</th><td class="amount">${formatCurrency(settlement.depositHeld)}</td></tr>
    <tr><th>Cubierto con el depósito</th><td class="amount">− ${formatCurrency(settlement.appliedAmount)}</td></tr>
    ${
      Number(settlement.transferredAmount) > 0
        ? `<tr><th>Traspasado al depósito de ${escapeHtml(contract.transferredTo[0]?.property.name ?? 'la nueva propiedad')}</th><td class="amount">− ${formatCurrency(settlement.transferredAmount)}</td></tr>`
        : ''
    }
    <tr class="total"><th>Por devolver al arrendatario</th><td class="amount">${formatCurrency(settlement.refundAmount)}</td></tr>
    ${
      settlement.remainingDebt > 0
        ? `<tr><th>Saldo que sigue debiendo el arrendatario</th><td class="amount">${formatCurrency(settlement.remainingDebt)}</td></tr>`
        : ''
    }
  </table>
  ${
    settlement.refundedAt
      ? `<h2>Devolución del dinero</h2><table class="data">
      ${documentRow('Fecha', formatDate(settlement.refundedAt))}
      ${documentRow('Forma de entrega', METHODS[settlement.refundMethod])}
      ${documentRow('Referencia', settlement.refundNotes)}</table>`
      : ''
  }
  <div class="signatures">
    <div>${escapeHtml(representative?.fullName ?? 'Arrendador')}<br>Por el arrendador</div>
    <div>${escapeHtml(tenant.fullName)}<br>Arrendatario</div>
  </div>
  </body></html>`;
};
