#!/usr/bin/env node
/* Nomad Horizon — acceptance checks (ТЗ v2, section 12).
   Creates a temporary PostgreSQL database, starts its own server on a spare port, runs the checks,
   then drops the database.
   Usage: TEST_DATABASE_URL=postgres://user:pass@localhost:5432/postgres node test.js
   (the user must be allowed to create databases). */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const PORT = 4300 + Math.floor(Math.random() * 500);
const BASE = 'http://127.0.0.1:' + PORT;
const PASSWORD = 'test-password-123';
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'th-test-'));
const { createDb } = require('./lib/pg');
const ADMIN_URL = process.env.TEST_DATABASE_URL;
if (!ADMIN_URL) { console.error('Set TEST_DATABASE_URL to a PostgreSQL server where the user can create databases.'); process.exit(1); }
const TEST_DB = 'nomad_test_' + Date.now().toString(36);
const DB_URL = (() => { const u = new URL(ADMIN_URL); u.pathname = '/' + TEST_DB; return u.toString(); })();
let passed = 0, failed = 0;

function check(name, ok, detail) {
  if (ok) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name + (detail ? '  → ' + detail : '')); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let cookie = '';
async function call(method, url, body, opts) {
  opts = opts || {};
  const headers = Object.assign({}, opts.headers || {});
  if (cookie && !opts.noCookie) headers.Cookie = cookie;
  let payload = body;
  if (body !== undefined && !Buffer.isBuffer(body) && typeof body !== 'string') { payload = JSON.stringify(body); headers['Content-Type'] = headers['Content-Type'] || 'application/json'; }
  const res = await fetch(BASE + url, { method, headers, body: payload, redirect: 'manual' });
  const set = res.headers.get('set-cookie');
  if (set && /th_admin=/.test(set)) cookie = set.split(';')[0];
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch (e) { /* not json */ }
  return { status: res.status, json, text, headers: res.headers };
}

/* A tiny SMTP server: the site sends its confirmation and reset e-mails here, the tests read the codes. */
const net = require('net');
const SMTP_PORT = PORT + 600;
const mails = [];
const smtp = net.createServer((sock) => {
  let buf = '', inData = false, data = '', step = '', rcpt = '';
  const w = (l) => sock.write(l + '\r\n');
  sock.on('error', () => {});
  sock.on('data', (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf('\r\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 2);
      if (inData) {
        if (line === '.') {
          inData = false;
          const parts = data.split(/\n--/).filter((x) => /text\/plain/.test(x));
          const text = parts.length ? Buffer.from(parts[0].split('\n\n').slice(1).join('').replace(/\s+/g, ''), 'base64').toString('utf8') : '';
          mails.push({ to: rcpt, raw: data, text }); data = ''; w('250 queued');
        } else data += line.replace(/^\.\./, '.') + '\n';
        continue;
      }
      if (step === 'user') { step = 'pass'; w('334 UGFzc3dvcmQ6'); continue; }
      if (step === 'pass') { step = ''; w(Buffer.from(line, 'base64').toString() === 'smtp-secret' ? '235 ok' : '535 bad'); continue; }
      const c = line.split(' ')[0].toUpperCase();
      if (c === 'EHLO') { w('250-test'); w('250 AUTH LOGIN'); }
      else if (c === 'AUTH') { step = 'user'; w('334 VXNlcm5hbWU6'); }
      else if (c === 'RCPT') { rcpt = (/<([^>]+)>/.exec(line) || [])[1]; w('250 ok'); }
      else if (c === 'MAIL') w('250 ok');
      else if (c === 'DATA') { inData = true; w('354 go'); }
      else if (c === 'QUIT') { w('221 bye'); sock.end(); }
      else w('500 ?');
    }
  });
  w('220 test smtp');
});
/* A tiny stand-in for Google's token and userinfo endpoints. */
const http = require('http');
const GOOGLE_PORT = PORT + 700;
const google = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/token') {
      const f = new URLSearchParams(body);
      if (f.get('client_secret') !== 'g-secret' || !['good', 'unverified'].includes(f.get('code'))) { res.statusCode = 400; return res.end('{"error":"invalid_grant"}'); }
      return res.end(JSON.stringify({ access_token: 'at-' + f.get('code'), token_type: 'Bearer' }));
    }
    if (req.url === '/userinfo') {
      const t = (req.headers.authorization || '').replace('Bearer ', '');
      if (t === 'at-good') return res.end(JSON.stringify({ email: 'Google.User@Gmail.com', email_verified: true, name: 'Gulnara', locale: 'ru' }));
      if (t === 'at-unverified') return res.end(JSON.stringify({ email: 'x@example.com', email_verified: false }));
      res.statusCode = 401; return res.end('{}');
    }
    res.statusCode = 404; res.end('{}');
  });
});

/* A stand-in for the TravelHorizon API on Render (used by the /tours/ frontend through /api/th1/*). */
const TH1_PORT = PORT + 800;
let th1Last = null;
const th1 = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => {
    th1Last = { method: req.method, url: req.url, headers: req.headers, body };
    res.setHeader('Content-Type', 'application/json');
    const origin = 'http://127.0.0.1:' + TH1_PORT;
    if (req.method !== 'GET' && req.headers.origin !== origin) { res.statusCode = 403; return res.end('{"error":"Cross-origin request rejected."}'); }
    if (req.url === '/api/catalog') return res.end('{"catalog":{"tours":[],"experiences":[]}}');
    if (req.url === '/api/customer/csrf') {
      res.setHeader('Set-Cookie', ['travelhorizon_customer_csrf=tok123; Path=/; Domain=travelhorizon-1.onrender.com; SameSite=Strict; Secure', 'other_cookie=x; Path=/']);
      return res.end('{"csrfToken":"tok123"}');
    }
    if (req.url === '/api/customer/login') {
      const ok = req.headers['x-csrf-token'] === 'tok123' && /travelhorizon_customer_csrf=tok123/.test(req.headers.cookie || '');
      if (!ok) { res.statusCode = 403; return res.end('{"error":"Request verification failed."}'); }
      res.setHeader('Set-Cookie', 'travelhorizon_customer=sess9; Path=/; HttpOnly; SameSite=Lax; Secure');
      return res.end(JSON.stringify({ authenticated: true, customer: { id: 'u1', name: 'Aida', email: JSON.parse(body).email }, csrfToken: 'tok123' }));
    }
    res.statusCode = 404; res.end('{"error":"Not found"}');
  });
});

function lastCode(to) {
  const m = mails.filter((x) => x.to === to).pop();
  const c = m && /(\d{6})/.exec(m.text);
  return c ? c[1] : null;
}
/* Requests as a visitor, with their own cookie jar (separate from the admin cookie). */
function visitor() {
  let jar = '';
  return async function (method, url, body, opts) {
    opts = opts || {};
    const headers = { Origin: BASE };
    if (jar) headers.Cookie = jar;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(BASE + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set && /th_user=/.test(set)) jar = /th_user=;/.test(set) ? '' : set.split(';')[0];
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch (e) { /* not json */ }
    return { status: res.status, json, setCookie: set || '' };
  };
}

function loadTH() {
  const sb = { window: {} }; sb.window = sb; vm.createContext(sb);
  for (const f of ['translations.js', 'catalog.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, 'public', f), 'utf8'), sb);
  return sb.TH;
}
function keysDeep(o, prefix) {
  if (Array.isArray(o)) return o.flatMap((v, i) => keysDeep(v, prefix + '[' + i + ']'));
  if (o && typeof o === 'object') return Object.keys(o).flatMap((k) => keysDeep(o[k], prefix ? prefix + '.' + k : k));
  return [prefix];
}
function emptyDeep(o, prefix) { return keysDeep(o, prefix).filter((k) => { const v = k.split(/\.|\[|\]/).filter(Boolean).reduce((a, x) => a[x], o); return typeof v === 'string' && !v.trim(); }); }

async function main() {
  await new Promise((r) => smtp.listen(SMTP_PORT, '127.0.0.1', r));
  await new Promise((r) => google.listen(GOOGLE_PORT, '127.0.0.1', r));
  await new Promise((r) => th1.listen(TH1_PORT, '127.0.0.1', r));
  console.log('\nTranslations and planner');
  const TH = loadTH();
  let routesOk = 0;
  for (const lang of ['en', 'ky', 'ru']) for (const m of TH.moods) for (const d of TH.durations) {
    const r = TH.routes[lang][m + '-' + d];
    if (r && r.title && r.text && r.season && r.start && r.stops.length >= 3) routesOk++;
  }
  check('AC-02 all 9 planner combinations have a result in each of 3 languages (27)', routesOk === 27, routesOk + '/27');
  const enUi = keysDeep(TH.ui.en, '').sort().join('|');
  for (const lang of ['ky', 'ru']) {
    check('AC-01 ' + lang.toUpperCase() + ' has every interface text that EN has', keysDeep(TH.ui[lang], '').sort().join('|') === enUi);
    check('AC-01 ' + lang.toUpperCase() + ' has no empty interface text', emptyDeep(TH.ui[lang], '').length === 0, emptyDeep(TH.ui[lang], '').join(', '));
    check('AC-01 ' + lang.toUpperCase() + ' default content, FAQ, Before-you-go and 10 places are complete',
      keysDeep(TH.defaults[lang], '').length === keysDeep(TH.defaults.en, '').length && TH.faq[lang].length === TH.faq.en.length &&
      TH.before[lang].length === TH.before.en.length && Object.keys(TH.places[lang]).length === 10);
  }

  const admin = createDb(ADMIN_URL);
  await admin.query('CREATE DATABASE ' + TEST_DB);
  const db = createDb(DB_URL);
  let log = '', server = null;
  async function startServer(databaseUrl) {
    server = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
      env: Object.assign({}, process.env, { PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: DATA, DATABASE_URL: databaseUrl, POSTGRES_URL: '', ADMIN_PASSWORD: PASSWORD, LOGIN_BLOCK_SECONDS: '2', TELEGRAM_BOT_TOKEN: '', TELEGRAM_CHAT_ID: '', VERCEL: '',
        SMTP_HOST: '127.0.0.1', SMTP_PORT: String(SMTP_PORT), SMTP_USER: 'site@test.kg', SMTP_PASS: 'smtp-secret', SMTP_ALLOW_PLAIN: '1', RESEND_API_KEY: '', MAIL_FROM: '', MAIL_LOG_CODES: '',
        GOOGLE_CLIENT_ID: 'g-client', GOOGLE_CLIENT_SECRET: 'g-secret', GOOGLE_AUTH_URL: '',
        TH1_API_URL: 'http://127.0.0.1:' + TH1_PORT, TH1_TIMEOUT_MS: '5000',
        GOOGLE_TOKEN_URL: 'http://127.0.0.1:' + GOOGLE_PORT + '/token', GOOGLE_USERINFO_URL: 'http://127.0.0.1:' + GOOGLE_PORT + '/userinfo' }),
      stdio: ['ignore', 'pipe', 'pipe']
    });
    server.stdout.on('data', (d) => { log += d; }); server.stderr.on('data', (d) => { log += d; });
    for (let i = 0; i < 80; i++) { try { const h = await call('GET', '/api/health'); if (h.status === 200) return h.json; } catch (e) { /* not up yet */ } await sleep(100); }
    throw new Error('server did not start');
  }
  async function stopServer() { if (!server) return; const s = server; server = null; const gone = new Promise((r) => s.once('exit', r)); s.kill('SIGTERM'); await gone; }

  try {
    console.log('\nWithout a database');
    const h0 = await startServer('');
    check('the server starts without DATABASE_URL and says so', h0.database === 'not_configured');
    check('the public site and content still work', (await call('GET', '/')).status === 200 && !!(await call('GET', '/api/content')).json.hero);
    check('admin login reports that the database is not connected', (await call('POST', '/api/login', { password: PASSWORD })).json.error === 'database_not_configured');
    const noDbReq = await call('POST', '/api/requests', { kind: 'general', name: 'N', contact: 'n@n.io' });
    check('without a database and Telegram a request is not silently lost', noDbReq.status === 502 && noDbReq.json.error === 'delivery_failed');
    await stopServer();

    console.log('\nServer and database');
    const h1 = await startServer(DB_URL);
    check('the server connects to PostgreSQL', h1.database === 'connected', JSON.stringify(h1));
    const tables = (await db.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1")).rows.map((r) => r.table_name).join(',');
    check('all 12 tables are created', tables === 'audit_log,email_codes,hosts,login_attempts,login_codes,requests,sessions,settings,stats_daily,uploads,user_sessions,users', tables);
    check('the Vercel route form /api?__path=… reaches the API', (await call('GET', '/api?__path=/api/health')).json.database === 'connected');
    const home = await call('GET', '/');
    check('home page is served with a Content Security Policy', home.status === 200 && /default-src 'self'/.test(home.headers.get('content-security-policy') || ''));
    check('robots.txt and sitemap.xml exist', (await call('GET', '/robots.txt')).status === 200 && /<urlset/.test((await call('GET', '/sitemap.xml')).text));
    check('path traversal is blocked', [403, 404].indexOf((await call('GET', '/..%2fserver.js')).status) >= 0);

    console.log('\nLogin (AC-03)');
    check('content cannot be saved without login', (await call('PUT', '/api/content', { lang: 'en' })).status === 401);
    let last;
    for (let i = 1; i <= 5; i++) last = await call('POST', '/api/login', { password: 'wrong-' + i });
    check('5 wrong passwords block login', last.status === 429 && last.json.error === 'blocked', JSON.stringify(last.json));
    const during = await call('POST', '/api/login', { password: PASSWORD });
    check('the correct password is refused while blocked', during.status === 429);
    await sleep(2300);
    const after = await call('POST', '/api/login', { password: PASSWORD });
    check('the correct password works after the block time', after.status === 200 && !!cookie);
    check('session cookie is HttpOnly and SameSite=Strict', /HttpOnly/.test(after.headers.get('set-cookie')) && /SameSite=Strict/.test(after.headers.get('set-cookie')));

    console.log('\nContent (AC-04, AC-07)');
    const before = (await call('GET', '/api/content')).json;
    const good = { lang: 'en', hero: Object.assign({}, before.hero, { titleLine: 'Where the rivers' }), journeys: before.journeys, land: before.land, destinations: {} };
    const saved = await call('PUT', '/api/content', good);
    const reread = (await call('GET', '/api/content', undefined, { noCookie: true })).json;
    check('AC-04 an admin saves a text and a visitor sees it', saved.status === 200 && reread.hero.titleLine === 'Where the rivers');
    const ky = await call('PUT', '/api/content', { lang: 'ky', hero: { titleLine: 'Тоолор' }, journeys: [{}, {}, {}], land: {}, destinations: { 'song-kul': { name: 'Соң-Көл көлү' } } });
    const kyRead = (await call('GET', '/api/content')).json;
    check('AC-04 Kyrgyz content is saved separately; empty fields are allowed', ky.status === 200 && kyRead.locales.ky.hero.titleLine === 'Тоолор' && kyRead.hero.titleLine === 'Where the rivers' && kyRead.locales.ky.destinations['song-kul'].name === 'Соң-Көл көлү');
    const noTitle = await call('PUT', '/api/content', Object.assign({}, good, { hero: Object.assign({}, good.hero, { titleLine: '' }) }));
    const httpImg = await call('PUT', '/api/content', Object.assign({}, good, { land: Object.assign({}, good.land, { image: 'http://example.com/a.jpg' }) }));
    const twoCards = await call('PUT', '/api/content', Object.assign({}, good, { journeys: good.journeys.slice(0, 2) }));
    const js = await call('PUT', '/api/content', Object.assign({}, good, { land: Object.assign({}, good.land, { image: 'javascript:alert(1)' }) }));
    const unchanged = (await call('GET', '/api/content')).json;
    check('AC-07 missing title, http link, javascript link, 2 cards are all rejected', [noTitle, httpImg, twoCards, js].every((r) => r.status === 400), [noTitle, httpImg, twoCards, js].map((r) => r.status).join(','));
    check('AC-07 a rejected save changes nothing', unchanged.hero.titleLine === 'Where the rivers' && unchanged.journeys.length === 3);
    check('a request from another site is refused', (await call('PUT', '/api/content', good, { headers: { Origin: 'https://evil.example' } })).status === 403);
    const contacts = await call('PUT', '/api/contacts', { telegram: '@nomad_horizon', whatsapp: '+996 555 000 000', email: 'hello@nomadhorizon.example' });
    check('contacts are saved', contacts.status === 200 && (await call('GET', '/api/content')).json.contacts.telegram === 'nomad_horizon');

    console.log('\nUploads (AC-06)');
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
    const up = await call('POST', '/api/uploads', png, { headers: { 'Content-Type': 'image/png' } });
    check('a real PNG is accepted', up.status === 201 && /^\/uploads\/[a-f0-9]{24}\.png$/.test(up.json.url));
    const served = up.json ? await call('GET', up.json.url) : { status: 0, headers: new Map() };
    check('the uploaded photo is served as an image', served.status === 200 && served.headers.get('content-type') === 'image/png');
    check('a text file pretending to be a JPEG is rejected', (await call('POST', '/api/uploads', Buffer.from('<script>alert(1)</script>'), { headers: { 'Content-Type': 'image/jpeg' } })).status === 415);
    const big = Buffer.alloc(4 * 1024 * 1024 + 10, 0); png.copy(big);
    check('a file over 4 MB is rejected', (await call('POST', '/api/uploads', big, { headers: { 'Content-Type': 'image/png' } })).status === 413);
    check('a GIF type is rejected', (await call('POST', '/api/uploads', png, { headers: { 'Content-Type': 'image/gif' } })).status === 415);

    console.log('\nRequests (AC-05)');
    const savedCookie = cookie; cookie = '';
    const rq = await call('POST', '/api/requests', { kind: 'trip', idea: 'lakes-5', name: 'Anna', contact: 'anna@example.com', country: 'Germany', month: 'July 2027', group: 2, note: 'Two adults', lang: 'en' });
    check('AC-05 a visitor sends a trip request', rq.status === 201);
    const hostReq = await call('POST', '/api/requests', { kind: 'host', hostId: 'example-aigul', name: 'Tom', contact: '@tom_travels' });
    check('a traveller can message an approved host through the site', hostReq.status === 201);
    check('a message to a host that does not exist is rejected', (await call('POST', '/api/requests', { kind: 'host', hostId: 'nobody', name: 'Tom', contact: '@tom_travels' })).status === 400);
    check('a request with a made-up idea is rejected', (await call('POST', '/api/requests', { kind: 'trip', idea: 'lakes-99', name: 'X', contact: 'xxx@x.io' })).status === 400);
    check('a request without contact is rejected', (await call('POST', '/api/requests', { kind: 'general', name: 'X', contact: '' })).status === 400);
    check('a spam bot filling the hidden field gets a fake OK', (await call('POST', '/api/requests', { kind: 'general', name: 'bot', contact: 'bot@bot.io', website: 'spam' })).status === 201);
    const flood = [];
    for (let i = 0; i < 6; i++) flood.push((await call('POST', '/api/requests', { kind: 'general', name: 'F' + i, contact: 'f@f.io' })).status);
    check('more than 5 requests in 10 minutes from one address are refused', flood.indexOf(429) >= 0, flood.join(','));
    cookie = savedCookie;
    const list = (await call('GET', '/api/requests')).json.requests;
    const anna = list.find((r) => r.name === 'Anna');
    check('AC-05 the request is in the admin inbox with status New', !!anna && anna.status === 'new' && anna.idea === 'lakes-5' && anna.telegram === 'off');
    const st = await call('PATCH', '/api/requests/' + anna.id, { status: 'progress' });
    check('the request status can be changed', st.status === 200 && st.json.request.status === 'progress' && !!st.json.request.firstResponseAt);
    check('the inbox is closed to visitors', (await call('GET', '/api/requests', undefined, { noCookie: true })).status === 401);

    console.log('\nLocal hosts (AC-11, AC-12, AC-13)');
    cookie = '';
    const app = await call('POST', '/api/hosts/apply', { name: 'Test Host', type: 'guide', region: 'naryn', languages: ['ky', 'en'], about: 'I guide treks around Song-Kul in summer.', aboutLang: 'en', offer: { title: 'Day hike', duration: '1 day', priceFrom: 40 }, contacts: { telegram: 'testhost1', email: 'secret@host.example' }, showContacts: true, consent: true });
    check('a local can apply to become a host', app.status === 201);
    check('an application without consent is rejected', (await call('POST', '/api/hosts/apply', { name: 'No', type: 'guide', region: 'naryn', languages: ['ky'], about: 'Long enough about text here.', aboutLang: 'ky', offer: { title: 'x', duration: '1' }, contacts: { telegram: 'nohost1' } })).status === 400);
    let pub = (await call('GET', '/api/hosts')).json.hosts;
    check('AC-11 a new application is not public until approved', !pub.some((h) => h.name === 'Test Host'));
    cookie = savedCookie;
    const pending = (await call('GET', '/api/admin/hosts')).json.hosts.find((h) => h.name === 'Test Host');
    await call('PATCH', '/api/admin/hosts/' + pending.id, { status: 'approved' });
    pub = (await call('GET', '/api/hosts', undefined, { noCookie: true })).json.hosts;
    const shown = pub.find((h) => h.name === 'Test Host');
    check('an approved host appears on the site', !!shown);
    check('AC-13 the public hosts list never contains email or pending profiles', !JSON.stringify(pub).includes('secret@host.example') && pub.every((h) => !h.status));
    await call('PATCH', '/api/admin/hosts/' + pending.id, { status: 'rejected' });
    pub = (await call('GET', '/api/hosts', undefined, { noCookie: true })).json.hosts;
    check('AC-12 a rejected host disappears from the public list', !pub.some((h) => h.name === 'Test Host'));
    check('example hosts are shipped and marked as examples', pub.length >= 6 && pub.every((h) => h.example));

    console.log('\nAnalytics and files');
    for (const ev of ['visit', 'visit', 'planner_seen', 'planner_result', 'bogus']) await call('POST', '/api/track', JSON.stringify({ event: ev }), { headers: { 'Content-Type': 'text/plain' }, noCookie: true });
    await sleep(100);
    const stats = (await call('GET', '/api/stats')).json;
    check('visits, planner use and requests are counted', stats.totals.visit === 2 && stats.totals.planner_seen === 1 && stats.totals.request_sent >= 2 && stats.goals.G1.value === 50, JSON.stringify(stats.totals));
    const files = (await call('GET', '/api/files')).json.files.map((f) => f.name).join(',');
    check('only index.html, styles.css, script.js are editable', files === 'index.html,styles.css,script.js');
    check('other files cannot be read through the files API', (await call('GET', '/api/files/server.js')).status === 404);

    console.log('\nData survives a restart');
    await stopServer();
    await startServer(DB_URL);
    const afterRestart = (await call('GET', '/api/requests')).json;
    check('after a restart the admin is still signed in (sessions are in the database)', !!afterRestart && Array.isArray(afterRestart.requests));
    check('after a restart requests, texts and photos are still there',
      afterRestart.requests.some((r) => r.name === 'Anna' && r.status === 'progress') &&
      (await call('GET', '/api/content')).json.hero.titleLine === 'Where the rivers' && (await call('GET', up.json.url)).status === 200);
    const row = (await db.query("SELECT name, contact, group_size, idea, status FROM requests WHERE name = 'Anna'")).rows[0];
    check('the request is a real row in the requests table', !!row && row.group_size === 2 && row.idea === 'lakes-5' && row.status === 'progress', JSON.stringify(row));
    const hostRow = (await db.query("SELECT status, languages FROM hosts WHERE name = 'Test Host'")).rows[0];
    check('the host application is a real row in the hosts table', !!hostRow && hostRow.status === 'rejected' && hostRow.languages.join() === 'ky,en');

    console.log('\nVisitor accounts (registration by e-mail)');
    const v1 = visitor(), v2 = visitor();
    const email = 'traveller@example.com';
    check('/api/auth/me without a session returns no user and says e-mail confirmation is on',
      await v1('GET', '/api/auth/me').then((r) => r.status === 200 && r.json.user === null && r.json.emailConfirmation === true));
    let r1 = await v1('POST', '/api/auth/register', { name: 'Aida', email: 'not-an-email', password: '123', consent: false });
    check('registration checks the e-mail, password length (8+) and consent', r1.status === 400 && ['email', 'password', 'consent'].every((f) => r1.json.fields.includes(f)), JSON.stringify(r1.json));
    r1 = await v1('POST', '/api/auth/register', { name: 'Aida', email: ' Traveller@Example.COM ', password: 'secret-pass-1', consent: true, lang: 'ru' });
    check('registration creates the account (201) but gives no session until the e-mail is confirmed',
      r1.status === 201 && r1.json.verificationRequired === true && r1.json.email === email && !/th_user=[a-f0-9]/.test(r1.setCookie) && !r1.json.user, JSON.stringify(r1.json));
    await sleep(200);
    const code1 = lastCode(email);
    check('a code e-mail is sent over SMTP right after registration', r1.json.mail === 'sent' && !!code1 && /Ваш код для входа/.test(mails[mails.length - 1].text), JSON.stringify(mails.map((m) => m.to)));
    check('the same e-mail cannot be registered twice', (await v2('POST', '/api/auth/register', { name: 'X', email: email.toUpperCase(), password: 'another-pass-1', consent: true })).status === 409);
    const urow = (await db.query('SELECT email, password_hash, password_salt FROM users WHERE email = $1', [email])).rows[0];
    check('the user is a row in the users table, the password is stored only as a scrypt hash', !!urow && urow.password_hash.length === 128 && !/secret-pass-1/.test(JSON.stringify(urow)));
    const early = await v1('POST', '/api/auth/login', { email, password: 'secret-pass-1' });
    check('the right password before confirmation gives no session, only "verify_required"', early.status === 403 && early.json.error === 'verify_required' && early.json.email === email && !/th_user=[a-f0-9]/.test(early.setCookie));
    const wrong = await v1('POST', '/api/auth/code/verify', { email, code: code1 === '000000' ? '111111' : '000000' });
    check('a wrong code is refused and the attempts left are shown', wrong.status === 400 && wrong.json.error === 'wrong_code' && wrong.json.attemptsLeft === 4);
    check('a new code cannot be requested more than once a minute', (await v1('POST', '/api/auth/code', { email, consent: true })).status === 429);
    const ok = await v1('POST', '/api/auth/code/verify', { email, code: code1 });
    check('the right code confirms the e-mail and signs in', ok.status === 200 && ok.json.user.emailVerified === true && ok.json.created === false && /th_user=[a-f0-9]{64}; HttpOnly/.test(ok.setCookie));
    check('the code works only once', (await db.query('SELECT 1 FROM login_codes')).rows.length === 0 && (await v2('POST', '/api/auth/code/verify', { email, code: code1 })).status === 400);

    console.log('\nSign-in by e-mail code (no password)');
    const v3 = visitor(), fresh = 'new.traveller@example.com';
    check('a code request needs consent and a valid e-mail', (await v3('POST', '/api/auth/code', { email: 'nope' })).status === 400);
    const sent = await v3('POST', '/api/auth/code', { email: fresh, name: 'Bakyt', consent: true, lang: 'en' });
    await sleep(200);
    const c3 = lastCode(fresh);
    check('a code is e-mailed to an address that has no account yet', sent.status === 200 && !!c3 && /sign in/.test(mails[mails.length - 1].text));
    check('no account is created before the code is entered', (await db.query('SELECT 1 FROM users WHERE email = $1', [fresh])).rows.length === 0);
    const in3 = await v3('POST', '/api/auth/code/verify', { email: fresh, code: c3 });
    check('the code creates a confirmed account without a password and signs in', in3.status === 200 && in3.json.created === true && in3.json.user.name === 'Bakyt' &&
      in3.json.user.emailVerified === true && in3.json.user.hasPassword === false && (await v3('GET', '/api/auth/me')).json.user.email === fresh);
    check('an account without a password can set one without the "current password"', (await v3('POST', '/api/auth/password', { newPassword: 'first-pass-123' })).status === 200 &&
      (await v3('GET', '/api/auth/me')).json.user.hasPassword === true);
    check('after that the password is needed to change it', (await v3('POST', '/api/auth/password', { newPassword: 'second-pass-123' })).status === 401);
    const v4 = visitor();
    await sleep(1100);
    await db.query("UPDATE login_codes SET created_at = now() - interval '2 minutes'");
    await v4('POST', '/api/auth/code', { email: fresh, consent: true });
    await sleep(200);
    const in4 = await v4('POST', '/api/auth/code/verify', { email: fresh, code: lastCode(fresh) });
    check('an existing account signs in with a code too (created: false)', in4.status === 200 && in4.json.created === false && in4.json.user.name === 'Bakyt');
    await db.query("UPDATE users SET email_verified = false WHERE email = $1", [fresh]);
    check('a session of an unconfirmed account does not count', (await v4('GET', '/api/auth/me')).json.user === null && (await v4('GET', '/api/auth/requests')).status === 401);
    await db.query("UPDATE users SET email_verified = true WHERE email = $1", [fresh]);
    await db.query('DELETE FROM users WHERE email = $1', [fresh]);

    console.log('\nSign in with Google');
    const raw = (url, cookie) => fetch(BASE + url, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
    check('/api/auth/me says Google sign-in is on', (await v3('GET', '/api/auth/me')).json.google === true);
    const g1 = await raw('/api/auth/google');
    const gloc = g1.headers.get('location') || '', gset = g1.headers.get('set-cookie') || '';
    const gstate = (/th_gstate=([a-f0-9]{48})/.exec(gset) || [])[1];
    check('/api/auth/google sends the visitor to Google with client id, callback and a random state',
      g1.status === 302 && gloc.startsWith('https://accounts.google.com/o/oauth2/v2/auth?') && /client_id=g-client/.test(gloc) &&
      gloc.includes(encodeURIComponent(BASE + '/api/auth/google/callback')) && !!gstate && gloc.includes('state=' + gstate) && /HttpOnly/.test(gset), gloc);
    const gbad = await raw('/api/auth/google/callback?code=good&state=' + 'a'.repeat(48), 'th_gstate=' + gstate);
    check('a callback with a wrong state is refused (no session)', gbad.status === 302 && /auth=google_failed/.test(gbad.headers.get('location')) && !/th_user=[a-f0-9]/.test(gbad.headers.get('set-cookie') || ''));
    const gok = await raw('/api/auth/google/callback?code=good&state=' + gstate, 'th_gstate=' + gstate);
    const gcookie = ((gok.headers.get('set-cookie') || '').match(/th_user=[a-f0-9]{64}/) || [])[0];
    check('the right callback signs in and goes to the account page', gok.status === 302 && /auth=google_ok#account$/.test(gok.headers.get('location')) && !!gcookie);
    const gme = await (await fetch(BASE + '/api/auth/me', { headers: { Cookie: gcookie } })).json();
    check('Google creates a confirmed account with the Google name, no password', gme.user && gme.user.email === 'google.user@gmail.com' && gme.user.name === 'Gulnara' &&
      gme.user.emailVerified === true && gme.user.hasPassword === false && gme.user.lang === 'ru', JSON.stringify(gme));
    const g2 = await raw('/api/auth/google'); const st2 = (/th_gstate=([a-f0-9]{48})/.exec(g2.headers.get('set-cookie') || '') || [])[1];
    const gunv = await raw('/api/auth/google/callback?code=unverified&state=' + st2, 'th_gstate=' + st2);
    check('an e-mail Google has not confirmed is refused', /auth=google_unverified/.test(gunv.headers.get('location')) && !/th_user=[a-f0-9]/.test(gunv.headers.get('set-cookie') || ''));
    const gcancel = await raw('/api/auth/google/callback?error=access_denied&state=' + st2, 'th_gstate=' + st2);
    check('"Cancel" at Google just goes back to the sign-in page', /auth=google_cancelled#login$/.test(gcancel.headers.get('location')));
    await db.query("DELETE FROM users WHERE email = 'google.user@gmail.com'");

    console.log('\nFrontend for the TravelHorizon API (/tours/ → /api/th1/* → Render)');
    const t1 = await fetch(BASE + '/api/th1/catalog', { headers: { Cookie: 'th_user=secret-of-this-site; travelhorizon_customer=abc' } });
    check('GET /api/th1/catalog is forwarded to the API', t1.status === 200 && (await t1.json()).catalog.tours.length === 0 && th1Last.url === '/api/catalog');
    check("only the API's own cookies are forwarded, never this site's th_* cookies", th1Last.headers.cookie === 'travelhorizon_customer=abc');
    const t2 = await fetch(BASE + '/api/th1/customer/csrf');
    const t2c = t2.headers.getSetCookie();
    check('its CSRF cookie comes back without the foreign Domain; unrelated cookies are dropped',
      t2.status === 200 && t2c.length === 1 && /^travelhorizon_customer_csrf=tok123/.test(t2c[0]) && !/Domain=/i.test(t2c[0]), JSON.stringify(t2c));
    const t3 = await fetch(BASE + '/api/th1/customer/login', { method: 'POST', headers: { Origin: BASE, 'Content-Type': 'application/json', 'X-CSRF-Token': 'tok123', Cookie: 'travelhorizon_customer_csrf=tok123' },
      body: JSON.stringify({ email: 'a@example.com', password: 'twelve-chars-pass' }) });
    const t3j = await t3.json();
    check('POST is forwarded with its own Origin, the CSRF header and cookie; the session cookie comes back',
      t3.status === 200 && t3j.customer.email === 'a@example.com' && th1Last.headers.origin === 'http://127.0.0.1:' + TH1_PORT &&
      /^travelhorizon_customer=sess9/.test((t3.headers.getSetCookie() || [])[0] || ''), JSON.stringify(t3j));
    const t4 = await fetch(BASE + '/api/th1/admin/login', { method: 'POST', headers: { Origin: BASE, 'Content-Type': 'application/json' }, body: '{"username":"a","password":"b"}' });
    check('admin methods of that API are not reachable through this site', t4.status === 404);
    const t5 = await fetch(BASE + '/api/th1/customer/login', { method: 'POST', headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' }, body: '{}' });
    check('another site cannot use the forwarding (Origin check here)', t5.status === 403);

    await v1('POST', '/api/requests', { kind: 'trip', idea: 'lakes-3', name: 'Aida', contact: email, group: 3 });
    await call('POST', '/api/requests', { kind: 'general', name: 'Guest', contact: 'guest@example.com' }, { noCookie: true });
    const mine = await v1('GET', '/api/auth/requests');
    check('a request sent while signed in appears in "My requests" (and only the visitor’s own)', mine.status === 200 && mine.json.requests.length === 1 && mine.json.requests[0].idea === 'lakes-3' && mine.json.requests[0].status === 'new');
    check('a guest cannot open "My requests"', (await v2('GET', '/api/auth/requests')).status === 401);

    check('sign out ends the visitor session', (await v1('POST', '/api/auth/logout')).status === 200 && (await v1('GET', '/api/auth/me')).json.user === null);
    let bad = null;
    for (let i = 0; i < 5; i++) bad = await v1('POST', '/api/auth/login', { email, password: 'wrong-password' });
    check('5 wrong passwords block visitor sign-in for a while', bad.status === 429 && bad.json.error === 'blocked');
    await sleep(2200);
    const login = await v1('POST', '/api/auth/login', { email: 'TRAVELLER@example.com', password: 'secret-pass-1' });
    check('sign in with e-mail (any letter case) and password works after the block', login.status === 200 && login.json.user.name === 'Aida');

    check('the profile name can be changed', (await v1('PATCH', '/api/auth/me', { name: 'Aida K.' })).json.user.name === 'Aida K.');
    check('changing the password needs the current one', (await v1('POST', '/api/auth/password', { currentPassword: 'nope', newPassword: 'brand-new-pass' })).status === 401);
    check('the password can be changed', (await v1('POST', '/api/auth/password', { currentPassword: 'secret-pass-1', newPassword: 'brand-new-pass' })).status === 200);

    check('"forgot password" answers the same for an unknown e-mail', (await v2('POST', '/api/auth/forgot', { email: 'nobody@example.com' })).status === 200 && !lastCode('nobody@example.com'));
    check('"forgot password" sends a reset code', (await v2('POST', '/api/auth/forgot', { email })).status === 200);
    await sleep(200);
    const rcode = lastCode(email);
    const reset = await v2('POST', '/api/auth/reset', { email, code: rcode, password: 'after-reset-1' });
    check('the reset code sets a new password and signs in', reset.status === 200 && reset.json.user.email === email && /th_user=[a-f0-9]{64}/.test(reset.setCookie));
    check('after a reset the old sessions are closed', (await v1('GET', '/api/auth/me')).json.user === null);
    check('the new password works', (await v1('POST', '/api/auth/login', { email, password: 'after-reset-1' })).status === 200);

    const users = await call('GET', '/api/admin/users');
    check('the admin sees visitor accounts with their request count', users.status === 200 && users.json.users.length === 1 && users.json.users[0].requests === 1 && users.json.users[0].emailVerified === true);
    check('visitors cannot open the admin users list', (await v1('GET', '/api/admin/users')).status === 401);
    check('a visitor can delete the account with the password', (await v1('DELETE', '/api/auth/me', { password: 'after-reset-1' })).status === 200 &&
      (await db.query('SELECT count(*)::int AS n FROM users')).rows[0].n === 0 && (await db.query('SELECT count(*)::int AS n FROM user_sessions')).rows[0].n === 0);
    check('the request stays with the team after the account is deleted', (await db.query("SELECT user_id FROM requests WHERE idea = 'lakes-3'")).rows[0].user_id === null);

    console.log('\nSign out');
    await call('POST', '/api/logout');
    check('after sign out the admin API is closed', (await call('GET', '/api/requests')).status === 401);
    const audit = (await db.query('SELECT action FROM audit_log')).rows.map((r) => r.action).join(' ');
    check('admin actions are written to the audit_log table', /content\.save/.test(audit) && /login\.blocked/.test(audit) && /host\.update/.test(audit) && /logout/.test(audit));
    const sessions = (await db.query('SELECT token_hash FROM sessions')).rows;
    check('session tokens are stored only as hashes, and sign out removes them', sessions.length === 0);
  } catch (e) {
    failed++; console.log('  ✗ test run crashed: ' + e.stack);
  } finally {
    await stopServer().catch(() => {});
    await db.end();
    await admin.query('DROP DATABASE IF EXISTS ' + TEST_DB).catch((e) => console.log('could not drop test database: ' + e.message));
    await admin.end();
    smtp.close();
    google.close();
    th1.close();
    fs.rmSync(DATA, { recursive: true, force: true });
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed\n');
  if (failed) { console.log(log); process.exit(1); }
}
main();
