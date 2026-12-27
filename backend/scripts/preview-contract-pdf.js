// Genera un PDF de vista previa por cada plantilla usando datos ficticios, para revisar
// el diseño y el texto legal sin tocar contratos reales.
//   docker exec rentas_backend node scripts/preview-contract-pdf.js [carpeta]
import fs from 'fs';
import path from 'path';
import { AMUEBLADA_TEMPLATE, CASA_TEMPLATE, LOCAL_TEMPLATE, COAHUAYANA_TEMPLATE } from '../src/db/contractTemplates.js';
import { renderTemplate, buildContractVariables, generatePdfBuffer } from '../src/services/pdfService.js';

const OUT_DIR = process.argv[2] || path.join(process.cwd(), 'uploads', 'preview');

const sampleContract = (overrides = {}) => ({
  startDate: new Date('2026-09-01'),
  endDate: new Date('2027-09-01'),
  durationMonths: 12,
  paymentDay: 7,
  monthlyRent: 8500,
  depositAmount: 8500,
  waterIncluded: true,
  autoRenewal: false,
  penaltyRules: { latePaymentPercentage: 5, maxDamageCharge: 15000 },
  depositReturnPolicy: null,
  utilities: null,
  inventory: [{ name: 'refrigerador' }, { name: 'estufa' }, { name: 'boiler' }],
  witnessInfo: { name: 'María Elena Ruiz Vargas', phone: '3131234567' },
  landlordsInfo: null,
  convivanceRules: null,
  tenant: { fullName: 'Juan Carlos Ramírez Solís', idDocument: 'INE 1234567890' },
  representative: { fullName: 'Ana Robles Díaz', position: 'Administrador', phone: '5550000000' },
  property: {
    name: 'Casa Los Pinos #12',
    address: 'Calle Los Pinos 12',
    city: 'Coahuayana de Hidalgo',
    postalCode: '60920',
    propertyType: 'HOUSE',
    bedrooms: 3,
    bathrooms: 2,
  },
  ...overrides,
});

const casaColima = {
  name: 'Casa Jardines #8',
  address: 'Calle Jardines 8',
  city: 'Villa de Álvarez, Colima',
  postalCode: '28979',
  propertyType: 'HOUSE',
  bedrooms: 2,
  bathrooms: 1,
};

const amueblado = {
  isFurnished: true,
  furnitureRent: 1500,
  inventory: [
    { name: 'Refrigerador', quantity: 1, condition: 'Bueno', value: 9000, notes: 'Dos puertas, color gris' },
    { name: 'Estufa', quantity: 1, condition: 'Regular', value: 4500 },
    { name: 'Cama matrimonial con colchón', quantity: 2, condition: 'Nuevo', value: 7000 },
    { name: 'Comedor de 6 sillas', quantity: 1, condition: 'Bueno', notes: 'Una silla con rayones' },
  ],
};

const cases = [
  { file: 'casa-michoacan.pdf', template: CASA_TEMPLATE, contract: sampleContract({ inventory: null }) },
  { file: 'casa-colima.pdf', template: CASA_TEMPLATE, contract: sampleContract({ inventory: null, autoRenewal: true, property: casaColima }) },
  { file: 'amueblada-michoacan.pdf', template: AMUEBLADA_TEMPLATE, contract: sampleContract(amueblado) },
  { file: 'amueblada-colima.pdf', template: AMUEBLADA_TEMPLATE, contract: sampleContract({ ...amueblado, property: casaColima }) },
  {
    file: 'local-colima.pdf',
    template: LOCAL_TEMPLATE,
    contract: sampleContract({
      monthlyRent: 12000,
      depositAmount: 24000,
      waterIncluded: false,
      inventory: null,
      property: {
        name: 'Local Centro #3',
        address: 'Av. Madero 100, Local 3',
        city: 'Villa de Álvarez, Colima',
        postalCode: '28979',
        propertyType: 'LOCAL',
      },
    }),
  },
  { file: 'detallado-michoacan.pdf', template: COAHUAYANA_TEMPLATE, contract: sampleContract() },
];

const main = async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  for (const { file, template, contract } of cases) {
    const html = renderTemplate(template, buildContractVariables(contract));

    const leftovers = [...html.matchAll(/{{\s*(\w+)\s*}}/g)].map((m) => m[1]);
    if (leftovers.length > 0) {
      console.warn(`⚠️  ${file}: variables sin resolver -> ${[...new Set(leftovers)].join(', ')}`);
    }

    fs.writeFileSync(path.join(OUT_DIR, file), await generatePdfBuffer(html));
    console.log(`✅ ${path.join(OUT_DIR, file)}`);
  }

  process.exit(0);
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
