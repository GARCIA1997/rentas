import type { LegalSection } from './rules';

export const TERMS_DATE = '2027-01-02';

export const TERMS: LegalSection[] = [
  {
    title: 'Qué es KsaRed',
    paragraphs: [
      'KsaRed es la aplicación con la que el administrador de las propiedades lleva sus contratos, pagos y reportes. Los inquilinos con cuenta consultan ahí su información.',
      'Estos términos regulan el uso de la aplicación. La renta se rige por el contrato firmado y por las Reglas Generales de Arrendamiento que éste cita.',
    ],
  },
  {
    title: 'Tu cuenta',
    paragraphs: [
      'Las cuentas se crean sólo con una invitación del administrador, que es personal, sirve una vez y vence.',
      'Cuida tu contraseña y no la compartas. Si crees que alguien más entró a tu cuenta, avisa al administrador de inmediato.',
      'Los datos que captures deben ser verdaderos y tuyos, o de alguien que te autorizó a darlos.',
    ],
  },
  {
    title: 'Uso permitido',
    paragraphs: [
      'Usa la aplicación sólo para tu renta. No intentes entrar a información de otras personas, alterar registros ni afectar el servicio.',
      'En los reportes y comprobantes no subas contenido ilícito ni datos de terceros que no hagan falta.',
    ],
  },
  {
    title: 'Pagos y documentos',
    paragraphs: [
      'La aplicación registra pagos, pero no cobra ni guarda tarjetas. Un comprobante que subes queda en revisión hasta que el administrador lo confirma.',
      'Los montos y fechas que muestra son informativos. Si difieren del contrato firmado, vale el contrato. Avisa si encuentras un error para corregirlo.',
    ],
  },
  {
    title: 'Firma electrónica',
    paragraphs: [
      'Puedes firmar tu contrato desde el teléfono, con el enlace que te envía el administrador. Es opcional: siempre puedes pedir firmarlo en papel.',
      'Tu firma se confirma con un código que llega a tu WhatsApp. No lo compartas con nadie: quien lo tenga podría firmar por ti.',
      'Las dos partes reciben una copia con la hoja de firmas, que guarda los datos que comprueban quién firmó y qué documento.',
    ],
  },
  {
    title: 'Avisos por WhatsApp y notificaciones',
    paragraphs: [
      'Los recibos, recordatorios y avisos de tu contrato llegan por WhatsApp sólo si lo autorizas, por ejemplo al firmar tu contrato. Puedes salirte cuando quieras respondiendo BAJA o avisando al administrador.',
      'Las notificaciones del teléfono se activan y se apagan en Ajustes.',
    ],
  },
  {
    title: 'Disponibilidad',
    paragraphs: [
      'La aplicación puede interrumpirse por mantenimiento o fallas. Eso no cambia las fechas ni las obligaciones del contrato: si no puedes entrar, comunícate directamente con el administrador.',
    ],
  },
  {
    title: 'Datos personales',
    paragraphs: ['El Aviso de privacidad explica qué datos se usan, para qué y cómo ejercer tus derechos.'],
  },
  {
    title: 'Cambios y ley aplicable',
    paragraphs: [
      'Si estos términos cambian, se publica aquí la versión nueva con su fecha. Los cambios no modifican los contratos ya firmados.',
      'Se aplican las leyes mexicanas. Lo relativo a la renta se resuelve en los tribunales del estado donde está el inmueble.',
    ],
  },
];
