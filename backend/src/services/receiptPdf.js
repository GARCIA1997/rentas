import { amountInWords } from '../utils/amountInWords.js';
import { escapeHtml } from '../utils/escapeHtml.js';
import { mexicoToday } from '../utils/mexicoDate.js';
import { paymentConcept, receiptFolio } from '../utils/paymentConcept.js';
import { documentFooter, documentHeader, documentRow, documentStyles, methodLabels } from './pdfDocument.js';
import { formatCurrency, formatDate } from './pdfService.js';

const receiptStyles = `
    .received { display: flex; justify-content: space-between; align-items: center; gap: 8mm; background: #eef3f7; border-radius: 3mm; padding: 5mm 6mm; margin-bottom: 5mm; }
    .received-amount { font-size: 24pt; line-height: 1.2; font-weight: 700; color: #173a5f; }
    .received-words { font-size: 9.5pt; color: #55636f; }
    .status { flex: none; border-radius: 5mm; padding: 1.5mm 4mm; font-size: 10pt; font-weight: 700; background: #d9f0e3; color: #17613c; }
    .status.partial { background: #fdeccb; color: #7a4a00; }
    .balance th, .balance td { font-weight: 700; color: #173a5f; }
    .note { margin-top: 5mm; font-size: 10pt; }
`;

const lateFeeNote = ({ amountDue, status }) =>
  `Esta renta generó un recargo por mora de ${formatCurrency(amountDue)}, que se cobra por separado y ${
    status === 'PAID' ? 'ya está pagado' : 'está pendiente de pago'
  }.`;

const instalment = ({ paymentNumber, totalPaymentsInContract }) =>
  paymentNumber && totalPaymentsInContract ? `${paymentNumber} de ${totalPaymentsInContract}` : null;

/** `payment` trae al menos un abono: el recibo ampara lo recibido, esté liquidado o no. */
export const buildReceiptHtml = (payment) => {
  const { tenant, property, transactions } = payment;
  const representative = payment.contract?.representative;
  const isSettled = payment.status === 'PAID';
  const isCoveredByDeposit = transactions.every(({ method }) => method === 'DEPOSITO');
  const balance = Number(payment.amountDue) - Number(payment.amountPaid);

  return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><style>
    ${documentStyles}
    ${receiptStyles}
  </style></head><body>
  ${documentHeader(isSettled ? 'Recibo de pago' : 'Recibo de pago parcial', [
    `Folio ${receiptFolio(payment.id)}`,
    `Emitido el ${formatDate(mexicoToday())}`,
  ])}
  <div class="received">
    <div>
      <div>${isCoveredByDeposit ? 'Cubierto con el depósito en garantía' : 'Total recibido'}</div>
      <div class="received-amount">${formatCurrency(payment.amountPaid)}</div>
      <div class="received-words">${amountInWords(payment.amountPaid)}</div>
    </div>
    <div class="status ${isSettled ? '' : 'partial'}">${isSettled ? 'Liquidado' : 'Con saldo pendiente'}</div>
  </div>
  <table class="data">
    ${documentRow('Concepto', paymentConcept(payment))}
    ${documentRow('Mensualidad', instalment(payment))}
    ${documentRow('Fecha límite de pago', formatDate(payment.dueDate))}
    ${documentRow('Arrendatario', tenant.fullName)}
    ${documentRow('Inmueble', `${property.name}, ${property.address}, ${property.city}`)}
    ${documentRow('Representante del arrendador', [representative?.fullName, representative?.position].filter(Boolean).join(', '))}
    ${documentRow('Notas', payment.notes)}
  </table>
  <h2>Pagos registrados</h2>
  <table class="grid">
    <tr><th>Fecha</th><th>Forma de pago</th><th class="amount">Importe</th></tr>
    ${transactions
      .map(
        ({ paidAt, method, amount }) =>
          `<tr><td>${formatDate(paidAt)}</td><td>${methodLabels[method]}</td><td class="amount">${formatCurrency(amount)}</td></tr>`
      )
      .join('')}
  </table>
  <h2>Resumen</h2>
  <table>
    <tr><th>Importe del cobro</th><td class="amount">${formatCurrency(payment.amountDue)}</td></tr>
    <tr><th>Pagado</th><td class="amount">${formatCurrency(payment.amountPaid)}</td></tr>
    <tr class="balance"><th>Saldo pendiente</th><td class="amount">${formatCurrency(balance)}</td></tr>
  </table>
  ${payment.lateFee ? `<p class="note">${escapeHtml(lateFeeNote(payment.lateFee))}</p>` : ''}
  ${documentFooter('Este recibo comprueba el pago. No es un comprobante fiscal (CFDI).')}
  </body></html>`;
};
