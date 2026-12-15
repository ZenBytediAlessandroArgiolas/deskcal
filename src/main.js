'use strict';
const { app, BrowserWindow, ipcMain, Tray, Menu, Notification, screen, nativeImage, shell } = require('electron');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const calendars = require('./calendars');
const google = require('./google');

const APP_ID = 'it.deskcal.app';
let win = null;
let tray = null;
let reminderTimer = null;
let syncTimer = null;
const notifiedEvents = new Set(); // chiavi eventi già notificati in questa sessione

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

app.on('second-instance', () => showWindow());

function iconPath() {
  return path.join(__dirname, '..', 'build', 'icon.png');
}

function createWindow() {
  const s = store.get().settings;
  const { workArea } = screen.getPrimaryDisplay();
  const bounds = s.bounds || {
    width: 400,
    height: Math.min(780, workArea.height - 40),
    x: workArea.x + workArea.width - 420,
    y: workArea.y + 20,
  };

  win = new BrowserWindow({
    ...bounds,
    minWidth: 340,
    minHeight: 480,
    frame: false,
    transparent: true,
    resizable: true,
    skipTaskbar: !s.showInTaskbar,
    alwaysOnTop: !!s.alwaysOnTop,
    backgroundColor: '#00000000',
    icon: iconPath(),
    title: 'DeskCal',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => {
    win.setOpacity(s.opacity ?? 1);
    if (!process.argv.includes('--hidden')) win.show();
    else win.showInactive();
  });

  const saveBounds = debounce(() => {
    if (!win || win.isDestroyed()) return;
    store.update((d) => { d.settings.bounds = win.getBounds(); });
  }, 500);
  win.on('move', saveBounds);
  win.on('resize', saveBounds);

  // Chiudere la finestra la nasconde: l'app resta nella tray
  win.on('close', (e) => {
    if (!app.isQuitting) {
      e.preventDefault();
      win.hide();
    }
  });

  // Link esterni (es. Meet/Teams nelle descrizioni) nel browser predefinito
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

function showWindow() {
  if (!win) return;
  win.show();
  win.focus();
}

function buildTray() {
  const img = nativeImage.createFromPath(iconPath()).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip('DeskCal');
  refreshTrayMenu();
  tray.on('click', () => (win.isVisible() ? win.hide() : showWindow()));
}

function refreshTrayMenu() {
  if (!tray) return;
  const s = store.get().settings;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Mostra / nascondi', click: () => (win.isVisible() ? win.hide() : showWindow()) },
    { label: 'Aggiorna calendari', click: () => syncCalendars(true) },
    { type: 'separator' },
    { label: 'Sempre in primo piano', type: 'checkbox', checked: !!s.alwaysOnTop, click: (i) => applySettings({ alwaysOnTop: i.checked }) },
    { label: 'Avvia con Windows', type: 'checkbox', checked: !!s.autostart, click: (i) => applySettings({ autostart: i.checked }) },
    { type: 'separator' },
    { label: 'Esci', click: () => { app.isQuitting = true; app.quit(); } },
  ]));
}

function applySettings(patch) {
  const d = store.update((d) => { Object.assign(d.settings, patch); });
  const s = d.settings;
  if (win) {
    win.setAlwaysOnTop(!!s.alwaysOnTop);
    win.setSkipTaskbar(!s.showInTaskbar);
    win.setOpacity(Math.min(1, Math.max(0.4, s.opacity ?? 1)));
  }
  if ('autostart' in patch && app.isPackaged) {
    // La versione "portable" gira da una cartella temporanea: registra l'exe originale
    const portable = process.env.PORTABLE_EXECUTABLE_FILE;
    app.setLoginItemSettings({ openAtLogin: !!s.autostart, args: ['--hidden'], ...(portable ? { path: portable } : {}) });
  }
  if ('syncMinutes' in patch) scheduleSync();
  refreshTrayMenu();
  send('data:changed', pub());
  return pub();
}

// Dati per l'interfaccia: senza token
function pub(d = store.get()) {
  d.accounts = (d.accounts || []).map(({ refreshToken, ...a }) => a);
  d.settings.googleBuiltIn = google.credentials(d.settings).builtIn;
  d.settings.googleReady = !!google.credentials(d.settings).id;
  return d;
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

// ---------- Calendari ----------
let lastEvents = [];
let lastErrors = {};
let syncing = false;

async function syncCalendars(force = false) {
  if (syncing && !force) return;
  syncing = true;
  send('calendars:status', { syncing: true });
  const data = store.get();
  const cals = data.calendars.filter((c) => c.enabled !== false && (c.url || c.type === 'google'));
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth() - 2, 1);
  const to = new Date(now.getFullYear(), now.getMonth() + 7, 1);
  const results = await Promise.all(cals.map(async (c) => {
    try {
      let evs;
      if (c.type === 'google') {
        const acc = data.accounts.find((a) => a.id === c.accountId);
        if (!acc) throw new Error('Account Google non più collegato');
        evs = await google.fetchEvents(acc, data.settings, c, from, to);
      } else evs = await calendars.fetchCalendar(c, from, to);
      return { id: c.id, events: evs, error: null };
    } catch (err) {
      return { id: c.id, events: [], error: String(err.message || err) };
    }
  }));
  lastEvents = results.flatMap((r) => r.events).sort((a, b) => a.start - b.start);
  lastErrors = Object.fromEntries(results.map((r) => [r.id, r.error]));
  syncing = false;
  const payload = { events: lastEvents, errors: lastErrors, syncedAt: Date.now(), syncing: false };
  send('calendars:status', payload);
  return payload;
}

function scheduleSync() {
  clearInterval(syncTimer);
  const min = Math.max(5, Number(store.get().settings.syncMinutes) || 15);
  syncTimer = setInterval(() => syncCalendars(), min * 60 * 1000);
}

// ---------- Promemoria ----------
function notify(title, body, onClick) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, icon: iconPath(), silent: false });
  n.on('click', () => { showWindow(); if (onClick) onClick(); });
  n.show();
}

function checkReminders() {
  const now = Date.now();
  const data = store.get();
  let changed = false;

  // Note e task con promemoria
  for (const kind of ['notes', 'tasks']) {
    for (const item of data[kind]) {
      if (!item.remindAt || item.reminded || item.done) continue;
      if (new Date(item.remindAt).getTime() <= now) {
        notify(kind === 'notes' ? '📝 Promemoria nota' : '✅ Task in scadenza',
          kind === 'notes' ? (item.title || item.text || '').slice(0, 200) : item.title,
          () => send('ui:focus', { kind, id: item.id }));
        changed = true;
        store.update((d) => {
          const it = d[kind].find((x) => x.id === item.id);
          if (it) it.reminded = true;
        });
      }
    }
  }

  // Eventi di calendario: N minuti prima e (facoltativo) all'inizio
  const before = Number(data.settings.eventReminderMinutes) || 0;
  for (const ev of lastEvents) {
    if (ev.allDay) continue;
    const diff = ev.start - now;
    const key = `${ev.uid}|${ev.start}`;
    const open = () => send('ui:event', key);
    if (before > 0 && diff > 60 * 1000 && diff <= before * 60 * 1000 && !notifiedEvents.has(key)) {
      notifiedEvents.add(key);
      const mins = Math.round(diff / 60000);
      notify(`📅 ${ev.title}`, `Tra ${mins} min${ev.location ? ' · ' + ev.location : ''}`, open);
    }
    if (data.settings.notifyAtStart && diff <= 60 * 1000 && diff > -2 * 60 * 1000 && !notifiedEvents.has(key + '|start')) {
      notifiedEvents.add(key + '|start');
      notifiedEvents.add(key);
      notify(`▶️ ${ev.title}`, `Inizia ora${ev.location ? ' · ' + ev.location : ''}`, open);
    }
  }

  if (changed) send('data:changed', pub());
}

// ---------- IPC ----------
ipcMain.handle('data:get', () => pub());
ipcMain.handle('data:saveItem', (_e, kind, item) => {
  if (!['notes', 'tasks', 'calendars'].includes(kind)) throw new Error('kind non valido');
  const d = store.update((d) => {
    const list = d[kind];
    const i = list.findIndex((x) => x.id === item.id);
    // Se il promemoria è stato cambiato, riattivalo
    if (i >= 0 && list[i].remindAt !== item.remindAt) item.reminded = false;
    if (i >= 0) list[i] = { ...list[i], ...item };
    else list.unshift({ ...item, createdAt: Date.now() });
  });
  if (kind === 'calendars') syncCalendars(true);
  return pub(d);
});
ipcMain.handle('data:deleteItem', (_e, kind, id) => {
  if (!['notes', 'tasks', 'calendars'].includes(kind)) throw new Error('kind non valido');
  const d = store.update((d) => { d[kind] = d[kind].filter((x) => x.id !== id); });
  if (kind === 'calendars') syncCalendars(true);
  return pub(d);
});
ipcMain.handle('data:reorder', (_e, kind, ids) => pub(store.update((d) => {
  const map = new Map(d[kind].map((x) => [x.id, x]));
  d[kind] = ids.map((id) => map.get(id)).filter(Boolean).concat(d[kind].filter((x) => !ids.includes(x.id)));
})));

// ---------- Google ----------
const newId = () => crypto.randomBytes(6).toString('hex');
ipcMain.handle('google:signIn', async () => {
  const r = await google.signIn(store.get().settings);
  let acc = store.get().accounts.find((a) => a.provider === 'google' && a.email === r.email);
  store.update((d) => {
    if (acc) d.accounts.find((a) => a.id === acc.id).refreshToken = r.refreshToken;
    else { acc = { id: newId(), provider: 'google', email: r.email, refreshToken: r.refreshToken }; d.accounts.push(acc); }
  });
  google.primeAccess(acc.id, r.access);
  if (win) { win.show(); win.focus(); }
  return { accountId: acc.id, email: r.email };
});
ipcMain.handle('google:listCalendars', async (_e, accountId) => {
  const d = store.get();
  const acc = d.accounts.find((a) => a.id === accountId);
  if (!acc) throw new Error('Account non trovato');
  const list = await google.listCalendars(acc, d.settings);
  const added = new Set(d.calendars.filter((c) => c.accountId === accountId).map((c) => c.googleId));
  return list.map((c) => ({ ...c, added: added.has(c.googleId) }));
});
ipcMain.handle('google:setCalendars', (_e, accountId, chosen) => {
  // chosen: [{ googleId, name, color }] = calendari da mostrare per questo account
  const ids = new Set(chosen.map((c) => c.googleId));
  const d = store.update((d) => {
    d.calendars = d.calendars.filter((c) => c.accountId !== accountId || ids.has(c.googleId));
    for (const c of chosen) {
      if (!d.calendars.some((x) => x.accountId === accountId && x.googleId === c.googleId)) {
        d.calendars.push({ id: newId(), type: 'google', accountId, googleId: c.googleId, name: c.name, color: c.color, enabled: true });
      }
    }
  });
  syncCalendars(true);
  return pub(d);
});
ipcMain.handle('google:removeAccount', async (_e, accountId) => {
  const acc = store.get().accounts.find((a) => a.id === accountId);
  if (acc) await google.revoke(acc);
  const d = store.update((d) => {
    d.accounts = d.accounts.filter((a) => a.id !== accountId);
    d.calendars = d.calendars.filter((c) => c.accountId !== accountId);
  });
  syncCalendars(true);
  return pub(d);
});
ipcMain.handle('settings:set', (_e, patch) => applySettings(patch));
ipcMain.handle('calendars:sync', () => syncCalendars(true));
ipcMain.handle('calendars:get', () => ({ events: lastEvents, errors: lastErrors, syncing }));
ipcMain.handle('calendars:test', async (_e, url) => {
  const now = new Date();
  const evs = await calendars.fetchCalendar({ id: 'test', url, color: '#fff', name: 'test' },
    new Date(now.getFullYear(), now.getMonth() - 1, 1), new Date(now.getFullYear(), now.getMonth() + 3, 1));
  return { count: evs.length, name: calendars.lastCalendarName(url) };
});
ipcMain.on('win:minimize', () => win && win.hide());
ipcMain.on('win:openExternal', (_e, url) => { if (/^https?:\/\//i.test(url)) shell.openExternal(url); });
// Pomodoro: la notifica di fine sessione parte dal processo principale (affidabile anche a finestra nascosta)
let pomoTimer = null;
ipcMain.on('pomodoro:schedule', (_e, at, title, body) => {
  clearTimeout(pomoTimer);
  const ms = Math.max(0, Number(at) - Date.now());
  pomoTimer = setTimeout(() => { notify(title, body, () => send('ui:focus', { kind: 'pomodoro' })); send('pomodoro:done'); }, ms);
});
ipcMain.on('pomodoro:cancel', () => clearTimeout(pomoTimer));
ipcMain.handle('notify:test', () => notify('DeskCal', 'Le notifiche funzionano 🎉'));

// ---------- Avvio ----------
app.whenReady().then(() => {
  app.setAppUserModelId(APP_ID); // necessario per le notifiche su Windows
  store.init(app.getPath('userData'));
  createWindow();
  buildTray();
  syncCalendars();
  scheduleSync();
  checkReminders();
  reminderTimer = setInterval(checkReminders, 15 * 1000);
});

app.on('before-quit', () => { app.isQuitting = true; clearInterval(reminderTimer); clearInterval(syncTimer); });
app.on('window-all-closed', (e) => e.preventDefault());

function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
