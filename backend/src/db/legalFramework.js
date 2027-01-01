// Marco legal aplicable al arrendamiento según la entidad donde se ubica el inmueble.
//
// El arrendamiento es materia local en México: lo rige el Código Civil de cada estado y,
// en Michoacán, además una Ley Inquilinaria especial para vivienda. Aquí se resuelve la
// entidad a partir de `property.city` y se arma el fundamento, la jurisdicción y las
// restricciones de orden público que la app debe respetar.
//
// FUENTES, consultadas el 27 de diciembre de 2026 en los sitios de cada Congreso:
//   · Ley Inquilinaria del Estado de Michoacán, última reforma P.O. 29-dic-2016 —
//     http://congresomich.gob.mx/file/LEY-INQUILINARIA-DEL-ESTADO-REF-29-DIC-2016.pdf
//     Leída completa. La reforma del 9-nov-2010 cambió casi todo lo que importa aquí:
//     art. 4 (tope de 10%), 14 (aviso de ambas partes), 31 (dos rentas consecutivas) y
//     derogó el 16 (prohibición de fiador). No usar la versión de 1986 que circula en
//     ordenjuridico.gob.mx y justia: está superada.
//   · Código Civil para el Estado de Michoacán de Ocampo, reforma P.O. 26-sep-2022 —
//     http://congresomich.gob.mx/file/CODIGO-CIVIL-REF-26-DE-SEPT-2022.pdf
//     Arrendamiento: arts. 1559 a 1657.
//   · Código Civil para el Estado de Colima, reforma P.O. 17-may-2025 —
//     https://congresocol.gob.mx/web/Sistema/uploads/LegislacionEstatal/Codigos/codigo_civil_17mayo2025.pdf
//     Arrendamiento: arts. 2288 a 2386 Bis. Los arts. 2338 a 2369 (fincas urbanas, muebles
//     y tiempo indeterminado) se leyeron en la edición de 2008: el visor no cargó esas
//     páginas de la de 2025. Cotejarlos en la revisión del abogado.
//
// FIRMA ELECTRÓNICA, consultada el 1 de enero de 2027:
//   · Colima: Código Civil, arts. 1702 (propuesta y aceptación por medios electrónicos sin pacto
//     previo) y 1725 Bis (la firma que exige la ley se cumple con un mensaje de datos atribuible a las
//     partes y consultable después). Leídos en leyes-mx.com, no en el sitio del Congreso.
//   · Michoacán: sin confirmar. No se pudo leer esa parte de su Código Civil, así que ni el contrato
//     ni la app citan un artículo y se le avisa al administrador.
//
// En trámite, sin aprobar a esa fecha: iniciativas de 2026 en Michoacán para limitar el
// incremento a la inflación y para acelerar los juicios. La ley de rentas de la Ciudad de
// México (dic-2026) no aplica en estas entidades.

const MICHOACAN = {
  key: 'MICHOACAN',
  state: 'Michoacán de Ocampo',
  civilCode: 'Código Civil para el Estado de Michoacán de Ocampo',
  // Ley especial de vivienda. Es de orden público e irrenunciable (art. 2).
  tenancyLaw: {
    name: 'Ley Inquilinaria del Estado de Michoacán',
    appliesTo: 'HOUSE', // art. 1
    maxDepositMonths: 1, // art. 15
    // Art. 14: un año forzoso para el arrendador y potestativo para el arrendatario, que se
    // va avisando con dos meses ante dos testigos, fedatario o jurisdicción voluntaria.
    minTermMonths: 12,
    tenantMayTerminate: true,
    tenantNoticeMonths: 2,
  },
  electronicSignature: null, // sin confirmar; ver el encabezado
  // Con qué incremento topa la renta al prorrogar o renovar.
  rentIncreaseCap: { percent: 10, civil: '1646', tenancy: '4' },
  citations: {
    range: '1559 a 1657',
    definition: '1559',
    landlordDuties: '1572',
    tenantDuties: '1585',
    sublease: '1641',
    rescission: '1650',
    extension: '1646',
    indefiniteTerm: '1639',
    furnishedTerm: '1626',
    furnitureRange: '1620 a 1638',
    furnitureLoss: '1629',
  },
  extensionText: (article) =>
    `durante los treinta días anteriores al vencimiento podrá pedir una prórroga de hasta tres años, en los términos y con las excepciones del artículo ${article}`,
};

const COLIMA = {
  key: 'COLIMA',
  state: 'Colima',
  civilCode: 'Código Civil para el Estado de Colima',
  tenancyLaw: null,
  electronicSignature: '1702 y 1725 Bis',
  rentIncreaseCap: { percent: 10, civil: '2375' },
  citations: {
    range: '2288 a 2386 Bis',
    definition: '2288',
    landlordDuties: '2302',
    tenantDuties: '2315',
    sublease: '2370',
    rescission: '2379',
    extension: '2375',
    indefiniteTerm: '2368',
    furnishedTerm: '2355',
    furnitureRange: '2349 a 2367',
    furnitureLoss: '2358',
  },
  extensionText: (article) =>
    `podrá pedir, antes del vencimiento, una prórroga de hasta un año, en los términos y con las excepciones del artículo ${article}`,
};

const DEFAULT_JURISDICTION = MICHOACAN;

// Mapea la ciudad registrada en la propiedad a su entidad federativa.
const CITY_MATCHERS = [
  { pattern: /coahuayana/i, jurisdiction: MICHOACAN },
  { pattern: /michoac/i, jurisdiction: MICHOACAN },
  { pattern: /villa de [aá]lvarez|colima|manzanillo|comala|tecom[aá]n/i, jurisdiction: COLIMA },
];

export const resolveJurisdiction = (city = '') => {
  const match = CITY_MATCHERS.find(({ pattern }) => pattern.test(city));
  return match ? match.jurisdiction : DEFAULT_JURISDICTION;
};

// ¿Aplica la ley inquilinaria especial a este inmueble? Sólo vivienda, y sólo donde exista.
export const resolveTenancyLaw = (jurisdiction, propertyType) => {
  const law = jurisdiction.tenancyLaw;
  return law && law.appliesTo === propertyType ? law : null;
};

/** Fundamento que imprime la hoja de firmas; null donde no se ha confirmado. */
export const electronicSignatureBasis = (jurisdiction) =>
  jurisdiction.electronicSignature && `${jurisdiction.civilCode}, artículos ${jurisdiction.electronicSignature}`;

// Plazo máximo legal del arrendamiento según el destino del inmueble: 10 años habitación,
// 15 comercio, 20 industria. Regla idéntica en el CCF (2398) y en Colima (2288).
export const maxLegalTermYears = (propertyType) => (propertyType === 'LOCAL' ? 15 : 10);

// Art. 13 de la Ley Inquilinaria: en una vivienda amueblada la ley sólo rige la finca, y el
// arrendamiento de los muebles debe ser objeto de contrato por separado.
export const requiresSeparateFurnitureContract = (jurisdiction, propertyType) =>
  Boolean(resolveTenancyLaw(jurisdiction, propertyType));

// Revisa los puntos que se pueden comprobar solos. Devuelve avisos legibles; vacío significa
// que no encontró nada, no que un abogado lo haya aprobado.
export const checkStatutoryCompliance = ({
  city,
  propertyType,
  monthlyRent,
  depositAmount,
  durationMonths,
  isFurnished = false,
  furnitureRent,
  previousRent,
}) => {
  const jurisdiction = resolveJurisdiction(city);
  const law = resolveTenancyLaw(jurisdiction, propertyType);
  const issues = [];

  const maxYears = maxLegalTermYears(propertyType);
  if (durationMonths > maxYears * 12) {
    issues.push(
      `La duración rebasa el máximo de ${maxYears} años que fija el ${jurisdiction.civilCode} (art. ${jurisdiction.citations.definition}).`
    );
  }

  if (Number(previousRent) > 0) {
    const { percent, civil, tenancy } = jurisdiction.rentIncreaseCap;
    const increase = (Number(monthlyRent) / Number(previousRent) - 1) * 100;
    if (increase > percent + 0.005) {
      const source = law ? `${law.name} (art. ${tenancy})` : `${jurisdiction.civilCode} (art. ${civil}), si es una prórroga`;
      issues.push(`La renta sube ${increase.toFixed(1)}% respecto al contrato anterior. El tope es ${percent}%: ${source}.`);
    }
  }

  if (!law) return issues;

  const depositMonths = Number(monthlyRent) > 0 ? Number(depositAmount) / Number(monthlyRent) : 0;
  if (depositMonths > law.maxDepositMonths) {
    issues.push(
      `El depósito equivale a ${depositMonths.toFixed(1)} meses de renta. La ${law.name} (art. 15) prohíbe exigir más de ${law.maxDepositMonths} mes de depósito en garantía para vivienda.`
    );
  }

  if (durationMonths < law.minTermMonths) {
    issues.push(
      `La duración de ${durationMonths} meses es menor al mínimo de ${law.minTermMonths} meses que fija la ${law.name} (art. 14) para arrendamiento de vivienda.`
    );
  }

  // Art. 3: con más de seis años la inscripción deja de ser opcional.
  if (durationMonths > 72) {
    issues.push(
      `Por durar más de seis años, el contrato debe inscribirse en el Registro Público de la Propiedad: ${law.name} (art. 3).`
    );
  }

  if (isFurnished && !(Number(furnitureRent) > 0)) {
    issues.push(
      `Falta indicar qué parte de la renta corresponde a los muebles. La ${law.name} (art. 13) pide que se arrienden en un contrato por separado.`
    );
  }

  return issues;
};

export const buildLegalBasisText = (jurisdiction, propertyType, { isFurnished = false } = {}) => {
  const destino = propertyType === 'LOCAL' ? 'al comercio' : 'a habitación';
  const law = resolveTenancyLaw(jurisdiction, propertyType);
  const cites = jurisdiction.citations;

  const furnitureCite = isFurnished ? `, y ${cites.furnitureRange} arrendamiento de muebles` : '';
  const tenancyCite = law
    ? ` Por tratarse de un inmueble destinado a habitación, resulta aplicable de manera preferente la
       <strong>${law.name}</strong>, cuyas disposiciones son de orden público y sus beneficios
       irrenunciables (art. 2), en particular las relativas a contenido del contrato (art. 3), incremento de
       la renta (art. 4), recibos (art. 10)${isFurnished ? ', vivienda amueblada (art. 13)' : ''}, duración
       mínima (art. 14), depósito en garantía (art. 15), derecho al tanto (art. 17), entrega y devolución
       (art. 19) y causas de rescisión (art. 31).`
    : '';

  return `El presente contrato se rige por las disposiciones en materia de arrendamiento del
    <strong>${jurisdiction.civilCode}</strong> (arts. ${cites.range}; en particular ${cites.definition} objeto y
    plazos, ${cites.landlordDuties} obligaciones del arrendador, ${cites.tenantDuties} obligaciones del
    arrendatario, ${cites.sublease} subarriendo, ${cites.extension} prórroga y ${cites.rescission} causas de
    rescisión${furnitureCite}). Se hace constar que el plazo pactado no puede exceder el máximo legal de
    ${maxLegalTermYears(propertyType)} años aplicable a las fincas destinadas ${destino}.${tenancyCite}`;
};

export const buildJurisdictionText = (jurisdiction, propertyType) => {
  const law = resolveTenancyLaw(jurisdiction, propertyType);
  const laws = law ? `la ${law.name} y el ${jurisdiction.civilCode}` : `el ${jurisdiction.civilCode}`;

  return `Para la interpretación, ejecución y cumplimiento del presente contrato, las partes se someten
   expresamente a lo dispuesto por ${laws} y a la competencia de los tribunales del fuero común del lugar
   de ubicación del bien arrendado, en el Estado de ${jurisdiction.state}. Las estipulaciones de este
   contrato que resulten contrarias a disposiciones de orden público se tendrán por no puestas,
   prevaleciendo la norma legal.`;
};
