import { amountInWords } from '../utils/amountInWords.js';
import { escapeHtml } from '../utils/escapeHtml.js';
import { mexicoToday } from '../utils/mexicoDate.js';
import { paymentConcept, receiptFolio } from '../utils/paymentConcept.js';
import { documentFooter, documentLetterhead, documentRow, documentStyles, methodLabels } from './pdfDocument.js';
import { formatCurrency, formatDate } from './pdfService.js';

const receiptStyles = `
    .title { display: flex; justify-content: space-between; align-items: center; gap: 8mm; margin: 9mm 0 6mm; }
    .title h1 { margin: 0; }
    .title .serif { font-size: 21pt; line-height: 1.15; color: #173a5f; white-space: nowrap; }
    .statement { font-size: 12.5pt; line-height: 1.65; margin-bottom: 6mm; white-space: normal; }
    .totals { width: 58%; margin: 4mm 0 0 auto; break-inside: avoid; }
    .totals th { font-weight: 400; color: #55636f; }
    .totals tr:last-child th, .totals tr:last-child td { font-weight: 700; color: #173a5f; border-bottom: 0.6mm double #173a5f; }
    .issued { display: flex; justify-content: space-between; align-items: flex-end; gap: 8mm; margin-top: 14mm; break-inside: avoid; }
    .issued .label { font-size: 9pt; color: #55636f; }
    .issued .name { font-size: 13pt; color: #173a5f; }
    .status { flex: none; border: 0.3mm solid #17613c; border-radius: 1mm; padding: 1.5mm 4mm; font-size: 8.5pt; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: #17613c; }
    .status.partial { border-color: #7a4a00; color: #7a4a00; }
    .note { margin-top: 6mm; }
`;

const lateFeeNote = ({ amountDue, status }) =>
  `Esta renta generó un recargo por mora de ${formatCurrency(amountDue)}, que se cobra por separado y ${
    status === 'PAID' ? 'ya está pagado' : 'está pendiente de pago'
  }.`;

const instalment = ({ paymentNumber, totalPaymentsInContract }) =>
  paymentNumber && totalPaymentsInContract ? `${paymentNumber} de ${totalPaymentsInContract}` : null;

const bold = (value) => `<strong>${escapeHtml(value)}</strong>`;

const lowerFirst = (text) => text.charAt(0).toLowerCase() + text.slice(1);

// La redacción de un recibo en papel: quién pagó, cuánto, por qué y de qué inmueble.
const statement = ({ tenant, property, amountPaid, isCoveredByDeposit, ...payment }) => {
  const amount = `${bold(formatCurrency(amountPaid))} (${amountInWords(amountPaid)})`;
  const opening = isCoveredByDeposit
    ? `Del depósito en garantía de ${bold(tenant.fullName)} se aplicó la cantidad de ${amount}`
    : `Recibimos de ${bold(tenant.fullName)} la cantidad de ${amount}`;
  return `${opening}, por concepto de ${bold(lowerFirst(paymentConcept(payment)))}, del inmueble ${bold(property.name)}, ubicado en ${escapeHtml(
    `${property.address}, ${property.city}`
  )}.`;
};

/** `payment` trae al menos un abono: el recibo ampara lo recibido, esté liquidado o no. */
export const buildReceiptHtml = (payment) => {
  const { transactions } = payment;
  const representative = payment.contract?.representative;
  const isSettled = payment.status === 'PAID';
  const isCoveredByDeposit = transactions.every(({ method }) => method === 'DEPOSITO');
  const balance = Number(payment.amountDue) - Number(payment.amountPaid);

  return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><style>
    ${documentStyles}
    ${receiptStyles}
  </style></head><body>
  ${documentLetterhead([`Folio ${receiptFolio(payment.id)}`, `Emitido el ${formatDate(mexicoToday())}`])}
  <div class="title">
    <h1>${isSettled ? 'Recibo de pago' : 'Recibo de pago parcial'}</h1>
    <div class="serif">${formatCurrency(payment.amountPaid)}</div>
  </div>
  <p class="statement serif">${statement({ ...payment, isCoveredByDeposit })}</p>
  <table class="data">
    ${documentRow('Mensualidad', instalment(payment))}
    ${documentRow('Fecha límite de pago', formatDate(payment.dueDate))}
    ${documentRow('Notas', payment.notes)}
  </table>
  <h2>${isCoveredByDeposit ? 'Aplicación del depósito' : 'Pagos recibidos'}</h2>
  <table class="grid">
    <tr><th>Fecha</th><th>Forma de pago</th><th class="amount">Importe</th></tr>
    ${transactions
      .map(
        ({ paidAt, method, amount }) =>
          `<tr><td>${formatDate(paidAt)}</td><td>${methodLabels[method]}</td><td class="amount">${formatCurrency(amount)}</td></tr>`
      )
      .join('')}
  </table>
  <table class="totals">
    <tr><th>Importe del cobro</th><td class="amount">${formatCurrency(payment.amountDue)}</td></tr>
    <tr><th>Total pagado</th><td class="amount">${formatCurrency(payment.amountPaid)}</td></tr>
    <tr><th>Saldo pendiente</th><td class="amount">${formatCurrency(balance)}</td></tr>
  </table>
  ${payment.lateFee ? `<p class="note">${escapeHtml(lateFeeNote(payment.lateFee))}</p>` : ''}
  <div class="issued">
    <div>${
      representative
        ? `<div class="label">Expedido por</div><div class="name serif">${escapeHtml(representative.fullName)}</div><div class="label">${escapeHtml(
            [representative.position, 'En representación del arrendador'].filter(Boolean).join(' · ')
          )}</div>`
        : ''
    }</div>
    <div class="status ${isSettled ? '' : 'partial'}">${isSettled ? 'Liquidado' : 'Con saldo pendiente'}</div>
  </div>
  ${documentFooter('Este recibo comprueba el pago. No es un comprobante fiscal (CFDI).')}
  </body></html>`;
};
