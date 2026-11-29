// server.js
const express = require('express');
const fs = require('fs');
const path = require('path');
const wa = require('./wa_helper');
const funcs = require('./function');
const { startBot } = require('./telegram_bot');

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Auth-Token');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.removeHeader('X-Frame-Options');
  next();
});

const USERS_FILE = path.join(__dirname, 'users.json');
const DESC_FILE = path.join(__dirname, 'description.json');
const FILMS_FILE = path.join(__dirname, 'films.json');
const SESSIONS = new Map();

const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJSON = (f, d) => { try { fs.writeFileSync(f, JSON.stringify(d, null, 2)); } catch (e) { console.error(e.message); } };

if (!fs.existsSync(USERS_FILE)) writeJSON(USERS_FILE, { Ran: { password: '112112112', owner: true } });
if (!fs.existsSync(DESC_FILE)) writeJSON(DESC_FILE, { title: 'Selamat Datang!', body: 'Silakan jelajahi HCx Service Dashboard.' });
if (!fs.existsSync(FILMS_FILE)) writeJSON(FILMS_FILE, []);

const randToken = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
const auth = (req, res, next) => {
  const u = SESSIONS.get(req.headers['x-auth-token']);
  if (!u) return res.status(401).json({ error: 'unauthorized' });
  req.user = u; next();
};

app.post('/api/login', (req, res) => {
  const users = readJSON(USERS_FILE, {});
  const u = users[req.body.username];
  if (!u || u.password !== req.body.password) return res.status(401).json({ error: 'invalid credentials' });
  const token = randToken();
  SESSIONS.set(token, { username: req.body.username, owner: !!u.owner });
  res.json({ token, username: req.body.username, owner: !!u.owner });
});

app.post('/api/register', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'missing fields' });
  if (username === 'Ran') return res.status(400).json({ error: 'reserved' });
  const users = readJSON(USERS_FILE, {});
  if (users[username]) return res.status(400).json({ error: 'taken' });
  users[username] = { password, owner: false };
  writeJSON(USERS_FILE, users);
  const token = randToken();
  SESSIONS.set(token, { username, owner: false });
  res.json({ token, username, owner: false });
});

app.get('/api/description', (req, res) => res.json(readJSON(DESC_FILE, {})));
app.post('/api/description', auth, (req, res) => {
  if (!req.user.owner) return res.status(403).json({ error: 'forbidden' });
  writeJSON(DESC_FILE, { title: req.body.title || '', body: req.body.body || '' });
  res.json({ ok: true });
});

app.get('/api/films', (req, res) => res.json(readJSON(FILMS_FILE, [])));
app.post('/api/films', (req, res) => {
  const films = readJSON(FILMS_FILE, []);
  films.push({ title: req.body.title, link: req.body.link });
  writeJSON(FILMS_FILE, films);
  res.json({ ok: true });
});

// WA ENDPOINTS
app.post('/api/wa/pair', auth, async (req, res) => {
  const { phone } = req.body;
  if (!phone) return res.status(400).json({ error: 'nomor wajib' });
  const sessionId = 'u_' + req.user.username;
  try {
    await wa.createSession(sessionId, phone);
    setTimeout(() => {
      const s = wa.getSession(sessionId);
      res.json({ code: s?.pairingCode || null, status: s?.status || 'unknown', logs: s?.logs || [] });
    }, 5000);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/wa/status', auth, (req, res) => {
  const s = wa.getSession('u_' + req.user.username);
  if (!s) return res.json({ status: 'none', logs: [] });
  res.json({ status: s.status, logs: s.logs, qr: s.qr });
});

const BUG = { delay: funcs.delay, forceclose: funcs.forceclose, blank: funcs.blank, delayperma: funcs.delayperma };

app.post('/api/wa/attack', auth, async (req, res) => {
  const { target, menu } = req.body;
  if (!target || !menu || !BUG[menu]) return res.status(400).json({ error: 'invalid' });
  const s = wa.getSession('u_' + req.user.username);
  if (!s || s.status !== 'connected') return res.status(400).json({ error: 'WA belum tersambung' });
  
  const jid = wa.formatJid(target);
  const logs = [];
  try {
    logs.push(`Memulai serangan ${menu} ke ${target}...`);
    await BUG[menu](s.sock, jid);
    logs.push('✅ Serangan terkirim.');
    res.json({ ok: true, logs });
  } catch (e) {
    logs.push('❌ ' + e.message);
    res.json({ ok: false, logs });
  }
});

// SPAM EMAIL
let nenz = null;
try { nenz = require('nenzmail'); } catch (e) {}

app.post('/api/spam', auth, async (req, res) => {
  const { target } = req.body;
  if (!target || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)) return res.status(400).json({ ok: false, logs: ['Email invalid'] });
  if (!nenz) return res.json({ ok: false, logs: ['nenzmail belum terpasang'] });
  const logs = [];
  try {
    logs.push('Memuat inbox...');
    const ib = await nenz.createInbox();
    logs.push(`From: ${ib.email}`);
    await nenz.sendEmail({ from: ib.email, to: target, subject: 'Test ' + Date.now(), text: 'Pesan otomatis' });
    logs.push('✅ Terkirim.');
    res.json({ ok: true, logs });
  } catch (e) { res.json({ ok: false, logs: ['❌ ' + e.message] }); }
});

// HTML UI
const HTML = `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
<title>HCx Service</title>
<style>
*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent}
html,body{height:100%;width:100%;font-family:'Comic Sans MS','Chalkboard SE',system-ui,sans-serif;background:#fff;color:#000;overflow-x:hidden}
.comic-bg{position:fixed;inset:0;z-index:-1;background-color:#fff;overflow:hidden}
.comic-bg::before{content:'';position:absolute;inset:0;background-image:radial-gradient(circle,#000 1px,transparent 1.2px);background-size:8px 8px;opacity:0.15;}
.comic-bg::after{content:'';position:absolute;top:-50%;left:-50%;width:200%;height:200%;background:repeating-conic-gradient(from 0deg, transparent 0deg 4deg, rgba(0,0,0,0.8) 4deg 5deg, transparent 5deg 15deg);opacity:0.1;animation:spinBg 60s linear infinite;}
@keyframes spinBg{100%{transform:rotate(360deg)}}
.page{position:fixed;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;padding:20px;padding-bottom:calc(20px + env(safe-area-inset-bottom,0px));padding-top:calc(20px + env(safe-area-inset-top,0px));overflow-y:auto;z-index:1}
.page.active{display:flex}
.fingerprint-wrap{display:flex;flex-direction:column;align-items:center;gap:24px;z-index:5;transition:opacity .4s,transform .4s;touch-action:none}
.fingerprint-wrap.hidden{opacity:0;transform:scale(.9);pointer-events:none}
.fingerprint{--progress:0deg;position:relative;width:160px;height:160px;color:#000;cursor:pointer;user-select:none;touch-action:none;display:grid;place-items:center;background:#fff;border:6px solid #000;border-radius:50%;box-shadow:10px 10px 0 #000;transition:transform .1s,box-shadow .1s}
.fingerprint:active{transform:translate(4px,4px);box-shadow:6px 6px 0 #000}
.fp-ring{position:absolute;inset:-12px;border-radius:50%;background:conic-gradient(#000 0deg,#000 var(--progress),#fff var(--progress),#fff 360deg);mask:radial-gradient(circle,transparent 60%,#000 62%);-webkit-mask:radial-gradient(circle,transparent 60%,#000 62%);border:2px solid #000;z-index:-1}
.fp-svg{width:110px;height:110px;position:relative;z-index:2}
.fp-hint{color:#000;font-weight:900;letter-spacing:1px;font-size:1rem;text-transform:uppercase;background:#fff;padding:10px 24px;border:5px solid #000;box-shadow:6px 6px 0 #000}
.login-container{position:fixed;left:50%;top:50%;transform:translate(-50%,calc(-50% - 130vh));transition:transform 1s cubic-bezier(.34,1.2,.64,1);perspective:1200px;z-index:10}
.login-container.show{transform:translate(-50%,-50%)}
.rope{position:absolute;bottom:100%;width:10px;height:140vh;background:repeating-linear-gradient(to bottom,#000 0 8px,#fff 8px 16px);border:3px solid #000;border-radius:4px;transform-origin:bottom center}
.rope.left{left:40px;transform:rotate(-1deg)}
.rope.right{right:40px;transform:rotate(1deg)}
.flipper{position:relative;width:min(350px,88vw);height:440px;transform-style:preserve-3d;transition:transform .8s cubic-bezier(.4,.2,.2,1)}
.flipper.flipped{transform:rotateY(180deg)}
.face{position:absolute;inset:0;backface-visibility:hidden;-webkit-backface-visibility:hidden;background:#fff;border:5px solid #000;border-radius:16px;padding:28px 24px;display:flex;flex-direction:column;justify-content:center;gap:14px;box-shadow:10px 10px 0 #000}
.face.back{transform:rotateY(180deg)}
.face h2{text-align:center;color:#000;font-size:1.8rem;font-weight:900;text-transform:uppercase;letter-spacing:1px;margin-bottom:8px}
.face form{display:flex;flex-direction:column;gap:12px}
.face input{padding:14px 16px;background:#fff;border:4px solid #000;border-radius:8px;font-size:1rem;color:#000;outline:none;font-family:inherit;box-shadow:4px 4px 0 #000;transition:box-shadow .1s,transform .1s}
.face input:focus{box-shadow:4px 4px 0 #ff3366;transform:translate(-1px,-1px)}
.btn-primary{padding:16px;background:#ff3366;color:#fff;border:4px solid #000;border-radius:8px;font-weight:900;font-size:1.1rem;cursor:pointer;letter-spacing:1px;text-transform:uppercase;box-shadow:5px 5px 0 #000;transition:transform .1s,box-shadow .1s;font-family:inherit}
.btn-primary:active{transform:translate(3px,3px);box-shadow:2px 2px 0 #000}
.link-btn{background:none;border:none;cursor:pointer;color:#000;font-size:.9rem;font-weight:900;text-decoration:underline;font-family:inherit;padding:6px;text-transform:uppercase}
.form-msg{color:#cc0000;font-size:.85rem;text-align:center;min-height:18px;font-weight:700}
.desc-box{background:#fff;border:5px solid #000;border-radius:16px;padding:30px 26px;width:min(500px,90vw);text-align:center;box-shadow:10px 10px 0 #000;margin-bottom:30px;z-index:2}
.desc-box h2{color:#000;font-size:1.7rem;font-weight:900;letter-spacing:-.5px;margin-bottom:16px;text-transform:uppercase}
.desc-box p{color:#000;font-size:1rem;line-height:1.7;margin-bottom:16px;white-space:pre-wrap}
.owner-only{background:#ffe97a;border:4px solid #000;color:#000;padding:10px 24px;border-radius:8px;cursor:pointer;font-weight:900;font-size:.9rem;margin-top:8px;box-shadow:4px 4px 0 #000;text-transform:uppercase;font-family:inherit;transition:transform .1s,box-shadow .1s}
.owner-only:active{transform:translate(2px,2px);box-shadow:2px 2px 0 #000}
.wood-btn{position:relative;background:#fff;border:4px solid #000;border-radius:10px;color:#000;font-weight:900;padding:16px 44px;font-size:1.1rem;cursor:pointer;letter-spacing:1px;text-transform:uppercase;box-shadow:8px 8px 0 #000;transition:transform .1s,box-shadow .1s;font-family:inherit;z-index:2}
.wood-btn:active{transform:translate(4px,4px);box-shadow:4px 4px 0 #000}
.spotify-wrap{position:relative;width:min(600px,92vw);height:min(70vh,500px);background:#fff;border:5px solid #000;border-radius:16px;overflow:hidden;box-shadow:10px 10px 0 #000;margin-bottom:30px}
.spotify-wrap iframe{width:100%;height:100%;border:0;display:block}
.embed-overlay{position:absolute;inset:0;background:rgba(255,255,255,.85);display:flex;align-items:center;justify-content:center;color:#000;font-weight:900;font-size:1.1rem;letter-spacing:1px;cursor:pointer;z-index:5;text-transform:uppercase;padding:20px;text-align:center;border:4px solid #000;margin:8px;border-radius:8px}
#page-dash3{justify-content:flex-start;padding-top:30px;gap:16px}
.title-board{background:#fff;border:5px solid #000;border-radius:10px;padding:14px 32px;color:#000;font-weight:900;font-size:1.4rem;letter-spacing:1px;box-shadow:8px 8px 0 #000;text-transform:uppercase;position:relative;margin-bottom:6px;text-align:center}
.terminal-box{width:min(720px,92vw);min-height:80px;background:#000;border:5px solid #000;border-radius:10px;padding:20px 22px;margin:10px auto;display:flex;align-items:center;justify-content:flex-start;gap:4px;font-family:'Courier New',monospace;color:#0f0;font-size:1rem;box-shadow:10px 10px 0 #000;position:relative;overflow:hidden}
.term-cursor{animation:blink 1s steps(2) infinite;color:#0f0}
@keyframes blink{50%{opacity:0}}
#termOutput{display:inline;font-family:inherit;color:#0f0;font-size:inherit;margin:0;padding:0;white-space:pre}
.carousel-container{position:relative;width:100%;max-width:720px;margin:10px auto 0;padding:0 8px}
.carousel{display:flex;gap:16px;overflow-x:auto;scroll-snap-type:x mandatory;scroll-behavior:smooth;padding:12px 8px 24px;width:100%;-webkit-overflow-scrolling:touch;scrollbar-width:thin;scrollbar-color:#000 #fff}
.carousel::-webkit-scrollbar{height:8px;display:block}
.carousel::-webkit-scrollbar-track{background:#fff;border:2px solid #000;border-radius:10px}
.carousel::-webkit-scrollbar-thumb{background:#000;border-radius:10px}
.card{flex:0 0 min(320px,85vw);scroll-snap-align:center;height:140px;border-radius:12px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;cursor:pointer;border:5px solid #000;box-shadow:8px 8px 0 #000;transition:transform .1s,box-shadow .1s;position:relative;user-select:none;padding:16px;background:#fff}
.card:active{transform:translate(4px,4px);box-shadow:4px 4px 0 #000}
.card-yt{background:#ff0033;color:#fff}
.card-sp{background:#1ed760;color:#000}
.card-spam{background:#a855f7;color:#fff}
.card-film{background:#333;color:#fff}
.card-wa{background:#25d366;color:#fff}
.card-wabug{background:#ff4d4d;color:#fff}
.card-ico{font-size:2.2rem;line-height:1}
.card-title{font-weight:900;font-size:1.1rem;letter-spacing:-.2px;text-transform:uppercase;text-align:center}
.card-hint{font-size:.75rem;opacity:.85;font-weight:700;letter-spacing:1px;text-transform:uppercase}
.swipe-indicator{text-align:center;font-weight:900;color:#000;font-size:.85rem;letter-spacing:2px;text-transform:uppercase;margin-top:4px;animation:pulse 1.5s infinite}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:.4}}
.desc3{width:min(720px,92vw);padding:16px 20px;background:#fff;border:4px solid #000;border-radius:10px;box-shadow:6px 6px 0 #000;margin-bottom:30px}
.desc3 p{color:#000;font-size:.95rem;line-height:1.6;text-align:center}
.yt-input-wrap{display:flex;gap:10px;width:min(560px,92vw);margin-bottom:24px;z-index:5;position:relative;flex-wrap:wrap;justify-content:center}
.yt-input-wrap input{flex:1;min-width:200px;padding:16px 18px;border:4px solid #000;border-radius:10px;background:#fff;color:#000;font-size:1rem;font-family:inherit;outline:none;box-shadow:6px 6px 0 #000}
.yt-input-wrap input:focus{box-shadow:6px 6px 0 #ff0033}
.yt-input-wrap button{padding:16px 28px;background:#ff0033;color:#fff;border:4px solid #000;border-radius:10px;font-weight:900;cursor:pointer;box-shadow:6px 6px 0 #000;font-family:inherit;text-transform:uppercase;letter-spacing:1px;font-size:1rem}
.yt-input-wrap button:active{transform:translate(4px,4px);box-shadow:2px 2px 0 #000}
.yt-frame-box{position:relative;width:min(720px,92vw);aspect-ratio:16/9;background:#fff;border:5px solid #000;border-radius:12px;overflow:hidden;box-shadow:10px 10px 0 #000;z-index:5}
.yt-frame-box iframe{width:100%;height:100%;border:0;display:block}
#page-spam{background:#fff}
.spam-wrap{width:min(620px,92vw);display:flex;flex-direction:column;gap:14px}
.spam-wrap h2{text-align:center;font-size:1.6rem;color:#000;text-transform:uppercase;letter-spacing:1px;margin-bottom:4px}
.spam-sub{text-align:center;color:#333;font-size:.9rem;margin-bottom:8px;font-weight:600}
.spam-wrap input{padding:14px 16px;border:4px solid #000;background:#fff;color:#000;border-radius:10px;font-size:1rem;outline:none;font-family:inherit;box-shadow:6px 6px 0 #000}
.spam-wrap input:focus{box-shadow:6px 6px 0 #a855f7}
#spamTerm{min-height:180px;max-height:320px;overflow-y:auto;background:#000;border:4px solid #000;border-radius:10px;padding:16px;color:#0f0;font-family:'Courier New',monospace;font-size:.85rem;line-height:1.6;white-space:pre-wrap;word-break:break-all;margin:0;box-shadow:8px 8px 0 #000}
#spamRun{padding:16px;background:#a855f7;color:#fff;border:4px solid #000;border-radius:10px;font-weight:900;font-size:1.1rem;cursor:pointer;letter-spacing:1px;text-transform:uppercase;box-shadow:6px 6px 0 #000;font-family:inherit}
#spamRun:active{transform:translate(4px,4px);box-shadow:2px 2px 0 #000}
#spamRun:disabled{opacity:.6;cursor:not-allowed}
#page-film{background:#fff;justify-content:flex-start;padding-top:30px}
.film-search-wrap{width:min(600px,92vw);margin:20px auto;display:flex;gap:10px;z-index:5}
.film-search-wrap input{flex:1;padding:16px 18px;border:4px solid #000;border-radius:10px;background:#fff;color:#000;font-size:1rem;outline:none;font-family:inherit;box-shadow:6px 6px 0 #000}
.film-grid{display:flex;flex-direction:column;gap:16px;width:min(720px,92vw);padding-bottom:100px;margin:0 auto}
.film-card{background:#fff;border:4px solid #000;border-radius:10px;padding:10px;display:flex;flex-direction:row;align-items:center;gap:16px;cursor:pointer;box-shadow:6px 6px 0 #000;transition:transform .1s;width:100%}
.film-card:active{transform:translate(4px,4px);box-shadow:2px 2px 0 #000}
.film-thumbnail{width:120px;height:68px;background:#000;border:3px solid #000;border-radius:6px;object-fit:cover;flex-shrink:0}
.film-title-wrap{flex:1;display:flex;flex-direction:column;justify-content:center}
.film-title{font-weight:900;font-size:1rem;text-align:left;line-height:1.3;word-break:break-word}
.film-player-overlay{position:fixed;inset:0;background:#fff;display:none;flex-direction:column;align-items:center;justify-content:center;z-index:1000;overflow-y:auto;padding:20px;padding-bottom:calc(20px + env(safe-area-inset-bottom,0px))}
.film-player-overlay.active{display:flex}
.video-wrapper{width:min(800px,95vw);aspect-ratio:16/9;background:#000;border:5px solid #000;border-radius:12px;overflow:hidden;box-shadow:10px 10px 0 #000;margin-bottom:20px;position:relative}
.video-wrapper video{width:100%;height:100%;object-fit:contain;background:#000;display:block;cursor:pointer}
.video-wrapper iframe{width:100%;height:100%;border:0;display:block}
.film-desc-box{width:min(800px,95vw);background:#fff;border:4px solid #000;border-radius:12px;padding:20px;box-shadow:6px 6px 0 #000}
.film-desc-box p{font-size:.95rem;line-height:1.6;color:#000;text-align:justify}
.iphone-ui-bottom{position:fixed;bottom:20px;left:50%;transform:translateX(-50%);width:min(340px,90vw);background:rgba(255,255,255,0.95);backdrop-filter:blur(10px);border:5px solid #000;border-radius:30px;padding:10px 20px;display:flex;align-items:center;justify-content:space-between;z-index:900;box-shadow:0 10px 30px rgba(0,0,0,.2)}
.iphone-btn-plus{width:50px;height:50px;border-radius:50%;background:#ff3366;border:4px solid #000;color:#fff;font-size:1.8rem;display:grid;place-items:center;cursor:pointer;box-shadow:inset 0 -4px 0 rgba(0,0,0,.2);user-select:none;transition:transform .1s}
.iphone-btn-plus:active{transform:scale(0.95)}
.iphone-notch{width:60px;height:6px;background:#000;border-radius:6px;opacity:.3;position:absolute;top:6px;left:50%;transform:translateX(-50%)}
.iphone-text{font-weight:900;font-size:.9rem;color:#000;letter-spacing:.5px;padding-left:10px}
.film-popup{position:fixed;inset:0;background:rgba(0,0,0,0.6);display:none;align-items:center;justify-content:center;z-index:2000;padding:20px}
.film-popup.active{display:flex}
.film-popup-content{background:#fff;border:5px solid #000;border-radius:16px;padding:24px;width:min(400px,100%);display:flex;flex-direction:column;gap:14px;box-shadow:10px 10px 0 #000}
.film-popup-content h3{text-align:center;font-size:1.4rem;text-transform:uppercase;font-weight:900;margin-bottom:8px}
.film-popup-content input{padding:14px;border:4px solid #000;border-radius:8px;font-size:1rem;outline:none;font-family:inherit;box-shadow:4px 4px 0 #000;transition:box-shadow .1s}
.film-popup-content input:focus{box-shadow:4px 4px 0 #ff3366}
.film-popup-content button{padding:14px;background:#ff3366;color:#fff;border:4px solid #000;border-radius:8px;font-weight:900;font-size:1rem;cursor:pointer;box-shadow:5px 5px 0 #000;text-transform:uppercase;font-family:inherit;transition:transform .1s,box-shadow .1s}
.film-popup-content button:active{transform:translate(3px,3px);box-shadow:2px 2px 0 #000}
.back-btn{position:fixed;top:calc(16px + env(safe-area-inset-top,0px));left:16px;width:48px;height:48px;border-radius:50%;background:#fff;color:#000;border:5px solid #000;font-size:1.4rem;cursor:pointer;z-index:100;box-shadow:6px 6px 0 #000;font-family:inherit;font-weight:900;display:grid;place-items:center;transition:transform .1s,box-shadow .1s}
.back-btn:active{transform:translate(4px,4px);box-shadow:2px 2px 0 #000}
.modal{position:fixed;inset:0;background:rgba(0,0,0,.6);display:none;align-items:center;justify-content:center;z-index:200;padding:20px}
.modal.active{display:flex}
.modal-content{background:#fff;border:5px solid #000;border-radius:16px;padding:28px;width:min(500px,100%);display:flex;flex-direction:column;gap:14px;box-shadow:12px 12px 0 #000}
.modal-content h3{color:#000;font-size:1.3rem;text-transform:uppercase;letter-spacing:1px;margin-bottom:8px}
.modal-content input,.modal-content textarea{padding:14px;background:#fff;color:#000;border:4px solid #000;border-radius:8px;font-family:inherit;font-size:1rem;outline:none;box-shadow:4px 4px 0 #000}
.modal-content textarea{min-height:140px;resize:vertical}
.modal-btns{display:flex;gap:12px;justify-content:flex-end}
.modal-btns button{padding:12px 24px;border-radius:8px;border:4px solid #000;font-weight:900;cursor:pointer;font-family:inherit;font-size:.9rem;box-shadow:4px 4px 0 #000;text-transform:uppercase;transition:transform .1s,box-shadow .1s}
.modal-btns button:active{transform:translate(2px,2px);box-shadow:2px 2px 0 #000}
#editCancel{background:#fff;color:#000}
#editSave{background:#ffe97a;color:#000}
.wa-wrap{width:min(620px,92vw);display:flex;flex-direction:column;gap:14px}
.wa-title{text-align:center;font-size:1.6rem;color:#25d366;text-transform:uppercase;letter-spacing:1px;margin-bottom:4px}
.wa-title.red{color:#ff4d4d}
.wa-input{padding:14px 16px;border:4px solid #000;background:#fff;color:#000;border-radius:10px;font-size:1rem;outline:none;font-family:inherit;box-shadow:6px 6px 0 #000}
.wa-input:focus{box-shadow:6px 6px 0 #25d366}
#waTerm, #waBugTerm{min-height:180px;max-height:320px;overflow-y:auto;background:#000;border:4px solid #000;border-radius:10px;padding:16px;color:#0f0;font-family:'Courier New',monospace;font-size:.85rem;line-height:1.6;white-space:pre-wrap;word-break:break-all;margin:0;box-shadow:8px 8px 0 #000}
.wa-btn{padding:16px;background:#25d366;color:#fff;border:4px solid #000;border-radius:10px;font-weight:900;font-size:1.1rem;cursor:pointer;letter-spacing:1px;text-transform:uppercase;box-shadow:6px 6px 0 #000;font-family:inherit;transition:transform .1s,box-shadow .1s}
.wa-btn:active{transform:translate(4px,4px);box-shadow:2px 2px 0 #000}
.wa-btn:disabled{opacity:.6;cursor:not-allowed}
.wa-menu{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.wa-menu-btn{padding:14px;background:#fff;border:4px solid #000;border-radius:10px;font-weight:900;cursor:pointer;font-family:inherit;box-shadow:5px 5px 0 #000;text-transform:uppercase;transition:transform .1s,box-shadow .1s;color:#000;font-size:.9rem}
.wa-menu-btn.selected{background:#25d366;color:#fff}
.wa-menu-btn:active{transform:translate(3px,3px);box-shadow:2px 2px 0 #000}
.wa-scope{display:flex;gap:10px}
.wa-scope-btn{flex:1;padding:14px;background:#fff;border:4px solid #000;border-radius:10px;font-weight:900;cursor:pointer;font-family:inherit;box-shadow:5px 5px 0 #000;text-transform:uppercase;transition:transform .1s,box-shadow .1s;color:#000;font-size:.9rem}
.wa-scope-btn.selected{background:#25d366;color:#fff}
.wa-scope-btn:active{transform:translate(3px,3px);box-shadow:2px 2px 0 #000}
.hold-popup{position:fixed;inset:0;background:#fff;display:none;align-items:center;justify-content:center;z-index:3000;flex-direction:column;gap:20px}
.hold-popup.active{display:flex}
.hold-popup .comic-bg{opacity:1}
.hold-popup h2{font-size:2rem;font-weight:900;text-transform:uppercase;background:#fff;padding:20px 30px;border:6px solid #000;box-shadow:10px 10px 0 #000;position:relative;z-index:2}
.hold-spinner{width:80px;height:80px;border:8px solid #000;border-top-color:#25d366;border-radius:50%;animation:spin 1s linear infinite;z-index:2}
@keyframes spin{100%{transform:rotate(360deg)}}
@media (max-width: 480px) {
  .page { padding: 12px; padding-top: calc(12px + env(safe-area-inset-top,0px)); padding-bottom: calc(12px + env(safe-area-inset-bottom,0px)); }
  .face { padding: 20px 16px; height: 420px; }
  .face h2 { font-size: 1.5rem; }
  .rope.left { left: 28px; }
  .rope.right { right: 28px; }
  .fingerprint { width: 140px; height: 140px; }
  .fp-svg { width: 90px; height: 90px; }
  .fp-hint { font-size: 0.9rem; padding: 8px 16px; }
  .title-board { font-size: 1.1rem; padding: 12px 20px; }
  .terminal-box { font-size: 0.85rem; padding: 14px; min-height: 70px; }
  .card { flex: 0 0 min(270px, 80vw); height: 120px; }
  .card-title { font-size: 1rem; }
  .desc-box h2 { font-size: 1.4rem; }
  .desc3 p { font-size: 0.85rem; }
  .wood-btn { padding: 14px 32px; font-size: 1rem; }
  .film-thumbnail { width: 90px; height: 52px; }
  .film-title { font-size: 0.85rem; }
  .wa-menu { grid-template-columns: 1fr; }
  .wa-title { font-size: 1.3rem; }
  .wa-btn, .wa-input, .wa-menu-btn, .wa-scope-btn { padding: 12px; font-size: 0.9rem; }
  .back-btn { width: 40px; height: 40px; font-size: 1.2rem; top: calc(10px + env(safe-area-inset-top,0px)); left: 10px; }
  .hold-popup h2 { font-size: 1.4rem; padding: 14px 20px; }
  .hold-spinner { width: 60px; height: 60px; border-width: 6px; }
}
</style>
</head>
<body>

<section id="page-login" class="page active">
  <div class="comic-bg"></div>
  <div class="fingerprint-wrap" id="fingerprintWrap">
    <div class="fingerprint" id="fingerprint">
      <div class="fp-ring"></div>
      <svg viewBox="0 0 100 100" class="fp-svg" aria-hidden="true"><path d="M50 14 C28 14 14 30 14 50 C14 70 28 86 50 86 C72 86 86 70 86 50 C86 30 72 14 50 14 Z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M50 24 C34 24 24 36 24 50 C24 64 34 76 50 76 C66 76 76 64 76 50 C76 36 66 24 50 24 Z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M50 34 C40 34 34 42 34 50 C34 58 40 66 50 66 C60 66 66 58 66 50 C66 42 60 34 50 34 Z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M50 44 C46 44 44 47 44 50 C44 53 46 56 50 56 C54 56 56 53 56 50 C56 47 54 44 50 44 Z" fill="currentColor"/></svg>
    </div>
    <p class="fp-hint">Tahan 3 detik</p>
  </div>
  <div class="login-container" id="loginContainer">
    <div class="rope left"></div><div class="rope right"></div>
    <div class="flipper" id="flipper">
      <div class="face front"><h2>Login</h2><form id="loginForm"><input id="loginUser" placeholder="Username" required /><input id="loginPass" type="password" placeholder="Password" required /><button type="submit" class="btn-primary">Masuk</button></form><p class="form-msg" id="loginMsg"></p><button type="button" class="link-btn" id="toRegister">Daftar</button></div>
      <div class="face back"><h2>Daftar</h2><form id="registerForm"><input id="regUser" placeholder="Username baru" required /><input id="regPass" type="password" placeholder="Password baru" required /><button type="submit" class="btn-primary">Daftar</button></form><p class="form-msg" id="regMsg"></p><button type="button" class="link-btn" id="toLogin">Login</button></div>
    </div>
  </div>
</section>

<section id="page-dash1" class="page">
  <div class="comic-bg"></div>
  <div class="desc-box"><h2 id="descTitle">Selamat Datang</h2><p id="descBody">Memuat deskripsi...</p><button class="owner-only" id="editDescBtn" style="display:none">Edit</button></div>
  <button class="wood-btn" id="toDash2">Lanjutkan</button>
</section>

<section id="page-dash2" class="page">
  <div class="comic-bg"></div>
  <div class="spotify-wrap" id="spotifyWrap"><iframe id="spotifyFrame" src="https://open.spotify.com/embed/playlist/37i9dQZF1DXcBWIGoYBM5M?utm_source=generator&theme=0" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy"></iframe><div class="embed-overlay" data-target="spotifyWrap">Klik Fullscreen</div></div>
  <button class="wood-btn" id="toDash3">Lanjutkan</button>
</section>

<section id="page-dash3" class="page">
  <div class="title-board">Hxc Service Dashboard</div>
  <div class="terminal-box"><pre id="termOutput"></pre><span class="term-cursor">█</span></div>
  <div class="carousel-container">
    <div class="carousel" id="carousel">
      <div class="card card-yt" data-goto="page-youtube"><span class="card-ico">▶</span><span class="card-title">YouTube</span></div>
      <div class="card card-sp" data-goto="page-dash2"><span class="card-ico">♪</span><span class="card-title">Spotify</span></div>
      <div class="card card-spam" data-goto="page-spam"><span class="card-ico">✉</span><span class="card-title">Spam Email</span></div>
      <div class="card card-film" data-goto="page-film"><span class="card-ico">🎬</span><span class="card-title">Film Elitis</span></div>
      <div class="card card-wa" data-goto="page-wa"><span class="card-ico">📱</span><span class="card-title">Sender WA</span></div>
      <div class="card card-wabug" data-goto="page-wabug"><span class="card-ico">💥</span><span class="card-title">Bug WA</span></div>
    </div>
    <div class="swipe-indicator">← Geser Kiri Kanan →</div>
  </div>
  <div class="desc3"><p>Dashboard ini dirancang eksklusif untuk kenyamanan maksimal, dikelola langsung oleh Ran sebagai pemilik asli.</p></div>
</section>

<section id="page-youtube" class="page"><div class="comic-bg"></div><button class="back-btn" data-goto="page-dash3">←</button><div class="yt-input-wrap"><input id="ytUrl" placeholder="Tempel URL YouTube..." /><button id="ytLoad">Muat</button></div><div class="yt-frame-box" id="ytWrap"><iframe id="ytFrame" src="" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe><div class="embed-overlay" data-target="ytWrap">Klik Fullscreen</div></div></section>

<section id="page-spam" class="page"><div class="comic-bg"></div><button class="back-btn" data-goto="page-dash3">←</button><div class="spam-wrap"><h2>Spam Email</h2><p class="spam-sub">Masukkan email target.</p><input id="spamTarget" type="email" placeholder="target@email.com" /><pre id="spamTerm"></pre><button id="spamRun">Run</button></div></section>

<section id="page-film" class="page"><div class="comic-bg"></div><button class="back-btn" data-goto="page-dash3">←</button><div class="film-search-wrap"><input id="filmSearch" placeholder="Cari film..." oninput="filterFilms()" /></div><div class="film-grid" id="filmGrid"></div><div class="iphone-ui-bottom"><div class="iphone-notch"></div><span class="iphone-text">Tambah Film</span><div class="iphone-btn-plus" id="btnAddFilm">+</div></div></section>

<section id="page-film-player" class="film-player-overlay"><button class="back-btn" id="btnBackFilm" style="top: calc(16px + env(safe-area-inset-top,0px));">←</button><div class="video-wrapper" id="videoWrapper"></div><div class="film-desc-box" id="filmDescBox"><p id="filmDescText">Deskripsi film akan muncul di sini.</p></div></section>

<section id="page-wa" class="page">
  <div class="comic-bg"></div>
  <button class="back-btn" data-goto="page-dash3">←</button>
  <div class="wa-wrap">
    <h2 class="wa-title">Sender WhatsApp</h2>
    <input id="waPhone" class="wa-input" placeholder="Nomor WA (contoh: 628xxx)" />
    <pre id="waTerm"></pre>
    <button id="waPairBtn" class="wa-btn">Request Pairing</button>
    <button id="waNextBtn" class="wa-btn" style="background:#333">Lanjutkan</button>
  </div>
</section>

<section id="page-wabug" class="page">
  <div class="comic-bg"></div>
  <button class="back-btn" data-goto="page-dash3">←</button>
  <div class="wa-wrap">
    <h2 class="wa-title red">Bug WhatsApp</h2>
    <input id="waBugTarget" class="wa-input" placeholder="Nomor target (contoh: 628xxx)" />
    <div style="font-weight:900;text-transform:uppercase;font-size:.9rem;margin-top:4px">Pilih Menu:</div>
    <div class="wa-menu">
      <button class="wa-menu-btn" data-menu="delay">Delay</button>
      <button class="wa-menu-btn" data-menu="forceclose">Forceclose</button>
      <button class="wa-menu-btn" data-menu="blank">Blank</button>
      <button class="wa-menu-btn" data-menu="delayperma">Delay Perma</button>
    </div>
    <div class="wa-scope">
      <button class="wa-scope-btn" data-scope="private">Sender Private</button>
      <button class="wa-scope-btn" data-scope="public">Publik Sender</button>
    </div>
    <pre id="waBugTerm"></pre>
    <button id="waAttackBtn" class="wa-btn" style="background:#ff4d4d">Attack</button>
  </div>
</section>

<div class="hold-popup" id="holdPopup"><div class="comic-bg"></div><h2>Menyerang...</h2><div class="hold-spinner"></div></div>

<div class="film-popup" id="filmPopup"><div class="film-popup-content"><h3>Tambah Film Baru</h3><input id="popupFilmTitle" placeholder="Judul Film" /><input id="popupFilmLink" placeholder="Link Video (YouTube/Catbox/MP4)" /><button id="popupFilmSave">Simpan Film</button><button id="popupFilmCancel" style="background:#fff;color:#000;">Batal</button></div></div>

<div class="modal" id="editModal"><div class="modal-content"><h3>Edit Deskripsi</h3><input id="editTitle" placeholder="Judul" /><textarea id="editBody" placeholder="Deskripsi"></textarea><div class="modal-btns"><button id="editCancel">Batal</button><button id="editSave">Simpan</button></div></div></div>

<script>
(function(){
'use strict';
var state={token:null,username:null,owner:false};
function $(s,p){return (p||document).querySelector(s);}
function $$(s,p){return Array.prototype.slice.call((p||document).querySelectorAll(s));}

var pages=$$('.page');
function goto(id){
  pages.forEach(function(p){p.classList.toggle('active',p.id===id);});
  var playerOverlay = document.getElementById('page-film-player');
  if(id !== 'page-film-player' && playerOverlay) playerOverlay.classList.remove('active');
  if(id==='page-dash1')loadDescription();
  if(id==='page-dash3')startTyping();
  if(id==='page-film')loadFilms();
  window.scrollTo(0,0);
}

$$('[data-goto]').forEach(function(el){el.addEventListener('click',function(e){e.preventDefault();goto(el.getAttribute('data-goto'));});});
var btnBackFilm = document.getElementById('btnBackFilm');
if(btnBackFilm){btnBackFilm.addEventListener('click',function(e){e.preventDefault();var v=document.getElementById('videoPlayer');if(v)v.pause();goto('page-film');});}

var fp=$('#fingerprint'),fpWrap=$('#fingerprintWrap'),loginContainer=$('#loginContainer');
var holdTimer=null,holdRAF=null,holdStart=0,HOLD_MS=3000;
function startHold(){holdStart=Date.now();function tick(){var elapsed=Date.now()-holdStart;var progress=Math.min(elapsed/HOLD_MS,1);fp.style.setProperty('--progress',(progress*360)+'deg');if(progress<1)holdRAF=requestAnimationFrame(tick);}holdRAF=requestAnimationFrame(tick);holdTimer=setTimeout(function(){cancelHold();fpWrap.classList.add('hidden');setTimeout(function(){fpWrap.style.display='none';loginContainer.classList.add('show');},400);},HOLD_MS);}
function cancelHold(){if(holdTimer)clearTimeout(holdTimer);if(holdRAF)cancelAnimationFrame(holdRAF);holdTimer=null;holdRAF=null;holdStart=0;fp.style.setProperty('--progress','0deg');}
fp.addEventListener('pointerdown',function(e){e.preventDefault();startHold();});
fp.addEventListener('pointerup',cancelHold);fp.addEventListener('pointercancel',cancelHold);fp.addEventListener('pointerleave',cancelHold);

var flipper=$('#flipper');
$('#toRegister').addEventListener('click',function(){flipper.classList.add('flipped');});
$('#toLogin').addEventListener('click',function(){flipper.classList.remove('flipped');});

function api(path,opts){
  opts=opts||{};var headers={'Content-Type':'application/json'};if(state.token)headers['X-Auth-Token']=state.token;if(opts.headers)for(var k in opts.headers)headers[k]=opts.headers[k];
  return fetch(path,{method:opts.method||'GET',headers:headers,body:opts.body}).then(function(r){return r.json().catch(function(){return {};}).then(function(d){if(!r.ok)throw new Error(d.error||('HTTP '+r.status));return d;});});
}

$('#loginForm').addEventListener('submit',function(e){e.preventDefault();var msg=$('#loginMsg');msg.textContent='';api('/api/login',{method:'POST',body:JSON.stringify({username:$('#loginUser').value.trim(),password:$('#loginPass').value})}).then(function(r){state.token=r.token;state.username=r.username;state.owner=r.owner;updateOwnerUI();goto('page-dash1');}).catch(function(err){msg.textContent='Login gagal: '+err.message;});});
$('#registerForm').addEventListener('submit',function(e){e.preventDefault();var msg=$('#regMsg');msg.textContent='';api('/api/register',{method:'POST',body:JSON.stringify({username:$('#regUser').value.trim(),password:$('#regPass').value})}).then(function(r){state.token=r.token;state.username=r.username;state.owner=r.owner;updateOwnerUI();goto('page-dash1');}).catch(function(err){msg.textContent='Daftar gagal: '+err.message;});});

function updateOwnerUI(){var btn=$('#editDescBtn');btn.style.display=state.owner?'inline-block':'none';}
function loadDescription(){api('/api/description').then(function(r){$('#descTitle').textContent=r.title||'HCx';$('#descBody').textContent=r.body||'';}).catch(function(){});}
$('#editDescBtn').addEventListener('click',function(){$('#editTitle').value=$('#descTitle').textContent;$('#editBody').value=$('#descBody').textContent;$('#editModal').classList.add('active');});
$('#editCancel').addEventListener('click',function(){$('#editModal').classList.remove('active');});
$('#editSave').addEventListener('click',function(){api('/api/description',{method:'POST',body:JSON.stringify({title:$('#editTitle').value,body:$('#editBody').value})}).then(function(){$('#editModal').classList.remove('active');loadDescription();}).catch(function(err){alert('Gagal simpan: '+err.message);});});

$('#toDash2').addEventListener('click',function(){goto('page-dash2');});
$('#toDash3').addEventListener('click',function(){goto('page-dash3');});

var termEl=$('#termOutput');
var MESSAGES=['welcome to HCx dashboard','developer by Raiz','system ready...','all services operational','enjoy your stay.'];
var tIdx=0,tChar=0,tDeleting=false,tRunning=false,tTimer=null;
function startTyping(){if(tRunning)return;tRunning=true;tIdx=0;tChar=0;tDeleting=false;typeLoop();}
function typeLoop(){if(!tRunning)return;var msg=MESSAGES[tIdx];if(!tDeleting){tChar++;termEl.textContent=msg.slice(0,tChar);if(tChar>=msg.length){tDeleting=true;tTimer=setTimeout(typeLoop,1600);return;}tTimer=setTimeout(typeLoop,70);}else{tChar--;termEl.textContent=msg.slice(0,tChar);if(tChar<=0){tDeleting=false;tIdx=(tIdx+1)%MESSAGES.length;tTimer=setTimeout(typeLoop,350);return;}tTimer=setTimeout(typeLoop,35);}}

function attachFullscreen(wrapEl,ovEl){ovEl.addEventListener('click',function(){var req=wrapEl.requestFullscreen||wrapEl.webkitRequestFullscreen||wrapEl.mozRequestFullScreen||wrapEl.msRequestFullscreen;if(!req)return;var p=req.call(wrapEl);if(p&&p.catch)p.catch(function(){});else{ovEl.style.display='none';}});}
$$('.embed-overlay').forEach(function(ov){var wrap=$('#'+ov.dataset.target);if(wrap)attachFullscreen(wrap,ov);});
function resetOverlays(){var fsEl=document.fullscreenElement||document.webkitFullscreenElement;if(!fsEl){$$('.embed-overlay').forEach(function(ov){ov.style.display='flex';});}else{$$('.embed-overlay').forEach(function(ov){if(ov.parentElement===fsEl)ov.style.display='none';});}}
document.addEventListener('fullscreenchange',resetOverlays);document.addEventListener('webkitfullscreenchange',resetOverlays);

function parseYouTubeId(url){if(!url)return null;var pats=[/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/|youtube\.com\/v\/)([A-Za-z0-9_-]{11})/,/^([A-Za-z0-9_-]{11})$/];for(var i=0;i<pats.length;i++){var m=url.match(pats[i]);if(m)return m[1];}return null;}
$('#ytLoad').addEventListener('click',function(){var url=$('#ytUrl').value.trim();var id=parseYouTubeId(url);if(!id){alert('URL YouTube tidak valid.');return;}$('#ytFrame').src='https://www.youtube.com/embed/'+id+'?rel=0&modestbranding=1';var ov=$('#ytWrap .embed-overlay');if(ov)ov.style.display='flex';});

var spamTerm=$('#spamTerm'),spamRun=$('#spamRun');
spamRun.addEventListener('click',function(){if(!state.token){alert('Login dulu.');return;}var target=$('#spamTarget').value.trim();if(!target){spamTerm.textContent='Isi email target dulu.\n';return;}spamRun.disabled=true;spamTerm.textContent='Memulai...\n';api('/api/spam',{method:'POST',body:JSON.stringify({target:target,count:1})}).then(function(r){spamTerm.textContent+=(r.logs||[]).join('\n')+'\n';spamTerm.scrollTop=spamTerm.scrollHeight;}).catch(function(err){spamTerm.textContent+='Error: '+err.message+'\n';}).then(function(){spamRun.disabled=false;});});

/* ===== FILM ===== */
let filmsData = [];
function getYtId(url){if(!url)return null;var pats=[/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/|youtube\.com\/v\/)([A-Za-z0-9_-]{11})/,/^([A-Za-z0-9_-]{11})$/];for(var i=0;i<pats.length;i++){var m=url.match(pats[i]);if(m)return m[1];}return null;}
function loadFilms(){api('/api/films').then(function(data){filmsData=data;renderFilms();}).catch(function(err){console.error(err);});}
function renderFilms(){const grid=document.getElementById('filmGrid');grid.innerHTML='';filmsData.forEach((film)=>{const ytId=getYtId(film.link);let thumbUrl='https://via.placeholder.com/120x68/000000/FFFFFF?text=Video';if(ytId)thumbUrl='https://img.youtube.com/vi/'+ytId+'/mqdefault.jpg';else if(film.link.match(/\.(mp4|webm|ogg)$/i))thumbUrl='https://via.placeholder.com/120x68/333333/FFFFFF?text=MP4';const card=document.createElement('div');card.className='film-card';card.innerHTML='<img src="'+thumbUrl+'" class="film-thumbnail" alt="Thumbnail"><div class="film-title-wrap"><h3 class="film-title">'+film.title+'</h3></div>';card.onclick=()=>openFilmPlayer(film);grid.appendChild(card);});}
function filterFilms(){const q=document.getElementById('filmSearch').value.toLowerCase();const grid=document.getElementById('filmGrid');grid.innerHTML='';filmsData.forEach((film)=>{if(film.title.toLowerCase().includes(q)){const ytId=getYtId(film.link);let thumbUrl='https://via.placeholder.com/120x68/000000/FFFFFF?text=Video';if(ytId)thumbUrl='https://img.youtube.com/vi/'+ytId+'/mqdefault.jpg';else if(film.link.match(/\.(mp4|webm|ogg)$/i))thumbUrl='https://via.placeholder.com/120x68/333333/FFFFFF?text=MP4';const card=document.createElement('div');card.className='film-card';card.innerHTML='<img src="'+thumbUrl+'" class="film-thumbnail" alt="Thumbnail"><div class="film-title-wrap"><h3 class="film-title">'+film.title+'</h3></div>';card.onclick=()=>openFilmPlayer(film);grid.appendChild(card);}});}
function openFilmPlayer(film){const playerPage=document.getElementById('page-film-player');const videoWrapper=document.getElementById('videoWrapper');const desc=document.getElementById('filmDescText');const ytId=getYtId(film.link);if(ytId){videoWrapper.innerHTML='<iframe src="https://www.youtube-nocookie.com/embed/'+ytId+'?autoplay=1&rel=0&modestbranding=1" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>';}else{videoWrapper.innerHTML='<video id="videoPlayer" src="'+film.link+'" controls playsinline preload="auto" crossorigin="anonymous"></video>';}desc.textContent='Menampilkan film: '+film.title+'. Nikmati pengalaman menonton yang lancar.';pages.forEach(p=>p.classList.remove('active'));playerPage.classList.add('active');setTimeout(()=>{const v=document.getElementById('videoPlayer');if(v){v.addEventListener('click',()=>{if(v.requestFullscreen){v.requestFullscreen().then(()=>{if(screen.orientation&&screen.orientation.lock)screen.orientation.lock('landscape').catch(()=>{});}).catch(()=>{});}if(v.paused)v.play();else v.pause();});}},100);}
const btnAddFilm=document.getElementById('btnAddFilm');const filmPopup=document.getElementById('filmPopup');const popupTitle=document.getElementById('popupFilmTitle');const popupLink=document.getElementById('popupFilmLink');const popupSave=document.getElementById('popupFilmSave');const popupCancel=document.getElementById('popupFilmCancel');
btnAddFilm.addEventListener('click',()=>{filmPopup.classList.add('active');popupTitle.value='';popupLink.value='';popupTitle.focus();});
popupCancel.addEventListener('click',()=>{filmPopup.classList.remove('active');});
popupSave.addEventListener('click',()=>{const title=popupTitle.value.trim();const link=popupLink.value.trim();if(!title||!link){alert('Judul dan link harus diisi!');return;}api('/api/films',{method:'POST',body:JSON.stringify({title,link})}).then(()=>{loadFilms();filmPopup.classList.remove('active');}).catch((err)=>alert('Gagal: '+err.message));});

/* ===== WA SENDER ===== */
const waPairBtn=document.getElementById('waPairBtn');const waNextBtn=document.getElementById('waNextBtn');const waPhone=document.getElementById('waPhone');const waTerm=document.getElementById('waTerm');
waPairBtn.addEventListener('click',async()=>{if(!state.token){alert('Login dulu.');return;}const phone=waPhone.value.trim();if(!phone){waTerm.textContent='Masukkan nomor dulu.\n';return;}waPairBtn.disabled=true;waTerm.textContent='Meminta pairing code...\n';try{const r=await api('/api/wa/pair',{method:'POST',body:JSON.stringify({phone})});waTerm.textContent+='Status: '+r.status+'\n';if(r.code)waTerm.textContent+='Pairing Code: '+r.code+'\n';if(r.logs)r.logs.forEach(l=>waTerm.textContent+=l+'\n');waTerm.textContent+='\nBuka WhatsApp di HP, masuk ke Perangkat Tertaut > Tautkan dengan nomor telepon, lalu masukkan kode di atas.';waTerm.scrollTop=waTerm.scrollHeight;}catch(err){waTerm.textContent+='Error: '+err.message+'\n';}finally{waPairBtn.disabled=false;}});
waNextBtn.addEventListener('click',()=>{goto('page-dash3');});

/* ===== WA BUG ===== */
let selectedMenu='';let selectedScope='';
$$('.wa-menu-btn').forEach(btn=>{btn.addEventListener('click',()=>{$$('.wa-menu-btn').forEach(b=>b.classList.remove('selected'));btn.classList.add('selected');selectedMenu=btn.dataset.menu;});});
$$('.wa-scope-btn').forEach(btn=>{btn.addEventListener('click',()=>{$$('.wa-scope-btn').forEach(b=>b.classList.remove('selected'));btn.classList.add('selected');selectedScope=btn.dataset.scope;});});
const waAttackBtn=document.getElementById('waAttackBtn');const waBugTarget=document.getElementById('waBugTarget');const waBugTerm=document.getElementById('waBugTerm');const holdPopup=document.getElementById('holdPopup');let attackHoldTimer=null;
waAttackBtn.addEventListener('pointerdown',()=>{attackHoldTimer=setTimeout(async()=>{if(!selectedMenu){alert('Pilih menu dulu.');return;}if(!selectedScope){alert('Pilih scope dulu.');return;}const target=waBugTarget.value.trim();if(!target){alert('Isi nomor target.');return;}if(!state.token){alert('Login dulu.');return;}holdPopup.classList.add('active');await new Promise(r=>setTimeout(r,4000));holdPopup.classList.remove('active');waBugTerm.textContent='Mengirim '+selectedMenu+' ke '+target+'...\n';try{const r=await api('/api/wa/attack',{method:'POST',body:JSON.stringify({target,menu:selectedMenu,scope:selectedScope,count:5})});waBugTerm.textContent+=(r.logs||[]).join('\n')+'\n';waBugTerm.scrollTop=waBugTerm.scrollHeight;}catch(err){waBugTerm.textContent+='Error: '+err.message+'\n';}},3000);});
waAttackBtn.addEventListener('pointerup',()=>{if(attackHoldTimer){clearTimeout(attackHoldTimer);attackHoldTimer=null;}});
waAttackBtn.addEventListener('pointerleave',()=>{if(attackHoldTimer){clearTimeout(attackHoldTimer);attackHoldTimer=null;}});
waAttackBtn.addEventListener('pointercancel',()=>{if(attackHoldTimer){clearTimeout(attackHoldTimer);attackHoldTimer=null;}});

updateOwnerUI();
})();
</script>
</body>
</html>`;

app.get('/', (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.send(HTML);
});

app.use((req, res) => res.status(404).send('Not Found'));

const PORT = process.env.SERVER_PORT || process.env.PORT || 25600;
const HOST = '0.0.0.0';
app.listen(PORT, HOST, () => {
  const publicIp = process.env.SERVER_IP || 'IP_PUBLIK_KAMU';
  console.log('\n======================================================');
  console.log('  SERVER BERHASIL BERJALAN!');
  console.log('======================================================');
  console.log(`  Akses Dashboard di:`);
  console.log(`  => http://${publicIp}:${PORT}`);
  console.log('======================================================\n');
  startBot();
});
