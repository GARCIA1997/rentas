import fs from 'fs/promises';
import path from 'path';
import pino from 'pino';
import makeWASocket, {
  defaultReconnectPolicy,
  DisconnectReason,
  extractMessageContent,
  generateMessageIDV2,
  isJidBroadcast,
  isJidGroup,
  isJidNewsletter,
  isPnUser,
  jidDecode,
  makeCacheableSignalKeyStore,
  useSqliteAuthState as openAuthState,
  WAMessageStatus,
} from 'baileys';
import { PermanentError } from './deliver.js';

// Único archivo que conoce Baileys. Cambiar de proveedor (p. ej. a WhatsApp Cloud API) es
// escribir otro con los mismos métodos: start, link, unlink, stop, isReady, newMessageId, send.

const RECEIPTS = {
  [WAMessageStatus.ERROR]: 'FAILED',
  [WAMessageStatus.SERVER_ACK]: 'SENT',
  [WAMessageStatus.DELIVERY_ACK]: 'DELIVERED',
  [WAMessageStatus.READ]: 'READ',
  [WAMessageStatus.PLAYED]: 'READ',
};

// Qué significa para el admin que la conexión se cierre sin reintento.
const closedState = (statusCode, { wasLinked, offeredCode }) => {
  if (statusCode === DisconnectReason.loggedOut) {
    return { status: 'LOGGED_OUT', lastError: 'WhatsApp cerró la sesión. Vincula el número otra vez.' };
  }
  if (statusCode === DisconnectReason.forbidden) {
    return { status: 'BLOCKED', lastError: 'WhatsApp rechazó el número; puede estar bloqueado.' };
  }
  if (statusCode === DisconnectReason.connectionReplaced) {
    return { status: 'LOGGED_OUT', lastError: 'Otra sesión tomó la conexión. Vincula el número otra vez.' };
  }
  if (wasLinked) return { status: 'LOGGED_OUT', lastError: `Conexión cerrada (${statusCode ?? 'sin código'}).` };
  return {
    status: 'UNLINKED',
    lastError: offeredCode ? 'El código venció sin que se vinculara el número.' : 'El servidor no pudo conectarse a WhatsApp.',
  };
};

// Un número mexicano llega como 52XXXXXXXXXX o con el 1 histórico: 521XXXXXXXXXX.
const localPhone = (jid) => jidDecode(jid)?.user?.slice(-10);

export const createBaileysProvider = ({ sessionDir, onState, onReceipt, onOptOut, findSentText }) => {
  const logger = pino({ level: process.env.WHATSAPP_LOG_LEVEL || 'error' });
  const dbPath = path.join(sessionDir, 'session.db');
  let socket = null;
  let auth = null;
  let ready = false;
  let restrictedUntil = 0;

  // `creds.me` no sirve: pedir un código de vinculación ya lo llena antes de vincular.
  const isLinked = () => Boolean(auth?.state.creds.account);

  const close = async () => {
    ready = false;
    const [oldSocket, oldAuth] = [socket, auth];
    socket = null;
    auth = null;
    await oldSocket?.destroy();
    oldAuth?.close();
  };

  const wipe = async () => {
    await close();
    await Promise.all(['', '-wal', '-shm', '-journal'].map((s) => fs.rm(dbPath + s, { force: true })));
  };

  const handleIncoming = async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const { key, message } of messages) {
      const content = extractMessageContent(message);
      const text = content?.conversation ?? content?.extendedTextMessage?.text ?? '';
      if (key.fromMe || text.trim().toUpperCase() !== 'BAJA') continue;
      // El remitente puede venir como LID (id opaco); el teléfono va entonces en remoteJidAlt.
      const jid = [key.remoteJid, key.remoteJidAlt].find((j) => j && isPnUser(j));
      if (jid) await onOptOut(localPhone(jid));
    }
  };

  const open = async ({ pairingPhone } = {}) => {
    await close();
    await fs.mkdir(sessionDir, { recursive: true, mode: 0o700 });
    auth = await openAuthState({ dbPath, driver: 'node:sqlite' });
    await fs.chmod(dbPath, 0o600);

    let offeredCode = false;
    const current = makeWASocket({
      logger,
      auth: { creds: auth.state.creds, keys: makeCacheableSignalKeyStore(auth.state.keys, logger) },
      autoConnect: false,
      reconnect: (context) => {
        const delay = defaultReconnectPolicy({ ...context, isLoggedIn: isLinked() });
        if (delay !== false) onState({ status: 'CONNECTING', qr: null, pairingCode: null });
        else if (context.initiatedBy !== 'local') {
          onState({ ...closedState(context.statusCode, { wasLinked: isLinked(), offeredCode }), qr: null, pairingCode: null });
        }
        return delay;
      },
      // Sin historial completo, grupos ni presencia, y el teléfono conserva sus avisos. La
      // sincronización inicial no se apaga: Baileys la usa para asociar teléfonos con LIDs.
      markOnlineOnConnect: false,
      syncFullHistory: false,
      shouldIgnoreJid: (jid) => isJidGroup(jid) || isJidBroadcast(jid) || isJidNewsletter(jid),
      getMessage: async (key) => {
        const text = key.fromMe && (await findSentText(key.id));
        return text ? { conversation: text } : undefined;
      },
    });
    socket = current;

    const { saveCreds } = auth;
    let pairingRequested = false;
    current.ev.on('creds.update', saveCreds);
    current.ev.on('messages.upsert', (event) => {
      handleIncoming(event).catch((err) => console.error('WhatsApp: error leyendo un mensaje entrante:', err));
    });
    current.ev.on('messages.update', (updates) => {
      for (const { key, update } of updates) {
        const status = RECEIPTS[update.status];
        if (key.fromMe && status) onReceipt(key.id, status);
      }
    });
    current.ev.on('connection.update', ({ connection, qr, reachoutTimeLock }) => {
      if (reachoutTimeLock) {
        const until = reachoutTimeLock.timeEnforcementEnds?.getTime() ?? Date.now() + 60 * 60 * 1000;
        restrictedUntil = reachoutTimeLock.isActive ? until : 0;
        onState({ lastError: reachoutTimeLock.isActive ? 'WhatsApp restringió temporalmente los envíos.' : null });
      }
      if (connection === 'open') {
        ready = true;
        onState({ status: 'CONNECTED', phone: localPhone(current.user.id), qr: null, pairingCode: null, lastError: null });
      } else if (connection === 'close') {
        ready = false;
      }
      if (qr) offeredCode = true;
      // El primer QR indica que el servidor ya acepta vincular; con teléfono se pide código.
      if (qr && !pairingPhone) onState({ status: 'PAIRING', qr });
      else if (qr && !pairingRequested) {
        pairingRequested = true;
        current
          .requestPairingCode(`52${pairingPhone}`)
          .then((pairingCode) => onState({ status: 'PAIRING', pairingCode }))
          .catch(async (err) => {
            await onState({ status: 'UNLINKED', lastError: `No se pudo pedir el código: ${err.message}` });
            await current.disconnect();
          });
      }
    });

    // connect() rechaza si no logra abrir; la política de arriba ya reportó el motivo.
    current.connect().catch((err) => logger.warn({ err }, 'conexión no establecida'));
  };

  return {
    // Al arrancar sólo se conecta si ya había un número vinculado.
    start: async () => {
      const exists = await fs.stat(dbPath).then(() => true, () => false);
      if (!exists) return onState({ status: 'UNLINKED', qr: null, pairingCode: null });
      await onState({ status: 'CONNECTING', qr: null, pairingCode: null });
      await open();
      if (!isLinked()) {
        await wipe();
        await onState({ status: 'UNLINKED' });
      }
    },
    link: async (pairingPhone) => {
      await wipe();
      await onState({ status: 'CONNECTING', phone: null, qr: null, pairingCode: null, lastError: null });
      await open({ pairingPhone });
    },
    unlink: async () => {
      // Sin conexión no hay a quién avisarle; la sesión local se borra igual.
      if (ready) await socket.logout().catch((err) => logger.warn({ err }, 'logout'));
      await wipe();
      await onState({ status: 'UNLINKED', phone: null, qr: null, pairingCode: null, lastError: null });
    },
    stop: close,
    isReady: () => ready && Date.now() >= restrictedUntil,
    newMessageId: () => generateMessageIDV2(socket?.user?.id),
    send: async ({ phone, text, document, messageId }) => {
      const [match] = (await socket.onWhatsApp(`52${phone}`)) ?? [];
      if (!match?.exists) throw new PermanentError('El número no tiene WhatsApp');
      const content = document
        ? { document: document.content, mimetype: 'application/pdf', fileName: document.fileName, caption: text }
        : // Sin vista previa: buscarla consultaría nuestro propio sitio por cada mensaje.
          { text, linkPreview: null };
      await socket.sendMessage(match.jid, content, { messageId });
    },
  };
};
