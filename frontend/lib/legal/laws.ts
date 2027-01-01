export interface Law {
  name: string;
  /** Última reforma que se consultó. */
  updated: string;
  url: string;
}

export interface LawSection {
  title: string;
  intro: string;
  points: string[];
  laws: Law[];
}

// Las mismas fuentes y artículos que aplica backend/src/db/legalFramework.js: se cambian juntos.
const MICHOACAN_CIVIL_CODE: Law = {
  name: 'Código Civil para el Estado de Michoacán de Ocampo',
  updated: '2022-09-26',
  url: 'http://congresomich.gob.mx/file/CODIGO-CIVIL-REF-26-DE-SEPT-2022.pdf',
};

export const LAWS: LawSection[] = [
  {
    title: 'Vivienda en Michoacán',
    intro: 'La Ley Inquilinaria protege a quien renta una casa. El contrato no puede quitar estos derechos:',
    points: [
      'El contrato dura al menos un año. El inquilino puede terminarlo antes avisando con dos meses, ante dos testigos o un fedatario (art. 14).',
      'El depósito no puede pasar de un mes de renta (art. 15).',
      'La renta sube como máximo una vez al año y hasta 10% (art. 4).',
      'El arrendador debe entregar recibo de cada pago (art. 10).',
      'Quien está al corriente y cuidó la casa tiene preferencia para volver a rentarla (art. 8), y también para comprarla si se vende (art. 17).',
      'Por falta de pago, el arrendador puede pedir la rescisión cuando se deben dos mensualidades seguidas (art. 31).',
    ],
    laws: [
      {
        name: 'Ley Inquilinaria del Estado de Michoacán',
        updated: '2016-12-29',
        url: 'http://congresomich.gob.mx/file/LEY-INQUILINARIA-DEL-ESTADO-REF-29-DIC-2016.pdf',
      },
      MICHOACAN_CIVIL_CODE,
    ],
  },
  {
    title: 'Locales en Michoacán',
    intro: 'La Ley Inquilinaria no cubre los locales comerciales. Se rigen por el Código Civil del estado:',
    points: ['Las reglas del arrendamiento están en los artículos 1559 a 1657.'],
    laws: [MICHOACAN_CIVIL_CODE],
  },
  {
    title: 'Viviendas y locales en Colima',
    intro: 'Colima no tiene una ley especial de vivienda. Se aplica el Código Civil del estado:',
    points: [
      'Las reglas del arrendamiento están en los artículos 2288 a 2386 Bis.',
      'El contrato dura como máximo 10 años para vivienda y 15 para comercio (art. 2288).',
      'Antes del vencimiento, el inquilino puede pedir una prórroga de hasta un año, con las condiciones y excepciones del artículo 2375. En ella la renta sube hasta 10%.',
      'Un contrato se puede aceptar y firmar por medios electrónicos si la firma se puede atribuir a quien la hizo y el documento se puede consultar después (arts. 1702 y 1725 Bis).',
    ],
    laws: [
      {
        name: 'Código Civil para el Estado de Colima',
        updated: '2025-05-17',
        url: 'https://congresocol.gob.mx/web/Sistema/uploads/LegislacionEstatal/Codigos/codigo_civil_17mayo2025.pdf',
      },
    ],
  },
  {
    title: 'Datos personales',
    intro: 'En todo el país, el uso de tus datos se rige por una ley federal:',
    points: ['Puedes acceder a tus datos, corregirlos, cancelarlos y oponerte a su uso. El Aviso de privacidad explica cómo pedirlo.'],
    laws: [
      {
        name: 'Ley Federal de Protección de Datos Personales en Posesión de los Particulares',
        updated: '2025-11-14',
        url: 'https://www.diputados.gob.mx/LeyesBiblio/pdf/LFPDPPP.pdf',
      },
    ],
  },
];

export const LAWS_DATE = '2027-01-01';
