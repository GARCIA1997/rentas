export interface LegalSection {
  title: string;
  paragraphs: string[];
}

/** Reglas Generales de Arrendamiento por versión. Las publicadas no se modifican. */
export const RULES: Record<string, LegalSection[]> = {
  '2026-12-27': [
    {
      title: 'Para qué sirven',
      paragraphs: [
        'Son las reglas comunes a todas las rentas administradas con KsaRed. Lo particular de cada renta (precio, plazo, depósito, servicios, muebles, penalizaciones) está en su contrato.',
        'Si una regla difiere del contrato o de la ley, valen el contrato y la ley. A cada contrato se le aplica la versión de las reglas que cita, aunque después se publique otra.',
      ],
    },
    {
      title: 'Pago de la renta',
      paragraphs: [
        'La renta se paga por adelantado, a más tardar el día que marca el contrato y por el medio que indique el arrendador.',
        'Por cada pago se entrega un recibo. Puedes consultarlo y descargarlo desde tu cuenta.',
        'Si pagas por transferencia, puedes subir tu comprobante. El pago queda registrado cuando el administrador lo confirma.',
        'El recargo por atraso sólo se cobra si está pactado en el contrato, y se muestra como un cargo aparte.',
      ],
    },
    {
      title: 'Depósito en garantía',
      paragraphs: [
        'El depósito cubre daños y adeudos al terminar la renta. No es renta adelantada ni sirve para pagar el último mes.',
        'Se devuelve en el plazo que marca el contrato. Si hay descuentos, el arrendador entrega el desglose.',
      ],
    },
    {
      title: 'Cuidado del inmueble',
      paragraphs: [
        'El inquilino usa el inmueble sólo para lo que dice el contrato, lo mantiene limpio y hace las reparaciones menores que exige el uso diario.',
        'El arrendador se encarga de las reparaciones por desgaste estructural, vicios ocultos y fallas que no causó el inquilino.',
        'Las fugas, fallas o daños se avisan en un máximo de 48 horas, de preferencia con un reporte en la app, para que quede registro.',
        'No se hacen obras, perforaciones mayores ni cambios sin permiso por escrito.',
      ],
    },
    {
      title: 'Convivencia y seguridad',
      paragraphs: [
        'Se guarda silencio de 23:00 a 07:00 horas. El resto del día, el ruido debe ser moderado.',
        'El inquilino responde por las personas que viven con él o lo visitan.',
        'No se permiten armas, sustancias ilícitas ni actividades contrarias a la ley, ni guardar materiales inflamables o explosivos.',
        'El acceso, los pasillos y el estacionamiento se mantienen libres.',
      ],
    },
    {
      title: 'Subarriendo',
      paragraphs: ['No se puede subarrendar, prestar ni traspasar el inmueble, completo o por partes, sin permiso por escrito del arrendador. Esto incluye las rentas por plataformas de hospedaje.'],
    },
    {
      title: 'Visitas del arrendador',
      paragraphs: ['El arrendador puede revisar el inmueble avisando con al menos 24 horas, en día y hora hábiles. En una emergencia, como una fuga de gas o de agua, se coordina con el inquilino de inmediato.'],
    },
    {
      title: 'Viviendas amuebladas',
      paragraphs: [
        'Los muebles se entregan con un inventario firmado que indica cantidad y estado, y se devuelven igual, salvo el desgaste normal.',
        'No se pueden sacar del inmueble, prestar ni vender. Si algo se pierde o se daña, avísalo cuanto antes.',
      ],
    },
    {
      title: 'Terminación y entrega',
      paragraphs: [
        'Para terminar antes de tiempo se avisa por escrito, con la anticipación que fija el contrato. En viviendas de Michoacán son dos meses, por ley.',
        'El inmueble se entrega desocupado, limpio, con todas las llaves y con los servicios pagados.',
        'Si quieres renovar, dilo al menos 30 días antes de que termine el contrato.',
      ],
    },
    {
      title: 'Avisos',
      paragraphs: [
        'Los avisos importantes se hacen por escrito en el domicilio que señala el contrato. Los mensajes de la app, y los de WhatsApp si los autorizaste, sirven como recordatorio y no sustituyen los avisos que la ley pide por otro medio.',
      ],
    },
  ],
};
