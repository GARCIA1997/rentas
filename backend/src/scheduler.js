import cron from 'node-cron';
import { expireFinishedContracts } from './services/contractService.js';
import { sendPaymentReminders } from './services/paymentReminderService.js';
import { queueDailyNotices } from './services/whatsappNoticeService.js';

// Corre una vez al día, hora de México (fija — Michoacán y Colima abolieron el horario
// de verano). 9am es horario razonable para que un push no llegue de madrugada.
const PAYMENT_REMINDER_CRON = '0 9 * * *';

// Poco después de medianoche, para que el tablero ya amanezca con los contratos cerrados.
const CONTRACT_EXPIRY_CRON = '10 0 * * *';

export const startScheduler = () => {
  cron.schedule(
    CONTRACT_EXPIRY_CRON,
    async () => {
      try {
        console.log(`Contratos expirados: ${await expireFinishedContracts()}.`);
      } catch (err) {
        console.error('Error cerrando contratos vencidos:', err);
      }
    },
    { timezone: 'America/Mexico_City' }
  );

  cron.schedule(
    PAYMENT_REMINDER_CRON,
    async () => {
      try {
        const result = await sendPaymentReminders();
        console.log(`Recordatorios de pago enviados: ${result.upcomingSent} próximos, ${result.overdueSent} vencidos.`);
      } catch (err) {
        console.error('Error enviando recordatorios de pago:', err);
      }
      // Aparte, para que un fallo del push no deje sin salir los avisos por WhatsApp.
      try {
        console.log(`Avisos por WhatsApp encolados: ${await queueDailyNotices()}.`);
      } catch (err) {
        console.error('Error encolando avisos por WhatsApp:', err);
      }
    },
    { timezone: 'America/Mexico_City' }
  );
};
