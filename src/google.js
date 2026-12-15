'use strict';
// Accesso diretto a Google Calendar (OAuth 2.0 per app desktop: redirect su loopback + PKCE).
// Serve un "ID client OAuth" di tipo "App desktop" creato su console.cloud.google.com.
const http = require('http');
const crypto = require('crypto');
const { shell, safeStorage } = require('electron');

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://www.googleapis.com/calendar/v3';
const SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.readonly'];

// Chiavi inserite durante la build (GitHub Actions) oppure dalle impostazioni dell'app
let builtIn = {};
try { builtIn = require('./google-client.json'); } catch { /* non presente */ }

function credentials(settings) {
  const id = (settings.googleClientId || builtIn.clientId || '').trim();
  const secret = (settings.googleClientSecret || builtIn.clientSecret || '').trim();
  return { id, secret, builtIn: !settings.googleClientId && !!builtIn.clientId };
}

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function encrypt(text) {
  if (safeStorage.isEncryptionAvailable()) return 'enc:' + safeStorage.encryptString(text).toString('base64');
  return 'raw:' + text;
}
function decrypt(stored) {
  if (!stored) return null;
  if (stored.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(stored.slice(4), 'base64'));
  return stored.replace(/^raw:/, '');
}

const PAGE = (title, msg) => `<!doctype html><meta charset="utf-8"><title>DeskCal</title>
<body style="font-family:Segoe UI,system-ui;background:#12121c;color:#eee;display:grid;place-items:center;height:100vh;margin:0">
<div style="text-align:center"><div style="font-size:48px">${title}</div><p>${msg}</p><p style="opacity:.6">Puoi chiudere questa scheda e tornare a DeskCal.</p></div>`;

// Avvia il login nel browser predefinito e restituisce { email, refreshToken (cifrato) }
function signIn(settings) {
  const { id, secret } = credentials(settings);
  if (!id) return Promise.reject(new Error('Manca l\'ID client Google: inseriscilo nelle impostazioni (vedi guida).'));
  const verifier = b64url(crypto.randomBytes(48));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const state = b64url(crypto.randomBytes(16));

  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname !== '/') { res.writeHead(404); res.end(); return; }
      const finish = (ok, msg) => {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(PAGE(ok ? '✅' : '⚠️', msg));
        clearTimeout(timer);
        server.close();
      };
      if (u.searchParams.get('state') !== state) { finish(false, 'Richiesta non valida.'); return reject(new Error('Stato OAuth non valido')); }
      const err = u.searchParams.get('error');
      if (err) { finish(false, 'Accesso annullato.'); return reject(new Error(err === 'access_denied' ? 'Accesso annullato' : err)); }
      try {
        const tok = await tokenRequest({
          grant_type: 'authorization_code', code: u.searchParams.get('code'), code_verifier: verifier,
          client_id: id, client_secret: secret, redirect_uri: redirectUri,
        });
        if (!tok.refresh_token) throw new Error('Google non ha restituito il token di aggiornamento: riprova.');
        const email = emailFromIdToken(tok.id_token) || 'Account Google';
        finish(true, `Collegato: <b>${email.replace(/</g, '')}</b>`);
        resolve({ email, refreshToken: encrypt(tok.refresh_token), access: { token: tok.access_token, exp: Date.now() + (tok.expires_in - 60) * 1000 } });
      } catch (e) { finish(false, 'Errore durante l\'accesso.'); reject(e); }
    });
    let redirectUri;
    const timer = setTimeout(() => { server.close(); reject(new Error('Tempo scaduto per l\'accesso a Google')); }, 5 * 60 * 1000);
    server.listen(0, '127.0.0.1', () => {
      redirectUri = `http://127.0.0.1:${server.address().port}/`;
      const q = new URLSearchParams({
        client_id: id, redirect_uri: redirectUri, response_type: 'code', scope: SCOPES.join(' '),
        code_challenge: challenge, code_challenge_method: 'S256', state,
        access_type: 'offline', prompt: 'consent select_account',
      });
      shell.openExternal(`${AUTH_URL}?${q}`);
    });
    server.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
}

function emailFromIdToken(idt) {
  try { return JSON.parse(Buffer.from(idt.split('.')[1], 'base64').toString('utf8')).email; } catch { return null; }
}

async function tokenRequest(params) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params), signal: AbortSignal.timeout(30000),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (j.error === 'invalid_grant') throw new Error('Accesso Google scaduto o revocato: ricollega l\'account.');
    if (j.error === 'invalid_client') throw new Error('ID client o segreto Google non validi.');
    throw new Error(j.error_description || j.error || `HTTP ${res.status}`);
  }
  return j;
}

// cache dei token di accesso in memoria, per account
const accessCache = new Map();

async function accessToken(account, settings) {
  const c = accessCache.get(account.id);
  if (c && c.exp > Date.now()) return c.token;
  const { id, secret } = credentials(settings);
  const tok = await tokenRequest({ grant_type: 'refresh_token', refresh_token: decrypt(account.refreshToken), client_id: id, client_secret: secret });
  const v = { token: tok.access_token, exp: Date.now() + (tok.expires_in - 60) * 1000 };
  accessCache.set(account.id, v);
  return v.token;
}

function primeAccess(accountId, access) { if (access) accessCache.set(accountId, access); }

async function api(account, settings, path, params) {
  const token = await accessToken(account, settings);
  const url = `${API}${path}${params ? '?' + new URLSearchParams(params) : ''}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000) });
  if (res.status === 401) { accessCache.delete(account.id); throw new Error('Sessione Google scaduta: riprova o ricollega l\'account.'); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = j.error?.message || `HTTP ${res.status}`;
    if (/has not been used|is disabled/i.test(msg)) throw new Error('Attiva "Google Calendar API" nel tuo progetto su console.cloud.google.com.');
    throw new Error(msg);
  }
  return j;
}

async function listCalendars(account, settings) {
  const out = [];
  let pageToken;
  do {
    const j = await api(account, settings, '/users/me/calendarList', { maxResults: '250', ...(pageToken ? { pageToken } : {}) });
    for (const c of j.items || []) {
      out.push({ googleId: c.id, name: c.summaryOverride || c.summary, color: c.backgroundColor || '#7c5cff', primary: !!c.primary, selected: c.selected !== false });
    }
    pageToken = j.nextPageToken;
  } while (pageToken);
  return out;
}

function parseWhen(w) {
  if (w.dateTime) return { t: new Date(w.dateTime).getTime(), allDay: false };
  const [y, m, d] = w.date.split('-').map(Number);
  return { t: new Date(y, m - 1, d).getTime(), allDay: true };
}

async function fetchEvents(account, settings, cal, from, to) {
  const out = [];
  let pageToken;
  do {
    const j = await api(account, settings, `/calendars/${encodeURIComponent(cal.googleId)}/events`, {
      singleEvents: 'true', orderBy: 'startTime', timeMin: from.toISOString(), timeMax: to.toISOString(),
      maxResults: '2500', ...(pageToken ? { pageToken } : {}),
    });
    for (const ev of j.items || []) {
      if (ev.status === 'cancelled' || !ev.start) continue;
      // salta gli eventi che l'utente ha rifiutato
      if ((ev.attendees || []).some((a) => a.self && a.responseStatus === 'declined')) continue;
      const s = parseWhen(ev.start);
      const e = ev.end ? parseWhen(ev.end) : s;
      const meet = ev.hangoutLink || ev.conferenceData?.entryPoints?.find((p) => p.entryPointType === 'video')?.uri || '';
      out.push({
        uid: `${cal.id}:${ev.id}`,
        calendarId: cal.id,
        calendarName: cal.name,
        color: cal.color,
        title: ev.summary || '(senza titolo)',
        location: ev.location || '',
        description: [meet && `Videochiamata: ${meet}`, (ev.description || '').slice(0, 2000)].filter(Boolean).join('\n\n'),
        url: ev.htmlLink || '',
        start: s.t,
        end: Math.max(e.t, s.allDay ? s.t + 86400000 : s.t),
        allDay: s.allDay,
      });
    }
    pageToken = j.nextPageToken;
  } while (pageToken);
  return out;
}

async function revoke(account) {
  try {
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(decrypt(account.refreshToken))}`, { method: 'POST', signal: AbortSignal.timeout(15000) });
  } catch { /* ignora */ }
  accessCache.delete(account.id);
}

module.exports = { signIn, listCalendars, fetchEvents, revoke, credentials, primeAccess };
