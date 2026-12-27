import { formatCurrency, formatDate } from './pdfService.js';
import { escapeHtml } from '../utils/escapeHtml.js';
import { documentFooter, documentHeader, documentRow, documentStyles } from './pdfDocument.js';

const CONDITIONS = { GOOD: 'Bueno', FAIR: 'Con desgaste', DAMAGED: 'Dañado', MISSING: 'Falta' };
const TITLES = { ENTREGA: 'Acta de entrega del inmueble', DEVOLUCION: 'Acta de devolución del inmueble' };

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
    ${documentStyles}
    h3 { font-size: 10.5pt; margin: 4mm 0 2mm; break-after: avoid; }
    .photos { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; }
    .photos img { width: 100%; height: 48mm; object-fit: contain; background: #f2f4f6; break-inside: avoid; }
  </style></head><body>
  ${documentHeader(TITLES[handover.type])}
  ${handover.closedAt ? '' : '<p class="draft">Borrador: el acta todavía no se ha cerrado.</p>'}
  <table class="data">
    ${documentRow('Fecha', formatDate(handover.date))}
    ${documentRow('Inmueble', `${contract.property.name}, ${contract.property.address}, ${contract.property.city}`)}
    ${documentRow('Arrendatario', contract.tenant.fullName)}
    ${documentRow('Representante del arrendador', contract.representative?.fullName)}
    ${documentRow('Llaves', handover.keysCount)}
    ${documentRow('Lectura de agua', handover.waterReading)}
    ${documentRow('Lectura de luz', handover.powerReading)}
  </table>
  ${itemsTable(handover.items, isReturn ? referenceItems : null)}
  ${handover.notes ? `<h2>Observaciones</h2><p>${escapeHtml(handover.notes)}</p>` : ''}
  ${
    isReturn
      ? `<h2>Depósito en garantía</h2><table class="data">
      ${documentRow('Depósito pactado', formatCurrency(contract.depositAmount))}
      ${documentRow('Descuento propuesto', formatCurrency(handover.depositDeduction ?? 0))}
      ${documentRow('Motivo', handover.deductionReason)}</table>`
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
  ${documentFooter()}
  </body></html>`;
};
