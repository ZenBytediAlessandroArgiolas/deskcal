'use strict';
const { app, BrowserWindow, ipcMain, Tray, Menu, Notification, screen, nativeImage, shell, globalShortcut, dialog } = require('electron');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const calendars = require('./calendars');
const google = require('./google');
const backup = require('./backup');
const tasksio = require('./tasksio');
const updater = require('./updater');
const NLP = require('./renderer/nlp.js');

const APP_ID = 'it.deskcal.app';
let win = null;
let tray = null;
let quickWin = null;
const widgets = {}; // name -> BrowserWindow
const WIDGETS = { agenda: { title: 'Agenda', w: 320, h: 420 }, notes: { title: 'Note', w: 340, h: 440 }, focus: { title: 'Pomodoro', w: 280, h: 340 } };
let reminderTimer = null;
let shortcutOk = true;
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

  applyPinned(win);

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

// ---------- Widget separati ----------
function widgetState(name) { return (store.get().settings.widgets || {})[name] || {}; }

function openWidget(name) {
  if (!WIDGETS[name]) return;
  if (widgets[name] && !widgets[name].isDestroyed()) { widgets[name].show(); return; }
  const s = store.get().settings;
  const st = widgetState(name);
  const { workArea } = screen.getPrimaryDisplay();
  const i = Object.keys(WIDGETS).indexOf(name);
  const bounds = st.bounds || { width: WIDGETS[name].w, height: WIDGETS[name].h, x: workArea.x + 20 + i * 30, y: workArea.y + 20 + i * 30 };
  const w = new BrowserWindow({
    ...bounds, minWidth: 240, minHeight: 200, frame: false, transparent: true, resizable: true,
    skipTaskbar: true, alwaysOnTop: !!s.alwaysOnTop, backgroundColor: '#00000000', icon: iconPath(),
    title: `DeskCal · ${WIDGETS[name].title}`, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  widgets[name] = w;
  w.loadFile(path.join(__dirname, 'renderer', 'index.html'), { query: { widget: name } });
  w.once('ready-to-show', () => { w.setOpacity(s.opacity ?? 1); w.showInactive(); });
  const save = debounce(() => {
    if (w.isDestroyed()) return;
    store.update((d) => { d.settings.widgets = d.settings.widgets || {}; d.settings.widgets[name] = { ...(d.settings.widgets[name] || {}), bounds: w.getBounds() }; });
  }, 500);
  w.on('move', save);
  w.on('resize', save);
  w.on('closed', () => { delete widgets[name]; });
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  applyPinned(w);
  setWidgetOpen(name, true);
}

function closeWidget(name, remember = true) {
  const w = widgets[name];
  if (w && !w.isDestroyed()) w.destroy();
  delete widgets[name];
  if (remember) setWidgetOpen(name, false);
}

function setWidgetOpen(name, open) {
  store.update((d) => { d.settings.widgets = d.settings.widgets || {}; d.settings.widgets[name] = { ...(d.settings.widgets[name] || {}), open }; });
  refreshTrayMenu();
  send('data:changed', pub());
}

// ---------- Modalità "incollata al desktop" ----------
// Resta sotto le altre finestre, non si sposta e ricompare dopo "Mostra desktop" (Win+D).
function applyPinned(w) {
  const s = store.get().settings;
  const pinned = !!s.pinned;
  w.setMovable(!pinned);
  w.setResizable(!pinned);
  w.setAlwaysOnTop(pinned ? false : !!s.alwaysOnTop);
  if (w === win) w.setSkipTaskbar(pinned || !s.showInTaskbar);
  if (!w.pinHooked) {
    w.pinHooked = true;
    w.on('minimize', () => {
      if (store.get().settings.pinned) setTimeout(() => { if (!w.isDestroyed()) { w.restore(); w.showInactive(); } }, 150);
    });
  }
}
setInterval(() => {
  if (!store.get || !app.isReady()) return;
  let pinned = false;
  try { pinned = !!store.get().settings.pinned; } catch { return; }
  if (!pinned) return;
  for (const w of [win, ...Object.values(widgets)]) {
    if (w && !w.isDestroyed() && w.isMinimized() && !w.userHidden) { w.restore(); w.showInactive(); }
  }
}, 2000);

// ---------- Aggiunta rapida ----------
function openQuickAdd() {
  if (quickWin && !quickWin.isDestroyed()) { quickWin.show(); quickWin.focus(); return; }
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  quickWin = new BrowserWindow({
    width: 560, height: 168, x: Math.round(workArea.x + (workArea.width - 560) / 2), y: Math.round(workArea.y + workArea.height * 0.22),
    frame: false, transparent: true, resizable: false, skipTaskbar: true, alwaysOnTop: true, show: false, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  quickWin.loadFile(path.join(__dirname, 'renderer', 'quick.html'));
  quickWin.once('ready-to-show', () => { quickWin.show(); quickWin.focus(); });
  quickWin.on('blur', () => { if (quickWin && !quickWin.isDestroyed()) quickWin.close(); });
  quickWin.on('closed', () => { quickWin = null; });
}

function registerShortcut() {
  globalShortcut.unregisterAll();
  const acc = store.get().settings.quickShortcut || 'CommandOrControl+Alt+N';
  try { return globalShortcut.register(acc, openQuickAdd); } catch { return false; }
}

// ---------- Pomodoro (stato condiviso tra finestra principale e widget) ----------
const pomo = { mode: 'focus', running: false, endAt: 0, remaining: null, round: 0, taskId: '' };
let pomoTimer = null;
function pomoDur(mode) {
  const p = { focus: 25, short: 5, long: 15, every: 4, ...(store.get().settings.pomo || {}) };
  return Math.max(1, Number(p[mode]) || 1) * 60000;
}
function pomoState() {
  if (pomo.remaining == null) pomo.remaining = pomoDur(pomo.mode);
  return { ...pomo, total: pomoDur(pomo.mode), now: Date.now() };
}
function pomoBroadcast() { send('pomo:state', pomoState()); refreshTrayMenu(); }
function pomoSetMode(mode) {
  clearTimeout(pomoTimer);
  Object.assign(pomo, { mode, running: false, endAt: 0, remaining: pomoDur(mode) });
}
function pomoFinish(completed) {
  clearTimeout(pomoTimer);
  const wasFocus = pomo.mode === 'focus';
  if (wasFocus && completed) {
    pomo.round += 1;
    const minutes = Math.round(pomoDur('focus') / 60000);
    const key = dayKey(new Date());
    store.update((d) => {
      d.focusLog = d.focusLog || {};
      const e = d.focusLog[key] || { pomos: 0, minutes: 0 };
      d.focusLog[key] = { pomos: e.pomos + 1, minutes: e.minutes + minutes };
      d.settings.pomoStats = { date: new Date().toDateString(), count: d.focusLog[key].pomos };
    });
    const task = store.get().tasks.find((t) => t.id === pomo.taskId);
    notify('🍅 Sessione completata', `Ottimo lavoro${task ? ' su “' + task.title + '”' : ''}! Prenditi una pausa.`, () => send('ui:focus', { kind: 'pomodoro' }));
  } else if (completed) {
    notify('☕ Pausa terminata', 'Si torna a concentrarsi.', () => send('ui:focus', { kind: 'pomodoro' }));
  }
  const every = Number(store.get().settings.pomo?.every) || 4;
  pomoSetMode(wasFocus ? (pomo.round > 0 && pomo.round % every === 0 && completed ? 'long' : 'short') : 'focus');
  send('data:changed', pub());
  pomoBroadcast();
}
function pomoAction(action, arg) {
  pomoState();
  if (action === 'start' && !pomo.running) {
    pomo.running = true;
    pomo.endAt = Date.now() + pomo.remaining;
    clearTimeout(pomoTimer);
    pomoTimer = setTimeout(() => pomoFinish(true), pomo.remaining);
  } else if (action === 'pause' && pomo.running) {
    pomo.remaining = Math.max(0, pomo.endAt - Date.now());
    pomo.running = false;
    clearTimeout(pomoTimer);
  } else if (action === 'reset') pomoSetMode(pomo.mode);
  else if (action === 'mode') pomoSetMode(arg);
  else if (action === 'skip') { pomoFinish(false); return pomoState(); }
  else if (action === 'task') pomo.taskId = arg || '';
  else if (action === 'durations' && !pomo.running) pomo.remaining = pomoDur(pomo.mode);
  pomoBroadcast();
  return pomoState();
}

function dayKey(d) { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; }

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
  const pomoLbl = pomo.running ? `⏸ Pausa Pomodoro (${pomo.mode === 'focus' ? 'focus' : 'pausa'})` : '▶ Avvia Pomodoro';
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Mostra / nascondi', click: () => (win.isVisible() ? win.hide() : showWindow()) },
    { label: `Aggiunta rapida… (${(s.quickShortcut || 'Ctrl+Alt+N').replace('CommandOrControl', 'Ctrl')})`, click: openQuickAdd },
    { label: pomoLbl, click: () => pomoAction(pomo.running ? 'pause' : 'start') },
    { label: 'Aggiorna calendari', click: () => syncCalendars(true) },
    { type: 'separator' },
    { label: 'Widget', submenu: Object.entries(WIDGETS).map(([name, w]) => ({
      label: w.title, type: 'checkbox', checked: !!(widgets[name] && !widgets[name].isDestroyed()),
      click: (i) => (i.checked ? openWidget(name) : closeWidget(name)),
    })) },
    { label: 'Incolla al desktop', type: 'checkbox', checked: !!s.pinned, click: (i) => applySettings({ pinned: i.checked }) },
    { label: 'Sempre in primo piano', type: 'checkbox', checked: !!s.alwaysOnTop, enabled: !s.pinned, click: (i) => applySettings({ alwaysOnTop: i.checked }) },
    { label: 'Avvia con Windows', type: 'checkbox', checked: !!s.autostart, click: (i) => applySettings({ autostart: i.checked }) },
    { type: 'separator' },
    { label: 'Esci', click: () => { app.isQuitting = true; app.quit(); } },
  ]));
}

function applySettings(patch) {
  const d = store.update((d) => { Object.assign(d.settings, patch); });
  const s = d.settings;
  for (const w of [win, ...Object.values(widgets)]) {
    if (!w || w.isDestroyed()) continue;
    w.setAlwaysOnTop(!!s.alwaysOnTop);
    if (w === win) w.setSkipTaskbar(!s.showInTaskbar);
    w.setOpacity(Math.min(1, Math.max(0.4, s.opacity ?? 1)));
    applyPinned(w);
  }
  if ('quickShortcut' in patch) registerShortcut();
  if ('pomo' in patch) pomoAction('durations');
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
  d.settings.backupDirEffective = backup.dirFor(d.settings);
  d.settings.openWidgets = Object.keys(widgets).filter((n) => widgets[n] && !widgets[n].isDestroyed());
  d.settings.shortcutOk = shortcutOk;
  return d;
}

function send(channel, payload) {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(channel, payload);
}

// ---------- Calendari ----------
let lastEvents = [];
let lastErrors = {};
let lastWarnings = {};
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
      const warning = calendars.busyOnly(evs)
        ? (calendars.isPublicGoogle(c.url)
          ? 'Questo link pubblico mostra solo “Busy”: usa l\'“Indirizzo segreto in formato iCal” per vedere titoli e dettagli.'
          : 'Il calendario è condiviso solo come libero/occupato: i titoli degli eventi non sono visibili.')
        : null;
      return { id: c.id, events: evs, error: null, warning };
    } catch (err) {
      return { id: c.id, events: [], error: String(err.message || err) };
    }
  }));
  lastEvents = results.flatMap((r) => r.events).sort((a, b) => a.start - b.start);
  lastErrors = Object.fromEntries(results.map((r) => [r.id, r.error]));
  lastWarnings = Object.fromEntries(results.map((r) => [r.id, r.warning || null]));
  syncing = false;
  const payload = { events: lastEvents, errors: lastErrors, warnings: lastWarnings, syncedAt: Date.now(), syncing: false };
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
  item = { ...item };
  if (!['notes', 'tasks', 'calendars'].includes(kind)) throw new Error('kind non valido');
  let rolled = null;
  const d = store.update((d) => {
    const list = d[kind];
    const i = list.findIndex((x) => x.id === item.id);
    // Se il promemoria è stato cambiato, riattivalo
    if (i >= 0 && list[i].remindAt !== item.remindAt) item.reminded = false;
    if (kind === 'tasks' && item.done && (i < 0 || !list[i].done)) {
      d.doneLog = d.doneLog || {};
      const k = dayKey(new Date());
      d.doneLog[k] = (d.doneLog[k] || 0) + 1;
      const base = i >= 0 ? { ...list[i], ...item } : item;
      // Task ricorrente: invece di chiuderlo passa alla prossima scadenza
      if (base.repeat && base.repeat !== 'none') {
        const next = NLP.nextOccurrence(base.due || new Date(), base.repeat, new Date()).toISOString();
        item = { ...item, done: false, doneAt: null, due: next, remindAt: next, reminded: false, lastDoneAt: Date.now(),
          subtasks: (base.subtasks || []).map((st) => ({ ...st, done: false })) };
        rolled = next;
      }
    }
    if (i >= 0) list[i] = { ...list[i], ...item };
    else list.unshift({ ...item, createdAt: Date.now() });
  });
  if (rolled) d.rolled = { id: item.id, next: rolled };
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
ipcMain.handle('calendars:get', () => ({ events: lastEvents, errors: lastErrors, warnings: lastWarnings, syncing }));
ipcMain.handle('calendars:test', async (_e, url) => {
  const now = new Date();
  const evs = await calendars.fetchCalendar({ id: 'test', url, color: '#fff', name: 'test' },
    new Date(now.getFullYear(), now.getMonth() - 1, 1), new Date(now.getFullYear(), now.getMonth() + 3, 1));
  const gid = calendars.googleCalId(url);
  const same = gid ? store.get().calendars.find((c) => c.url && calendars.googleCalId(c.url) === gid) : null;
  return { count: evs.length, name: calendars.lastCalendarName(url), busyOnly: calendars.busyOnly(evs), isPublic: calendars.isPublicGoogle(url),
    sameAs: same ? { id: same.id, name: same.name, isPublic: calendars.isPublicGoogle(same.url) } : null };
});
ipcMain.on('win:minimize', () => win && win.hide());
ipcMain.on('win:openExternal', (_e, url) => { if (/^https?:\/\//i.test(url)) shell.openExternal(url); });
ipcMain.handle('pomo:get', () => pomoState());
ipcMain.handle('pomo:action', (_e, action, arg) => pomoAction(action, arg));

// Widget, aggiunta rapida
ipcMain.handle('widget:toggle', (_e, name, open) => { if (open) openWidget(name); else closeWidget(name); return pub(); });
ipcMain.on('widget:close', (e) => { const name = Object.keys(widgets).find((n) => widgets[n].webContents === e.sender); if (name) closeWidget(name); });
ipcMain.on('quick:open', () => openQuickAdd());
ipcMain.on('quick:close', () => { if (quickWin && !quickWin.isDestroyed()) quickWin.close(); });
ipcMain.handle('quick:save', (_e, kind, item) => {
  const id = crypto.randomBytes(6).toString('hex');
  store.update((d) => { d[kind === 'note' ? 'notes' : 'tasks'].unshift({ ...item, id, createdAt: Date.now(), updatedAt: Date.now() }); });
  send('data:changed', pub());
  return true;
});

// Importa / esporta task
ipcMain.handle('tasks:export', async (e, format) => {
  const tasks = store.get().tasks;
  const ext = format === 'csv' ? 'csv' : 'ics';
  const r = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), {
    title: 'Esporta task', defaultPath: path.join(app.getPath('documents'), `deskcal-task.${ext}`),
    filters: [ext === 'csv' ? { name: 'CSV (Outlook, Excel)', extensions: ['csv'] } : { name: 'Calendario iCal', extensions: ['ics'] }],
  });
  if (r.canceled || !r.filePath) return null;
  require('fs').writeFileSync(r.filePath, ext === 'csv' ? tasksio.toCsv(tasks) : tasksio.toIcs(tasks), 'utf8');
  shell.showItemInFolder(r.filePath);
  return { file: r.filePath, count: tasks.length };
});
function addImported(list) {
  const existing = new Set(store.get().tasks.map((t) => `${t.title}|${t.due || ''}`.toLowerCase()));
  const fresh = list.filter((t) => !existing.has(`${t.title}|${t.due || ''}`.toLowerCase()));
  store.update((d) => { d.tasks = [...fresh.map((t) => ({ ...t, createdAt: Date.now() })), ...d.tasks]; });
  send('data:changed', pub());
  return { added: fresh.length, skipped: list.length - fresh.length };
}
ipcMain.handle('tasks:importFile', async (e) => {
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), {
    title: 'Importa task', properties: ['openFile'],
    filters: [{ name: 'Task (ics, csv, json, txt)', extensions: ['ics', 'csv', 'json', 'txt'] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  return addImported(tasksio.importFile(r.filePaths[0]));
});
ipcMain.handle('tasks:importText', (_e, text) => addImported(tasksio.fromText(text)));

// Backup
ipcMain.handle('backup:now', () => { const f = backup.run(store.get(), { force: true }); store.update((d) => { d.settings.lastBackup = new Date().toISOString(); }); send('data:changed', pub()); return f; });
ipcMain.handle('backup:chooseDir', async (e) => {
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Cartella per i backup', properties: ['openDirectory', 'createDirectory'], defaultPath: backup.dirFor(store.get().settings) });
  if (r.canceled || !r.filePaths[0]) return pub();
  return applySettings({ backupDir: r.filePaths[0] });
});
ipcMain.handle('backup:open', () => { const dir = backup.dirFor(store.get().settings); require('fs').mkdirSync(dir, { recursive: true }); shell.openPath(dir); });
ipcMain.handle('backup:restore', async (e) => {
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), {
    title: 'Ripristina un backup', properties: ['openFile'], defaultPath: backup.dirFor(store.get().settings), filters: [{ name: 'Backup DeskCal', extensions: ['json'] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const data = backup.read(r.filePaths[0]);
  // prima del ripristino salva lo stato attuale, per sicurezza
  try { backup.run(store.get(), { force: true }); } catch { /* ignora */ }
  store.update((d) => {
    const keepBounds = d.settings.bounds;
    const keepAccounts = d.accounts;
    Object.keys(d).forEach((k) => delete d[k]);
    Object.assign(d, data);
    d.settings = { ...d.settings, bounds: keepBounds };
    d.accounts = keepAccounts || [];
  });
  send('data:changed', pub());
  syncCalendars(true);
  return { tasks: data.tasks.length, notes: data.notes.length, calendars: (data.calendars || []).length };
});
function autoBackup() {
  const d = store.get();
  if (d.settings.backupEnabled === false) return;
  try {
    const f = backup.run(d);
    if (f) { store.update((x) => { x.settings.lastBackup = new Date().toISOString(); x.settings.backupError = ''; }); send('data:changed', pub()); }
  } catch (err) {
    store.update((x) => { x.settings.backupError = String(err.message || err); });
  }
}

// Aggiornamenti
let updStatus = {};
ipcMain.handle('update:check', () => { updater.check(); return updater.getStatus(); });
ipcMain.handle('update:status', () => updater.getStatus());
ipcMain.handle('update:install', () => updater.installNow());
// Dopo un aggiornamento mostra quale versione è stata installata
ipcMain.handle('app:justUpdated', () => {
  const v = app.getVersion();
  const prev = store.get().settings.lastVersion;
  if (prev === v) return null;
  store.update((d) => { d.settings.lastVersion = v; });
  return prev ? v : null;
});

ipcMain.handle('notify:test', () => notify('DeskCal', 'Le notifiche funzionano 🎉'));

// ---------- Avvio ----------
app.whenReady().then(() => {
  app.setAppUserModelId(APP_ID); // necessario per le notifiche su Windows
  store.init(app.getPath('userData'));
  createWindow();
  buildTray();
  shortcutOk = registerShortcut();
  for (const [name, st] of Object.entries(store.get().settings.widgets || {})) if (st.open) openWidget(name);
  setTimeout(autoBackup, 20 * 1000);
  setInterval(autoBackup, 3 * 3600 * 1000);
  updater.init((st) => { updStatus = st; send('update:status', updater.getStatus()); });
  syncCalendars();
  scheduleSync();
  checkReminders();
  reminderTimer = setInterval(checkReminders, 15 * 1000);
});

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('before-quit', () => { app.isQuitting = true; clearInterval(reminderTimer); clearInterval(syncTimer); });
app.on('window-all-closed', (e) => e.preventDefault());

function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
