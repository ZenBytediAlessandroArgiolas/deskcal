'use strict';
// Importazione ed esportazione dei task.
// Import: .ics (VTODO, es. Outlook/Thunderbird), .csv (Outlook, Excel, To Do tramite export), .json (Google Takeout → Tasks), .txt (un task per riga, date a parole).
// Export: .ics (VTODO + promemoria) e .csv compatibile con Outlook/Excel.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ical = require('node-ical');
const NLP = require('./renderer/nlp.js');

const id = () => crypto.randomBytes(6).toString('hex');

function fromText(text) {
  return String(text).split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)]|\[[ xX]?\])\s*/, '').trim()).filter(Boolean).map((line) => {
    const p = NLP.parse(line);
    const due = p.due ? p.due.toISOString() : null;
    return { id: id(), title: p.title || line, done: false, due, remindAt: due, repeat: p.repeat, priority: 0 };
  });
}

function fromIcs(text) {
  const parsed = ical.sync.parseICS(text);
  const out = [];
  for (const k of Object.keys(parsed)) {
    const c = parsed[k];
    if (c.type !== 'VTODO') continue;
    const due = c.due ? new Date(c.due).toISOString() : (c.start ? new Date(c.start).toISOString() : null);
    out.push({
      id: id(), title: str(c.summary) || '(senza titolo)', done: c.status === 'COMPLETED' || !!c.completed,
      due, remindAt: due, priority: Number(c.priority) && Number(c.priority) <= 4 ? 2 : 0, notes: str(c.description).slice(0, 4000),
    });
  }
  return out;
}

function str(v) { if (v == null) return ''; if (typeof v === 'object' && 'val' in v) return String(v.val); return String(v); }

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cur = '';
  let q = false;
  const sep = (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cur); cur = ''; } else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; } else if (ch !== '\r') cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

function parseDate(s) {
  if (!s) return null;
  s = s.trim();
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?:\s+(\d{1,2})[:.](\d{2}))?/);
  if (m) {
    let y = Number(m[3]); if (y < 100) y += 2000;
    const d = new Date(y, Number(m[2]) - 1, Number(m[1]), m[4] ? Number(m[4]) : 9, m[5] ? Number(m[5]) : 0);
    return isNaN(d) ? null : d.toISOString();
  }
  const d = new Date(s);
  return isNaN(d) ? null : d.toISOString();
}

function fromCsv(text) {
  const rows = parseCsv(text.replace(/^\uFEFF/, ''));
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names) => head.findIndex((h) => names.some((n) => h === n || h.includes(n)));
  const cT = col('subject', 'oggetto', 'title', 'titolo', 'task', 'attività', 'nome');
  const cD = col('due date', 'scadenza', 'data di scadenza', 'due', 'data');
  const cS = col('status', 'stato', 'complete', 'completat');
  const cN = col('notes', 'note', 'body', 'descrizione', 'corpo');
  if (cT < 0) return fromText(rows.map((r) => r[0]).join('\n'));
  return rows.slice(1).map((r) => {
    const due = cD >= 0 ? parseDate(r[cD]) : null;
    const st = cS >= 0 ? String(r[cS] || '').toLowerCase() : '';
    return { id: id(), title: (r[cT] || '').trim(), done: /complet|done|true|sì|si|1/.test(st) && !/non|not|false/.test(st), due, remindAt: due, priority: 0, notes: cN >= 0 ? (r[cN] || '').slice(0, 4000) : '' };
  }).filter((t) => t.title);
}

function fromJson(text) {
  const j = JSON.parse(text);
  const out = [];
  const walk = (o) => {
    if (Array.isArray(o)) return o.forEach(walk);
    if (!o || typeof o !== 'object') return;
    if (o.kind === 'tasks#task' || (o.title && ('status' in o || 'due' in o))) {
      if (o.deleted) return;
      const due = o.due ? new Date(o.due.replace('T00:00:00.000Z', 'T09:00:00')).toISOString() : null;
      out.push({ id: id(), title: o.title, done: o.status === 'completed', due, remindAt: due, priority: 0, notes: o.notes || '' });
      return;
    }
    if (o.items) walk(o.items);
  };
  walk(j);
  return out.filter((t) => t.title);
}

function importFile(file) {
  const text = fs.readFileSync(file, 'utf8');
  const ext = path.extname(file).toLowerCase();
  if (ext === '.ics' || /BEGIN:VCALENDAR/.test(text)) return fromIcs(text);
  if (ext === '.json') return fromJson(text);
  if (ext === '.csv') return fromCsv(text);
  return fromText(text);
}

const icsEsc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsDate = (iso) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const RRULE = { daily: 'FREQ=DAILY', weekdays: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', weekly: 'FREQ=WEEKLY', monthly: 'FREQ=MONTHLY', yearly: 'FREQ=YEARLY' };

function toIcs(tasks) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//DeskCal//IT', 'X-WR-CALNAME:DeskCal Task'];
  const now = icsDate(new Date().toISOString());
  for (const t of tasks) {
    lines.push('BEGIN:VTODO', `UID:${t.id}@deskcal`, `DTSTAMP:${now}`, `SUMMARY:${icsEsc(t.title)}`);
    if (t.due) lines.push(`DUE:${icsDate(t.due)}`);
    if (t.repeat && RRULE[t.repeat] && t.due) lines.push(`RRULE:${RRULE[t.repeat]}`);
    const sub = (t.subtasks || []).map((s) => `${s.done ? '☑' : '☐'} ${s.text}`).join('\n');
    const desc = [t.notes, sub].filter(Boolean).join('\n\n');
    if (desc) lines.push(`DESCRIPTION:${icsEsc(desc)}`);
    if (t.priority) lines.push(`PRIORITY:${t.priority === 2 ? 1 : 5}`);
    lines.push(`STATUS:${t.done ? 'COMPLETED' : 'NEEDS-ACTION'}`);
    if (t.remindAt && !t.done) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc(t.title)}`, 'TRIGGER;VALUE=DATE-TIME:' + icsDate(t.remindAt), 'END:VALARM');
    lines.push('END:VTODO');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

function toCsv(tasks) {
  const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const p2 = (n) => String(n).padStart(2, '0');
  const fd = (iso) => { if (!iso) return ''; const d = new Date(iso); return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`; };
  const ft = (iso) => { if (!iso) return ''; const d = new Date(iso); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; };
  const rows = [['Subject', 'Due Date', 'Due Time', 'Status', 'Priority', 'Repeat', 'Notes']];
  for (const t of tasks) {
    const sub = (t.subtasks || []).map((s) => `${s.done ? '[x]' : '[ ]'} ${s.text}`).join('\n');
    rows.push([t.title, fd(t.due), ft(t.due), t.done ? 'Completed' : 'Not Started', ['Normal', 'High', 'High'][t.priority || 0], t.repeat && t.repeat !== 'none' ? t.repeat : '', [t.notes, sub].filter(Boolean).join('\n')]);
  }
  return '\uFEFF' + rows.map((r) => r.map(q).join(',')).join('\r\n');
}

module.exports = { importFile, fromText, toIcs, toCsv };
