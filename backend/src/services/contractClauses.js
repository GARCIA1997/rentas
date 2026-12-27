// Cláusulas que cambian según la entidad, el tipo de inmueble o el mobiliario. Reciben datos
// ya resueltos por buildContractVariables y devuelven HTML; los datos capturados se escapan aquí.
import { escapeHtml } from '../utils/escapeHtml.js';
import { requiresSeparateFurnitureContract } from '../db/legalFramework.js';
import { RULES_VERSION, legalUrl } from '../db/legalPages.js';

const named = (title, text) => `<p class="clause"><span class="clause-number">${title}</span> ${text}</p>`;

const letteredList = (items) =>
  `<ul class="list">${items
    .map((item, i) => `<li>${String.fromCharCode(97 + i)}) ${item}${i === items.length - 1 ? '.' : ';'}</li>`)
    .join('')}</ul>`;

// Reparte renta y depósito entre la finca y los muebles, en centavos para que siempre sumen
// el total. El depósito se divide en la misma proporción: así, un depósito de un mes sigue
// siendo de un mes en cada contrato.
export const splitFurnitureAmounts = ({ monthlyRent, depositAmount, furnitureRent }) => {
  const rent = Math.round(Number(monthlyRent) * 100);
  const deposit = Math.round(Number(depositAmount) * 100);
  const furniture = Math.round(Number(furnitureRent ?? 0) * 100);
  const furnitureDeposit = rent > 0 ? Math.round((deposit * furniture) / rent) : 0;

  return {
    houseRent: (rent - furniture) / 100,
    furnitureRent: furniture / 100,
    houseDeposit: (deposit - furnitureDeposit) / 100,
    furnitureDeposit: furnitureDeposit / 100,
  };
};

export const propertyDescription = ({ bedrooms, bathrooms }, subject) => {
  const parts = [
    bedrooms > 0 && `${bedrooms} ${bedrooms === 1 ? 'recámara' : 'recámaras'}`,
    bathrooms > 0 && `${bathrooms} ${bathrooms === 1 ? 'baño' : 'baños'}`,
  ].filter(Boolean);
  return parts.length > 0 ? `${subject} consta de ${parts.join(' y ')}.` : '';
};

// La ley de Michoacán para vivienda limita las causas a su artículo 31: pactar la rescisión
// por un solo mes de atraso ahí no se sostiene. Fuera de ella se pacta con el código civil.
// Abre dentro del <p> de la plantilla y lo cierra, para poder seguir con una lista.
export const rescissionText = ({ jurisdiction, tenancyLaw, subject }) => {
  if (!tenancyLaw) {
    return `Son causas para que EL ARRENDADOR pida la rescisión de este contrato, además de las previstas en el
      artículo ${jurisdiction.citations.rescission} del ${jurisdiction.civilCode}, y con pérdida del depósito en
      garantía como pena convencional:</p>
      ${letteredList([
        'La falta de pago oportuno de una o más mensualidades de renta',
        `El uso de ${subject} para un fin distinto al convenido`,
        `Los daños causados a ${subject} por culpa o negligencia de EL ARRENDATARIO`,
        `La variación de la forma de ${subject} sin consentimiento expreso de EL ARRENDADOR`,
        'El subarrendamiento o la cesión no autorizados',
        `La introducción o el resguardo en ${subject} de armas de fuego, narcóticos o sustancias ilícitas, o su uso para actividades contrarias a la ley`,
        'El incumplimiento grave de cualquiera otra obligación pactada en este contrato',
      ])}`;
  }

  return `Conforme al artículo 31 de la ${tenancyLaw.name}, EL ARRENDADOR podrá pedir la rescisión cuando
    EL ARRENDATARIO incurra en cualquiera de las siguientes causas:</p>
    ${letteredList([
      'Dejar de pagar la renta de dos meses consecutivos',
      `Subarrendar ${subject} sin consentimiento por escrito de EL ARRENDADOR`,
      'Traspasar o ceder sus derechos sin ese consentimiento',
      `Usar ${subject} para un fin distinto al de casa habitación`,
      `Causar a ${subject} daños que no provengan del uso normal`,
      `Realizar obras que alteren sustancialmente ${subject}`,
      `Realizar en ${subject} prácticas ilícitas o alterar gravemente el entorno, en los términos de la fracción X`,
    ])}
    <p class="clause">En esos casos EL ARRENDADOR podrá aplicar el depósito en garantía a las rentas, los
    servicios y los daños pendientes y, como pena convencional, conservar el remanente. EL ARRENDADOR podrá
    también pedir la rescisión por las demás causas de ese artículo que no son imputables a EL ARRENDATARIO,
    como la ruina de la finca o la necesidad de habitarla, con el plazo y la indemnización que la ley señala y
    con devolución del depósito.</p>`;
};

// Al vencer el plazo: qué pasa si hay renovación automática y si no. La app hace lo mismo
// (rentas mes a mes hasta que se renueve o se cancele), así que se cambian juntas.
export const autoRenewalText = ({ autoRenewal, jurisdiction, subject }) => {
  const { citations, civilCode, rentIncreaseCap, extensionText } = jurisdiction;
  if (autoRenewal) {
    return `Si al concluir la vigencia no se ha firmado una renovación, el arrendamiento continuará mes a mes con
      la misma renta y el mismo día de pago, hasta que se firme la renovación o cualquiera de las partes lo dé por
      terminado mediante aviso por escrito con dos meses de anticipación, conforme al artículo
      ${citations.indefiniteTerm} del ${civilCode}.`;
  }
  return `En esa fecha EL ARRENDATARIO deberá desocupar y entregar ${subject}. El contrato no se prorroga de forma
    automática; para continuar se requiere un nuevo contrato por escrito. Queda a salvo el derecho de
    EL ARRENDATARIO: si está al corriente en la renta, ${extensionText(citations.extension)} del ${civilCode},
    con un incremento de hasta el ${rentIncreaseCap.percent}%.`;
};

export const rentIncreaseText = ({ jurisdiction, tenancyLaw }) =>
  tenancyLaw
    ? `La renta no cambiará durante la vigencia pactada; después sólo podrá incrementarse una vez al año y hasta
       en un ${jurisdiction.rentIncreaseCap.percent}% del monto anterior (art. ${jurisdiction.rentIncreaseCap.tenancy}
       de la ${tenancyLaw.name}).`
    : 'La renta no cambiará durante la vigencia pactada.';

export const renewalPreferenceText = ({ tenancyLaw, subject }) =>
  tenancyLaw
    ? `Si EL ARRENDATARIO está al corriente en el pago de la renta, ha respondido por los daños que haya causado y
       ha dado a ${subject} el uso convenido, tendrá preferencia sobre cualquier otro interesado para un nuevo
       arrendamiento (art. 8 de la ${tenancyLaw.name}). Para facilitar la renovación procurará manifestar su
       interés con 30 días naturales de anticipación al vencimiento.`
    : `Si EL ARRENDATARIO se encuentra al corriente en el pago de la renta y ha cumplido las obligaciones de este
       contrato, gozará de preferencia para celebrar un nuevo contrato sobre ${subject} en igualdad de condiciones
       frente a terceros, siempre que lo manifieste con al menos 30 días naturales de anticipación al vencimiento y
       que ambas partes convengan los nuevos términos.`;

const legalLink = () => {
  const url = escapeHtml(legalUrl());
  return `<a href="${url}" style="color:inherit">${url}</a>`;
};

export const generalRulesClause = () =>
  named(
    'Reglas generales.',
    `Las Reglas Generales de Arrendamiento, versión ${RULES_VERSION}, publicadas en ${legalLink()}, forman
     parte de este contrato, y EL ARRENDATARIO manifiesta haberlas leído antes de firmar. Si difieren de este
     contrato o de la ley, prevalecen el contrato y la ley. Las versiones posteriores no modifican este contrato.`
  );

// Aviso de privacidad simplificado (LFPDPPP, arts. 15 y 16) más la autorización de WhatsApp,
// que es opcional y por eso se marca a mano al firmar.
export const personalDataClause = (legalProfile) => {
  const responsible = legalProfile
    ? `<strong>${escapeHtml(legalProfile.responsibleName)}</strong>, con domicilio en
       ${escapeHtml(legalProfile.address)}, es responsable del tratamiento de los datos personales de
       EL ARRENDATARIO y los usa`
    : 'EL ARRENDADOR es responsable del tratamiento de los datos personales de EL ARRENDATARIO y los usa';

  return `${named(
    'Datos personales.',
    `${responsible} para verificar su identidad, celebrar y cumplir este contrato, cobrar la renta y atender
     reportes. El aviso de privacidad integral, con los medios para ejercer los derechos de acceso, rectificación,
     cancelación y oposición, está en ${legalLink()}.`
  )}
  <p class="clause">Avisos por WhatsApp (recibos, recordatorios de pago, contrato y reportes):
    <strong>(&nbsp;&nbsp;&nbsp;) Sí autorizo &nbsp;&nbsp; (&nbsp;&nbsp;&nbsp;) No autorizo.</strong>
    Esta autorización no condiciona el arrendamiento y puede retirarse en cualquier momento.</p>`;
};

const signatures = (landlord, tenant) => `
  <div class="signatures">
    <div class="signature-block"><div class="signature-line">${escapeHtml(landlord)}<br>Arrendador</div></div>
    <div class="signature-block"><div class="signature-line">${escapeHtml(tenant)}<br>Arrendatario</div></div>
  </div>`;

const inventoryTable = (inventory, formatCurrency) => `
  <table class="annex-table">
    <thead><tr><th>#</th><th>Artículo</th><th>Cant.</th><th>Estado</th><th>Valor c/u</th><th>Observaciones</th></tr></thead>
    <tbody>${inventory
      .map(
        ({ name, quantity, condition, value, notes }, i) =>
          `<tr><td>${i + 1}</td><td>${escapeHtml(name)}</td><td>${escapeHtml(quantity ?? 1)}</td>
           <td>${escapeHtml(condition ?? '')}</td><td>${value ? formatCurrency(value) : ''}</td>
           <td>${escapeHtml(notes ?? '')}</td></tr>`
      )
      .join('')}</tbody>
  </table>`;

const careText = ({ jurisdiction }) =>
  `EL ARRENDATARIO usará los muebles conforme a su naturaleza, hará por su cuenta las pequeñas reparaciones que exija
   su uso y los devolverá en el estado en que los recibió, salvo el deterioro normal. La pérdida o el deterioro se
   presumen a su cargo si no prueba que ocurrieron sin su culpa (art. ${jurisdiction.citations.furnitureLoss} del
   ${jurisdiction.civilCode}); en ese caso cubrirá la reparación o el valor del bien, considerando su desgaste.
   No podrá venderlos, prestarlos ni sacarlos de EL INMUEBLE sin permiso por escrito.`;

// En Michoacán los muebles de una vivienda van en contrato por separado (Ley Inquilinaria,
// art. 13); en Colima basta una cláusula con su anexo.
export const buildFurnitureTexts = ({ contract, jurisdiction, landlord, formatCurrency, formatDate, signatureDate }) => {
  if (!contract.isFurnished) return { furniture_clause: '', furniture_annex: '' };

  const inventory = contract.inventory ?? [];
  const tenant = contract.tenant.fullName;
  const { property } = contract;
  const { furnitureRent, furnitureDeposit } = splitFurnitureAmounts(contract);
  const { citations, civilCode } = jurisdiction;

  if (!requiresSeparateFurnitureContract(jurisdiction, property.propertyType)) {
    const share =
      furnitureRent > 0
        ? ` De la renta mensual pactada, ${formatCurrency(furnitureRent)} corresponden al uso de los muebles.`
        : '';
    return {
      furniture_clause: named(
        'Mobiliario.',
        `EL INMUEBLE se arrienda amueblado, con los bienes que se detallan en el Anexo A, que firmado por ambas partes
         forma parte de este contrato.${share} El arrendamiento de los muebles dura lo mismo que el de EL INMUEBLE
         (art. ${citations.furnishedTerm} del ${civilCode}). ${careText({ jurisdiction })}`
      ),
      furniture_annex: `
        <section class="new-document">
          <h2>Anexo A. Inventario del mobiliario</h2>
          <p class="clause">Muebles y enseres que EL ARRENDATARIO recibe en ${escapeHtml(property.name)},
          ${escapeHtml(property.address)}, ${escapeHtml(property.city)}, junto con el contrato de arrendamiento de
          fecha ${signatureDate}. Ambas partes revisaron su cantidad y estado.</p>
          ${inventoryTable(inventory, formatCurrency)}
          ${signatures(landlord, tenant)}
        </section>`,
    };
  }

  const total = formatCurrency(contract.monthlyRent);
  return {
    furniture_clause: named(
      'Mobiliario.',
      `EL INMUEBLE se entrega amueblado. Conforme al artículo 13 de la ${jurisdiction.tenancyLaw.name}, los muebles se
       arriendan en contrato por separado, que las partes firman en este mismo acto y tiene la misma vigencia. La renta
       de este contrato no incluye la de los muebles; ambas suman ${total} al mes y se pagan juntas.`
    ),
    furniture_annex: `
      <section class="new-document">
        <div class="doc-header"><div>
          <h1>Contrato de Arrendamiento de Bienes Muebles</h1>
          <p class="subtitle">${escapeHtml(property.city)} · Expedido el ${signatureDate}</p>
        </div></div>
        <p class="clause">Contrato que celebran <strong>${escapeHtml(landlord)}</strong>, "EL ARRENDADOR", y
        <strong>${escapeHtml(tenant)}</strong>, "EL ARRENDATARIO", respecto de los muebles que se encuentran en
        ${escapeHtml(property.address)}, ${escapeHtml(property.city)}, C.P. ${escapeHtml(property.postalCode)}, en
        adelante "EL INMUEBLE". Se celebra por separado del arrendamiento de la vivienda, conforme al artículo 13 de la
        ${jurisdiction.tenancyLaw.name}, y se rige por los artículos ${citations.furnitureRange} del ${civilCode}.</p>
        ${named('PRIMERA. Objeto.', 'EL ARRENDADOR concede a EL ARRENDATARIO el uso de los siguientes muebles, cuya cantidad y estado revisaron ambas partes:')}
        ${inventoryTable(inventory, formatCurrency)}
        ${named(
          'SEGUNDA. Vigencia.',
          `Inicia el ${formatDate(contract.startDate)} y concluye el ${formatDate(contract.endDate)}, igual que el
           arrendamiento de EL INMUEBLE. Si éste continúa, se renueva o termina antes, este contrato sigue la misma suerte.`
        )}
        ${named(
          'TERCERA. Renta y depósito.',
          `La renta de los muebles es de <strong>${formatCurrency(furnitureRent)}</strong> al mes, pagadera el día
           ${escapeHtml(contract.paymentDay)} junto con la de EL INMUEBLE.${
             furnitureDeposit > 0
               ? ` EL ARRENDATARIO entrega ${formatCurrency(furnitureDeposit)} como depósito en garantía de los muebles,
                  que se devuelve en los mismos términos que el de EL INMUEBLE.`
               : ''
           }`
        )}
        ${named('CUARTA. Uso, conservación y devolución.', careText({ jurisdiction }))}
        ${named('QUINTA. Jurisdicción.', `Las partes se someten a los tribunales del fuero común del lugar donde se ubica EL INMUEBLE, en el Estado de ${jurisdiction.state}.`)}
        <p class="clause">Leído por ambas partes, lo firman por duplicado en ${escapeHtml(property.city)}, a ${signatureDate}.</p>
        ${signatures(landlord, tenant)}
      </section>`,
  };
};
