/* E-mail delivery for visitor accounts (confirmation and password-reset codes). No npm packages.
   Two ways to send — set one of them:
     SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS   any SMTP server. Gmail: smtp.gmail.com, 465, your address,
                                                  an "app password" (Google Account → Security → App passwords).
                                                  Port 465 = TLS from the start, 587 / 25 = STARTTLS.
     RESEND_API_KEY                               https://resend.com (HTTP API).
     MAIL_FROM                                    sender, e.g. "Nomad Horizon <hello@example.com>" (default: SMTP_USER).
   Without these, codes go through Neon Auth (lib/neonauth.js) when NEON_AUTH_BASE_URL is set; with neither,
   accounts still work, e-mail confirmation is skipped and nothing is sent. */
'use strict';

const net = require('net');
const tls = require('tls');
const crypto = require('crypto');
const os = require('os');

const TIMEOUT_MS = 12000;

function mailConfigured() {
  return !!((process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) || process.env.RESEND_API_KEY);
}
function mailMode() {
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) return 'smtp';
  if (process.env.RESEND_API_KEY) return 'resend';
  return 'off';
}
function sender() {
  return process.env.MAIL_FROM || (process.env.SMTP_USER ? 'Nomad Horizon <' + process.env.SMTP_USER + '>' : 'Nomad Horizon <onboarding@resend.dev>');
}
function addressOf(s) { const m = /<([^>]+)>/.exec(s); return (m ? m[1] : s).trim(); }

/* ------------------------------------------------------------ message */
function encodeHeader(s) {
  return /^[\x20-\x7e]*$/.test(s) ? s : '=?UTF-8?B?' + Buffer.from(s, 'utf8').toString('base64') + '?=';
}
function encodeFrom(s) {
  const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(s);
  return m ? (m[1] ? encodeHeader(m[1].replace(/^"|"$/g, '')) + ' ' : '') + '<' + m[2] + '>' : s;
}
function b64lines(s) { return Buffer.from(s, 'utf8').toString('base64').replace(/.{1,76}/g, '$&\r\n'); }
function buildMessage(from, to, subject, text, html) {
  const boundary = 'nh-' + crypto.randomBytes(12).toString('hex');
  const domain = addressOf(from).split('@')[1] || 'localhost';
  return [
    'From: ' + encodeFrom(from),
    'To: <' + to + '>',
    'Subject: ' + encodeHeader(subject),
    'Date: ' + new Date().toUTCString().replace('GMT', '+0000'),
    'Message-ID: <' + crypto.randomBytes(16).toString('hex') + '@' + domain + '>',
    'MIME-Version: 1.0',
    'Content-Type: multipart/alternative; boundary="' + boundary + '"',
    '',
    '--' + boundary,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64lines(text),
    '--' + boundary,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64lines(html),
    '--' + boundary + '--',
    ''
  ].join('\r\n');
}

/* --------------------------------------------------------------- SMTP */
function smtpSession(socket) {
  let buf = '', waiting = null, failed = null;
  const lines = [];
  function pump() {
    if (!waiting) return;
    if (failed) { const w = waiting; waiting = null; return w.reject(failed); }
    // a reply ends with a line "250 text" (code + space); "250-text" lines continue it
    const idx = lines.findIndex((l) => /^\d{3}( |$)/.test(l));
    if (idx < 0) return;
    const reply = lines.splice(0, idx + 1);
    const w = waiting; waiting = null;
    w.resolve({ code: Number(reply[idx].slice(0, 3)), text: reply.join('\n') });
  }
  function onData(d) {
    buf += d.toString('utf8');
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { lines.push(buf.slice(0, i).replace(/\r$/, '')); buf = buf.slice(i + 1); }
    pump();
  }
  function onError(e) { failed = failed || e; pump(); }
  function onClose() { onError(new Error('smtp connection closed')); }
  function attach(s) { s.on('data', onData); s.on('error', onError); s.on('close', onClose); }
  function detach(s) { s.removeListener('data', onData); s.removeListener('error', onError); s.removeListener('close', onClose); }
  attach(socket);
  return {
    read() { return new Promise((resolve, reject) => { waiting = { resolve, reject }; pump(); }); },
    async cmd(line, expect, label) {
      socket.write(line + '\r\n');
      const r = await this.read();
      if (expect && expect.indexOf(r.code) < 0) throw new Error('smtp ' + (label || line.split(' ')[0]) + ': ' + r.text.replace(/\n/g, ' ').slice(0, 200));
      return r;
    },
    upgrade(newSocket) { detach(socket); socket = newSocket; attach(newSocket); },
    get socket() { return socket; }
  };
}

function connect(host, port, implicitTls) {
  return new Promise((resolve, reject) => {
    const opts = { host, port, servername: net.isIP(host) ? undefined : host, rejectUnauthorized: process.env.SMTP_TLS_INSECURE !== '1' };
    const s = implicitTls ? tls.connect(opts) : net.connect(opts);
    const timer = setTimeout(() => { s.destroy(); reject(new Error('smtp connect timeout')); }, TIMEOUT_MS);
    s.once(implicitTls ? 'secureConnect' : 'connect', () => { clearTimeout(timer); resolve(s); });
    s.once('error', (e) => { clearTimeout(timer); reject(e); });
  });
}

async function sendSmtp(to, subject, text, html) {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT) || 465;
  const implicitTls = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === '1' || process.env.SMTP_SECURE === 'true' : port === 465;
  const from = sender();
  let socket = await connect(host, port, implicitTls);
  socket.setTimeout(TIMEOUT_MS, () => socket.destroy(new Error('smtp timeout')));
  const s = smtpSession(socket);
  try {
    let r = await s.read();
    if (r.code !== 220) throw new Error('smtp greeting: ' + r.text);
    const name = (os.hostname() || 'localhost').replace(/[^A-Za-z0-9.-]/g, '') || 'localhost';
    r = await s.cmd('EHLO ' + name, [250]);
    if (!implicitTls) {
      if (!/STARTTLS/i.test(r.text)) {
        if (process.env.SMTP_ALLOW_PLAIN !== '1') throw new Error('smtp server does not offer STARTTLS');
      } else {
        await s.cmd('STARTTLS', [220]);
        const secure = await new Promise((resolve, reject) => {
          const t = tls.connect({ socket, servername: net.isIP(host) ? undefined : host, rejectUnauthorized: process.env.SMTP_TLS_INSECURE !== '1' });
          t.once('secureConnect', () => resolve(t));
          t.once('error', reject);
        });
        socket = secure;
        s.upgrade(secure);
        r = await s.cmd('EHLO ' + name, [250]);
      }
    }
    const user = process.env.SMTP_USER, pass = process.env.SMTP_PASS;
    if (/AUTH[ =][^\n]*PLAIN/i.test(r.text)) {
      await s.cmd('AUTH PLAIN ' + Buffer.from('\0' + user + '\0' + pass, 'utf8').toString('base64'), [235], 'AUTH');
    } else {
      await s.cmd('AUTH LOGIN', [334]);
      await s.cmd(Buffer.from(user, 'utf8').toString('base64'), [334], 'AUTH user');
      await s.cmd(Buffer.from(pass, 'utf8').toString('base64'), [235], 'AUTH password');
    }
    await s.cmd('MAIL FROM:<' + addressOf(from) + '>', [250]);
    await s.cmd('RCPT TO:<' + to + '>', [250, 251]);
    await s.cmd('DATA', [354]);
    const body = buildMessage(from, to, subject, text, html).replace(/\r\n\./g, '\r\n..');
    await s.cmd(body + '\r\n.', [250], 'DATA end');
    await s.cmd('QUIT', [221]).catch(() => {});
  } finally {
    socket.destroy();
  }
}

/* ------------------------------------------------------------- Resend */
async function sendResend(to, subject, text, html) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST', signal: ctrl.signal,
      headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: sender(), to: [to], subject, text, html })
    });
    if (!res.ok) throw new Error('resend ' + res.status + ': ' + (await res.text()).slice(0, 200));
  } finally { clearTimeout(timer); }
}

/* Returns 'sent', 'failed' or 'off'. Never throws. */
async function sendMail(to, subject, text, html) {
  const mode = mailMode();
  if (mode === 'off') return 'off';
  try {
    if (mode === 'smtp') await sendSmtp(to, subject, text, html); else await sendResend(to, subject, text, html);
    return 'sent';
  } catch (e) {
    console.error('[mail] ' + e.message);
    return 'failed';
  }
}

module.exports = { sendMail, mailConfigured, mailMode, buildMessage };
