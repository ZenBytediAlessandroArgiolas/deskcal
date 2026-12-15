'use strict';
// Scarica e interpreta calendari iCal (.ics): link segreti/pubblici di Google Calendar,
// link "Pubblica calendario" di Outlook/Microsoft 365, o qualsiasi altro feed iCal.
const ical = require('node-ical');

const names = new Map();

// Accetta anche: ID del calendario Google, link "embed" o "?cid=" di Google, webcal://
function normalizeUrl(input) {
  let url = String(input).trim().replace(/^webcals?:\/\//i, 'https://');
  const gId = (id) => `https://calendar.google.com/calendar/ical/${encodeURIComponent(decodeURIComponent(id))}/public/basic.ics`;
  if (/^[^\s/@]+@(group\.calendar\.google\.com|gmail\.com|googlemail\.com|[\w.-]+\.[a-z]{2,})$/i.test(url)) return gId(url);
  try {
    const u = new URL(url);
    if (/(^|\.)calendar\.google\.com$/i.test(u.hostname) && !/\/ical\//.test(u.pathname)) {
      const src = u.searchParams.get('src') || u.searchParams.get('cid');
      if (src) {
        let id = src;
        if (u.searchParams.get('cid') && !src.includes('@')) {
          try { id = Buffer.from(src, 'base64').toString('utf8'); } catch { /* lascia com'è */ }
        }
        return gId(id);
      }
    }
  } catch { /* non è un URL */ }
  return url;
}

function friendlyError(url, status) {
  const google = /calendar\.google\.com/i.test(url);
  if (google && status === 404 && /\/public\//.test(url)) {
    return 'Google risponde "non trovato": questo calendario non è pubblico. Usa l\'"Indirizzo segreto in formato iCal" (Impostazioni del calendario → Integra calendario), oppure rendi pubblico il calendario.';
  }
  if (google && (status === 404 || status === 403)) {
    return 'Google non concede l\'accesso a questo link. Ricopia l\'"Indirizzo segreto in formato iCal": se è stato reimpostato, quello vecchio non funziona più. Con account Google Workspace aziendali l\'amministratore può aver disattivato la condivisione esterna.';
  }
  if (status === 401 || status === 403) return `Accesso negato (HTTP ${status}): il link richiede un login o non è pubblicato.`;
  if (status === 404) return 'Link non trovato (HTTP 404): controlla di averlo copiato per intero.';
  return `Il server ha risposto con errore HTTP ${status}.`;
}

async function fetchCalendar(cal, from, to) {
  const url = normalizeUrl(cal.url);
  const res = await fetch(url, {
    headers: { 'User-Agent': 'DeskCal', Accept: 'text/calendar, */*', 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
    cache: 'no-store',
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(friendlyError(url, res.status));
  const text = await res.text();
  if (!/BEGIN:VCALENDAR/i.test(text)) {
    throw new Error('Il link apre una pagina web, non un calendario iCal. Serve il link che finisce con ".ics" (su Google: "Indirizzo segreto in formato iCal").');
  }
  const parsed = ical.sync.parseICS(text);

  const out = [];
  for (const k of Object.keys(parsed)) {
    const c = parsed[k];
    if (c.type === 'VCALENDAR' && c['WR-CALNAME']) names.set(url, String(c['WR-CALNAME']));
    if (c.type !== 'VEVENT') continue;
    if (c.recurrenceid && !c.rrule) continue; // le eccezioni sono gestite dall'evento base
    if (c.status === 'CANCELLED') continue;
    let instances;
    try {
      instances = ical.expandRecurringEvent(c, { from, to, expandOngoing: true });
    } catch {
      continue;
    }
    for (const inst of instances) {
      const ev = inst.event || c;
      if (ev.status === 'CANCELLED') continue;
      const start = new Date(inst.start).getTime();
      let end = inst.end ? new Date(inst.end).getTime() : start;
      if (inst.isFullDay) {
        // date "pure": normalizza a mezzanotte locale
        const s = new Date(inst.start);
        const e = inst.end ? new Date(inst.end) : new Date(s.getTime() + 86400000);
        out.push(mk(cal, ev, localMidnight(s), Math.max(localMidnight(e), localMidnight(s) + 86400000), true));
      } else {
        out.push(mk(cal, ev, start, Math.max(end, start), false));
      }
    }
  }
  return out;
}

function localMidnight(d) {
  // Le date all-day di node-ical sono create a mezzanotte (UTC o locale): usiamo i componenti UTC se è mezzanotte UTC
  if (d.getUTCHours() === 0 && d.getUTCMinutes() === 0) {
    return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()).getTime();
  }
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function str(v) {
  if (v == null) return '';
  if (typeof v === 'object' && 'val' in v) return String(v.val);
  return String(v);
}

function mk(cal, ev, start, end, allDay) {
  return {
    uid: `${cal.id}:${ev.uid || ''}`,
    calendarId: cal.id,
    calendarName: cal.name,
    color: cal.color,
    title: str(ev.summary) || '(senza titolo)',
    location: str(ev.location),
    description: str(ev.description).slice(0, 2000),
    url: str(ev.url),
    start,
    end,
    allDay,
  };
}

function lastCalendarName(url) {
  return names.get(normalizeUrl(url)) || null;
}

// ID del calendario Google contenuto nel link (uguale per link pubblico e segreto)
function googleCalId(url) {
  const m = normalizeUrl(url).match(/calendar\.google\.com\/calendar\/ical\/([^/]+)\/(public|private[^/]*)\//i);
  return m ? decodeURIComponent(m[1]).toLowerCase() : null;
}
function isPublicGoogle(url) { return /calendar\.google\.com\/calendar\/ical\/[^/]+\/public\//i.test(normalizeUrl(url)); }

// Il link mostra solo "occupato" (Google: "Mostra solo disponibilità, nascondi dettagli")
function busyOnly(events) {
  return events.length > 0 && events.every((e) => /^(busy|occupato|occupata|non disponibile)$/i.test(e.title.trim()));
}

module.exports = { fetchCalendar, lastCalendarName, normalizeUrl, googleCalId, isPublicGoogle, busyOnly };
