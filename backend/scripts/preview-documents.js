// Genera PDFs de muestra de los recibos, el acta y la liquidación del depósito con datos ficticios,
// e imprime los avisos de WhatsApp, para revisar formato y texto sin tocar datos reales.
//   docker exec rentas_backend node scripts/preview-documents.js [carpeta]
import fs from 'fs';
import path from 'path';
import { buildSettlementHtml } from '../src/services/depositSettlementPdf.js';
import { buildHandoverHtml } from '../src/services/handoverPdf.js';
import { closeBrowser, generatePdfBuffer } from '../src/services/pdfService.js';
import { buildReceiptHtml } from '../src/services/receiptPdf.js';
import * as messages from '../src/whatsapp/messages.js';

const OUT_DIR = process.argv[2] || path.join(process.cwd(), 'uploads', 'preview');
const day = (iso) => new Date(`${iso}T00:00:00Z`);

const tenant = { fullName: 'Juan Carlos Ramírez Solís' };
const property = { name: 'Casa Jardines #8', address: 'Calle Jardines 8', city: 'Villa de Álvarez, Colima' };
const representative = { fullName: 'Ana Robles Díaz', position: 'Administradora' };
const contract = {
  tenant, property, representative, representativeId: 'r1',
  depositAmount: 7500, monthlyRent: 7500, paymentDay: 5, startDate: day('2026-11-05'), endDate: day('2027-11-04'),
};
const payment = {
  id: 'cm5ejemplo7k2p9xw4', paymentType: 'RENT', status: 'PAID', amountDue: 7500, amountPaid: 7500, dueDate: day('2027-01-05'),
  paymentNumber: 3, totalPaymentsInContract: 12, tenant, property, contract,
  transactions: [
    { id: 'a1', amount: 3000, method: 'EFECTIVO', paidAt: day('2027-01-03') },
    { id: 'a2', amount: 4500, method: 'TRANSFERENCIA', paidAt: day('2027-01-05') },
  ],
};
const partial = { ...payment, status: 'PENDING', amountPaid: 3000, transactions: payment.transactions.slice(0, 1) };
const handover = {
  type: 'ENTREGA', date: day('2026-11-05'), closedAt: day('2026-11-05'), keysCount: 2, waterReading: '1204', powerReading: '8830',
  items: [{ name: 'Estufa', condition: 'GOOD' }, { name: 'Boiler', condition: 'FAIR', notes: 'Tarda en encender' }],
};
const settlement = {
  lines: [{ concept: 'Pintura de la sala', amount: 1200, applied: 1200 }],
  depositHeld: 7500, appliedAmount: 1200, refundAmount: 6300, remainingDebt: 0,
};

const documents = {
  'recibo-liquidado.pdf': buildReceiptHtml(payment),
  'recibo-abono.pdf': buildReceiptHtml(partial),
  'acta-entrega.pdf': buildHandoverHtml({ handover, contract, photos: [] }),
  'liquidacion-deposito.pdf': buildSettlementHtml({ settlement, contract, returnDate: day('2027-11-04') }),
};

const notices = [
  messages.upcomingPaymentMessage(partial),
  messages.duePaymentMessage({ ...payment, amountPaid: 0, tenant: { ...tenant, userId: 'u1' } }),
  messages.overduePaymentMessage(partial),
  messages.receiptMessage(payment),
  messages.contractSignedMessage(contract),
  messages.contractExpiringMessage(contract, 30),
];

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const [file, html] of Object.entries(documents)) {
  fs.writeFileSync(path.join(OUT_DIR, file), await generatePdfBuffer(html));
  console.log(path.join(OUT_DIR, file));
}
for (const { kind, body } of notices) console.log(`\n── ${kind}\n${body}`);
await closeBrowser();
