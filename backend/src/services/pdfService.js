import puppeteer from 'puppeteer';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  resolveJurisdiction,
  resolveTenancyLaw,
  buildLegalBasisText,
  buildJurisdictionText,
  requiresSeparateFurnitureContract,
} from '../db/legalFramework.js';
import {
  autoRenewalText,
  buildFurnitureTexts,
  generalRulesClause,
  personalDataClause,
  propertyDescription,
  renewalPreferenceText,
  rentIncreaseText,
  rescissionText,
  splitFurnitureAmounts,
} from './contractClauses.js';
import { escapeHtml } from '../utils/escapeHtml.js';
import { mexicoToday } from '../utils/mexicoDate.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Brand icon embedded as a data URI so it renders in the generated PDF
// without needing network access from within the headless browser.
let cachedIconDataUri;
export const getIconDataUri = () => {
  if (!cachedIconDataUri) {
    const iconPath = path.join(__dirname, '..', 'assets', 'icon.png');
    const base64 = fs.readFileSync(iconPath).toString('base64');
    cachedIconDataUri = `data:image/png;base64,${base64}`;
  }
  return cachedIconDataUri;
};

export const formatCurrency = (amount) =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(Number(amount));

// Las fechas de negocio se guardan a medianoche UTC del día que representan: formatearlas en
// otra zona imprimiría el día anterior.
export const formatDate = (date) =>
  new Intl.DateTimeFormat('es-MX', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(
    new Date(date)
  );

export const renderTemplate = (templateContent, variables) => {
  return templateContent.replace(/{{\s*(\w+)\s*}}/g, (_, key) =>
    variables[key] !== undefined ? String(variables[key]) : ''
  );
};

// Cierre del contrato y lo que va sobre cada línea de firma.
const signingTexts = (isElectronic, city, date) =>
  isElectronic
    ? {
        signing_text: `Leído que fue el presente contrato por ambas partes, y enteradas de su contenido, alcance y fuerza legal,
          lo ratifican y acuerdan firmarlo por medios electrónicos en ${escapeHtml(city)}. La firma de cada parte, con su fecha y los
          datos que la identifican, consta en la hoja de firmas que se agrega al final, ligada a este documento por su
          huella digital (SHA-256). Cada parte recibe un ejemplar.`,
        signature_note: '<div class="signature-note">Ver la hoja de firmas electrónicas</div>',
      }
    : {
        signing_text: `Leído que fue el presente contrato por ambas partes, y enteradas de su contenido, alcance y fuerza legal,
          lo ratifican y firman por duplicado en ${escapeHtml(city)}, a ${date}, quedando un ejemplar en
          poder de cada una de ellas.`,
        signature_note: '',
      };

export const buildContractVariables = (contract, legalProfile = null, { isElectronic = false } = {}) => {
  const penalty = contract.penaltyRules || {};
  const depositPolicy = contract.depositReturnPolicy || {};
  const utilities = contract.utilities || {};
  const inventory = contract.inventory || [];
  const witness = contract.witnessInfo || {};
  const landlord = contract.landlordsInfo || {};

  // El arrendamiento es materia local: la entidad se deriva de la ciudad del inmueble
  // y determina el código civil aplicable y el fuero al que se someten las partes.
  const jurisdiction = resolveJurisdiction(contract.property.city);
  // Ley inquilinaria especial (sólo vivienda, sólo donde exista). Sus disposiciones son de
  // orden público: el clausulado debe reflejarlas, no contradecirlas.
  const tenancyLaw = resolveTenancyLaw(jurisdiction, contract.property.propertyType);

  // Término definido con el que cada plantilla nombra la cosa arrendada. Los textos que se
  // arman aquí lo reutilizan para no decir "EL INMUEBLE" dentro de un contrato de local.
  const subject = contract.property.propertyType === 'LOCAL' ? 'EL LOCAL' : 'EL INMUEBLE';

  const inventoryText = inventory.length > 0 && !contract.isFurnished
    ? `${subject} incluye: ${inventory.map((item) => escapeHtml(item.name)).join(', ')}.`
    : '';

  const waterText = contract.waterIncluded
    ? 'El servicio de agua se encuentra comprendido en la renta mensual pactada.'
    : 'El servicio de agua corre por cuenta de EL ARRENDATARIO, en adición e independientemente de la renta pactada.';

  // Donde los muebles van en contrato aparte, la renta y el depósito de éste son sólo los de la finca.
  const isFurnitureSeparate =
    contract.isFurnished && requiresSeparateFurnitureContract(jurisdiction, contract.property.propertyType);
  const amounts = isFurnitureSeparate
    ? splitFurnitureAmounts(contract)
    : { houseRent: contract.monthlyRent, houseDeposit: contract.depositAmount };

  const landlordName = contract.representative?.fullName || 'No asignado';
  const signatureDate = formatDate(mexicoToday());

  const signing = signingTexts(isElectronic, contract.property.city, signatureDate);

  // Build utilities text
  const utilitiesText =
    utilities.water || utilities.electricity || utilities.gas
      ? `${utilities.water ? 'El servicio de agua será pagado al arrendador. ' : ''}${
          utilities.electricity ? 'Luz y otros servicios corren por cuenta del Arrendatario. ' : ''
        }${utilities.gas ? 'Gas por cuenta del Arrendatario.' : ''}`
      : `${waterText} Los servicios de energía eléctrica, gas y demás consumos serán cubiertos por EL ARRENDATARIO, quien deberá acreditar su pago al término del contrato.`;

  // Build convivance rules (default if not provided)
  const convivanceRulesText = contract.convivanceRules
    ? `<p class="clause">${escapeHtml(contract.convivanceRules).replace(/\n/g, '<br>')}</p>`
    : `<p class="clause">
        EL ARRENDATARIO se obliga a mantener una convivencia respetuosa con los demás ocupantes y vecinos,
        absteniéndose de generar ruidos que excedan un nivel moderado, en especial durante el horario de
        descanso comprendido entre las 22:00 y las 07:00 horas. Responderá por los actos de las personas que
        ocupen ${subject} o a quienes admita en él. La reiteración de conductas que perturben la tranquilidad
        de terceros, acreditada mediante queja fundada, se considerará incumplimiento para efectos de la
        cláusula de rescisión.
      </p>`;

  // Build witness section
  const witnessSection = witness.name
    ? `<div class="witness-block">
        <h3>Testigo</h3>
        <p class="clause">
          Comparece como testigo de la celebración y firma del presente contrato, haciendo constar que las
          partes lo suscribieron libremente y en su presencia:
        </p>
        <p class="clause">
          <strong>Nombre:</strong> ${escapeHtml(witness.name)} &nbsp;·&nbsp; <strong>Teléfono:</strong> ${escapeHtml(witness.phone || 'N/A')}
        </p>
        <div style="margin-top: 34px; width: 45%; text-align: center;">
          <div style="border-top: 1px solid #0f172a; padding-top: 5px; font-size: 11px;">
            ${escapeHtml(witness.name)}<br>Testigo
          </div>
        </div>
      </div>`
    : '';

  return {
    logo_src: getIconDataUri(),
    landlord_name: escapeHtml(landlord.name || landlordName),
    landlord_phone: escapeHtml(landlord.phone || contract.representative?.phone || 'N/A'),
    representative_name: escapeHtml(landlordName),
    representative_position: escapeHtml(contract.representative?.position),
    // Fragmento que se intercala en el proemio, entre el nombre y la coma que ya trae la
    // plantilla: "<nombre>, en su carácter de Administrador, a quien...". Sin él, queda
    // "<nombre>, a quien...", que también es gramatical.
    representative_position_text: contract.representative?.position
      ? `, en su carácter de ${escapeHtml(contract.representative.position)}`
      : '',
    representative_id_document: escapeHtml(contract.representative?.idDocument),
    tenant_name: escapeHtml(contract.tenant.fullName),
    tenant_id_document: escapeHtml(contract.tenant.idDocument || 'N/A'),
    // La CURP se intercala tras la clave de elector en la misma declaración ("identificarse
    // con {{tenant_id_document}}{{tenant_curp_text}}"); condicional porque no todo tenant
    // pasó por el escaneo del INE (alta manual) y la plantilla no puede quedar con ", CURP ,".
    tenant_curp_text: contract.tenant.curp ? `, CURP ${escapeHtml(contract.tenant.curp)}` : '',
    // Domicilio previo del arrendatario (el que traía en el INE al momento de firmar, no el
    // del inmueble arrendado) — se intercala en el proemio tras el nombre: "{{tenant_name}}
    // {{tenant_address_text}}, a quien...".
    tenant_address_text: contract.tenant.address ? `, con domicilio en ${escapeHtml(contract.tenant.address)}` : '',
    property_type: contract.property.propertyType === 'HOUSE' ? 'casa habitación' : 'local comercial',
    property_name: escapeHtml(contract.property.name),
    property_address: escapeHtml(contract.property.address),
    property_city: escapeHtml(contract.property.city),
    property_postal_code: escapeHtml(contract.property.postalCode),
    start_date: formatDate(contract.startDate),
    end_date: formatDate(contract.endDate),
    duration_months: contract.durationMonths.toString(),
    payment_day: contract.paymentDay?.toString() ?? '5',
    monthly_rent: formatCurrency(amounts.houseRent),
    deposit_amount: formatCurrency(amounts.houseDeposit),
    property_condition: 'buenas condiciones de habitabilidad y funcionamiento',
    additional_conditions: inventoryText,
    inventory_text: inventoryText,
    utilities_text: utilitiesText,
    water_included_text: waterText,
    convivance_rules: convivanceRulesText,
    additional_prohibitions: '',
    // Declara explícitamente si hay o no cajón asignado — silenciar la cláusula cuando no
    // hay estacionamiento dejaría la duda de si se pactó tácitamente; decirlo por escrito
    // (en cualquiera de los dos sentidos) protege a ambas partes por igual.
    parking_text: contract.hasParking
      ? 'EL ARRENDADOR otorga a EL ARRENDATARIO el uso de UN (1) cajón de estacionamiento dentro de EL INMUEBLE, en carácter accesorio y gratuito al arrendamiento. EL ARRENDATARIO se obliga a mantener libre y sin obstrucciones el acceso al cajón de estacionamiento en todo momento, de forma que no impida el tránsito o maniobra de otros vehículos dentro de EL INMUEBLE. EL ARRENDADOR no asume el carácter de depositario ni se hace responsable por daños, robos, pérdidas o afectaciones a vehículos, sus accesorios o los objetos que en ellos se dejen.'
      : 'EL INMUEBLE no cuenta con cajón de estacionamiento asignado a EL ARRENDATARIO en los términos de este contrato.',
    penalty_text: penalty.latePaymentPercentage
      ? `Las partes convienen, como pena convencional por el retraso en el pago de la renta, un recargo del ${penalty.latePaymentPercentage}% mensual sobre el monto adeudado, calculado por cada mes o fracción de retraso, sin que el total de los recargos exceda el importe de la renta adeudada.${
          penalty.maxDamageCharge
            ? ` El cargo por daños ocasionados al inmueble se cuantificará conforme al costo real de reparación, hasta un máximo de ${formatCurrency(penalty.maxDamageCharge)}.`
            : ''
        }`
      : 'Las partes no pactan pena convencional adicional por mora, sin perjuicio del derecho de EL ARRENDADOR de exigir el pago de la renta vencida, los daños y perjuicios causados y la rescisión del contrato en términos de la cláusula respectiva.',
    deposit_return_text:
      escapeHtml(depositPolicy.description) ||
      `El depósito será devuelto a EL ARRENDATARIO dentro de los 30 días naturales siguientes a la entrega de ${subject}, previa verificación de su estado y de que se encuentre al corriente en el pago de servicios, descontándose en su caso el costo de las reparaciones por daños imputables a EL ARRENDATARIO, los adeudos pendientes y las penas convencionales devengadas, debiendo EL ARRENDADOR entregar el desglose correspondiente.`,
    auto_renewal_text: autoRenewalText({ autoRenewal: contract.autoRenewal, jurisdiction, subject }),
    rent_increase_text: rentIncreaseText({ jurisdiction, tenancyLaw }),
    rescission_text: rescissionText({ jurisdiction, tenancyLaw, subject }),
    renewal_preference_text: renewalPreferenceText({ tenancyLaw, subject }),
    property_description_text: propertyDescription(contract.property, subject),
    general_rules_clause: generalRulesClause(),
    personal_data_clause: personalDataClause(legalProfile),
    ...buildFurnitureTexts({
      contract,
      jurisdiction,
      landlord: landlordName,
      formatCurrency,
      formatDate,
      signatureDate,
      signing,
    }),
    ...signing,
    signature_date: signatureDate,
    witness_section: witnessSection,
    jurisdiction_text: buildJurisdictionText(jurisdiction, contract.property.propertyType),
    legal_basis_text: buildLegalBasisText(jurisdiction, contract.property.propertyType, {
      isFurnished: contract.isFurnished,
    }),

    // Bajo la Ley Inquilinaria de Michoacán (art. 14) el plazo es forzoso sólo para el
    // arrendador; pactarlo forzoso para ambos sería renunciar a un beneficio irrenunciable.
    term_binding_text: tenancyLaw?.tenantMayTerminate
      ? `El presente contrato tendrá una vigencia de ${contract.durationMonths} meses, forzosa para EL ARRENDADOR y potestativa para EL ARRENDATARIO, quien podrá darlo por terminado anticipadamente dando aviso a EL ARRENDADOR con ${tenancyLaw.tenantNoticeMonths} meses de anticipación, en los términos de la ${tenancyLaw.name}`
      : `El presente contrato tendrá una vigencia forzosa para ambas partes de ${contract.durationMonths} meses`,

    // Art. 10 de la Ley Inquilinaria: el arrendador debe expedir recibo y el último hace
    // presumir el pago de las rentas anteriores.
    receipt_text: tenancyLaw
      ? 'EL ARRENDADOR está obligado a expedir a EL ARRENDATARIO el recibo correspondiente por cada pago; el último recibo hace presumir el pago de las rentas anteriores.'
      : 'Todo pago se acreditará mediante el recibo correspondiente que EL ARRENDADOR está obligado a expedir.',

    // Beneficios irrenunciables que conviene hacer constar en el propio contrato.
    tenancy_law_text: tenancyLaw
      ? `<p class="clause"><span class="clause-number">Derechos irrenunciables.</span> Las partes reconocen
         que a este contrato le resulta aplicable la ${tenancyLaw.name}, cuyas disposiciones son de orden
         público y sus beneficios irrenunciables. En particular: el depósito en garantía no podrá exceder de
         ${tenancyLaw.maxDepositMonths} mes de renta (art. 15); la renta sólo podrá incrementarse una vez al año y
         hasta en un ${jurisdiction.rentIncreaseCap.percent}% (art. 4); EL ARRENDATARIO al corriente tiene
         preferencia para el nuevo arrendamiento (art. 8) y derecho al tanto si EL ARRENDADOR vende el inmueble
         (art. 17); y, si EL ARRENDATARIO fallece, se subrogarán en sus derechos los familiares que habiten el
         inmueble, en los términos del art. 7. Cualquiera de las partes podrá registrar este contrato ante la
         Oficina Rentística (arts. 3 y 26).</p>`
      : '',

    // Terminación anticipada VOLUNTARIA por EL ARRENDATARIO — distinta de la rescisión por
    // incumplimiento (que ya cubre la cláusula de Causales de rescisión). No es válido
    // pactar un aviso menor a 2 meses en Michoacán para vivienda: el art. 14 de la Ley
    // Inquilinaria da ese plazo como derecho irrenunciable del arrendatario (art. 2) — un
    // contrato que dijera "1 mes" ahí sería letra muerta frente al inquilino, y firmarlo
    // así sin advertirlo sería peor que no tener la cláusula. Donde esa ley no aplica
    // (Colima, o vivienda fuera de Michoacán) se pacta el mes de aviso solicitado.
    early_termination_clause: tenancyLaw?.tenantMayTerminate
      ? `<p class="clause"><span class="clause-number">Terminación anticipada por EL ARRENDATARIO.</span>
         EL ARRENDATARIO podrá dar por terminado este contrato antes de su vencimiento dando aviso por
         escrito a EL ARRENDADOR con ${tenancyLaw.tenantNoticeMonths} (dos) meses de anticipación, ante dos testigos,
         fedatario público o en jurisdicción voluntaria, en términos del artículo 14 de la ${tenancyLaw.name}, plazo que las partes no pueden acortar por
         tratarse de un derecho irrenunciable (art. 2). De no darse el aviso con la anticipación señalada,
         EL ARRENDATARIO resarcirá a EL ARRENDADOR con el importe de las rentas correspondientes al plazo
         de aviso omitido, quedando para ello el depósito en garantía a disposición de EL ARRENDADOR,
         además de los adeudos pendientes que en su caso existan.</p>`
      : `<p class="clause"><span class="clause-number">Terminación anticipada por EL ARRENDATARIO.</span>
         EL ARRENDATARIO podrá dar por terminado este contrato antes de su vencimiento dando aviso por
         escrito a EL ARRENDADOR con al menos un mes de anticipación. De no darse el aviso con la
         anticipación señalada, o de desocupar ${subject} sin cumplir con este requisito, el depósito en
         garantía entregado conforme a la cláusula de depósito quedará a disposición de EL ARRENDADOR como
         pena convencional, sin perjuicio de las demás acciones legales que correspondan.</p>`,

    // Cláusula fija de silencio nocturno, aparte de las reglas de convivencia (que el admin
    // puede personalizar por completo vía contract.convivanceRules): si el admin reemplaza
    // el texto de convivencia, este límite específico no debe desaparecer con él.
    noise_clause: `<p class="clause"><span class="clause-number">Silencio nocturno.</span>
      Sin perjuicio de las reglas de convivencia pactadas, EL ARRENDATARIO se obliga a guardar silencio a
      partir de las 23:00 y hasta las 07:00 horas, absteniéndose de música, ruido o cualquier actividad que
      perturbe el descanso de los vecinos u ocupantes colindantes durante ese horario.</p>`,
  };
};

let browserPromise = null;

// Se guarda la promesa, no la instancia, para que dos PDFs simultáneos no abran dos
// Chromium. Si se cae o no arranca se olvida, y el siguiente PDF lanza uno nuevo.
const getBrowser = () => {
  if (!browserPromise) {
    const launching = puppeteer.launch({
      executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });
    const forget = () => {
      if (browserPromise === launching) browserPromise = null;
    };
    browserPromise = launching;
    launching.then((browser) => browser.once('disconnected', forget), forget);
  }
  return browserPromise;
};

export const closeBrowser = async () => {
  if (!browserPromise) return;
  const browser = await browserPromise.catch(() => null);
  browserPromise = null;
  await browser?.close();
};

export const generatePdfBuffer = async (html) => {
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    await page.setContent(html, { waitUntil: 'networkidle0' });
    return await page.pdf({
      format: 'letter',
      printBackground: true,
      margin: { top: '20mm', bottom: '20mm', left: '18mm', right: '18mm' },
    });
  } finally {
    await page.close();
  }
};
