import { AFRelationship, PDFDocument } from 'pdf-lib';
import { electronicSignatureBasis, resolveJurisdiction } from '../db/legalFramework.js';
import { escapeHtml } from '../utils/escapeHtml.js';
import { MEXICO_TZ } from '../utils/mexicoDate.js';
import { signatureSvg } from '../utils/signatureStrokes.js';
import { documentFooter, documentHeader, documentRow, documentStyles } from './pdfDocument.js';
import { generatePdfBuffer } from './pdfService.js';

const momentFormat = new Intl.DateTimeFormat('es-MX', { dateStyle: 'long', timeStyle: 'medium', timeZone: MEXICO_TZ });
const moment = (date) => date && `${momentFormat.format(date)} (hora del centro de México)`;

const party = ({ title, name, strokes, rows }) => `
  <section class="party">
    <h2>${title}</h2>
    <div class="ink">${signatureSvg(strokes)}</div>
    <table class="data">
      ${documentRow('Nombre', name)}
      ${rows.map(([label, value]) => documentRow(label, value)).join('')}
    </table>
  </section>`;

export const buildSignatureSheetHtml = ({ signature, contract }) => {
  const basis = electronicSignatureBasis(resolveJurisdiction(contract.property.city));
  return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><style>
    ${documentStyles}
    body { font-size: 8.8pt; line-height: 1.35; }
    h2 { margin: 3mm 0 1mm; }
    th, td { padding: 0.8mm 2mm; }
    td { overflow-wrap: anywhere; }
    .party { break-inside: avoid; }
    .ink { width: 38mm; border-bottom: 0.3mm solid #1c2733; margin-bottom: 2mm; }
    .ink svg { display: block; width: 100%; }
    .hash { font-family: monospace; font-size: 8pt; }
    .document-footer { margin-top: 5mm; }
  </style></head><body>
  ${documentHeader('Hoja de firmas electrónicas', [`Folio ${signature.id.slice(-8).toUpperCase()}`])}
  <table class="data">
    ${documentRow('Documento', `Contrato de arrendamiento de ${contract.property.name}, con sus anexos`)}
    ${documentRow('Inmueble', `${contract.property.address}, ${contract.property.city}`)}
    <tr><th>Huella digital del contrato (SHA-256)</th><td class="hash">${escapeHtml(signature.documentHash)}</td></tr>
  </table>
  ${party({
    title: 'El arrendador',
    name: signature.landlordName,
    strokes: signature.landlordSignature,
    rows: [
      ['Fecha y hora', moment(signature.createdAt)],
      ['Cuenta con la que firmó', signature.landlordAccount],
      ...(signature.isLandlordSignatureSaved ? [['Trazo', 'Firma guardada en el perfil del representante']] : []),
      ['Dirección IP', signature.landlordIp],
      ['Dispositivo', signature.landlordDevice],
    ],
  })}
  ${party({
    title: 'El arrendatario',
    name: signature.tenantName,
    strokes: signature.tenantSignature,
    rows: [
      ['Fecha y hora', moment(signature.signedAt)],
      ['Abrió el contrato', moment(signature.documentOpenedAt)],
      ['Pidió el código', moment(signature.codeSentAt)],
      ['Teléfono confirmado con el código', `+52 ${signature.tenantPhone}, por WhatsApp`],
      ['Dirección IP', signature.tenantIp],
      ['Dispositivo', signature.tenantDevice],
      ['Declaró', signature.consentText],
    ],
  })}
  <h2>Cómo comprobarlo</h2>
  <p>El contrato original, tal como lo leyeron y aceptaron las partes, va adjunto a este PDF como "contrato-original.pdf". Su huella SHA-256 debe ser idéntica a la de esta hoja: si cambia un solo carácter, deja de coincidir.</p>
  ${basis ? `<p style="margin-top: 2mm">Fundamento: ${basis}.</p>` : ''}
  ${documentFooter()}
  </body></html>`;
};

/** Contrato más hoja de firmas. El original va adjunto porque unir las hojas cambia el archivo y su huella. */
export const buildSignedPdf = async ({ original, signature, contract }) => {
  const sheet = await PDFDocument.load(await generatePdfBuffer(buildSignatureSheetHtml({ signature, contract })));
  const signed = await PDFDocument.load(original);
  for (const page of await signed.copyPages(sheet, sheet.getPageIndices())) signed.addPage(page);
  await signed.attach(original, 'contrato-original.pdf', {
    mimeType: 'application/pdf',
    description: 'Contrato que firmaron las partes',
    afRelationship: AFRelationship.Source,
  });
  return Buffer.from(await signed.save());
};
