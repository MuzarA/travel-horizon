/* Nomad Horizon — backend shared by the Node.js server (server.js) and the Vercel function (api/index.js).
   All data lives in PostgreSQL (db/schema.sql). Without DATABASE_URL the public site still works:
   forms are delivered to Telegram, and the admin panel reports that the database is not connected. */
'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');
const zlib = require('zlib');
const { createDb } = require('./pg');
const { sendTelegram } = require('./telegram');
const { sendMail, mailConfigured, mailMode } = require('./mail');

const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const ON_VERCEL = !!process.env.VERCEL;
const DATABASE_URL = process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const TRUST_PROXY = process.env.TRUST_PROXY === '1' || ON_VERCEL;
const TIME_ZONE = process.env.TIME_ZONE || 'Asia/Bishkek';

const SESSION_MS = 12 * 60 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const BLOCK_MS = Number(process.env.LOGIN_BLOCK_SECONDS) > 0 ? Number(process.env.LOGIN_BLOCK_SECONDS) * 1000 : 15 * 60 * 1000;
const UPLOAD_MAX = 4 * 1024 * 1024;           // Vercel accepts request bodies up to 4.5 MB
const JSON_MAX = 256 * 1024;
const SOURCE_MAX = 1024 * 1024;
const EDITABLE = ['index.html', 'styles.css', 'script.js'];
const LANGS = ['en', 'ky', 'ru'];
const VERSION = '3.0.0';

/* --------------------------------------------- shared site data (vm) */
const TH = (function loadSiteData() {
  const sandbox = { window: {}, globalThis: {} };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const f of ['translations.js', 'catalog.js']) {
    vm.runInContext(fs.readFileSync(path.join(PUBLIC_DIR, f), 'utf8'), sandbox, { filename: f });
  }
  return JSON.parse(JSON.stringify(sandbox.TH));
})();
const SLUGS = TH.catalog.map((c) => c.slug);
const IDEAS = [];
TH.moods.forEach((m) => TH.durations.forEach((d) => IDEAS.push(m + '-' + d)));
const REGIONS = Object.keys(TH.regions.en);
const HOST_TYPES = TH.hostTypeKeys;
const SPOKEN = Object.keys(TH.spoken);

function defaultContent() {
  const en = TH.defaults.en;
  return { version: 2, updatedAt: new Date().toISOString(), hero: en.hero, journeys: en.journeys, land: en.land, destinations: {},
    contacts: { telegram: '', whatsapp: '', email: 'hello@nomadhorizon.example' }, locales: { ky: {}, ru: {} } };
}

/* ------------------------------------------------------------ database */
const DB = DATABASE_URL ? createDb(DATABASE_URL) : null;
const SCHEMA = fs.readFileSync(path.join(ROOT, 'db', 'schema.sql'), 'utf8');
let ready = null;

function init() {
  if (!DB) return Promise.resolve();
  if (!ready) ready = setup().catch((e) => { ready = null; throw e; });
  return ready;
}
async function setup() {
  await DB.tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(4173001)');      // one instance creates tables at a time
    await c.exec(SCHEMA);
    await c.query("INSERT INTO settings (key, value) VALUES ('content', $1) ON CONFLICT (key) DO NOTHING", [defaultContent()]);
    const first = await c.query("INSERT INTO settings (key, value) VALUES ('seeded', 'true') ON CONFLICT (key) DO NOTHING RETURNING key");
    if (first.rowCount) {
      for (const h of TH.exampleHosts) {
        await c.query(
          'INSERT INTO hosts (id, status, example, name, type, region, languages, about, about_lang, offer, contacts, show_contacts, image) ' +
          'VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT (id) DO NOTHING',
          [h.id, h.status || 'approved', !!h.example, h.name, h.type, h.region, h.languages, h.about, h.aboutLang || 'en', h.offer, h.contacts || {}, !!h.showContacts, h.image || '']);
      }
    }
  });
  await loadAuth();
}
async function one(text, params) { return (await DB.query(text, params)).rows[0] || null; }

function rowToRequest(r) {
  return { id: r.id, createdAt: r.created_at, updatedAt: r.updated_at || undefined, firstResponseAt: r.first_response_at || undefined,
    status: r.status, kind: r.kind, name: r.name, contact: r.contact, country: r.country, month: r.month, group: r.group_size || '',
    note: r.note, idea: r.idea, place: r.place, hostId: r.host_id || '', hostName: r.host_name, lang: r.lang, page: r.page, telegram: r.telegram, userId: r.user_id ? String(r.user_id) : undefined };
}
function rowToHost(h) {
  return { id: h.id, status: h.status, example: h.example, name: h.name, type: h.type, region: h.region, languages: h.languages,
    about: h.about, aboutLang: h.about_lang, offer: h.offer, contacts: h.contacts, showContacts: h.show_contacts, image: h.image,
    createdAt: h.created_at, updatedAt: h.updated_at };
}
function publicHost(h) {
  return { id: h.id, example: !!h.example, name: h.name, type: h.type, region: h.region, languages: h.languages, about: h.about, aboutLang: h.aboutLang,
    offer: h.offer, image: h.image || '', showContacts: !!h.showContacts,
    contacts: h.showContacts ? { telegram: (h.contacts || {}).telegram || '', whatsapp: (h.contacts || {}).whatsapp || '' } : {} };
}
async function getContent() {
  if (!DB) return defaultContent();
  const r = await one("SELECT value FROM settings WHERE key = 'content'");
  const c = (r && r.value) || defaultContent();
  c.locales = c.locales || {}; c.contacts = c.contacts || { telegram: '', whatsapp: '', email: '' }; c.destinations = c.destinations || {};
  return c;
}
/* Changes the site content inside a transaction (row lock), so two admins cannot overwrite each other. */
async function updateContent(change) {
  return DB.tx(async (c) => {
    const r = (await c.query("SELECT value FROM settings WHERE key = 'content' FOR UPDATE")).rows[0];
    const content = (r && r.value) || defaultContent();
    content.locales = content.locales || {};
    change(content);
    content.updatedAt = new Date().toISOString();
    await c.query("INSERT INTO settings (key, value, updated_at) VALUES ('content', $1, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()", [content]);
    return content;
  });
}
async function audit(ip, action, detail) {
  if (!DB) return;
  try { await DB.query('INSERT INTO audit_log (ip, action, detail) VALUES ($1, $2, $3)', [ip, action, detail || '']); } catch (e) { console.error('[audit] ' + e.message); }
}

/* --------------------------------------------------------------- auth */
function hashPassword(pw, salt) {
  salt = salt || crypto.randomBytes(16).toString('hex');
  return { salt, hash: crypto.scryptSync(String(pw), salt, 64).toString('hex') };
}
let AUTH = null;
async function loadAuth() {
  if (process.env.ADMIN_PASSWORD) { AUTH = AUTH && AUTH.env ? AUTH : Object.assign(hashPassword(process.env.ADMIN_PASSWORD), { env: true }); return; }
  const saved = await one("SELECT value FROM settings WHERE key = 'auth'");
  if (saved && saved.value && saved.value.salt) { AUTH = saved.value; return; }
  const pw = crypto.randomBytes(9).toString('base64url');
  const created = await DB.query("INSERT INTO settings (key, value) VALUES ('auth', $1) ON CONFLICT (key) DO NOTHING RETURNING key", [hashPassword(pw)]);
  if (created.rowCount) {
    console.log('\n  ┌──────────────────────────────────────────────┐');
    console.log('  │  First start: admin password created          │');
    console.log('  │  Password: ' + pw.padEnd(35) + '│');
    console.log('  │  Change it: node server.js set-password NEW   │');
    console.log('  └──────────────────────────────────────────────┘\n');
  }
  AUTH = (await one("SELECT value FROM settings WHERE key = 'auth'")).value;
}
async function setPassword(pw) {
  await init();
  await DB.query("INSERT INTO settings (key, value, updated_at) VALUES ('auth', $1, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()", [hashPassword(pw)]);
  await DB.query('DELETE FROM sessions');
}
function checkPassword(pw) {
  if (!AUTH || typeof pw !== 'string' || !pw.length || pw.length > 200) return false;
  const h = crypto.scryptSync(pw, AUTH.salt, 64);
  const expected = Buffer.from(AUTH.hash, 'hex');
  return h.length === expected.length && crypto.timingSafeEqual(h, expected);
}
function tokenHash(t) { return crypto.createHash('sha256').update(t).digest('hex'); }
function cookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) { try { out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); } catch (e) { /* ignore bad cookie */ } }
  });
  return out;
}
async function isAuthed(req) {
  if (!DB) return false;
  const t = cookies(req).th_admin;
  if (!t || !/^[a-f0-9]{64}$/.test(t)) return false;
  return !!(await one('SELECT 1 AS ok FROM sessions WHERE token_hash = $1 AND expires_at > now()', [tokenHash(t)]));
}
function secureCookie(req) {
  return PUBLIC_URL.startsWith('https://') || (TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https');
}

/* ------------------------------------------------------ visitor accounts */
const USER_SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const CODE_MS = 15 * 60 * 1000;
const CODE_TRIES = 5;
const RESEND_AFTER_MS = 60 * 1000;
const EMAIL_RE = /^[^\s@<>"(),;:\\[\]]+@[^\s@<>"(),;:\\[\]]+\.[A-Za-z]{2,}$/;
const DUMMY = hashPassword('not-a-real-password');

function publicUser(u) {
  return { id: String(u.id), name: u.name, email: u.email, emailVerified: !!u.email_verified, hasPassword: u.has_password !== false, lang: u.lang, createdAt: u.created_at };
}
function checkUserPassword(u, pw) {
  const salt = u ? u.password_salt : DUMMY.salt, hash = u ? u.password_hash : DUMMY.hash;
  if (typeof pw !== 'string' || !pw.length || pw.length > 200) return false;
  const h = crypto.scryptSync(pw, salt, 64), expected = Buffer.from(hash, 'hex');
  return !!u && h.length === expected.length && crypto.timingSafeEqual(h, expected);
}
async function currentUser(req) {
  if (!DB) return null;
  const t = cookies(req).th_user;
  if (!t || !/^[a-f0-9]{64}$/.test(t)) return null;
  const u = await one('SELECT u.* FROM user_sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now()', [tokenHash(t)]);
  if (u && !u.email_verified && mailConfigured()) return null;          // confirming the e-mail is required before anything else
  return u;
}
async function startUserSession(req, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await DB.query('DELETE FROM user_sessions WHERE expires_at < now()');
  await DB.query('INSERT INTO user_sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [tokenHash(token), userId, new Date(Date.now() + USER_SESSION_MS)]);
  await DB.query('UPDATE users SET last_login_at = now() WHERE id = $1', [userId]);
  return 'th_user=' + token + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + (USER_SESSION_MS / 1000) + (secureCookie(req) ? '; Secure' : '');
}
const CLEAR_USER_COOKIE = 'th_user=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0';

function codeHash(userId, purpose, code) { return tokenHash(userId + ':' + purpose + ':' + code); }
const MAIL_TEXT = {
  en: { verify: ['Your Nomad Horizon confirmation code', 'Your code to confirm your e-mail', 'Enter it on the site within 15 minutes.'],
    reset: ['Your Nomad Horizon password reset code', 'Your code to set a new password', 'Enter it on the site within 15 minutes. If you did not ask for it, ignore this e-mail.'],
    login: ['Your Nomad Horizon sign-in code', 'Your code to sign in', 'Enter it on the site within 15 minutes. If you did not try to sign in, just ignore this e-mail.'],
    hello: 'Hello' },
  ru: { verify: ['Код подтверждения Nomad Horizon', 'Ваш код для подтверждения почты', 'Введите его на сайте в течение 15 минут.'],
    reset: ['Код для сброса пароля Nomad Horizon', 'Ваш код для нового пароля', 'Введите его на сайте в течение 15 минут. Если вы не запрашивали сброс, просто проигнорируйте письмо.'],
    login: ['Код для входа в Nomad Horizon', 'Ваш код для входа', 'Введите его на сайте в течение 15 минут. Если вы не пытались войти, просто проигнорируйте письмо.'],
    hello: 'Здравствуйте' },
  ky: { verify: ['Nomad Horizon ырастоо коду', 'Почтаңызды ырастоо үчүн код', 'Аны сайтка 15 мүнөттүн ичинде жазыңыз.'],
    reset: ['Nomad Horizon сырсөздү калыбына келтирүү коду', 'Жаңы сырсөз үчүн код', 'Аны сайтка 15 мүнөттүн ичинде жазыңыз. Эгер сиз сураган жок болсоңуз, бул катты этибарга албаңыз.'],
    login: ['Nomad Horizon кирүү коду', 'Кирүү үчүн код', 'Аны сайтка 15 мүнөттүн ичинде жазыңыз. Эгер сиз кирүүгө аракет кылган жок болсоңуз, бул катты этибарга албаңыз.'],
    hello: 'Саламатсызбы' }
};
function mailCode(email, name, lang, purpose, code) {
  const t = MAIL_TEXT[lang] || MAIL_TEXT.en, m = t[purpose];
  const hello = name ? t.hello + ', ' + name + '!' : t.hello + '!';
  const text = hello + '\n\n' + m[1] + ': ' + code + '\n\n' + m[2] + '\n\n— Nomad Horizon';
  const html = '<div style="font-family:Arial,sans-serif;font-size:16px;color:#1d2a30;max-width:480px">' +
    '<p>' + escHtml(hello) + '</p><p>' + escHtml(m[1]) + ':</p>' +
    '<p style="font-size:32px;font-weight:bold;letter-spacing:6px;background:#f6f0e6;padding:12px 18px;border-radius:8px;display:inline-block">' + code + '</p>' +
    '<p style="color:#5b6b73">' + escHtml(m[2]) + '</p><p>— Nomad Horizon</p></div>';
  if (process.env.MAIL_LOG_CODES === '1') console.log('[mail] ' + purpose + ' code for ' + email + ': ' + code);   // tests and local debugging only
  return sendMail(email, m[0], text, html);
}

/* Sign-in code sent to an address (account may not exist yet). Returns 'sent', 'failed', 'off' or 'wait'. */
function loginCodeHash(email, code) { return tokenHash('login:' + email + ':' + code); }
async function sendLoginCode(email, name, lang, force) {
  if (!force) {
    const prev = await one('SELECT created_at FROM login_codes WHERE email = $1', [email]);
    if (prev && Date.now() - Date.parse(prev.created_at) < RESEND_AFTER_MS) return 'wait';
  }
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await DB.query('INSERT INTO login_codes (email, code_hash, attempts, name, lang, created_at, expires_at) VALUES ($1, $2, 0, $3, $4, now(), $5) ' +
    'ON CONFLICT (email) DO UPDATE SET code_hash = EXCLUDED.code_hash, attempts = 0, name = COALESCE(EXCLUDED.name, login_codes.name), lang = EXCLUDED.lang, created_at = now(), expires_at = EXCLUDED.expires_at',
    [email, loginCodeHash(email, code), name || null, LANGS.includes(lang) ? lang : 'en', new Date(Date.now() + CODE_MS)]);
  return mailCode(email, name, lang, 'login', code);
}
/* Returns { result: 'ok', row } or 'wrong' (with attemptsLeft) / 'expired'. */
async function useLoginCode(email, code) {
  const row = await one('SELECT * FROM login_codes WHERE email = $1', [email]);
  if (!row || Date.parse(row.expires_at) < Date.now() || row.attempts >= CODE_TRIES) return { result: 'expired' };
  const given = loginCodeHash(email, String(code || '').replace(/\s+/g, ''));
  const ok = given.length === row.code_hash.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(row.code_hash));
  if (!ok) {
    await DB.query('UPDATE login_codes SET attempts = attempts + 1 WHERE email = $1', [email]);
    const left = CODE_TRIES - row.attempts - 1;
    return left > 0 ? { result: 'wrong', attemptsLeft: left } : { result: 'expired' };
  }
  await DB.query('DELETE FROM login_codes WHERE email = $1', [email]);
  return { result: 'ok', row };
}

/* Creates a fresh 6-digit code, stores its hash and e-mails it. Returns 'sent', 'failed', 'off' or 'wait'. */
async function sendCode(user, purpose, force) {
  if (!force) {
    const prev = await one('SELECT created_at FROM email_codes WHERE user_id = $1 AND purpose = $2', [user.id, purpose]);
    if (prev && Date.now() - Date.parse(prev.created_at) < RESEND_AFTER_MS) return 'wait';
  }
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await DB.query('INSERT INTO email_codes (user_id, purpose, code_hash, attempts, created_at, expires_at) VALUES ($1, $2, $3, 0, now(), $4) ' +
    'ON CONFLICT (user_id, purpose) DO UPDATE SET code_hash = EXCLUDED.code_hash, attempts = 0, created_at = now(), expires_at = EXCLUDED.expires_at',
    [user.id, purpose, codeHash(user.id, purpose, code), new Date(Date.now() + CODE_MS)]);
  return mailCode(user.email, user.name, user.lang, purpose, code);
}
/* Checks a code. Returns 'ok', 'wrong' (with attemptsLeft), 'expired' or 'none'. */
async function useCode(user, purpose, code) {
  const row = await one('SELECT code_hash, attempts, expires_at FROM email_codes WHERE user_id = $1 AND purpose = $2', [user.id, purpose]);
  if (!row) return { result: 'none' };
  if (Date.parse(row.expires_at) < Date.now() || row.attempts >= CODE_TRIES) return { result: 'expired' };
  const given = codeHash(user.id, purpose, String(code || '').replace(/\s+/g, ''));
  const ok = given.length === row.code_hash.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(row.code_hash));
  if (!ok) {
    await DB.query('UPDATE email_codes SET attempts = attempts + 1 WHERE user_id = $1 AND purpose = $2', [user.id, purpose]);
    const left = CODE_TRIES - row.attempts - 1;
    return left > 0 ? { result: 'wrong', attemptsLeft: left } : { result: 'expired' };
  }
  await DB.query('DELETE FROM email_codes WHERE user_id = $1 AND purpose = $2', [user.id, purpose]);
  return { result: 'ok' };
}
function codeFail(res, r) {
  if (r.result === 'wrong') return fail(res, 400, 'wrong_code', { attemptsLeft: r.attemptsLeft });
  return fail(res, 400, 'code_expired');
}
function escHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function validEmail(v, raw) {
  const e = clean(raw).toLowerCase();
  if (!e || e.length > 254 || !EMAIL_RE.test(e)) { v.errors.push('email'); return ''; }
  return e;
}
function validNewPassword(v, raw, name) {
  if (typeof raw !== 'string' || raw.length < 8 || raw.length > 200 || !/\S/.test(raw)) { v.errors.push(name || 'password'); return ''; }
  return raw;
}
/* Failed sign-ins per address (shared table with the admin login, prefixed key): 5 wrong passwords → 15 minutes. */
async function loginBlockedFor(key) {
  const a = await one('SELECT failures, blocked_until FROM login_attempts WHERE ip = $1', [key]);
  const until = a && a.blocked_until ? Date.parse(a.blocked_until) : 0;
  return until > Date.now() ? Math.ceil((until - Date.now()) / 1000) : 0;
}
async function loginFailed(key) {
  const a = await one('SELECT failures, blocked_until FROM login_attempts WHERE ip = $1', [key]) || { failures: 0, blocked_until: null };
  const n = (a.blocked_until ? 0 : a.failures) + 1;
  if (n >= MAX_ATTEMPTS) {
    await DB.query('INSERT INTO login_attempts (ip, failures, blocked_until) VALUES ($1, 0, $2) ON CONFLICT (ip) DO UPDATE SET failures = 0, blocked_until = EXCLUDED.blocked_until', [key, new Date(Date.now() + BLOCK_MS)]);
    return { blocked: Math.ceil(BLOCK_MS / 1000) };
  }
  await DB.query('INSERT INTO login_attempts (ip, failures, blocked_until) VALUES ($1, $2, NULL) ON CONFLICT (ip) DO UPDATE SET failures = EXCLUDED.failures, blocked_until = NULL', [key, n]);
  return { attemptsLeft: MAX_ATTEMPTS - n };
}

/* ---------------------------------------------------------- rate limit */
const buckets = new Map();       // per process; good enough against floods from one address
function limited(key, max, windowMs) {
  const now = Date.now();
  if (buckets.size > 5000) for (const [k, b] of buckets) if (b.reset < now) buckets.delete(k);
  let b = buckets.get(key);
  if (!b || b.reset < now) { b = { n: 0, reset: now + windowMs }; buckets.set(key, b); }
  b.n += 1;
  return b.n > max;
}

/* ------------------------------------------------------------ helpers */
function clientIp(req) {
  if (TRUST_PROXY && req.headers['x-forwarded-for']) return String(req.headers['x-forwarded-for']).split(',')[0].trim();
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'"
};
function send(res, status, body, headers) {
  const h = Object.assign({}, SECURITY_HEADERS, headers || {});
  if (body !== undefined && body !== null && typeof body !== 'string' && !Buffer.isBuffer(body)) {
    body = JSON.stringify(body);
    h['Content-Type'] = 'application/json; charset=utf-8';
    h['Cache-Control'] = h['Cache-Control'] || 'no-store';
  }
  res.writeHead(status, h);
  res.end(body === undefined || body === null ? '' : body);
}
function fail(res, status, error, extra) { send(res, status, Object.assign({ error }, extra || {})); }
function httpError(status, message) { const e = new Error(message); e.status = status; return e; }

function readBody(req, limit) {
  // Vercel may hand over an already-read body; otherwise read the stream.
  if (req.readableEnded && req.body !== undefined) {
    const b = req.body;
    const buf = Buffer.isBuffer(b) ? b : Buffer.from(typeof b === 'string' ? b : JSON.stringify(b));
    return buf.length > limit ? Promise.reject(httpError(413, 'too_large')) : Promise.resolve(buf);
  }
  return new Promise((resolve, reject) => {
    const len = Number(req.headers['content-length'] || 0);
    if (len > limit) { req.resume(); return reject(httpError(413, 'too_large')); }
    const chunks = []; let size = 0; let done = false;
    req.on('data', (c) => {
      if (done) return;
      size += c.length;
      if (size > limit) { done = true; req.resume(); reject(httpError(413, 'too_large')); return; }
      chunks.push(c);
    });
    req.on('end', () => { if (!done) { done = true; resolve(Buffer.concat(chunks)); } });
    req.on('error', (e) => { if (!done) { done = true; reject(e); } });
  });
}
async function readJSONBody(req, limit) {
  const buf = await readBody(req, limit || JSON_MAX);
  try { const v = JSON.parse(buf.toString('utf8') || '{}'); if (v && typeof v === 'object') return v; } catch (e) { /* fall through */ }
  throw httpError(400, 'invalid_json');
}
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const o = new URL(origin);
    if (o.host === req.headers.host || o.host === req.headers['x-forwarded-host']) return true;
    if (PUBLIC_URL && o.origin === new URL(PUBLIC_URL).origin) return true;
  } catch (e) { return false; }
  return false;
}
function isJSON(req) { return /^application\/json\b/i.test(req.headers['content-type'] || ''); }
function newId(prefix) { return prefix + '-' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'); }

/* --------------------------------------------------------- validation */
function clean(v, multiline) {
  let s = String(v == null ? '' : v);
  s = multiline ? s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '') : s.replace(/[\u0000-\u001F\u007F]/g, ' ');
  return s.trim();
}
function V() { this.errors = []; }
V.prototype.str = function (obj, key, max, opts) {
  opts = opts || {};
  const raw = obj ? obj[key] : undefined;
  if (raw !== undefined && raw !== null && typeof raw !== 'string' && typeof raw !== 'number') { this.errors.push(opts.name || key); return ''; }
  const s = clean(raw, opts.multiline);
  if ((opts.required && !s) || s.length > max || (opts.min && s && s.length < opts.min)) this.errors.push(opts.name || key);
  return s;
};
V.prototype.oneOf = function (value, list, name, optional) {
  if (optional && (value === '' || value == null)) return '';
  if (list.indexOf(value) < 0) { this.errors.push(name); return ''; }
  return value;
};
V.prototype.image = function (obj, key, name) {
  const s = clean(obj ? obj[key] : '');
  if (!s) return '';
  if (/^\/uploads\/[a-f0-9]{24}\.(jpg|png|webp)$/.test(s)) return s;
  if (s.length <= 600 && /^https:\/\/[^\s"'<>\\]+$/i.test(s)) { try { if (new URL(s).protocol === 'https:') return s; } catch (e) { /* invalid */ } }
  this.errors.push(name || key);
  return '';
};

const HERO_F = { eyebrow: 120, titleLine: 80, titleEmphasis: 80, copyFirst: 400, copySecond: 400 };
const CARD_F = { label: 60, duration: 40, title: 80, description: 500, alt: 200 };
const LAND_F = { titleLine: 80, titleEmphasis: 80, description: 1500, alt: 200, caption: 160 };
const DEST_F = { name: 60, short: 200, story: 1500, alt: 200 };
function validateContent(body) {
  const v = new V(), lang = body.lang;
  if (LANGS.indexOf(lang) < 0) return { errors: ['lang'] };
  const req = lang === 'en';
  const hero = {};
  for (const k in HERO_F) hero[k] = v.str(body.hero, k, HERO_F[k], { name: 'hero.' + k, required: req && (k === 'titleLine' || k === 'titleEmphasis') });
  if (!Array.isArray(body.journeys) || body.journeys.length !== 3) v.errors.push('journeys');
  const journeys = [0, 1, 2].map((i) => {
    const src = Array.isArray(body.journeys) ? body.journeys[i] : null, c = {};
    for (const k in CARD_F) c[k] = v.str(src, k, CARD_F[k], { name: 'journeys.' + i + '.' + k, required: req && k === 'title', multiline: k === 'description' });
    c.image = v.image(src, 'image', 'journeys.' + i + '.image');
    return c;
  });
  const land = {};
  for (const k in LAND_F) land[k] = v.str(body.land, k, LAND_F[k], { name: 'land.' + k, required: req && k === 'titleLine', multiline: k === 'description' });
  land.image = v.image(body.land, 'image', 'land.image');
  const destinations = {};
  const srcD = body.destinations && typeof body.destinations === 'object' ? body.destinations : {};
  for (const slug of Object.keys(srcD)) {
    if (SLUGS.indexOf(slug) < 0) { v.errors.push('destinations.' + slug); continue; }
    const d = {};
    for (const k in DEST_F) d[k] = v.str(srcD[slug], k, DEST_F[k], { name: 'destinations.' + slug + '.' + k, multiline: k === 'story' });
    d.image = v.image(srcD[slug], 'image', 'destinations.' + slug + '.image');
    if (Object.keys(d).some((k) => d[k])) destinations[slug] = d;
  }
  return { errors: v.errors, lang, data: { hero, journeys, land, destinations } };
}
function validateHost(body, v, partial) {
  const out = {};
  const has = (k) => !partial || Object.prototype.hasOwnProperty.call(body, k);
  if (has('name')) out.name = v.str(body, 'name', 80, { required: true });
  if (has('type')) out.type = v.oneOf(body.type, HOST_TYPES, 'type');
  if (has('region')) out.region = v.oneOf(body.region, REGIONS, 'region');
  if (has('languages')) {
    const l = Array.isArray(body.languages) ? body.languages.filter((x) => SPOKEN.indexOf(x) >= 0) : [];
    if (!l.length || l.length > 10) v.errors.push('languages');
    out.languages = Array.from(new Set(l));
  }
  if (has('about')) out.about = v.str(body, 'about', 1500, { required: true, min: 20, multiline: true });
  if (has('aboutLang')) out.aboutLang = v.oneOf(body.aboutLang, LANGS, 'aboutLang');
  if (has('offer')) {
    const o = body.offer || {};
    out.offer = { title: v.str(o, 'title', 120, { required: true, name: 'offerTitle' }), duration: v.str(o, 'duration', 40, { required: true, name: 'offerDuration' }), priceFrom: null };
    if (o.priceFrom !== null && o.priceFrom !== undefined && o.priceFrom !== '') {
      const p = Number(o.priceFrom);
      if (!Number.isFinite(p) || p < 0 || p > 100000) v.errors.push('priceFrom'); else out.offer.priceFrom = Math.round(p);
    }
  }
  if (has('contacts')) {
    const c = body.contacts || {};
    const tg = v.str(c, 'telegram', 33, { name: 'telegram' }).replace(/^@/, '');
    const wa = v.str(c, 'whatsapp', 24, { name: 'whatsapp' });
    const em = v.str(c, 'email', 120, { name: 'email' });
    if (tg && !/^[A-Za-z0-9_]{5,32}$/.test(tg)) v.errors.push('telegram');
    if (wa && !/^\+?[0-9 ()-]{7,22}$/.test(wa)) v.errors.push('whatsapp');
    if (em && !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(em)) v.errors.push('email');
    if (!partial && !tg && !wa && !em) v.errors.push('telegram');
    out.contacts = { telegram: tg, whatsapp: wa, email: em };
  }
  if (has('showContacts')) out.showContacts = body.showContacts === true;
  if (has('image')) out.image = v.image(body, 'image', 'image');
  return out;
}
function sniffImage(buf) {
  if (buf.length > 3 && buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'jpg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) return 'png';
  if (buf.length > 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

/* --------------------------------------------------------------- stats */
const EVENTS = ['visit', 'planner_seen', 'planner_result', 'request_open', 'request_sent', 'contact_click', 'host_apply'];
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
async function count(event) {
  if (!DB) return;
  await DB.query('INSERT INTO stats_daily (day, event, count) VALUES ($1::date, $2, 1) ON CONFLICT (day, event) DO UPDATE SET count = stats_daily.count + 1',
    [dayFmt.format(new Date()), event]);
}

/* ------------------------------------------------------- static files */
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8' };
const gzCache = new Map();
async function serveFile(req, res, baseDir, rel, cacheControl) {
  let decoded;
  try { decoded = decodeURIComponent(rel); } catch (e) { return fail(res, 400, 'bad_path'); }
  if (decoded.indexOf('\0') >= 0) return fail(res, 400, 'bad_path');
  const file = path.normalize(path.join(baseDir, decoded));
  if (file !== baseDir && !file.startsWith(baseDir + path.sep)) return fail(res, 403, 'forbidden');
  let st;
  try { st = await fsp.stat(file); } catch (e) { return send(res, 404, 'Not found', { 'Content-Type': 'text/plain; charset=utf-8' }); }
  if (st.isDirectory()) return serveFile(req, res, baseDir, path.join(decoded, 'index.html'), cacheControl);
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const headers = { 'Content-Type': type, 'Cache-Control': cacheControl || 'no-cache', 'Last-Modified': st.mtime.toUTCString() };
  if (req.headers['if-modified-since'] && new Date(req.headers['if-modified-since']).getTime() >= Math.floor(st.mtimeMs / 1000) * 1000) return send(res, 304, null, headers);
  const compressible = /^(text\/|application\/(json|xml)|image\/svg)/.test(type) && st.size > 1024;
  if (compressible && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    const key = file + ':' + st.mtimeMs;
    let gz = gzCache.get(key);
    if (!gz) { gz = zlib.gzipSync(await fsp.readFile(file), { level: 9 }); gzCache.set(key, gz); }
    headers['Content-Encoding'] = 'gzip'; headers['Vary'] = 'Accept-Encoding';
    return send(res, 200, req.method === 'HEAD' ? null : gz, headers);
  }
  return send(res, 200, req.method === 'HEAD' ? null : await fsp.readFile(file), headers);
}

/* --------------------------------------------------------------- API */
const routes = [];
/* need: 'auth' = admin session and database, 'user' = visitor session and database, 'db' = database, false = works without a database */
function on(method, pattern, need, handler) { routes.push({ method, pattern, need, handler }); }

on('GET', /^\/api\/health$/, false, async (req, res) => {
  let database = DB ? 'connected' : 'not_configured';
  if (DB) { try { await DB.query('SELECT 1'); } catch (e) { database = 'unreachable'; } }
  send(res, 200, { ok: true, version: VERSION, database, telegram: !!process.env.TELEGRAM_BOT_TOKEN, mail: mailMode(), hosting: ON_VERCEL ? 'vercel' : 'node' });
});

on('GET', /^\/api\/content$/, false, async (req, res, ip, m, ctx) => send(res, 200, ctx.db ? await getContent() : defaultContent()));

on('PUT', /^\/api\/content$/, 'auth', async (req, res, ip) => {
  const r = validateContent(await readJSONBody(req));
  if (r.errors.length) return fail(res, 400, 'invalid', { fields: r.errors });
  const content = await updateContent((c) => {
    if (r.lang === 'en') { c.hero = r.data.hero; c.journeys = r.data.journeys; c.land = r.data.land; c.destinations = r.data.destinations; }
    else c.locales[r.lang] = r.data;
  });
  await audit(ip, 'content.save', r.lang);
  send(res, 200, { ok: true, updatedAt: content.updatedAt });
});

on('PUT', /^\/api\/contacts$/, 'auth', async (req, res, ip) => {
  const body = await readJSONBody(req), v = new V();
  const telegram = v.str(body, 'telegram', 33).replace(/^@/, '');
  const whatsapp = v.str(body, 'whatsapp', 24);
  const email = v.str(body, 'email', 120);
  if (telegram && !/^[A-Za-z0-9_]{5,32}$/.test(telegram)) v.errors.push('telegram');
  if (whatsapp && !/^\+?[0-9 ()-]{7,22}$/.test(whatsapp)) v.errors.push('whatsapp');
  if (email && !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email)) v.errors.push('email');
  if (v.errors.length) return fail(res, 400, 'invalid', { fields: v.errors });
  await updateContent((c) => { c.contacts = { telegram, whatsapp, email }; });
  await audit(ip, 'contacts.save');
  send(res, 200, { ok: true });
});

on('POST', /^\/api\/login$/, 'db', async (req, res, ip) => {
  const a = await one('SELECT failures, blocked_until FROM login_attempts WHERE ip = $1', [ip]) || { failures: 0, blocked_until: null };
  const now = Date.now(), until = a.blocked_until ? Date.parse(a.blocked_until) : 0;
  if (until > now) return fail(res, 429, 'blocked', { retryAfterSeconds: Math.ceil((until - now) / 1000) });
  const failures = until ? 0 : a.failures;
  const body = await readJSONBody(req, 4096);
  if (!checkPassword(body.password)) {
    const n = failures + 1;
    if (n >= MAX_ATTEMPTS) {
      await DB.query('INSERT INTO login_attempts (ip, failures, blocked_until) VALUES ($1, 0, $2) ON CONFLICT (ip) DO UPDATE SET failures = 0, blocked_until = EXCLUDED.blocked_until', [ip, new Date(now + BLOCK_MS)]);
      await audit(ip, 'login.blocked');
      return fail(res, 429, 'blocked', { retryAfterSeconds: Math.ceil(BLOCK_MS / 1000) });
    }
    await DB.query('INSERT INTO login_attempts (ip, failures, blocked_until) VALUES ($1, $2, NULL) ON CONFLICT (ip) DO UPDATE SET failures = EXCLUDED.failures, blocked_until = NULL', [ip, n]);
    await audit(ip, 'login.fail');
    return fail(res, 401, 'wrong_password', { attemptsLeft: MAX_ATTEMPTS - n });
  }
  const token = crypto.randomBytes(32).toString('hex');
  await DB.query('DELETE FROM login_attempts WHERE ip = $1', [ip]);
  await DB.query('DELETE FROM sessions WHERE expires_at < now()');
  await DB.query('INSERT INTO sessions (token_hash, expires_at) VALUES ($1, $2)', [tokenHash(token), new Date(now + SESSION_MS)]);
  await audit(ip, 'login.ok');
  send(res, 200, { ok: true, expiresInSeconds: SESSION_MS / 1000 }, {
    'Set-Cookie': 'th_admin=' + token + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + (SESSION_MS / 1000) + (secureCookie(req) ? '; Secure' : '')
  });
});

on('POST', /^\/api\/logout$/, false, async (req, res, ip) => {
  const t = cookies(req).th_admin;
  if (t && DB) { await DB.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash(t)]); await audit(ip, 'logout'); }
  send(res, 200, { ok: true }, { 'Set-Cookie': 'th_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' });
});

on('GET', /^\/api\/session$/, false, async (req, res, ip, m, ctx) => send(res, 200, { authenticated: ctx.db ? await isAuthed(req) : false, database: ctx.db }));

on('POST', /^\/api\/uploads$/, 'auth', async (req, res, ip) => {
  const ct = (req.headers['content-type'] || '').toLowerCase();
  if (!/^image\/(jpeg|png|webp)$/.test(ct.split(';')[0].trim())) return fail(res, 415, 'unsupported_type');
  const buf = await readBody(req, UPLOAD_MAX);
  const ext = sniffImage(buf);
  if (!ext) return fail(res, 415, 'not_an_image');
  const name = crypto.randomBytes(12).toString('hex') + '.' + ext;
  await DB.query('INSERT INTO uploads (name, mime, size, data) VALUES ($1, $2, $3, $4)', [name, ext === 'jpg' ? 'image/jpeg' : 'image/' + ext, buf.length, buf]);
  await audit(ip, 'upload', name + ' ' + buf.length);
  send(res, 201, { url: '/uploads/' + name, size: buf.length });
});

on('POST', /^\/api\/requests$/, false, async (req, res, ip, m, ctx) => {
  let db = ctx.db;
  const body = await readJSONBody(req, 16 * 1024);
  if (body.website) return send(res, 201, { ok: true });                          // honeypot: pretend success
  if (limited('req:' + ip, 5, 10 * 60 * 1000)) return fail(res, 429, 'too_many');
  const v = new V();
  const kind = v.oneOf(body.kind, ['trip', 'place', 'host', 'general'], 'kind');
  const r = {
    id: newId('r'), createdAt: new Date().toISOString(), status: 'new', kind,
    name: v.str(body, 'name', 80, { required: true }),
    contact: v.str(body, 'contact', 120, { required: true, min: 3 }),
    country: v.str(body, 'country', 60), month: v.str(body, 'month', 40),
    group: '', note: v.str(body, 'note', 800, { multiline: true }),
    idea: kind === 'trip' ? v.oneOf(body.idea, IDEAS, 'idea') : '',
    place: kind === 'place' ? v.oneOf(body.place, SLUGS, 'place') : '',
    hostId: '', hostName: '',
    lang: v.oneOf(body.lang || 'en', LANGS, 'lang'), page: v.str(body, 'page', 100)
  };
  if (body.group !== undefined && body.group !== '' && body.group !== null) {
    const g = Number(body.group);
    if (!Number.isInteger(g) || g < 1 || g > 99) v.errors.push('group'); else r.group = g;
  }
  if (kind === 'host') {
    const h = db ? await one("SELECT id, name FROM hosts WHERE id = $1 AND status = 'approved'", [String(body.hostId || '')])
      : TH.exampleHosts.find((x) => x.id === body.hostId);
    if (!h) v.errors.push('hostId'); else { r.hostId = h.id; r.hostName = h.name; }
  }
  if (v.errors.length) return fail(res, 400, 'invalid', { fields: v.errors });
  let user = null;
  if (db) { try { user = await currentUser(req); } catch (e) { user = null; } }
  if (db) {
    try {
      await DB.query('INSERT INTO requests (id, created_at, kind, name, contact, country, month, group_size, note, idea, place, host_id, host_name, lang, page, user_id) ' +
        'VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)',
        [r.id, r.createdAt, r.kind, r.name, r.contact, r.country, r.month, r.group || null, r.note, r.idea, r.place, r.hostId || null, r.hostName, r.lang, r.page, user ? user.id : null]);
      await count('request_sent');
    } catch (e) { console.error('[database] request not saved: ' + e.message); db = false; }
  }
  const what = r.idea ? 'Trip idea: ' + TH.routes.en[r.idea].title + ' (' + r.idea + ')'
    : r.place ? 'Question about: ' + TH.places.en[r.place].name
      : r.hostId ? 'Message to host: ' + r.hostName + ' (' + r.hostId + ')' : 'General enquiry';
  const text = '🧭 New request · Nomad Horizon\n' + what + '\nName: ' + r.name + '\nContact: ' + r.contact +
    (r.country ? '\nCountry: ' + r.country : '') + (r.month ? '\nWhen: ' + r.month : '') + (r.group ? '\nTravellers: ' + r.group : '') +
    (r.note ? '\nNote: ' + r.note : '') + (user ? '\nAccount: ' + user.email + (user.email_verified ? ' (confirmed)' : '') : '') + '\nLanguage: ' + r.lang.toUpperCase() + '\nTime: ' + r.createdAt;
  const telegram = await sendTelegram(text);
  if (db) {
    await DB.query('UPDATE requests SET telegram = $2 WHERE id = $1', [r.id, telegram]).catch(() => {});
    return send(res, 201, { ok: true, id: r.id });
  }
  if (telegram !== 'sent') return fail(res, 502, 'delivery_failed', { telegram });   // nowhere to keep it: tell the visitor
  send(res, 201, { ok: true });
});

on('GET', /^\/api\/requests$/, 'auth', async (req, res) => {
  const rows = (await DB.query('SELECT * FROM requests ORDER BY created_at DESC LIMIT 500')).rows;
  send(res, 200, { requests: rows.map(rowToRequest) });
});

on('PATCH', /^\/api\/requests\/([a-z0-9-]+)$/, 'auth', async (req, res, ip, m) => {
  const body = await readJSONBody(req, 2048);
  if (['new', 'progress', 'done'].indexOf(body.status) < 0) return fail(res, 400, 'invalid', { fields: ['status'] });
  const r = await one('UPDATE requests SET status = $2, updated_at = now(), ' +
    "first_response_at = CASE WHEN status = 'new' AND $2 <> 'new' AND first_response_at IS NULL THEN now() ELSE first_response_at END " +
    'WHERE id = $1 RETURNING *', [m[1], body.status]);
  if (!r) return fail(res, 404, 'not_found');
  await audit(ip, 'request.status', r.id + ' ' + r.status);
  send(res, 200, { ok: true, request: rowToRequest(r) });
});

/* ------------------------------------------------ frontend for travelhorizon-1 (/tours/)
   The TravelHorizon API on Render (https://travelhorizon-1.onrender.com/api-docs/) accepts only same-origin
   browser requests and sends no CORS headers. So the /tours/ frontend calls /api/th1/* here, and this server
   forwards the call. Only the public and customer methods are forwarded — never the admin ones.
   Only that API's own cookies (travelhorizon_*) go there; this site's cookies (th_*) never leave. */
const TH1_API = (process.env.TH1_API_URL || 'https://travelhorizon-1.onrender.com').replace(/\/+$/, '');
const TH1_PATHS = /^(content|catalog|contact|customer\/(csrf|register|login|verify-email|resend-code|password-reset\/request|password-reset\/confirm|me|logout))$/;
const TH1_TIMEOUT_MS = Number(process.env.TH1_TIMEOUT_MS) || 50000;     // a free Render server may sleep ~30–50 s

async function th1Proxy(req, res, ip, m) {
  const path = m[1];
  if (!TH1_PATHS.test(path)) return fail(res, 404, 'not_found');
  if (limited('th1:' + ip, 120, 60 * 1000)) return fail(res, 429, 'too_many');
  const headers = { Accept: 'application/json', Origin: TH1_API, Referer: TH1_API + '/', 'X-Forwarded-For': ip };
  if (req.headers['accept-language']) headers['Accept-Language'] = String(req.headers['accept-language']).slice(0, 200);
  const csrf = req.headers['x-csrf-token'];
  if (csrf && /^[A-Za-z0-9._~+\/=-]{1,256}$/.test(csrf)) headers['X-CSRF-Token'] = csrf;
  const jar = String(req.headers.cookie || '').split(';').map((c) => c.trim())
    .filter((c) => /^travelhorizon_[A-Za-z0-9_]+=/.test(c) || /^__Host-travelhorizon_[A-Za-z0-9_]+=/.test(c));
  if (jar.length) headers.Cookie = jar.join('; ');
  let body;
  if (req.method === 'POST') { headers['Content-Type'] = 'application/json'; body = JSON.stringify(await readJSONBody(req, 32 * 1024)); }
  const search = new URL(req.url, 'http://x').searchParams; search.delete('__path');
  const qs = search.toString();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TH1_TIMEOUT_MS);
  let up;
  try {
    up = await fetch(TH1_API + '/api/' + path + (qs ? '?' + qs : ''), { method: req.method, headers, body, redirect: 'manual', signal: ctl.signal });
  } catch (e) {
    clearTimeout(timer);
    console.error('[th1] ' + path + ': ' + e.message);
    return fail(res, e.name === 'AbortError' ? 504 : 502, e.name === 'AbortError' ? 'upstream_timeout' : 'upstream_unreachable');
  }
  let text;
  try { text = await up.text(); } finally { clearTimeout(timer); }
  const out = { 'Cache-Control': 'no-store' };
  const ct = up.headers.get('content-type') || '';
  out['Content-Type'] = /json/i.test(ct) ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8';
  if (up.headers.get('retry-after')) out['Retry-After'] = up.headers.get('retry-after');
  const set = typeof up.headers.getSetCookie === 'function' ? up.headers.getSetCookie() : [];
  const cookiesOut = set.filter((c) => /^(__Host-)?travelhorizon_[A-Za-z0-9_]+=/.test(c)).map((c) => {
    let v = c.replace(/;\s*Domain=[^;]*/ig, '');                       // the cookie now belongs to this site
    if (!secureCookie(req)) v = v.replace(/;\s*Secure/ig, '').replace(/^__Host-/, '');   // plain-http local runs only
    return v;
  });
  if (cookiesOut.length) out['Set-Cookie'] = cookiesOut;
  send(res, up.status >= 300 && up.status < 400 ? 502 : up.status, text, out);
}
on('GET', /^\/api\/th1\/([a-z\/-]{1,60})$/, false, th1Proxy);
on('POST', /^\/api\/th1\/([a-z\/-]{1,60})$/, false, th1Proxy);

/* visitor accounts */
on('GET', /^\/api\/auth\/me$/, false, async (req, res, ip, m, ctx) => {
  const u = ctx.db ? await currentUser(req) : null;
  send(res, 200, { user: u ? publicUser(u) : null, emailConfirmation: mailConfigured(), codeLogin: mailConfigured() && ctx.db, google: googleConfigured() && ctx.db, database: ctx.db });
});

on('POST', /^\/api\/auth\/register$/, 'db', async (req, res, ip) => {
  const body = await readJSONBody(req, 4096);
  if (body.website) return send(res, 201, { ok: true });                          // honeypot
  const v = new V();
  const name = v.str(body, 'name', 80, { required: true });
  const email = validEmail(v, body.email);
  const password = validNewPassword(v, body.password);
  const lang = v.oneOf(body.lang || 'en', LANGS, 'lang');
  if (body.consent !== true) v.errors.push('consent');
  if (v.errors.length) return fail(res, 400, 'invalid', { fields: v.errors });
  if (limited('reg:' + ip, 10, 60 * 60 * 1000)) return fail(res, 429, 'too_many');
  const p = hashPassword(password), confirm = mailConfigured();
  const u = await one('INSERT INTO users (email, name, password_salt, password_hash, email_verified, lang) VALUES ($1, $2, $3, $4, $5, $6) ' +
    'ON CONFLICT (email) DO NOTHING RETURNING *', [email, name, p.salt, p.hash, !confirm, lang]);
  if (!u) return fail(res, 409, 'email_taken', { fields: ['email'] });
  await audit(ip, 'user.register', u.email);
  if (confirm) {                                   // no session until the code from the e-mail is entered
    const mail = await sendLoginCode(email, name, lang, true);
    return send(res, 201, { ok: true, verificationRequired: true, email, mail });
  }
  const cookie = await startUserSession(req, u.id);
  send(res, 201, { ok: true, user: publicUser(u), verificationRequired: false, mail: 'off' }, { 'Set-Cookie': cookie });
});

on('POST', /^\/api\/auth\/login$/, 'db', async (req, res, ip) => {
  const key = 'user:' + ip;
  const wait = await loginBlockedFor(key);
  if (wait) return fail(res, 429, 'blocked', { retryAfterSeconds: wait });
  const body = await readJSONBody(req, 4096);
  const email = clean(body.email).toLowerCase().slice(0, 254);
  const u = email ? await one('SELECT * FROM users WHERE email = $1', [email]) : null;
  if (!checkUserPassword(u, body.password)) {
    const r = await loginFailed(key);
    if (r.blocked) return fail(res, 429, 'blocked', { retryAfterSeconds: r.blocked });
    return fail(res, 401, 'wrong_credentials', { attemptsLeft: r.attemptsLeft });
  }
  await DB.query('DELETE FROM login_attempts WHERE ip = $1', [key]);
  if (!u.email_verified && mailConfigured()) {     // right password, but the address is not confirmed yet: send a code instead of a session
    const mail = await sendLoginCode(u.email, u.name, u.lang, false);
    return fail(res, 403, 'verify_required', { email: u.email, mail });
  }
  const cookie = await startUserSession(req, u.id);
  send(res, 200, { ok: true, user: publicUser(u) }, { 'Set-Cookie': cookie });
});

/* Sign in with Google (OAuth 2.0 authorization code flow, server side, no packages).
   Needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (Google Cloud Console → APIs & Services → Credentials →
   OAuth client ID → Web application, redirect URI <site>/api/auth/google/callback).
   Google confirms the e-mail, so the account is created (or signed in) without a code. */
function googleConfigured() { return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET); }
const GOOGLE_AUTH_URL = process.env.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = process.env.GOOGLE_USERINFO_URL || 'https://openidconnect.googleapis.com/v1/userinfo';
function siteBase(req) {
  return PUBLIC_URL || ((TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https' ? 'https://' : 'http://') + req.headers.host);
}
function redirect(res, location, cookies) {
  const h = Object.assign({}, SECURITY_HEADERS, { Location: location, 'Cache-Control': 'no-store' });
  if (cookies && cookies.length) h['Set-Cookie'] = cookies;
  res.writeHead(302, h);
  res.end();
}
const GSTATE_CLEAR = 'th_gstate=; HttpOnly; SameSite=Lax; Path=/api/auth/google; Max-Age=0';

on('GET', /^\/api\/auth\/google$/, false, async (req, res, ip, m, ctx) => {
  if (!googleConfigured() || !ctx.db) return redirect(res, '/?auth=google_off#login');
  if (limited('google:' + ip, 30, 10 * 60 * 1000)) return redirect(res, '/?auth=too_many#login');
  const state = crypto.randomBytes(24).toString('hex');
  const q = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: siteBase(req) + '/api/auth/google/callback',
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account'
  });
  redirect(res, GOOGLE_AUTH_URL + '?' + q.toString(),
    ['th_gstate=' + state + '; HttpOnly; SameSite=Lax; Path=/api/auth/google; Max-Age=600' + (secureCookie(req) ? '; Secure' : '')]);
});

on('GET', /^\/api\/auth\/google\/callback$/, false, async (req, res, ip, m, ctx) => {
  const url = new URL(req.url, 'http://x');
  const state = url.searchParams.get('state') || '', code = url.searchParams.get('code') || '';
  const saved = cookies(req).th_gstate || '';
  const failTo = (why) => redirect(res, '/?auth=' + why + '#login', [GSTATE_CLEAR]);
  if (!googleConfigured() || !ctx.db) return failTo('google_off');
  if (url.searchParams.get('error')) return failTo('google_cancelled');           // the visitor pressed "Cancel" at Google
  if (!code || !/^[a-f0-9]{48}$/.test(state) || state.length !== saved.length ||
      !crypto.timingSafeEqual(Buffer.from(state), Buffer.from(saved))) return failTo('google_failed');
  let info;
  try {
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 10000);
    const tr = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST', signal: ctl.signal,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: siteBase(req) + '/api/auth/google/callback', grant_type: 'authorization_code' }).toString()
    });
    const tok = await tr.json().catch(() => ({}));
    if (!tr.ok || !tok.access_token) throw new Error('token ' + tr.status + ' ' + (tok.error || ''));
    const ur = await fetch(GOOGLE_USERINFO_URL, { headers: { Authorization: 'Bearer ' + tok.access_token }, signal: ctl.signal });
    info = await ur.json().catch(() => ({}));
    clearTimeout(timer);
    if (!ur.ok) throw new Error('userinfo ' + ur.status);
  } catch (e) {
    console.error('[google] ' + e.message);
    return failTo('google_failed');
  }
  const email = clean(info.email).toLowerCase();
  if (!email || !EMAIL_RE.test(email) || email.length > 254 || !(info.email_verified === true || info.email_verified === 'true')) return failTo('google_unverified');
  let u = await one('SELECT * FROM users WHERE email = $1', [email]);
  if (!u) {
    const p = hashPassword(crypto.randomBytes(32).toString('hex'));
    const name = clean(info.name || info.given_name || '').slice(0, 80) || email.split('@')[0].slice(0, 80);
    const lang = LANGS.includes(String(info.locale || '').slice(0, 2)) ? String(info.locale).slice(0, 2) : 'en';
    u = await one('INSERT INTO users (email, name, password_salt, password_hash, email_verified, has_password, lang) VALUES ($1, $2, $3, $4, true, false, $5) ' +
      'ON CONFLICT (email) DO UPDATE SET email_verified = true RETURNING *', [email, name, p.salt, p.hash, lang]);
    await audit(ip, 'user.register.google', email);
  } else if (!u.email_verified) {
    u = await one('UPDATE users SET email_verified = true WHERE id = $1 RETURNING *', [u.id]);
  }
  const session = await startUserSession(req, u.id);
  redirect(res, '/?auth=google_ok#account', [session, GSTATE_CLEAR]);
});

/* Sign in (or sign up) with a code from the e-mail — no password. */
on('POST', /^\/api\/auth\/code$/, 'db', async (req, res, ip) => {
  const body = await readJSONBody(req, 2048);
  if (body.website) return send(res, 200, { ok: true });                          // honeypot
  const v = new V();
  const email = validEmail(v, body.email);
  const name = body.name ? v.str(body, 'name', 80) : '';
  const lang = v.oneOf(body.lang || 'en', LANGS, 'lang');
  if (body.consent !== true) v.errors.push('consent');
  if (v.errors.length) return fail(res, 400, 'invalid', { fields: v.errors });
  if (!mailConfigured()) return fail(res, 503, 'mail_not_configured');
  if (limited('code:' + ip, 10, 60 * 60 * 1000)) return fail(res, 429, 'too_many');
  const u = await one('SELECT name, lang FROM users WHERE email = $1', [email]);
  const r = await sendLoginCode(email, u ? u.name : name, u ? u.lang : lang, false);
  if (r === 'wait') return fail(res, 429, 'wait', { retryAfterSeconds: Math.ceil(RESEND_AFTER_MS / 1000) });
  if (r !== 'sent') return fail(res, 502, 'mail_failed');
  if (!u && name) await DB.query('UPDATE login_codes SET name = $2 WHERE email = $1', [email, name]);
  send(res, 200, { ok: true });                    // same answer for new and existing addresses
});

on('POST', /^\/api\/auth\/code\/verify$/, 'db', async (req, res, ip) => {
  const body = await readJSONBody(req, 2048), v = new V();
  const email = validEmail(v, body.email);
  if (!/^\s*\d{6}\s*$/.test(String(body.code || ''))) v.errors.push('code');
  if (v.errors.length) return fail(res, 400, 'invalid', { fields: v.errors });
  if (limited('codeverify:' + ip, 30, 10 * 60 * 1000)) return fail(res, 429, 'too_many');
  const r = await useLoginCode(email, body.code);
  if (r.result !== 'ok') return codeFail(res, r);
  let u = await one('SELECT * FROM users WHERE email = $1', [email]), created = false;
  if (!u) {
    const p = hashPassword(crypto.randomBytes(32).toString('hex'));
    const name = clean(r.row.name || body.name || '').slice(0, 80) || email.split('@')[0].slice(0, 80);
    u = await one('INSERT INTO users (email, name, password_salt, password_hash, email_verified, has_password, lang) VALUES ($1, $2, $3, $4, true, false, $5) ' +
      'ON CONFLICT (email) DO UPDATE SET email_verified = true RETURNING *', [email, name, p.salt, p.hash, r.row.lang || 'en']);
    created = true;
    await audit(ip, 'user.register.code', email);
  } else if (!u.email_verified) {
    u = await one('UPDATE users SET email_verified = true WHERE id = $1 RETURNING *', [u.id]);
    await audit(ip, 'user.verified', email);
  }
  const cookie = await startUserSession(req, u.id);
  send(res, 200, { ok: true, user: publicUser(u), created }, { 'Set-Cookie': cookie });
});

on('POST', /^\/api\/auth\/logout$/, false, async (req, res) => {
  const t = cookies(req).th_user;
  if (t && DB && /^[a-f0-9]{64}$/.test(t)) await DB.query('DELETE FROM user_sessions WHERE token_hash = $1', [tokenHash(t)]);
  send(res, 200, { ok: true }, { 'Set-Cookie': CLEAR_USER_COOKIE });
});

on('POST', /^\/api\/auth\/verify$/, 'user', async (req, res, ip, m, ctx) => {
  const u = ctx.user;
  if (u.email_verified) return send(res, 200, { ok: true, user: publicUser(u) });
  const body = await readJSONBody(req, 1024);
  const r = await useCode(u, 'verify', body.code);
  if (r.result !== 'ok') return codeFail(res, r);
  const row = await one('UPDATE users SET email_verified = true WHERE id = $1 RETURNING *', [u.id]);
  await audit(ip, 'user.verified', u.email);
  send(res, 200, { ok: true, user: publicUser(row) });
});

on('POST', /^\/api\/auth\/resend$/, 'user', async (req, res, ip, m, ctx) => {
  if (ctx.user.email_verified) return fail(res, 400, 'already_verified');
  if (!mailConfigured()) return fail(res, 503, 'mail_not_configured');
  const r = await sendCode(ctx.user, 'verify', false);
  if (r === 'wait') return fail(res, 429, 'wait', { retryAfterSeconds: Math.ceil(RESEND_AFTER_MS / 1000) });
  if (r !== 'sent') return fail(res, 502, 'mail_failed');
  send(res, 200, { ok: true });
});

on('POST', /^\/api\/auth\/forgot$/, 'db', async (req, res, ip) => {
  if (!mailConfigured()) return fail(res, 503, 'mail_not_configured');
  const body = await readJSONBody(req, 1024), v = new V();
  const email = validEmail(v, body.email);
  if (v.errors.length) return fail(res, 400, 'invalid', { fields: v.errors });
  if (limited('forgot:' + ip, 5, 60 * 60 * 1000)) return fail(res, 429, 'too_many');
  const u = await one('SELECT * FROM users WHERE email = $1', [email]);
  if (u) {
    const r = await sendCode(u, 'reset', false);
    if (r === 'failed') return fail(res, 502, 'mail_failed');
  }
  send(res, 200, { ok: true });                                                    // same answer whether the address exists or not
});

on('POST', /^\/api\/auth\/reset$/, 'db', async (req, res, ip) => {
  const body = await readJSONBody(req, 4096), v = new V();
  const email = validEmail(v, body.email);
  const password = validNewPassword(v, body.password);
  if (!/^\s*\d{6}\s*$/.test(String(body.code || ''))) v.errors.push('code');
  if (v.errors.length) return fail(res, 400, 'invalid', { fields: v.errors });
  const u = await one('SELECT * FROM users WHERE email = $1', [email]);
  if (!u) return fail(res, 400, 'code_expired');
  const r = await useCode(u, 'reset', body.code);
  if (r.result !== 'ok') return codeFail(res, r);
  const p = hashPassword(password);
  const row = await one('UPDATE users SET password_salt = $2, password_hash = $3, email_verified = true, has_password = true WHERE id = $1 RETURNING *', [u.id, p.salt, p.hash]);
  await DB.query('DELETE FROM user_sessions WHERE user_id = $1', [u.id]);             // sign out everywhere
  await audit(ip, 'user.reset', u.email);
  const cookie = await startUserSession(req, u.id);
  send(res, 200, { ok: true, user: publicUser(row) }, { 'Set-Cookie': cookie });
});

on('PATCH', /^\/api\/auth\/me$/, 'user', async (req, res, ip, m, ctx) => {
  const body = await readJSONBody(req, 2048), v = new V();
  const name = body.name !== undefined ? v.str(body, 'name', 80, { required: true }) : ctx.user.name;
  const lang = body.lang !== undefined ? v.oneOf(body.lang, LANGS, 'lang') : ctx.user.lang;
  if (v.errors.length) return fail(res, 400, 'invalid', { fields: v.errors });
  const row = await one('UPDATE users SET name = $2, lang = $3 WHERE id = $1 RETURNING *', [ctx.user.id, name, lang]);
  send(res, 200, { ok: true, user: publicUser(row) });
});

on('POST', /^\/api\/auth\/password$/, 'user', async (req, res, ip, m, ctx) => {
  const body = await readJSONBody(req, 2048), v = new V();
  const password = validNewPassword(v, body.newPassword, 'newPassword');
  if (v.errors.length) return fail(res, 400, 'invalid', { fields: v.errors });
  // an account made by a code has no password yet: the first one is set without the "current password"
  if (ctx.user.has_password !== false && !checkUserPassword(ctx.user, body.currentPassword)) return fail(res, 401, 'wrong_password', { fields: ['currentPassword'] });
  const p = hashPassword(password);
  await DB.query('UPDATE users SET password_salt = $2, password_hash = $3, has_password = true WHERE id = $1', [ctx.user.id, p.salt, p.hash]);
  await DB.query('DELETE FROM user_sessions WHERE user_id = $1', [ctx.user.id]);
  const cookie = await startUserSession(req, ctx.user.id);
  send(res, 200, { ok: true }, { 'Set-Cookie': cookie });
});

on('DELETE', /^\/api\/auth\/me$/, 'user', async (req, res, ip, m, ctx) => {
  const body = await readJSONBody(req, 1024);
  if (ctx.user.has_password !== false) {
    if (!checkUserPassword(ctx.user, body.password)) return fail(res, 401, 'wrong_password', { fields: ['password'] });
  } else if (clean(body.email).toLowerCase() !== ctx.user.email) {
    return fail(res, 400, 'confirm_email', { fields: ['email'] });           // no password: confirm by typing the e-mail
  }
  await DB.query('DELETE FROM users WHERE id = $1', [ctx.user.id]);
  await DB.query('DELETE FROM login_codes WHERE email = $1', [ctx.user.email]);                    // sessions and codes go with it; requests stay, unlinked
  await audit(ip, 'user.delete', ctx.user.email);
  send(res, 200, { ok: true }, { 'Set-Cookie': CLEAR_USER_COOKIE });
});

on('GET', /^\/api\/auth\/requests$/, 'user', async (req, res, ip, m, ctx) => {
  const rows = (await DB.query('SELECT * FROM requests WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100', [ctx.user.id])).rows;
  send(res, 200, { requests: rows.map((r) => { const x = rowToRequest(r); delete x.telegram; return x; }) });
});

on('GET', /^\/api\/admin\/users$/, 'auth', async (req, res) => {
  const rows = (await DB.query('SELECT u.*, (SELECT count(*)::int FROM requests r WHERE r.user_id = u.id) AS requests FROM users u ORDER BY u.created_at DESC LIMIT 1000')).rows;
  send(res, 200, { users: rows.map((u) => Object.assign(publicUser(u), { lastLoginAt: u.last_login_at, requests: u.requests })), emailConfirmation: mailConfigured() });
});

on('DELETE', /^\/api\/admin\/users\/(\d{1,18})$/, 'auth', async (req, res, ip, m) => {
  const r = await DB.query('DELETE FROM users WHERE id = $1 RETURNING email', [m[1]]);
  if (!r.rowCount) return fail(res, 404, 'not_found');
  await audit(ip, 'user.delete.admin', r.rows[0].email);
  send(res, 200, { ok: true });
});

/* hosts (P2P) */
on('GET', /^\/api\/hosts$/, false, async (req, res, ip, m, ctx) => {
  if (!ctx.db) return send(res, 200, { hosts: TH.exampleHosts.filter((h) => h.status === 'approved').map(publicHost) });
  const rows = (await DB.query("SELECT * FROM hosts WHERE status = 'approved' ORDER BY example, created_at DESC")).rows;
  send(res, 200, { hosts: rows.map(rowToHost).map(publicHost) });
});

on('POST', /^\/api\/hosts\/apply$/, false, async (req, res, ip, m, ctx) => {
  let db = ctx.db;
  const body = await readJSONBody(req, 32 * 1024);
  if (body.website) return send(res, 201, { ok: true });
  if (limited('host:' + ip, 3, 60 * 60 * 1000)) return fail(res, 429, 'too_many');
  const v = new V();
  const h = validateHost(body, v, false);
  if (body.consent !== true) v.errors.push('consent');
  if (v.errors.length) return fail(res, 400, 'invalid', { fields: v.errors });
  const id = newId('h');
  if (db) {
    try {
      await DB.query('INSERT INTO hosts (id, status, name, type, region, languages, about, about_lang, offer, contacts, show_contacts) ' +
        "VALUES ($1, 'pending', $2, $3, $4, $5, $6, $7, $8, $9, $10)",
        [id, h.name, h.type, h.region, h.languages, h.about, h.aboutLang || 'en', h.offer, h.contacts, !!h.showContacts]);
      await count('host_apply');
    } catch (e) { console.error('[database] host application not saved: ' + e.message); db = false; }
  }
  const c = h.contacts;
  const telegram = await sendTelegram('🏕 New host application · Nomad Horizon\nName: ' + h.name + '\nType: ' + TH.ui.en.hostTypes[h.type] + '\nRegion: ' + TH.regions.en[h.region] +
    '\nLanguages: ' + h.languages.join(', ') + '\nOffer: ' + h.offer.title + ' (' + h.offer.duration + ')' + (h.offer.priceFrom != null ? '\nPrice from: $' + h.offer.priceFrom : '') +
    '\nAbout: ' + h.about + '\nContacts: ' + [c.telegram && '@' + c.telegram, c.whatsapp, c.email].filter(Boolean).join(', ') +
    '\nShow contacts publicly: ' + (h.showContacts ? 'yes' : 'no') + (db ? '\nReview it in the admin panel → Hosts.' : ''));
  if (!db && telegram !== 'sent') return fail(res, 502, 'delivery_failed', { telegram });
  send(res, 201, { ok: true });
});

on('GET', /^\/api\/admin\/hosts$/, 'auth', async (req, res) => {
  const rows = (await DB.query('SELECT * FROM hosts ORDER BY created_at DESC')).rows;
  send(res, 200, { hosts: rows.map(rowToHost) });
});

const HOST_COLUMNS = { name: 'name', type: 'type', region: 'region', languages: 'languages', about: 'about', aboutLang: 'about_lang',
  offer: 'offer', contacts: 'contacts', showContacts: 'show_contacts', image: 'image', status: 'status' };
on('PATCH', /^\/api\/admin\/hosts\/([a-z0-9-]+)$/, 'auth', async (req, res, ip, m) => {
  const body = await readJSONBody(req, 32 * 1024);
  const v = new V();
  const upd = validateHost(body, v, true);
  if (Object.prototype.hasOwnProperty.call(body, 'status')) upd.status = v.oneOf(body.status, ['pending', 'approved', 'rejected'], 'status');
  if (v.errors.length) return fail(res, 400, 'invalid', { fields: v.errors });
  const sets = [], params = [m[1]];
  for (const k in upd) { params.push(upd[k]); sets.push(HOST_COLUMNS[k] + ' = $' + params.length); }
  sets.push('updated_at = now()');
  const row = await one('UPDATE hosts SET ' + sets.join(', ') + ' WHERE id = $1 RETURNING *', params);
  if (!row) return fail(res, 404, 'not_found');
  await audit(ip, 'host.update', row.id + (upd.status ? ' ' + upd.status : ''));
  send(res, 200, { ok: true, host: rowToHost(row) });
});

on('DELETE', /^\/api\/admin\/hosts\/([a-z0-9-]+)$/, 'auth', async (req, res, ip, m) => {
  const r = await DB.query('DELETE FROM hosts WHERE id = $1', [m[1]]);
  if (!r.rowCount) return fail(res, 404, 'not_found');
  await audit(ip, 'host.delete', m[1]);
  send(res, 200, { ok: true });
});

/* analytics */
on('POST', /^\/api\/track$/, false, async (req, res, ip) => {
  let body = {};
  try { body = JSON.parse((await readBody(req, 1024)).toString('utf8') || '{}'); } catch (e) { return send(res, 204); }
  if (limited('track:' + ip, 300, 60 * 60 * 1000)) return send(res, 204);
  if (DB && ['visit', 'planner_seen', 'planner_result', 'request_open', 'contact_click'].indexOf(body.event) >= 0) {
    try { await init(); await count(body.event); } catch (e) { /* analytics must never break the page */ }
  }
  send(res, 204);
});

on('GET', /^\/api\/stats$/, 'auth', async (req, res) => {
  const first = dayFmt.format(new Date(Date.now() - 29 * 86400000));
  const rows = (await DB.query("SELECT to_char(day, 'YYYY-MM-DD') AS d, event, count FROM stats_daily WHERE day >= $1::date", [first])).rows;
  const byDay = {};
  rows.forEach((r) => { (byDay[r.d] = byDay[r.d] || {})[r.event] = r.count; });
  const days = [];
  for (let i = 29; i >= 0; i--) {
    const d = dayFmt.format(new Date(Date.now() - i * 86400000));
    const row = { date: d };
    EVENTS.forEach((e) => { row[e] = (byDay[d] && byDay[d][e]) || 0; });
    days.push(row);
  }
  const totals = {}; EVENTS.forEach((e) => { totals[e] = days.reduce((s, r) => s + r[e], 0); });
  const visits = totals.visit || 0;
  const g6 = await one("SELECT count(*) FILTER (WHERE now() - created_at >= interval '1 day' OR first_response_at IS NOT NULL)::int AS eligible, " +
    "count(*) FILTER (WHERE first_response_at IS NOT NULL AND first_response_at - created_at <= interval '1 day')::int AS fast " +
    "FROM requests WHERE created_at >= now() - interval '30 days'");
  const hc = await one("SELECT count(*) FILTER (WHERE status = 'pending')::int AS pending, count(*) FILTER (WHERE status = 'approved')::int AS approved FROM hosts");
  const open = await one("SELECT count(*)::int AS n FROM requests WHERE status = 'new'");
  send(res, 200, {
    days, totals,
    goals: {
      G1: { value: visits ? totals.planner_seen / visits * 100 : null, target: 40, unit: '%' },
      G2: { value: visits ? totals.planner_result / visits * 100 : null, target: 25, unit: 'per 100 visits' },
      G5: { value: visits ? totals.request_sent / visits * 100 : null, target: 3, unit: 'per 100 visits' },
      G6: { value: g6.eligible ? g6.fast / g6.eligible * 100 : null, target: 90, unit: '%' }
    },
    hosts: { pending: hc.pending, approved: hc.approved },
    requests: { open: open.n }
  });
});

/* advanced: source files (only where the site files are writable — not on Vercel, where they are part of the deployment) */
function filesAvailable(res) {
  if (!ON_VERCEL) return true;
  fail(res, 501, 'not_available_on_vercel');
  return false;
}
on('GET', /^\/api\/files$/, 'auth', async (req, res) => {
  if (!filesAvailable(res)) return;
  await fsp.mkdir(BACKUP_DIR, { recursive: true });
  const all = await fsp.readdir(BACKUP_DIR);
  const list = [];
  for (const name of EDITABLE) {
    const st = await fsp.stat(path.join(PUBLIC_DIR, name));
    list.push({ name, size: st.size, updatedAt: st.mtime.toISOString(), backups: all.filter((f) => f.startsWith(name + '.') && f.endsWith('.bak')).length });
  }
  send(res, 200, { files: list });
});
on('GET', /^\/api\/files\/([a-z.]+)$/, 'auth', async (req, res, ip, m) => {
  if (!filesAvailable(res)) return;
  if (EDITABLE.indexOf(m[1]) < 0) return fail(res, 404, 'not_found');
  send(res, 200, { name: m[1], content: await fsp.readFile(path.join(PUBLIC_DIR, m[1]), 'utf8') });
});
on('PUT', /^\/api\/files\/([a-z.]+)$/, 'auth', async (req, res, ip, m) => {
  if (!filesAvailable(res)) return;
  if (EDITABLE.indexOf(m[1]) < 0) return fail(res, 404, 'not_found');
  const body = await readJSONBody(req, SOURCE_MAX + 4096);
  if (typeof body.content !== 'string' || !body.content.trim() || body.content.length > SOURCE_MAX) return fail(res, 400, 'invalid', { fields: ['content'] });
  const file = path.join(PUBLIC_DIR, m[1]);
  await fsp.mkdir(BACKUP_DIR, { recursive: true });
  await fsp.copyFile(file, path.join(BACKUP_DIR, m[1] + '.' + Date.now() + '.bak'));
  const tmp = file + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  await fsp.writeFile(tmp, body.content); await fsp.rename(tmp, file);
  await audit(ip, 'file.save', m[1]);
  send(res, 200, { ok: true });
});
on('POST', /^\/api\/files\/([a-z.]+)\/restore$/, 'auth', async (req, res, ip, m) => {
  if (!filesAvailable(res)) return;
  if (EDITABLE.indexOf(m[1]) < 0) return fail(res, 404, 'not_found');
  await fsp.mkdir(BACKUP_DIR, { recursive: true });
  const backups = (await fsp.readdir(BACKUP_DIR)).filter((f) => f.startsWith(m[1] + '.') && f.endsWith('.bak')).sort();
  if (!backups.length) return fail(res, 404, 'no_backup');
  const latest = backups[backups.length - 1], file = path.join(PUBLIC_DIR, m[1]);
  await fsp.copyFile(file, path.join(BACKUP_DIR, m[1] + '.' + Date.now() + '.replaced'));
  await fsp.writeFile(file, await fsp.readFile(path.join(BACKUP_DIR, latest), 'utf8'));
  await fsp.unlink(path.join(BACKUP_DIR, latest));
  await audit(ip, 'file.restore', m[1] + ' ' + latest);
  send(res, 200, { ok: true, restored: latest, backupsLeft: backups.length - 1 });
});

/* ------------------------------------------------------------- router */
async function handle(req, res) {
  const ip = clientIp(req);
  let url;
  try { url = new URL(req.url, 'http://local'); } catch (e) { return fail(res, 400, 'bad_url'); }
  let p = url.pathname;
  // On Vercel, /api/*, /uploads/*, /sitemap.xml and /robots.txt are rewritten to this one function (vercel.json).
  const forced = url.searchParams.get('__path');
  if (forced && (p === '/api' || p === '/api/index' || p === '/api/index.js')) p = forced;

  if (p.startsWith('/api/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      if (!sameOrigin(req)) return fail(res, 403, 'bad_origin');
      if (p !== '/api/track' && p !== '/api/uploads' && p !== '/api/logout' && p !== '/api/auth/logout' && !isJSON(req)) return fail(res, 415, 'json_required');
    }
    for (const r of routes) {
      if (r.method !== req.method) continue;
      const m = p.match(r.pattern);
      if (!m) continue;
      if (r.need && !DB) return fail(res, 503, 'database_not_configured');
      let db = !!DB;
      if (DB && p !== '/api/track') {
        try { await init(); } catch (e) {
          console.error('[database] ' + e.message);
          if (r.need) return fail(res, 503, 'database_unavailable');
          db = false;                                  // public routes keep working without the database
        }
      }
      if (r.need === 'auth' && !(await isAuthed(req))) return fail(res, 401, 'login_required');
      let user = null;
      if (r.need === 'user') { user = await currentUser(req); if (!user) return fail(res, 401, 'sign_in_required'); }
      return r.handler(req, res, ip, m, { db, user });
    }
    return fail(res, routes.some((r) => r.pattern.test(p)) ? 405 : 404, 'not_found');
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'method_not_allowed');
  if (p.startsWith('/uploads/')) {
    const m = /^\/uploads\/([a-f0-9]{24}\.(jpg|png|webp))$/.exec(p);
    if (!m || !DB) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
    await init();
    const f = await one('SELECT mime, data FROM uploads WHERE name = $1', [m[1]]);
    if (!f) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
    return send(res, 200, req.method === 'HEAD' ? null : f.data, { 'Content-Type': f.mime, 'Cache-Control': 'public, max-age=31536000, immutable' });
  }
  if (p === '/admin') return send(res, 301, null, { Location: '/admin/' });
  if (p === '/robots.txt') {
    const base = PUBLIC_URL || ((TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https' ? 'https://' : 'http://') + req.headers.host);
    return send(res, 200, 'User-agent: *\nAllow: /\nDisallow: /admin/\nDisallow: /api/\nSitemap: ' + base + '/sitemap.xml\n', { 'Content-Type': 'text/plain; charset=utf-8' });
  }
  if (p === '/sitemap.xml') {
    const base = PUBLIC_URL || ((TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https' ? 'https://' : 'http://') + req.headers.host);
    let updated = new Date().toISOString();
    try { if (DB) { await init(); updated = (await getContent()).updatedAt || updated; } } catch (e) { /* keep today */ }
    const urls = ['/', '/?lang=ky', '/?lang=ru'].map((u) => '  <url><loc>' + base + u.replace(/&/g, '&amp;') + '</loc><lastmod>' + updated.slice(0, 10) + '</lastmod></url>').join('\n');
    return send(res, 200, '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls + '\n</urlset>\n', { 'Content-Type': 'application/xml; charset=utf-8' });
  }
  return serveFile(req, res, PUBLIC_DIR, p === '/' ? 'index.html' : p.slice(1));
}

/* Wraps handle() so that every error becomes a JSON answer instead of a crash. */
async function handleSafe(req, res) {
  try { await handle(req, res); } catch (e) {
    if (e && e.status) return fail(res, e.status, e.message);
    console.error(e);
    if (!res.headersSent) fail(res, 500, 'server_error');
  }
}

module.exports = { handle: handleSafe, init, setPassword, DB, VERSION, hasDatabase: !!DB };
