import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSettlementHtml } from './depositSettlementPdf.js';
import { buildHandoverHtml } from './handoverPdf.js';
import { buildReceiptHtml } from './receiptPdf.js';

const day = (iso) => new Date(`${iso}T00:00:00Z`);
const property = { name: 'Casa Centro', address: 'Calle 1', city: 'Villa de Álvarez, Colima' };
const tenant = { fullName: 'Ana <b>López</b>' };
const payment = {
  id: 'cm0000000abcd1234',
  paymentType: 'RENT',
  status: 'PAID',
  amountDue: '5000.00',
  amountPaid: '5000.00',
  dueDate: day('2027-01-05'),
  paymentNumber: 1,
  totalPaymentsInContract: 12,
  tenant,
  property,
  transactions: [{ amount: '5000.00', method: 'EFECTIVO', paidAt: day('2027-01-04') }],
};

test('el recibo liquidado detalla concepto, importe con letra y sin saldo', () => {
  const html = buildReceiptHtml(payment);
  for (const text of ['ABCD1234', 'Renta de enero de 2027', '1 de 12', 'Cinco mil pesos 00/100 M.N.', 'Liquidado', 'Efectivo', '$0.00']) {
    assert.ok(html.includes(text), text);
  }
  assert.ok(html.includes('Ana &lt;b&gt;López'));
});

test('el recibo de un abono dice cuánto falta', () => {
  const html = buildReceiptHtml({
    ...payment,
    status: 'PENDING',
    amountPaid: '2000.00',
    transactions: [{ ...payment.transactions[0], amount: '2000.00' }],
  });
  assert.ok(html.includes('Recibo de pago parcial'));
  assert.ok(html.includes('$3,000.00'));
  assert.ok(!html.includes('Liquidado'));
});

test('lo que cubrió el depósito no se presenta como dinero recibido', () => {
  const html = buildReceiptHtml({ ...payment, transactions: [{ ...payment.transactions[0], method: 'DEPOSITO' }] });
  assert.ok(html.includes('Cubierto con el depósito en garantía'));
  assert.ok(!html.includes('Total recibido'));
});

test('recibos, actas y liquidación llevan el enlace legal', () => {
  const contract = { tenant, property, depositAmount: 5000 };
  const settlement = { lines: [], depositHeld: 5000, appliedAmount: 0, refundAmount: 5000, remainingDebt: 0 };
  const documents = [
    buildReceiptHtml(payment),
    buildHandoverHtml({ handover: { type: 'ENTREGA', date: payment.dueDate, items: [] }, contract, photos: [] }),
    buildSettlementHtml({ settlement, contract, returnDate: payment.dueDate }),
  ];
  for (const html of documents) assert.match(html, /<a href="https?:\/\/[^"]+\/legal">/);
});
