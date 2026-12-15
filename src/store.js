'use strict';
// Archivio JSON semplice nella cartella dati utente (%APPDATA%\DeskCal\deskcal-data.json)
const fs = require('fs');
const path = require('path');

let file = null;
let data = null;

const DEFAULTS = () => ({
  version: 1,
  settings: {
    accent: '#7c5cff',
    accent2: '#22d3ee',
    opacity: 1,
    alwaysOnTop: false,
    showInTaskbar: false,
    autostart: false,
    syncMinutes: 15,
    eventReminderMinutes: 10,
    weekStartsMonday: true,
    bounds: null,
    theme: 'dark',          // dark | light | auto
    bgAlpha: 0.78,          // trasparenza dello sfondo del widget
    notifyAtStart: true,    // notifica anche all'inizio dell'evento
    calView: 'month',       // month | week
    pomo: { focus: 25, short: 5, long: 15, every: 4 },
    pomoStats: { date: '', count: 0 },
    pinned: false,
    quickShortcut: 'CommandOrControl+Alt+N',
    backupEnabled: true,
    backupDir: '',
    lastBackup: '',
    widgets: {},
    googleClientId: '',
    googleClientSecret: '',
  },
  accounts: [],  // { id, provider: 'google', email, refreshToken (cifrato) }
  calendars: [], // { id, type: 'ical'|'google', name, url | accountId+googleId, color, enabled }
  tasks: [],     // { id, title, done, due, remindAt, priority, reminded, repeat, subtasks: [{id,text,done}], notes }
  notes: [],     // { id, title, text, color, remindAt, reminded, pinned }
  focusLog: {},  // 'AAAA-MM-GG' -> { pomos, minutes }
  doneLog: {},   // 'AAAA-MM-GG' -> numero task completati
});

function init(dir) {
  file = path.join(dir, 'deskcal-data.json');
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const def = DEFAULTS();
    data = { ...def, ...raw, settings: { ...def.settings, ...(raw.settings || {}) } };
  } catch {
    data = DEFAULTS();
  }
  return data;
}

function get() {
  return JSON.parse(JSON.stringify(data));
}

function update(fn) {
  fn(data);
  write();
  return get();
}

function write() {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

module.exports = { init, get, update };
