import type { Metadata } from 'next';
import { LegalPage, List, Section } from '@/components/legal/LegalText';
import { ResponsibleDetails } from '@/components/legal/ResponsibleDetails';
import { PRIVACY_DATE } from '@/lib/legal/version';

export const metadata: Metadata = { title: 'Aviso de privacidad - KsaRed' };

// Contenido que pide el art. 15 de la Ley Federal de Protección de Datos Personales en
// Posesión de los Particulares (DOF 20-mar-2025, reforma del 14-nov-2025). Si la app empieza a
// guardar o compartir otro dato, este texto cambia en el mismo PR.
export default function PrivacyPage() {
  return (
    <LegalPage title="Aviso de privacidad" date={PRIVACY_DATE}>
      <Section title="Quién es responsable de tus datos">
        <ResponsibleDetails />
      </Section>

      <Section title="Qué datos usamos">
        <List
          items={[
            'Identificación: nombre, fecha de nacimiento, CURP, clave de elector, domicilio y fotos del frente y reverso de tu INE.',
            'Contacto: teléfono y correo.',
            'Renta: contratos, incluido el firmado y escaneado, pagos, saldos, recibos y los comprobantes que subes, que pueden mostrar datos de tu cuenta bancaria.',
            'Firma electrónica, si firmas así tu contrato: el trazo de tu firma, el teléfono que confirmaste, la fecha y hora, tu dirección IP y el tipo de dispositivo y navegador.',
            'Si representas al arrendador: nombre, cargo, identificación, contacto y, si decides guardarla, tu firma.',
            'Uso del inmueble: reportes, mensajes y fotos del estado de la vivienda y sus muebles.',
            'Tu cuenta: contraseña cifrada y, si activas las notificaciones, el identificador que asigna tu navegador.',
            'Bitácora: quién hizo cada operación delicada, como registrar un pago o cancelar un contrato, y cuándo.',
          ]}
        />
        <p>
          No pedimos datos sensibles, como salud, religión o afiliación política. Los datos se leen de la foto de tu INE en el mismo dispositivo que la
          toma, sin enviarla a otro servicio.
        </p>
      </Section>

      <Section title="Para qué los usamos">
        <p>Son necesarios para rentarte:</p>
        <List
          items={[
            'Verificar tu identidad y elaborar tu contrato.',
            'Comprobar quién firmó el contrato y que no cambió después, si usas la firma electrónica.',
            'Registrar y cobrar la renta, y entregarte recibos.',
            'Atender reportes de mantenimiento y documentar la entrega y devolución del inmueble.',
            'Cumplir obligaciones legales y atender aclaraciones o juicios.',
          ]}
        />
        <p>Son opcionales, y si no los autorizas no afectan tu renta:</p>
        <List items={['Enviarte recibos, recordatorios y avisos de tu contrato por WhatsApp.', 'Mandarte notificaciones a tu teléfono.']} />
        <p>No usamos tus datos para publicidad ni los vendemos.</p>
      </Section>

      <Section title="Con quién se comparten">
        <p>Estos proveedores los tratan sólo para dar el servicio:</p>
        <List
          items={[
            'El que aloja la aplicación y su base de datos.',
            'WhatsApp, si autorizaste los avisos o pediste un código para firmar: recibe tu número, el mensaje y el documento adjunto.',
            'El servicio de notificaciones de tu navegador, si las activaste.',
          ]}
        />
        <p>
          Fuera de eso, sólo se entregan cuando la ley lo permite sin tu consentimiento, por ejemplo a una autoridad que lo requiera o para defender un
          derecho en un juicio sobre la renta.
        </p>
      </Section>

      <Section title="Cuánto tiempo los guardamos">
        <p>
          Las fotos de tu INE se guardan hasta 12 meses después de que termina tu último contrato. Si entonces tienes pagos pendientes, se conservan
          hasta que se liquiden.
        </p>
        <p>
          El contrato con la prueba de sus firmas, los pagos y los recibos se conservan mientras lo exijan las obligaciones fiscales y los plazos legales para reclamar. Después se
          eliminan.
        </p>
      </Section>

      <Section title="Cómo limitar su uso">
        <p>
          Para dejar de recibir WhatsApp, responde BAJA o avisa al responsable. Las notificaciones se apagan en Ajustes. También puedes pedir que se limite cualquier uso que
          no sea necesario para tu renta.
        </p>
      </Section>

      <Section title="Tus derechos ARCO">
        <p>
          Puedes pedir acceso a tus datos, corregirlos, cancelarlos u oponerte a su uso, y revocar tu consentimiento. Es gratis. Escribe al correo del
          responsable con:
        </p>
        <List
          items={[
            'Tu nombre y un medio para responderte.',
            'Un documento que acredite tu identidad o la de tu representante.',
            'El derecho que quieres ejercer y los datos a los que se refiere.',
            'Si pides una corrección, el cambio y el documento que lo respalda.',
          ]}
        />
        <p>
          Recibirás respuesta en un máximo de 20 días hábiles y, si procede, se aplicará en los 15 días hábiles siguientes. Algunos datos no se pueden
          cancelar mientras tu contrato esté vigente o la ley obligue a conservarlos.
        </p>
        <p>
          Si no estás conforme con la respuesta, puedes acudir a la Secretaría Anticorrupción y Buen Gobierno dentro de los 15 días hábiles siguientes.
        </p>
      </Section>

      <Section title="Cómo los protegemos">
        <p>
          La conexión va cifrada, tu contraseña se guarda de forma que no se puede leer, y sólo los administradores ven tu identificación y tus
          comprobantes. Si ocurre una vulneración que afecte tus derechos, te avisaremos de inmediato.
        </p>
      </Section>

      <Section title="Cambios a este aviso">
        <p>Las versiones nuevas se publican en esta página con su fecha.</p>
      </Section>
    </LegalPage>
  );
}
