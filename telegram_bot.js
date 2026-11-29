// telegram_bot.js
const TelegramBot = require('node-telegram-bot-api');
const config = require('./config');
const wa = require('./wa_helper');

function startBot() {
  if (!config.TELEGRAM_BOT_TOKEN || config.TELEGRAM_BOT_TOKEN === 'ISI_TOKEN_DARI_BOTFATHER') {
    console.log('[TG] Token belum diset.');
    return;
  }
  const bot = new TelegramBot(config.TELEGRAM_BOT_TOKEN, { polling: true });
  console.log('[TG] Bot Telegram aktif.');

  bot.onText(/\/start/, (msg) => {
    bot.sendMessage(msg.chat.id, 'HCx Bot\n\nMenu:\n/addsenderp 62xxx — daftar nomor\n/senderstatus — cek status', { parse_mode: 'Markdown' });
  });

  bot.onText(/\/addsenderp (.+)/, async (msg, match) => {
    const chatId = msg.chat.id;
    const phone = match[1].trim();
    try {
      await wa.createSession('tg_' + chatId, phone);
      bot.sendMessage(chatId, 'Request pairing terkirim. Cek notif WhatsApp.');
      setTimeout(() => {
        const s = wa.getSession('tg_' + chatId);
        if (s && s.pairingCode) bot.sendMessage(chatId, 'Pairing code: ' + s.pairingCode);
      }, 6000);
    } catch (e) { bot.sendMessage(chatId, 'Gagal: ' + e.message); }
  });

  bot.onText(/\/senderstatus/, (msg) => {
    const s = wa.getSession('tg_' + msg.chat.id);
    if (!s) return bot.sendMessage(msg.chat.id, 'Belum ada sender.');
    bot.sendMessage(msg.chat.id, 'Status: ' + s.status + '\nCode: ' + (s.pairingCode || '-'));
  });
}
module.exports = { startBot };
