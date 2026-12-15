'use strict';
// Scarica e interpreta calendari iCal (.ics): link segreti/pubblici di Google Calendar,
// link "Pubblica calendario" di Outlook/Microsoft 365, o qualsiasi altro feed iCal.
const ical = require('node-ical');

const names = new Map();

function normalizeUrl(url) {
  return String(url).trim().replace(/^webcals?:\/\//i, 'https://');
}

async function fetchCalendar(cal, from, to) {
  const url = normalizeUrl(cal.url);
  const res = await fetch(url, {
    headers: { 'User-Agent': 'DeskCal/0.1', Accept: 'text/calendar, */*' },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error('Il link non restituisce un calendario iCal (.ics)');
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

module.exports = { fetchCalendar, lastCalendarName };
