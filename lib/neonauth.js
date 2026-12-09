/* E-mail codes through Neon Auth (Managed Better Auth, connected to the project by the Vercel ↔ Neon integration).
   Neon generates the 6-digit code and e-mails it from its own mail service — no SMTP password needed.
   The site keeps its own accounts and passwords (table users); Neon Auth is used only to deliver and check codes.
   Needs NEON_AUTH_BASE_URL (set by the integration), and in the Neon console → Auth → Email verification
   the method "Verification code". */
'use strict';

const crypto = require('crypto');

const TIMEOUT_MS = 12000;
function base() { return (process.env.NEON_AUTH_BASE_URL || '').replace(/\/+$/, ''); }
function neonConfigured() { return !!base(); }

/* Server-to-server calls go without an Origin header first (Better Auth checks Origin only for browser requests);
   if Neon still asks for one, the site's own address is sent (it must be in Neon console → Auth → Domains). */
async function call(path, body, origin) {
  const r = await callOnce(path, body, '');
  if ((r.status === 403 || r.status === 400) && origin && /ORIGIN/i.test(r.text)) return callOnce(path, body, origin);
  return r;
}
async function callOnce(path, body, origin) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (origin) headers.Origin = origin;
    const res = await fetch(base() + path, { method: 'POST', headers, body: JSON.stringify(body), signal: ctrl.signal });
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch (e) { /* not json */ }
    return { status: res.status, ok: res.ok, json, text: text.slice(0, 300) };
  } finally { clearTimeout(timer); }
}
function errCode(r) { return (r.json && (r.json.code || r.json.error || r.json.message)) || ('HTTP ' + r.status); }

/* Neon Auth sends codes only to its own users, so each site account gets a twin there (random password, never used). */
async function ensureUser(email, name, origin) {
  const r = await call('/sign-up/email', { email, name: name || email.split('@')[0], password: crypto.randomBytes(24).toString('base64url'), callbackURL: (origin || 'https://localhost') + '/#account' }, origin);
  if (r.ok) return true;
  if (r.status === 422 || /exist/i.test(errCode(r))) return true;            // already there
  console.error('[neon-auth] sign-up ' + r.status + ': ' + r.text);
  return false;
}

/* purpose: 'verify' | 'reset'. Returns 'sent' or 'failed'. */
async function neonSendCode(email, name, purpose, origin) {
  if (!neonConfigured()) return 'off';
  try {
    if (!(await ensureUser(email, name, origin))) return 'failed';
    const r = purpose === 'reset'
      ? await call('/forget-password/email-otp', { email }, origin)
      : await call('/email-otp/send-verification-otp', { email, type: 'email-verification' }, origin);
    if (r.ok) return 'sent';
    if (purpose === 'reset' && r.status === 404) {                              // older Better Auth: one endpoint for all types
      const r2 = await call('/email-otp/send-verification-otp', { email, type: 'forget-password' }, origin);
      if (r2.ok) return 'sent';
      console.error('[neon-auth] send ' + r2.status + ': ' + r2.text);
      return 'failed';
    }
    console.error('[neon-auth] send ' + r.status + ': ' + r.text);
    return 'failed';
  } catch (e) {
    console.error('[neon-auth] ' + e.message);
    return 'failed';
  }
}

/* Returns 'ok', 'wrong', 'expired' or 'error'. */
async function neonCheckCode(email, purpose, otp, origin) {
  try {
    const r = purpose === 'reset'
      ? await call('/email-otp/reset-password', { email, otp, password: crypto.randomBytes(24).toString('base64url') }, origin)
      : await call('/email-otp/verify-email', { email, otp }, origin);
    if (r.ok) return 'ok';
    const c = String(errCode(r)).toUpperCase();
    if (/EXPIRED|TOO_MANY/.test(c)) return 'expired';
    if (/INVALID|OTP/.test(c) || r.status === 400 || r.status === 401) return 'wrong';
    console.error('[neon-auth] check ' + r.status + ': ' + r.text);
    return 'error';
  } catch (e) {
    console.error('[neon-auth] ' + e.message);
    return 'error';
  }
}

module.exports = { neonConfigured, neonSendCode, neonCheckCode };
