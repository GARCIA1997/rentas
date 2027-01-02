import cron from 'node-cron';
import { processContractTerms } from './services/contractLifecycleService.js';
import { purgeExpiredInePhotos } from './services/ineRetentionService.js';
import { sendPaymentReminders } from './services/paymentReminderService.js';
import { queueDailyNotices } from './services/whatsappNoticeService.js';

// Corre una vez al día, hora de México (fija — Michoacán y Colima abolieron el horario
// de verano). 9am es horario razonable para que un push no llegue de madrugada.
const PAYMENT_REMINDER_CRON = '0 9 * * *';

// Poco después de medianoche, para que el tablero ya amanezca con los contratos cerrados.
const CONTRACT_TERMS_CRON = '10 0 * * *';

export const startScheduler = () => {
  cron.schedule(
    CONTRACT_TERMS_CRON,
    async () => {
      try {
        const { expired, extended } = await processContractTerms();
        console.log(`Contratos cerrados: ${expired}. Prorrogados: ${extended}.`);
      } catch (err) {
        console.error('Error revisando el término de los contratos:', err);
      }
      try {
        console.log(`Inquilinos con fotos del INE borradas por plazo: ${await purgeExpiredInePhotos()}.`);
      } catch (err) {
        console.error('Error borrando fotos del INE vencidas:', err);
      }
    },
    { timezone: 'America/Mexico_City' }
  );

  cron.schedule(
    PAYMENT_REMINDER_CRON,
    async () => {
      try {
        const result = await sendPaymentReminders();
        console.log(`Recordatorios de pago enviados: ${result.upcoming} próximos, ${result.due} del día, ${result.overdue} vencidos.`);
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
