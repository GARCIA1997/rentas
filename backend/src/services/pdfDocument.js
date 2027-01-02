import { legalUrl } from '../db/legalPages.js';
import { escapeHtml } from '../utils/escapeHtml.js';
import { getIconDataUri } from './pdfService.js';

// Apariencia común de los recibos, las actas y la liquidación del depósito. Los contratos no la
// usan: su formato vive en la plantilla con la que se firmaron.

export const methodLabels = {
  MANUAL: 'Otro',
  TRANSFERENCIA: 'Transferencia',
  EFECTIVO: 'Efectivo',
  CHEQUE: 'Cheque',
  DEPOSITO: 'Depósito en garantía',
};

export const documentStyles = `
    body { font: 10.5pt/1.5 Helvetica, Arial, sans-serif; color: #1c2733; margin: 0; }
    h1, .serif { font-family: Georgia, FreeSerif, 'Times New Roman', serif; }
    h1 { font-size: 23pt; line-height: 1.15; font-weight: 400; color: #173a5f; margin: 9mm 0 6mm; }
    h2 { font-size: 8.5pt; letter-spacing: 0.12em; text-transform: uppercase; color: #173a5f; margin: 8mm 0 1.5mm; break-after: avoid; }
    table { width: 100%; border-collapse: collapse; }
    th { text-align: left; font-weight: 600; vertical-align: top; }
    th, td { padding: 1.8mm 0; border-bottom: 0.2mm solid #d6dce2; }
    th + th, td + td, th + td { padding-left: 4mm; }
    .data th { width: 34%; font-weight: 400; color: #55636f; }
    .grid tr:first-child th { font-size: 9pt; font-weight: 400; color: #55636f; border-bottom: 0.3mm solid #173a5f; }
    .grid tr { break-inside: avoid; }
    .amount { text-align: right; white-space: nowrap; }
    .signatures { display: flex; gap: 14mm; margin-top: 24mm; break-inside: avoid; }
    .signatures div { flex: 1; border-top: 0.3mm solid #1c2733; padding-top: 2mm; text-align: center; font-size: 10pt; }
    .draft { color: #a33; font-weight: 600; margin-bottom: 3mm; }
    p { white-space: pre-wrap; margin: 0; }
    .document-header { display: flex; justify-content: space-between; align-items: center; gap: 8mm; border-bottom: 0.3mm solid #173a5f; padding-bottom: 4mm; }
    .document-brand { display: flex; align-items: center; gap: 3.5mm; font-size: 13pt; font-weight: 700; color: #173a5f; }
    .document-brand img { width: 11mm; height: 11mm; border-radius: 2.5mm; }
    .document-meta { text-align: right; font-size: 9.5pt; color: #55636f; white-space: nowrap; }
    .document-footer { margin-top: 10mm; border-top: 0.2mm solid #d6dce2; padding-top: 3mm; font-size: 9pt; color: #55636f; break-inside: avoid; }
    .document-footer a { color: #173a5f; }
`;

export const documentRow = (label, value) =>
  value === null || value === undefined || value === '' ? '' : `<tr><th>${label}</th><td>${escapeHtml(value)}</td></tr>`;

/** Membrete. `meta` son las líneas de la derecha, como el folio y la fecha. */
export const documentLetterhead = (meta = []) => `<div class="document-header">
    <div class="document-brand"><img src="${getIconDataUri()}" alt="">KsaRed</div>
    <div class="document-meta">${meta.map(escapeHtml).join('<br>')}</div>
  </div>`;

export const documentHeader = (title, meta) => `${documentLetterhead(meta)}
  <h1>${title}</h1>`;

export const documentFooter = (note = '') => `<div class="document-footer">
    ${note ? `${note}<br>` : ''}Reglas generales, aviso de privacidad y términos: <a href="${escapeHtml(legalUrl())}">${escapeHtml(legalUrl())}</a>
  </div>`;
