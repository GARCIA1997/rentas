import dotenv from 'dotenv';
import crypto from 'crypto';
import path from 'path';
import { setTimeout as sleep } from 'timers/promises';
import { prisma } from './db/prisma.js';
import { closeBrowser } from './services/pdfService.js';
import { createBaileysProvider } from './whatsapp/baileysProvider.js';
import * as outbox from './whatsapp/outbox.js';
import { acquireLease, releaseLease, takeCommand, updateSession } from './whatsapp/session.js';
import { runOnce } from './whatsapp/worker.js';

dotenv.config();

// Proceso aparte de la API: si WhatsApp o Chromium fallan aquí, la app sigue cobrando.
const CONTROL_MS = 3_000;
const workerId = crypto.randomUUID();
const stopping = new AbortController();

const report = (label) => (err) => console.error(`WhatsApp: ${label}:`, err);

// En fila: un estado viejo no debe pisar al más reciente por llegar tarde a la base.
let stateWrites = Promise.resolve();
const saveState = (state) => {
  stateWrites = stateWrites.then(() => updateSession(state)).catch(report('no se pudo guardar el estado'));
  return stateWrites;
};

const provider = createBaileysProvider({
  sessionDir: process.env.WHATSAPP_SESSION_DIR || path.join(process.cwd(), 'whatsapp-session'),
  onState: saveState,
  onReceipt: (id, status) => outbox.applyReceipt(id, status).catch(report('no se pudo guardar el acuse')),
  onOptOut: outbox.optOutByPhone,
  findSentText: outbox.findSentText,
});

const wait = (ms) => sleep(ms, undefined, { signal: stopping.signal }).catch(() => {});

const waitForLease = async () => {
  while (!stopping.signal.aborted && !(await acquireLease(workerId))) await wait(CONTROL_MS);
};

// Latido y órdenes del admin (vincular / desvincular).
const controlLoop = async () => {
  while (!stopping.signal.aborted) {
    if (!(await acquireLease(workerId))) throw new Error('otro worker tomó el número');
    const order = await takeCommand();
    if (order?.command === 'LINK') await provider.link(order.phone);
    if (order?.command === 'UNLINK') await provider.unlink();
    await wait(CONTROL_MS);
  }
};

const sendLoop = async () => {
  while (!stopping.signal.aborted) {
    const { waitMs } = await runOnce(provider);
    await wait(waitMs);
  }
};

const main = async () => {
  await waitForLease();
  if (!stopping.signal.aborted) {
    await outbox.flagInterrupted();
    await provider.start();
    console.log('📲 Worker de WhatsApp listo');
    // Si un ciclo falla se detiene el otro y el proceso termina; Docker lo reinicia limpio.
    await Promise.all([controlLoop(), sendLoop()].map((loop) => loop.finally(() => stopping.abort())));
  }
};

const shutdown = () => stopping.abort();
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

main()
  .catch((err) => {
    report('el worker se detuvo')(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await provider.stop().catch(report('al cerrar la conexión'));
    await closeBrowser().catch(() => {});
    await releaseLease(workerId).catch(() => {});
    await prisma.$disconnect();
    process.exit();
  });
