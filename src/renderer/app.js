'use strict';
/* global deskcal */
const api = window.deskcal;
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const DAY = 86400000;
const LOCALE = 'it-IT';

const ACCENTS = [['#7c5cff', '#22d3ee'], ['#ff5c8a', '#ffb86b'], ['#10b981', '#60a5fa'], ['#f59e0b', '#ef4444'], ['#3b82f6', '#a855f7'], ['#14b8a6', '#a3e635']];
const NOTE_COLORS = ['#7c5cff', '#22d3ee', '#ff6ad5', '#fbbf24', '#34d399', '#f87171', '#94a3b8'];
const CAL_COLORS = ['#7c5cff', '#22d3ee', '#ff6ad5', '#fbbf24', '#34d399', '#f87171', '#60a5fa'];

const state = {
  data: null,
  events: [],
  errors: {},
  syncing: false,
  syncedAt: null,
  view: new Date(),
  selected: startOfDay(new Date()),
  tab: 'cal',
  taskFilter: 'open',
  editingNote: null,
};

// ---------- Utilità date ----------
function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function sameDay(a, b) { return startOfDay(a).getTime() === startOfDay(b).getTime(); }
const fmtTime = (t) => new Date(t).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
const fmtDayLong = (d) => new Date(d).toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' });
function relDay(d) {
  const diff = Math.round((startOfDay(d) - startOfDay(new Date())) / DAY);
  if (diff === 0) return 'Oggi';
  if (diff === 1) return 'Domani';
  if (diff === -1) return 'Ieri';
  return fmtDayLong(d);
}
function toLocalInput(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
function fromLocalInput(v) { return v ? new Date(v).toISOString() : null; }
function fmtWhen(iso) {
  const d = new Date(iso);
  return `${relDay(d)}, ${fmtTime(d)}`;
}
function eventsOn(day) {
  const s = startOfDay(day).getTime(); const e = s + DAY;
  return state.events.filter((ev) => ev.start < e && ev.end > s || (ev.start === ev.end && ev.start >= s && ev.start < e));
}

// ---------- Orologio + prossimo evento ----------
function tickClock() {
  const now = new Date();
  $('#clock').textContent = fmtTime(now);
  $('#todayLabel').textContent = now.toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  renderNext();
}

// ---------- Tab ----------
function setTab(tab) {
  state.tab = tab;
  $$('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $$('.pane').forEach((p) => p.classList.toggle('active', p.id === `pane-${tab}`));
  moveIndicator();
}
function moveIndicator() {
  const b = $(`.tab[data-tab="${state.tab}"]`);
  const ind = $('#tabIndicator');
  ind.style.width = `${b.offsetWidth}px`;
  ind.style.transform = `translateX(${b.offsetLeft - 4}px)`;
}

// ---------- Calendario ----------
function renderWeekdays() {
  const monday = state.data.settings.weekStartsMonday !== false;
  const base = new Date(2024, 0, monday ? 1 : 7); // 1 gen 2024 = lunedì
  $('#weekdays').innerHTML = Array.from({ length: 7 }, (_, i) =>
    `<div>${new Date(base.getTime() + i * DAY).toLocaleDateString(LOCALE, { weekday: 'short' }).slice(0, 3)}</div>`).join('');
}

function renderMonth() {
  const v = state.view;
  $('#monthTitle').textContent = v.toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' });
  const monday = state.data.settings.weekStartsMonday !== false;
  const first = new Date(v.getFullYear(), v.getMonth(), 1);
  const offset = (first.getDay() - (monday ? 1 : 0) + 7) % 7;
  const start = new Date(first); start.setDate(1 - offset);
  const today = new Date();
  let html = '';
  for (let i = 0; i < 42; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const evs = eventsOn(d);
    const colors = [...new Set(evs.map((e) => e.color))].slice(0, 3);
    const hasTask = tasksOn(d).length > 0;
    const cls = ['day', d.getMonth() !== v.getMonth() && 'other', sameDay(d, today) && 'today', sameDay(d, state.selected) && 'selected'].filter(Boolean).join(' ');
    html += `<button class="${cls}" data-d="${d.getTime()}" title="${evs.length ? evs.length + ' eventi' : ''}">${d.getDate()}<span class="dots">${colors.map((c) => `<i style="background:${esc(c)}"></i>`).join('')}${hasTask ? '<i class="tk"></i>' : ''}</span></button>`;
  }
  $('#monthGrid').innerHTML = html;
}

function eventRow(ev) {
  const now = Date.now();
  const cls = ['event', ev.end < now && 'past', ev.start <= now && ev.end > now && !ev.allDay && 'now'].filter(Boolean).join(' ');
  const time = ev.allDay ? 'Tutto il giorno' : `${fmtTime(ev.start)}<br>${fmtTime(ev.end)}`;
  return `<div class="${cls}" data-ev="${esc(ev.uid + '|' + ev.start)}">
    <span class="bar" style="background:${esc(ev.color)}"></span>
    <div class="time">${time}</div>
    <div class="info"><div class="t">${esc(ev.title)}</div><div class="s">${esc([ev.location, ev.calendarName].filter(Boolean).join(' · '))}</div></div>
  </div>`;
}

function tasksOn(day) {
  const s = startOfDay(day).getTime();
  return state.data.tasks.filter((t) => t.due && !t.done && new Date(t.due).getTime() >= s && new Date(t.due).getTime() < s + DAY);
}

function taskRow(t) {
  return `<div class="event task-ev" data-task="${esc(t.id)}" title="Trascina per spostare">
    <span class="bar tk"></span>
    <div class="time">${fmtTime(t.due)}</div>
    <div class="info"><div class="t">☐ ${esc(t.title)}</div><div class="s">Task</div></div>
  </div>`;
}

function renderAgenda() {
  const sel = state.selected;
  let html = `<h4>${esc(relDay(sel))}</h4>`;
  const dayEvs = eventsOn(sel);
  const dayTasks = tasksOn(sel);
  html += dayTasks.map(taskRow).join('');
  if (!state.data.calendars.length && !dayTasks.length) {
    html += `<div class="empty"><span class="big">📅</span>Nessun calendario collegato.<br><button class="pill-btn" id="emptyAddCal" style="margin-top:8px">Aggiungi un calendario</button></div>`;
  } else if (!dayEvs.length && !dayTasks.length) {
    html += `<div class="empty"><span class="big">☀️</span>Giornata libera</div>`;
  } else html += dayEvs.map(eventRow).join('');

  // Prossimi 7 giorni dopo il giorno selezionato
  const from = startOfDay(sel).getTime() + DAY;
  const upcoming = state.events.filter((e) => e.start >= from && e.start < from + 7 * DAY);
  if (upcoming.length) {
    let lastDay = null;
    html += upcoming.map((e) => {
      const d = startOfDay(e.start).getTime();
      const head = d !== lastDay ? `<h4>${esc(relDay(d))}</h4>` : '';
      lastDay = d;
      return head + eventRow(e);
    }).join('');
  }
  $('#agenda').innerHTML = html;
  $$('#agenda .event.task-ev').forEach((el) => { el.draggable = true; el.ondragstart = (e) => e.dataTransfer.setData('text/deskcal-task', el.dataset.task); });
  const b = $('#emptyAddCal'); if (b) b.onclick = openSettings;
}

function openEvent(ev) {
  $('#evDot').style.background = ev.color;
  $('#evTitle').textContent = ev.title;
  $('#evWhen').textContent = ev.allDay
    ? `🗓️ ${fmtDayLong(ev.start)}${ev.end - ev.start > DAY ? ' → ' + fmtDayLong(ev.end - DAY) : ''} · tutto il giorno`
    : `🕒 ${fmtDayLong(ev.start)}, ${fmtTime(ev.start)} – ${fmtTime(ev.end)}`;
  $('#evWhere').textContent = ev.location ? `📍 ${ev.location}` : '';
  $('#evCal').textContent = `Calendario: ${ev.calendarName}`;
  // Descrizione: testo semplice con link cliccabili
  const desc = esc(ev.description.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''));
  $('#evDesc').innerHTML = desc.replace(/(https?:\/\/[^\s<]+)/g, '<a href="#" data-url="$1">$1</a>');
  $('#eventModal').hidden = false;
}

// ---------- Task ----------
function renderTasks() {
  const tasks = state.data.tasks;
  const now = Date.now();
  const endToday = startOfDay(new Date()).getTime() + DAY;
  let list = tasks.filter((t) => (state.taskFilter === 'done' ? t.done : !t.done));
  if (state.taskFilter === 'today') list = list.filter((t) => t.due && new Date(t.due).getTime() < endToday);
  if (state.taskFilter !== 'done') {
    list.sort((a, b) => (a.due ? new Date(a.due) : Infinity) - (b.due ? new Date(b.due) : Infinity) || (b.priority || 0) - (a.priority || 0));
  }
  $('#taskCount').textContent = tasks.filter((t) => !t.done).length || '';
  const prioColor = ['', '#fbbf24', '#ff5c7a'];
  if (!list.length) {
    $('#taskList').innerHTML = `<div class="empty"><span class="big">${state.taskFilter === 'done' ? '🗂️' : '🎉'}</span>${state.taskFilter === 'done' ? 'Nessun task completato' : 'Tutto fatto!'}</div>`;
    return;
  }
  $('#taskList').innerHTML = list.map((t) => {
    let dueHtml = '';
    if (t.due) {
      const dt = new Date(t.due).getTime();
      const c = !t.done && dt < now ? 'overdue' : !t.done && dt - now < 3600000 ? 'soon' : '';
      dueHtml = `<div class="due ${c}">⏰ ${esc(fmtWhen(t.due))}${t.repeat && t.repeat !== 'none' ? ' · 🔁 ' + esc(DeskNLP.REPEAT_LABEL[t.repeat]) : ''}</div>`;
    }
    const subs = t.subtasks || [];
    if (subs.length) {
      const dn = subs.filter((x) => x.done).length;
      dueHtml += `<div class="subprog"><i style="width:${(dn / subs.length) * 100}%"></i></div><div class="due">☑ ${dn}/${subs.length}</div>`;
    }
    return `<li class="task ${t.done ? 'done' : ''}" data-id="${esc(t.id)}" style="--prio:${prioColor[t.priority || 0] || 'rgba(255,255,255,.35)'}">
      <button class="check-round" data-act="toggle" title="Completa"><svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg></button>
      <div class="body" data-act="open"><div class="title">${esc(t.title)}</div>${dueHtml}</div>
      <div class="tools">
        <button data-act="prio" title="Priorità">${['☆', '★', '🔥'][t.priority || 0]}</button>
        <button data-act="due" title="Imposta scadenza">⏰</button>
        <button data-act="del" title="Elimina">✕</button>
      </div>
    </li>`;
  }).join('');
}

async function saveTask(t) { state.data = await api.saveItem('tasks', t); renderTasks(); renderCalendar(); renderAgenda(); }

// ---------- Note ----------
function renderNotes() {
  const notes = [...state.data.notes].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
  $('#noteCount').textContent = notes.length || '';
  if (!notes.length) {
    $('#notesGrid').innerHTML = `<div class="empty" style="column-span:all"><span class="big">🗒️</span>Nessuna nota. Creane una e aggiungi un promemoria!</div>`;
    return;
  }
  $('#notesGrid').innerHTML = notes.map((n) => `
    <div class="note" data-id="${esc(n.id)}" style="--c:${esc(n.color || NOTE_COLORS[0])}">
      ${n.title ? `<h5>${n.pinned ? '📌 ' : ''}${esc(n.title)}</h5>` : n.pinned ? '<h5>📌</h5>' : ''}
      <p>${esc(n.text)}</p>
      ${n.remindAt ? `<div class="meta"><span class="rem ${n.reminded ? 'fired' : ''}">⏰ ${esc(fmtWhen(n.remindAt))}</span></div>` : ''}
    </div>`).join('');
}

function openNote(note) {
  state.editingNote = note ? { ...note } : { id: uid(), title: '', text: '', color: NOTE_COLORS[Math.floor(Math.random() * NOTE_COLORS.length)], remindAt: null, pinned: false, isNew: true };
  const n = state.editingNote;
  $('#noteTitle').value = n.title || '';
  $('#noteText').value = n.text || '';
  $('#noteRemind').value = toLocalInput(n.remindAt);
  $('#notePinned').checked = !!n.pinned;
  $('#noteDelete').hidden = !!n.isNew;
  renderSwatches('#noteColors', NOTE_COLORS, n.color, (c) => { n.color = c; });
  $('#noteModal').hidden = false;
  setTimeout(() => (n.isNew ? $('#noteText') : $('#noteTitle')).focus(), 50);
}

async function saveNote() {
  const n = state.editingNote;
  const item = {
    id: n.id, color: n.color,
    title: $('#noteTitle').value.trim(),
    text: $('#noteText').value,
    remindAt: fromLocalInput($('#noteRemind').value),
    pinned: $('#notePinned').checked,
    updatedAt: Date.now(),
  };
  if (!item.title && !item.text.trim()) { closeModal('#noteModal'); return; }
  if (item.remindAt && new Date(item.remindAt) > new Date()) item.reminded = false;
  state.data = await api.saveItem('notes', item);
  closeModal('#noteModal');
  renderNotes();
}

function renderSwatches(sel, colors, current, onPick) {
  const box = $(sel);
  box.innerHTML = colors.map((c) => {
    const val = Array.isArray(c) ? c[0] : c;
    const bg = Array.isArray(c) ? `linear-gradient(135deg, ${c[0]}, ${c[1]})` : c;
    return `<button class="swatch ${val === current ? 'sel' : ''}" data-c="${val}" style="background:${bg}"></button>`;
  }).join('');
  box.onclick = (e) => {
    const b = e.target.closest('.swatch'); if (!b) return;
    box.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('sel', x === b));
    onPick(b.dataset.c);
  };
}

// ---------- Impostazioni ----------
function openSettings() {
  const s = state.data.settings;
  $('#setRemind').value = String(s.eventReminderMinutes ?? 10);
  $('#setSync').value = String(s.syncMinutes ?? 15);
  $('#setOpacity').value = s.opacity ?? 1;
  $('#setTop').checked = !!s.alwaysOnTop;
  $('#setTaskbar').checked = !!s.showInTaskbar;
  $('#setAutostart').checked = !!s.autostart;
  $('#setMonday').checked = s.weekStartsMonday !== false;
  $('#calColor').value = CAL_COLORS[state.data.calendars.length % CAL_COLORS.length];
  renderSwatches('#accentColors', ACCENTS, s.accent, async (c) => {
    const pair = ACCENTS.find((p) => p[0] === c);
    applyAccent(pair[0], pair[1]);
    await setSettings({ accent: pair[0], accent2: pair[1] });
  });
  renderCalList();
  renderAccounts();
  openSettingsExtras();
  $('#gStatus').textContent = '';
  $('#settingsModal').hidden = false;
}

function renderCalList() {
  $('#calList').innerHTML = state.data.calendars.map((c) => {
    const err = state.errors[c.id] || (state.warnings || {})[c.id];
    const count = state.events.filter((e) => e.calendarId === c.id).length;
    return `<li class="cal-item" data-id="${esc(c.id)}">
      <input type="checkbox" class="cal-on" ${c.enabled !== false ? 'checked' : ''} title="Mostra/nascondi" />
      <input type="color" class="cal-color" value="${esc(c.color)}" title="Colore" />
      <div class="nm"><b>${esc(c.name)}</b>${err ? `<small class="err">⚠️ ${esc(err)}</small>` : `<small>${c.enabled === false ? 'nascosto' : count + ' eventi'} · ${esc(c.type === 'google' ? 'Google · ' + (accEmail(c.accountId) || '') : c.url)}</small>`}</div>
      <button class="cal-del" title="Rimuovi">✕</button>
    </li>`;
  }).join('');
}

function accEmail(id) { return (state.data.accounts || []).find((a) => a.id === id)?.email; }

function renderAccounts() {
  const s = state.data.settings;
  const accs = state.data.accounts || [];
  // Accesso diretto Google visibile solo se la chiave è integrata nella build o c'è già un account collegato
  $('#gSection').hidden = !(s.googleBuiltIn || accs.length);
  $('#gSetup').hidden = !!s.googleBuiltIn || (s.googleReady && accs.length > 0);
  $('#gClientId').value = s.googleClientId || '';
  $('#gClientSecret').value = s.googleClientSecret || '';
  $('#accList').innerHTML = accs.map((a) => {
    const n = state.data.calendars.filter((c) => c.accountId === a.id).length;
    return `<li class="cal-item acc-item" data-id="${esc(a.id)}">
      <span class="av">${esc((a.email || '?')[0].toUpperCase())}</span>
      <div class="nm"><b>${esc(a.email)}</b><small>${n} calendari mostrati</small></div>
      <button class="act" data-act="pick">Scegli calendari</button>
      <button data-act="remove" title="Scollega account">✕</button>
    </li>`;
  }).join('');
  $('#gSignIn').innerHTML = `<span class="g">G</span> ${accs.length ? 'Collega un altro account Google' : 'Collega account Google'}`;
}

async function openGooglePicker(accountId, isNew) {
  const email = accEmail(accountId);
  $('#gPickEmail').textContent = email;
  $('#gPickList').innerHTML = '<li class="empty">Carico i calendari…</li>';
  $('#gPickModal').hidden = false;
  let list;
  try { list = await api.googleListCalendars(accountId); } catch (err) {
    $('#gPickList').innerHTML = `<li class="empty" style="color:var(--danger)">⚠️ ${esc(cleanErr(err))}</li>`;
    return;
  }
  list.sort((a, b) => (b.primary - a.primary) || a.name.localeCompare(b.name));
  $('#gPickList').innerHTML = list.map((c, i) => `<li class="cal-item">
      <input type="checkbox" data-i="${i}" ${(isNew ? c.primary || c.selected : c.added) ? 'checked' : ''} />
      <span class="dot" style="background:${esc(c.color)}"></span>
      <div class="nm"><b>${esc(c.name)}</b>${c.primary ? '<small>principale</small>' : ''}</div>
    </li>`).join('') || '<li class="empty">Nessun calendario trovato</li>';
  $('#gPickList').onclick = (e) => {
    const li = e.target.closest('.cal-item'); if (!li || e.target.tagName === 'INPUT') return;
    const cb = li.querySelector('input'); cb.checked = !cb.checked;
  };
  $('#gPickSave').onclick = async () => {
    const chosen = $$('#gPickList input:checked').map((cb) => list[Number(cb.dataset.i)]);
    state.data = await api.googleSetCalendars(accountId, chosen.map(({ googleId, name, color }) => ({ googleId, name, color })));
    closeModal('#gPickModal');
    renderAccounts(); renderCalList();
  };
}

function cleanErr(err) { return String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); }

async function setSettings(patch) { state.data = await api.setSettings(patch); }

function applyAccent(a, b) {
  document.documentElement.style.setProperty('--accent', a);
  if (b) document.documentElement.style.setProperty('--accent-2', b);
}

function closeModal(sel) { $(sel).hidden = true; }

function setStatus() {
  const el = $('#status');
  const errs = Object.values(state.errors).filter(Boolean).length;
  const warns = Object.values(state.warnings || {}).filter(Boolean).length;
  if (state.syncing) el.textContent = 'Sincronizzazione calendari…';
  else if (warns && !errs) el.textContent = '⚠️ Un calendario mostra solo “Busy”: apri le impostazioni';
  else if (errs) el.textContent = `⚠️ ${errs} calendario/i non raggiungibili · apri le impostazioni`;
  else if (state.syncedAt) el.textContent = `Aggiornato alle ${fmtTime(state.syncedAt)}`;
  else el.textContent = '';
  $('#btnSync').classList.toggle('spin', state.syncing);
}

function renderAll() {
  renderWeekdays(); renderCalendar(); renderAgenda(); renderTasks(); renderNotes(); tickClock(); setStatus();
}

// ---------- Eventi UI ----------
function bind() {
  $$('.tab').forEach((b) => (b.onclick = () => setTab(b.dataset.tab)));
  window.addEventListener('resize', moveIndicator);
  $('#btnHide').onclick = () => api.hide();
  $('#btnSync').onclick = () => api.syncCalendars();
  $('#btnSettings').onclick = openSettings;

  $('#prevMonth').onclick = () => { state.view = new Date(state.view.getFullYear(), state.view.getMonth() - 1, 1); renderCalendar(); };
  $('#nextMonth').onclick = () => { state.view = new Date(state.view.getFullYear(), state.view.getMonth() + 1, 1); renderCalendar(); };
  $('#goToday').onclick = () => { state.view = new Date(); state.selected = startOfDay(new Date()); renderCalendar(); renderAgenda(); };
  $('#monthGrid').onclick = (e) => {
    const b = e.target.closest('.day'); if (!b) return;
    state.selected = new Date(Number(b.dataset.d));
    if (state.selected.getMonth() !== state.view.getMonth()) state.view = new Date(state.selected);
    renderCalendar(); renderAgenda();
  };
  $('#agenda').onclick = (e) => {
    const row = e.target.closest('.event'); if (!row) return;
    if (row.dataset.task) { setTab('tasks'); return; }
    const ev = state.events.find((x) => x.uid + '|' + x.start === row.dataset.ev);
    if (ev) openEvent(ev);
  };
  $('#evClose').onclick = () => closeModal('#eventModal');
  $('#evDesc').onclick = (e) => { const a = e.target.closest('a[data-url]'); if (a) { e.preventDefault(); api.openExternal(a.dataset.url); } };

  // Task
  const dueIn = $('#taskDue');
  dueIn.oninput = () => dueIn.classList.toggle('set', !!dueIn.value);
  $('#taskForm').onsubmit = async (e) => {
    e.preventDefault();
    const raw = $('#taskInput').value.trim(); if (!raw) return;
    const p = DeskNLP.parse(raw);
    const due = fromLocalInput(dueIn.value) || (p.due ? p.due.toISOString() : null);
    if (p.kind === 'note') {
      state.data = await api.saveItem('notes', { id: uid(), title: p.title, text: '', color: NOTE_COLORS[0], remindAt: due, updatedAt: Date.now() });
      renderNotes(); toast('🗒️ Nota creata');
    } else {
      await saveTask({ id: uid(), title: p.title || raw, done: false, due, remindAt: due, priority: 0, repeat: p.repeat, subtasks: [] });
    }
    $('#taskInput').value = ''; dueIn.value = ''; dueIn.classList.remove('set'); updateTaskHint();
  };
  $('#taskFilter').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    state.taskFilter = b.dataset.f;
    $$('#taskFilter button').forEach((x) => x.classList.toggle('active', x === b));
    renderTasks();
  };
  $('#taskList').onclick = async (e) => {
    const li = e.target.closest('.task'); if (!li) return;
    const t = state.data.tasks.find((x) => x.id === li.dataset.id); if (!t) return;
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'toggle') {
      li.classList.toggle('done');
      setTimeout(async () => {
        state.data = await api.saveItem('tasks', { ...t, done: !t.done, doneAt: !t.done ? Date.now() : null });
        if (state.data.rolled) toast(`🔁 Prossima volta: ${fmtWhen(state.data.rolled.next)}`);
        renderTasks(); renderCalendar(); renderAgenda();
      }, 250);
    }
    if (act === 'open') openTaskModal(t);
    if (act === 'prio') saveTask({ ...t, priority: ((t.priority || 0) + 1) % 3 });
    if (act === 'del') { state.data = await api.deleteItem('tasks', t.id); renderTasks(); }
    if (act === 'due') {
      const inp = document.createElement('input');
      inp.type = 'datetime-local'; inp.value = toLocalInput(t.due);
      inp.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
      document.body.appendChild(inp);
      inp.onchange = () => { const d = fromLocalInput(inp.value); saveTask({ ...t, due: d, remindAt: d }); inp.remove(); };
      inp.onblur = () => setTimeout(() => inp.remove(), 300);
      inp.showPicker ? inp.showPicker() : inp.click();
    }
  };
  $('#taskList').ondblclickDisabled = (e) => {
    const el = e.target.closest('.title'); if (!el) return;
    const li = el.closest('.task');
    el.contentEditable = 'true'; el.focus();
    document.getSelection().selectAllChildren(el);
    const finish = () => {
      el.contentEditable = 'false';
      const t = state.data.tasks.find((x) => x.id === li.dataset.id);
      const v = el.textContent.trim();
      if (t && v && v !== t.title) saveTask({ ...t, title: v }); else renderTasks();
    };
    el.onblur = finish;
    el.onkeydown = (k) => { if (k.key === 'Enter') { k.preventDefault(); el.blur(); } if (k.key === 'Escape') { el.textContent = ''; el.blur(); } };
  };

  // Note
  $('#newNote').onclick = () => openNote(null);
  $('#notesGrid').onclick = (e) => {
    const c = e.target.closest('.note'); if (!c) return;
    openNote(state.data.notes.find((n) => n.id === c.dataset.id));
  };
  $('#noteSave').onclick = saveNote;
  $('#noteCancel').onclick = () => closeModal('#noteModal');
  $('#noteDelete').onclick = async () => {
    state.data = await api.deleteItem('notes', state.editingNote.id);
    closeModal('#noteModal'); renderNotes();
  };
  $('#noteModal').onkeydown = (e) => { if (e.key === 'Enter' && e.ctrlKey) saveNote(); };

  // Impostazioni
  // Google
  $('#gHowto').onclick = (e) => { e.preventDefault(); $('#gHowtoBox').hidden = !$('#gHowtoBox').hidden; };
  $('#settingsModal').addEventListener('click', (e) => { const a = e.target.closest('a[data-url]'); if (a) { e.preventDefault(); api.openExternal(a.dataset.url); } });
  $('#gClientId').onchange = (e) => setSettings({ googleClientId: e.target.value.trim() });
  $('#gClientSecret').onchange = (e) => setSettings({ googleClientSecret: e.target.value.trim() });
  $('#gSignIn').onclick = async () => {
    const st = $('#gStatus');
    if (!state.data.settings.googleBuiltIn) {
      await setSettings({ googleClientId: $('#gClientId').value.trim(), googleClientSecret: $('#gClientSecret').value.trim() });
    }
    if (!state.data.settings.googleReady) { st.className = 'cal-test err'; st.textContent = 'Inserisci prima ID client e Client secret (vedi “Come si crea?”).'; $('#gHowtoBox').hidden = false; return; }
    $('#gSignIn').disabled = true;
    st.className = 'cal-test'; st.textContent = 'Completa l\'accesso nella finestra del browser che si è aperta…';
    try {
      const r = await api.googleSignIn();
      state.data = await api.getData();
      st.className = 'cal-test ok'; st.textContent = `✓ Collegato ${r.email}`;
      renderAccounts();
      openGooglePicker(r.accountId, !state.data.calendars.some((c) => c.accountId === r.accountId));
    } catch (err) {
      st.className = 'cal-test err'; st.textContent = cleanErr(err);
    } finally { $('#gSignIn').disabled = false; }
  };
  $('#accList').onclick = async (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    const id = b.closest('.acc-item').dataset.id;
    if (b.dataset.act === 'pick') openGooglePicker(id, false);
    if (b.dataset.act === 'remove') {
      if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Scollega?'; setTimeout(() => { b.dataset.confirm = ''; b.textContent = '✕'; }, 3000); return; }
      state.data = await api.googleRemoveAccount(id);
      renderAccounts(); renderCalList();
    }
  };
  $('#gPickCancel').onclick = () => closeModal('#gPickModal');

  $('#settingsClose').onclick = () => closeModal('#settingsModal');
  $('#howto').onclick = (e) => { e.preventDefault(); $('#howtoBox').hidden = !$('#howtoBox').hidden; };
  $('#calForm').onsubmit = async (e) => {
    e.preventDefault();
    const url = $('#calUrl').value.trim(); if (!url) return;
    const test = $('#calTest');
    test.className = 'cal-test'; test.textContent = 'Verifico il link…';
    $('#calAddBtn').disabled = true;
    try {
      const r = await api.testCalendar(url);
      let msg;
      if (r.sameAs) {
        // stesso calendario Google già presente (es. link pubblico): aggiorna il link invece di duplicarlo
        const old = state.data.calendars.find((c) => c.id === r.sameAs.id);
        state.data = await api.saveItem('calendars', { ...old, url, enabled: true });
        msg = `✓ Link di “${old.name}” aggiornato · ${r.count} eventi trovati`;
      } else {
        const name = $('#calName').value.trim() || r.name || 'Calendario';
        state.data = await api.saveItem('calendars', { id: uid(), name, url, color: $('#calColor').value, enabled: true });
        msg = `✓ “${name}” aggiunto · ${r.count} eventi trovati`;
      }
      if (r.busyOnly) {
        test.className = 'cal-test err';
        test.textContent = msg + (r.isPublic
          ? '. Attenzione: questo link pubblico mostra solo “Busy”. Per vedere i titoli usa l\'“Indirizzo segreto in formato iCal”.'
          : '. Attenzione: il calendario è condiviso solo come libero/occupato.');
      } else { test.className = 'cal-test ok'; test.textContent = msg; }
      $('#calName').value = ''; $('#calUrl').value = '';
      $('#calColor').value = CAL_COLORS[state.data.calendars.length % CAL_COLORS.length];
      renderCalList();
    } catch (err) {
      test.className = 'cal-test err';
      test.textContent = `Link non valido: ${String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`;
    } finally { $('#calAddBtn').disabled = false; }
  };
  $('#calList').onchange = async (e) => {
    const li = e.target.closest('.cal-item'); if (!li) return;
    const c = state.data.calendars.find((x) => x.id === li.dataset.id);
    if (e.target.classList.contains('cal-on')) state.data = await api.saveItem('calendars', { ...c, enabled: e.target.checked });
    if (e.target.classList.contains('cal-color')) state.data = await api.saveItem('calendars', { ...c, color: e.target.value });
  };
  $('#calList').onclick = async (e) => {
    if (!e.target.classList.contains('cal-del')) return;
    const li = e.target.closest('.cal-item');
    state.data = await api.deleteItem('calendars', li.dataset.id);
    renderCalList();
  };
  $('#setRemind').onchange = (e) => setSettings({ eventReminderMinutes: Number(e.target.value) });
  $('#setSync').onchange = (e) => setSettings({ syncMinutes: Number(e.target.value) });
  $('#setOpacity').oninput = (e) => setSettings({ opacity: Number(e.target.value) });
  $('#setTop').onchange = (e) => setSettings({ alwaysOnTop: e.target.checked });
  $('#setTaskbar').onchange = (e) => setSettings({ showInTaskbar: e.target.checked });
  $('#setAutostart').onchange = (e) => setSettings({ autostart: e.target.checked });
  $('#setMonday').onchange = async (e) => { await setSettings({ weekStartsMonday: e.target.checked }); renderWeekdays(); renderCalendar(); };
  $('#testNotif').onclick = () => api.testNotification();

  $$('.modal').forEach((m) => m.addEventListener('mousedown', (e) => { if (e.target === m) m.hidden = true; }));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { $$('.modal').forEach((m) => (m.hidden = true)); closeSearch(); }
    if (e.ctrlKey && e.key.toLowerCase() === 'f') { e.preventDefault(); openSearch(); }
    if (e.ctrlKey && e.key.toLowerCase() === 'n') { e.preventDefault(); setTab('notes'); openNote(null); }
    if (e.ctrlKey && e.key.toLowerCase() === 't') { e.preventDefault(); setTab('tasks'); $('#taskInput').focus(); }
  });
}

// ---------- Avvio ----------
async function init() {
  state.data = await api.getData();
  const s = state.data.settings;
  applyAccent(s.accent || '#7c5cff', s.accent2 || '#22d3ee');
  const cal = await api.getEvents();
  Object.assign(state, { events: cal.events, errors: cal.errors, warnings: cal.warnings || {}, syncing: cal.syncing });
  bind();
  initFeatures();
  initFeatures2();
  renderAll();
  requestAnimationFrame(moveIndicator);

  api.on('data:changed', (d) => { state.data = d; renderTasks(); renderNotes(); renderCalendar(); renderAgenda(); });
  api.on('ui:event', (key) => { const ev = state.events.find((x) => x.uid + '|' + x.start === key); if (ev) { setTab('cal'); openEvent(ev); } });
  api.on('calendars:status', (p) => {
    if ('events' in p) { state.events = p.events; state.errors = p.errors; state.warnings = p.warnings || {}; state.syncedAt = p.syncedAt; }
    state.syncing = p.syncing;
    renderCalendar(); renderAgenda(); tickClock(); setStatus();
    if (!$('#settingsModal').hidden) renderCalList();
  });
  api.on('ui:focus', ({ kind, id }) => {
    setTab(kind === 'notes' ? 'notes' : kind === 'pomodoro' ? 'focus' : 'tasks');
    if (kind === 'notes') { const n = state.data.notes.find((x) => x.id === id); if (n) openNote(n); }
  });

  setInterval(tickClock, 1000);
  // A mezzanotte aggiorna "oggi"
  let lastDay = new Date().getDate();
  setInterval(() => {
    if (new Date().getDate() !== lastDay) { lastDay = new Date().getDate(); state.selected = startOfDay(new Date()); state.view = new Date(); renderAll(); }
    else { renderAgenda(); renderTasks(); }
  }, 60 * 1000);
}

// avvia dopo che tutti gli script (features*.js) sono stati caricati
window.addEventListener('DOMContentLoaded', init);
