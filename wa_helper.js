// wa_helper.js
const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = require('@whiskeysockets/baileys');
const pino = require('pino');
const fs = require('fs');
const path = require('path');
const qrcode = require('qrcode-terminal');

const sessions = new Map();
const logger = pino({ level: 'silent' });

async function createSession(sessionId, phoneNumber) {
  if (sessions.has(sessionId)) return sessions.get(sessionId);

  const sessionDir = path.join(__dirname, 'sessions', sessionId);
  if (!fs.existsSync(sessionDir)) fs.mkdirSync(sessionDir, { recursive: true });

  const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({ version, logger, printQRInTerminal: false, auth: state, browser: ['HCx-Service', 'Chrome', '1.0.0'] });
  const session = { sock, saveCreds, qr: null, pairingCode: null, status: 'connecting', logs: [] };
  sessions.set(sessionId, session);

  if (phoneNumber) {
    setTimeout(async () => {
      try {
        const code = await sock.requestPairingCode(phoneNumber);
        session.pairingCode = code;
        session.status = 'pairing';
        session.logs.push('Pairing code: ' + code);
        console.log('[WA ' + sessionId + '] Pairing code:', code);
      } catch (err) {
        session.logs.push('Pairing error: ' + err.message);
      }
    }, 3000);
  }

  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      session.qr = qr; session.status = 'qr'; session.logs.push('QR generated');
      qrcode.generate(qr, { small: true });
    }
    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      session.status = 'disconnected';
      if (statusCode !== DisconnectReason.loggedOut) setTimeout(() => createSession(sessionId, null), 3000);
    } else if (connection === 'open') {
      session.status = 'connected'; session.qr = null; session.logs.push('Tersambung ke WhatsApp');
      console.log('[WA ' + sessionId + '] Connected');
    }
  });

  return session;
}

function getSession(id) { return sessions.get(id); }
async function sendMessage(id, jid, message) {
  const s = sessions.get(id);
  if (!s || s.status !== 'connected') throw new Error('WhatsApp belum tersambung');
  return await s.sock.sendMessage(jid, message);
}
function formatJid(phone) {
  let c = phone.replace(/[^0-9]/g, '');
  if (c.startsWith('0')) c = '62' + c.slice(1);
  if (!c.endsWith('@s.whatsapp.net')) c += '@s.whatsapp.net';
  return c;
}

module.exports = { createSession, getSession, sendMessage, formatJid };
