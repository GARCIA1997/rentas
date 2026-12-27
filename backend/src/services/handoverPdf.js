import { formatCurrency, formatDate } from './pdfService.js';

const CONDITIONS = { GOOD: 'Bueno', FAIR: 'Con desgaste', DAMAGED: 'Dañado', MISSING: 'Falta' };
const TITLES = { ENTREGA: 'Acta de entrega del inmueble', DEVOLUCION: 'Acta de devolución del inmueble' };

// Los textos los escribe una persona: sin escapar, un "<" rompería el documento.
export const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const row = (label, value) => (value === null || value === undefined || value === '' ? '' : `<tr><th>${label}</th><td>${escapeHtml(value)}</td></tr>`);

const itemsTable = (items, referenceItems) => {
  if (!items.length) return '';
  const before = new Map((referenceItems ?? []).map((item) => [item.name, item.condition]));
  const rows = items.map(
    (item) => `<tr><td>${escapeHtml(item.name)}</td>${
      referenceItems ? `<td>${CONDITIONS[before.get(item.name)] ?? '—'}</td>` : ''
    }<td>${CONDITIONS[item.condition] ?? 'Sin revisar'}</td><td>${escapeHtml(item.notes)}</td></tr>`
  );
  return `<h2>Inventario y estado</h2><table class="grid"><tr><th>Concepto</th>${
    referenceItems ? '<th>Al entregar</th>' : ''
  }<th>${referenceItems ? 'Al devolver' : 'Estado'}</th><th>Observaciones</th></tr>${rows.join('')}</table>`;
};

/** `photos` trae cada imagen como data URI: [{ area, src }]. */
export const buildHandoverHtml = ({ handover, contract, referenceItems, photos }) => {
  const areas = [...new Set(photos.map((photo) => photo.area))];
  const isReturn = handover.type === 'DEVOLUCION';
  return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><style>
    body { font: 11pt/1.45 Helvetica, Arial, sans-serif; color: #1c2733; }
    h1 { font-size: 17pt; color: #173a5f; margin: 0 0 4mm; }
    h2 { font-size: 12pt; color: #173a5f; margin: 7mm 0 2mm; break-after: avoid; }
    h3 { font-size: 10.5pt; margin: 4mm 0 2mm; break-after: avoid; }
    table { width: 100%; border-collapse: collapse; }
    th { text-align: left; font-weight: 600; vertical-align: top; }
    th, td { padding: 1.4mm 2mm; border-bottom: 0.2mm solid #d6dce2; }
    .data th { width: 34%; }
    .grid tr { break-inside: avoid; }
    .photos { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; }
    .photos img { width: 100%; height: 48mm; object-fit: contain; background: #f2f4f6; break-inside: avoid; }
    .signatures { display: flex; gap: 14mm; margin-top: 24mm; break-inside: avoid; }
    .signatures div { flex: 1; border-top: 0.3mm solid #1c2733; padding-top: 2mm; text-align: center; font-size: 10pt; }
    .draft { color: #a33; font-weight: 600; }
    p { white-space: pre-wrap; margin: 0; }
  </style></head><body>
  <h1>${TITLES[handover.type]}</h1>
  ${handover.closedAt ? '' : '<p class="draft">Borrador: el acta todavía no se ha cerrado.</p>'}
  <table class="data">
    ${row('Fecha', formatDate(handover.date))}
    ${row('Inmueble', `${contract.property.name}, ${contract.property.address}, ${contract.property.city}`)}
    ${row('Arrendatario', contract.tenant.fullName)}
    ${row('Representante del arrendador', contract.representative?.fullName)}
    ${row('Llaves', handover.keysCount)}
    ${row('Lectura de agua', handover.waterReading)}
    ${row('Lectura de luz', handover.powerReading)}
  </table>
  ${itemsTable(handover.items, isReturn ? referenceItems : null)}
  ${handover.notes ? `<h2>Observaciones</h2><p>${escapeHtml(handover.notes)}</p>` : ''}
  ${
    isReturn
      ? `<h2>Depósito en garantía</h2><table class="data">
      ${row('Depósito pactado', formatCurrency(contract.depositAmount))}
      ${row('Descuento propuesto', formatCurrency(handover.depositDeduction ?? 0))}
      ${row('Motivo', handover.deductionReason)}</table>`
      : ''
  }
  <div class="signatures">
    <div>${escapeHtml(contract.representative?.fullName ?? 'Arrendador')}<br>Por el arrendador</div>
    <div>${escapeHtml(contract.tenant.fullName)}<br>Arrendatario</div>
  </div>
  ${photos.length ? '<h2 style="break-before: page">Evidencia fotográfica</h2>' : ''}
  ${areas
    .map(
      (area) =>
        `<h3>${escapeHtml(area)}</h3><div class="photos">${photos
          .filter((photo) => photo.area === area)
          .map((photo) => `<img src="${photo.src}">`)
          .join('')}</div>`
    )
    .join('')}
  </body></html>`;
};
