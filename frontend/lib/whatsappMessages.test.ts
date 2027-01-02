import test from 'node:test';
import assert from 'node:assert/strict';
import { receiptText, reminderText } from './whatsappMessages.ts';

const legalUrl = 'https://ejemplo.mx/legal';
const payment = {
  amountDue: '5000.00',
  amountPaid: '1500.00',
  dueDate: '2027-01-05T00:00:00.000Z',
  paymentType: 'RENT',
  status: 'PENDING',
  tenant: { fullName: 'María López' },
  property: { name: 'Casa Centro' },
} as Parameters<typeof receiptText>[0];

test('el recordatorio a mano cobra el saldo y lleva el enlace legal', () => {
  const text = reminderText(payment, { daysLeft: 2, legalUrl });
  assert.match(text, /^Hola María, te recordamos tu próximo pago\.\n\n\*Renta de enero de 2027\*/);
  assert.match(text, /Fecha límite: martes 5 de enero\n/);
  assert.match(text, /\*Por pagar: \$3,500\*/);
  assert.ok(text.endsWith(legalUrl));
});

test('el vencido lo dice', () => {
  assert.match(reminderText(payment, { daysLeft: -1, legalUrl }), /tienes un pago vencido[^]*Venció: martes 5 de enero/);
});

test('el del mismo día dice que es hoy', () => {
  assert.match(reminderText(payment, { daysLeft: 0, legalUrl }), /hoy es la fecha límite[^]*Fecha límite: hoy, martes 5 de enero/);
});

test('el recibo de un abono incluye el saldo; el liquidado, no', () => {
  assert.match(receiptText(payment, legalUrl), /Pagado: \$1,500\*\nSaldo pendiente: \$3,500/);
  assert.doesNotMatch(receiptText({ ...payment, amountPaid: '5000.00' }, legalUrl), /Saldo/);
});
