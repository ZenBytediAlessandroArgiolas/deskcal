'use strict';
/* Funzioni aggiuntive: vista settimana, pianificazione task con trascinamento,
   prossimo evento, temi, ricerca, Pomodoro. Usa lo stato e le utilità di app.js. */

const HOUR_PX = 40;
const MEETING_RE = /https?:\/\/(?:[\w-]+\.)?(?:meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|zoom\.us|[\w-]+\.zoom\.us|whereby\.com|webex\.com|[\w-]+\.webex\.com)\/[^\s"'<>)]*/i;

function weekStart(d) {
  const monday = state.data.settings.weekStartsMonday !== false;
  const x = startOfDay(d);
  x.setDate(x.getDate() - ((x.getDay() - (monday ? 1 : 0) + 7) % 7));
  return x;
}

// ---------- Calendario: mese / settimana ----------
function renderCalendar() {
  const week = state.data.settings.calView === 'week';
  $('#monthView').hidden = week;
  $('#weekView').hidden = !week;
  $$('#viewSeg button').forEach((b) => b.classList.toggle('active', b.dataset.v === (week ? 'week' : 'month')));
  if (week) renderWeek(); else renderMonth();
  bindMonthDrop();
  renderPlanStrip();
}

function renderWeek() {
  const start = weekStart(state.selected);
  const end = new Date(start.getTime() + 6 * DAY);
  const sameMonth = start.getMonth() === end.getMonth();
  $('#monthTitle').textContent = sameMonth
    ? `${start.getDate()}–${end.getDate()} ${end.toLocaleDateString(LOCALE, { month: 'short', year: 'numeric' })}`
    : `${start.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' })} – ${end.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' })}`;
  const days = Array.from({ length: 7 }, (_, i) => new Date(start.getTime() + i * DAY + 3 * 3600000)).map(startOfDay);
  const today = new Date();

  $('#wkHead').innerHTML = '<div></div>' + days.map((d) => `<button class="wk-day ${sameDay(d, today) ? 'today' : ''} ${sameDay(d, state.selected) ? 'selected' : ''}" data-d="${d.getTime()}">
      <span>${d.toLocaleDateString(LOCALE, { weekday: 'short' }).slice(0, 3)}</span><b>${d.getDate()}</b></button>`).join('');

  // eventi "tutto il giorno"
  const allday = days.map((d) => eventsOn(d).filter((e) => e.allDay));
  const maxAll = Math.max(0, ...allday.map((a) => a.length));
  $('#wkAllday').hidden = maxAll === 0;
  $('#wkAllday').innerHTML = '<div class="wk-lbl">giorno</div>' + allday.map((list) => `<div class="wk-col-all">${list.map((e) =>
    `<div class="wk-allev" data-ev="${esc(e.uid + '|' + e.start)}" style="--c:${esc(e.color)}" title="${esc(e.title)}">${esc(e.title)}</div>`).join('')}</div>`).join('');

  // griglia oraria
  let html = '<div class="wk-hours">' + Array.from({ length: 24 }, (_, h) => `<div style="height:${HOUR_PX}px">${h ? String(h).padStart(2, '0') : ''}</div>`).join('') + '</div>';
  for (const d of days) {
    const dayStart = d.getTime();
    const evs = eventsOn(d).filter((e) => !e.allDay).map((e) => ({
      e, s: Math.max(e.start, dayStart), f: Math.min(e.end, dayStart + DAY),
    }));
    // corsie per eventi sovrapposti
    evs.sort((a, b) => a.s - b.s || b.f - a.f);
    const lanes = [];
    let group = [];
    let groupEnd = 0;
    const flush = () => { const n = Math.max(...group.map((g) => g.lane)) + 1; group.forEach((g) => (g.n = n)); group = []; };
    for (const it of evs) {
      if (group.length && it.s >= groupEnd) { flush(); lanes.length = 0; }
      let l = lanes.findIndex((endT) => endT <= it.s);
      if (l < 0) { l = lanes.length; lanes.push(0); }
      lanes[l] = it.f; it.lane = l; group.push(it); groupEnd = Math.max(groupEnd, it.f);
    }
    if (group.length) flush();

    const now = Date.now();
    const blocks = evs.map(({ e, s, f, lane, n }) => {
      const top = ((s - dayStart) / 3600000) * HOUR_PX;
      const h = Math.max(18, ((f - s) / 3600000) * HOUR_PX - 2);
      return `<div class="wk-ev ${e.end < now ? 'past' : ''}" data-ev="${esc(e.uid + '|' + e.start)}" title="${esc(fmtTime(e.start) + ' ' + e.title)}"
        style="top:${top}px;height:${h}px;left:calc(${(lane / n) * 100}% + 1px);width:calc(${100 / n}% - 2px);--c:${esc(e.color)}">
        <b>${esc(e.title)}</b>${h > 30 ? `<span>${fmtTime(e.start)}</span>` : ''}</div>`;
    }).join('');
    const tasks = tasksOn(d).map((t) => {
      const dt = new Date(t.due);
      const top = (dt.getHours() + dt.getMinutes() / 60) * HOUR_PX;
      return `<div class="wk-task" draggable="true" data-task="${esc(t.id)}" style="top:${top}px" title="${esc(t.title)}">☐ ${esc(t.title)}</div>`;
    }).join('');
    const nowLine = sameDay(d, today) ? `<div class="wk-now" style="top:${(today.getHours() + today.getMinutes() / 60) * HOUR_PX}px"></div>` : '';
    html += `<div class="wk-col" data-d="${dayStart}" style="height:${24 * HOUR_PX}px">${blocks}${tasks}${nowLine}</div>`;
  }
  $('#wkGrid').innerHTML = html;
  if (!renderWeek.scrolled) {
    renderWeek.scrolled = true;
    requestAnimationFrame(() => { $('#wkScroll').scrollTop = Math.max(0, (Math.min(new Date().getHours(), 17) - 1.5) * HOUR_PX); });
  }
}

// ---------- Task da pianificare + trascinamento ----------
function renderPlanStrip() {
  const open = state.data.tasks.filter((t) => !t.done && !t.due);
  const box = $('#planStrip');
  if (!open.length) { box.innerHTML = ''; box.hidden = true; return; }
  box.hidden = false;
  box.innerHTML = `<h4>Da pianificare <small>trascina un task su un giorno${state.data.settings.calView === 'week' ? ' o un orario' : ''}</small></h4>
    <div class="plan-chips">${open.map((t) => `<span class="plan-chip" draggable="true" data-task="${esc(t.id)}">${esc(t.title)}</span>`).join('')}</div>`;
}

let dragTask = null;
document.addEventListener('dragstart', (e) => {
  const el = e.target.closest?.('[data-task]');
  if (!el) return;
  dragTask = el.dataset.task;
  e.dataTransfer.setData('text/deskcal-task', dragTask);
  e.dataTransfer.effectAllowed = 'move';
  document.body.classList.add('dragging');
});
document.addEventListener('dragend', () => { dragTask = null; document.body.classList.remove('dragging'); $$('.drop-over').forEach((x) => x.classList.remove('drop-over')); });

function dropTarget(e) {
  return e.target.closest?.('#monthGrid .day, .wk-col, .wk-day');
}
document.addEventListener('dragover', (e) => {
  if (!dragTask) return;
  const t = dropTarget(e);
  $$('.drop-over').forEach((x) => x !== t && x.classList.remove('drop-over'));
  if (!t) return;
  e.preventDefault();
  t.classList.add('drop-over');
  if (t.classList.contains('wk-col')) {
    const y = e.clientY - t.getBoundingClientRect().top;
    const mins = Math.max(0, Math.min(23 * 60 + 30, Math.round((y / HOUR_PX) * 2) * 30));
    t.dataset.hint = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
    t.style.setProperty('--hint-top', `${(mins / 60) * HOUR_PX}px`);
  }
});
document.addEventListener('drop', async (e) => {
  const t = dropTarget(e);
  const id = dragTask || e.dataTransfer.getData('text/deskcal-task');
  if (!t || !id) return;
  e.preventDefault();
  const task = state.data.tasks.find((x) => x.id === id);
  if (!task) return;
  const day = new Date(Number(t.dataset.d));
  if (t.classList.contains('wk-col')) {
    const [h, m] = (t.dataset.hint || '09:00').split(':').map(Number);
    day.setHours(h, m, 0, 0);
  } else if (task.due) {
    const old = new Date(task.due);
    day.setHours(old.getHours(), old.getMinutes(), 0, 0);
  } else day.setHours(9, 0, 0, 0);
  const due = day.toISOString();
  state.selected = startOfDay(day);
  await saveTask({ ...task, due, remindAt: due });
  toast(`📌 “${task.title}” pianificato: ${relDay(day).toLowerCase()} alle ${fmtTime(day)}`);
});

function bindMonthDrop() { /* i target sono gestiti a livello di documento */ }

function toast(msg) {
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; $('#shell').appendChild(t); }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), 2600);
}

// ---------- Prossimo evento ----------
function meetingLink(ev) {
  const m = `${ev.location} ${ev.description} ${ev.url}`.match(MEETING_RE);
  return m ? m[0] : null;
}

function renderNext() {
  const now = Date.now();
  const card = $('#nextCard');
  const next = state.events.find((e) => !e.allDay && e.end > now);
  if (!next) { card.hidden = true; return; }
  card.hidden = false;
  const ongoing = next.start <= now;
  $('#ncDot').style.background = next.color;
  $('#ncTitle').textContent = next.title;
  const link = meetingLink(next);
  const join = $('#ncJoin');
  join.hidden = !link || (!ongoing && next.start - now > 15 * 60000);
  join.onclick = (e) => { e.stopPropagation(); api.openExternal(link); };
  card.onclick = () => openEvent(next);
  card.classList.toggle('soon', !ongoing && next.start - now <= 10 * 60000);
  card.classList.toggle('live', ongoing);

  const diff = ongoing ? next.end - now : next.start - now;
  let count;
  if (diff < 3600000) {
    const m = Math.floor(diff / 60000);
    const s = Math.floor((diff % 60000) / 1000);
    count = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  } else if (diff < DAY) count = `${Math.floor(diff / 3600000)} h ${Math.floor((diff % 3600000) / 60000)} min`;
  else count = `${Math.round(diff / DAY)} g`;
  $('#ncWhen').textContent = ongoing
    ? `In corso · finisce alle ${fmtTime(next.end)}`
    : sameDay(next.start, now) ? `Oggi alle ${fmtTime(next.start)}` : `${relDay(next.start)} alle ${fmtTime(next.start)}`;
  $('#ncCount').textContent = ongoing ? `− ${count}` : `tra ${count}`;
  const pct = ongoing ? ((now - next.start) / (next.end - next.start)) * 100 : Math.max(0, 100 - (diff / 3600000) * 100);
  $('#ncBar').style.width = `${Math.min(100, pct)}%`;
}

// ---------- Tema e trasparenza ----------
const mq = window.matchMedia('(prefers-color-scheme: light)');
function applyTheme() {
  const s = state.data.settings;
  const t = s.theme === 'auto' ? (mq.matches ? 'light' : 'dark') : (s.theme || 'dark');
  document.documentElement.dataset.theme = t;
  document.documentElement.style.setProperty('--alpha', s.bgAlpha ?? 0.78);
}
mq.addEventListener('change', () => applyTheme());

function openSettingsExtras() {
  const s = state.data.settings;
  $('#setBgAlpha').value = s.bgAlpha ?? 0.78;
  $('#setAtStart').checked = s.notifyAtStart !== false;
  $$('#themeSeg button').forEach((b) => b.classList.toggle('active', b.dataset.t === (s.theme || 'dark')));
}

// ---------- Ricerca ----------
function openSearch() {
  $('#searchBox').hidden = false;
  $('#searchInput').focus();
  $('#searchInput').select();
  runSearch();
}
function closeSearch() { $('#searchBox').hidden = true; }

function norm(x) { return String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
function highlight(text, q) {
  const t = String(text || '');
  const i = norm(t).indexOf(q);
  if (!q || i < 0) return esc(t.slice(0, 90));
  const a = Math.max(0, i - 30);
  return (a ? '…' : '') + esc(t.slice(a, i)) + '<mark>' + esc(t.slice(i, i + q.length)) + '</mark>' + esc(t.slice(i + q.length, i + q.length + 50));
}

function runSearch() {
  const q = norm($('#searchInput').value.trim());
  const box = $('#searchResults');
  if (!q) { box.innerHTML = '<div class="sr-hint">Scrivi per cercare. Invio apre il primo risultato, Esc chiude.</div>'; return; }
  const now = Date.now();
  const evs = state.events.filter((e) => norm(`${e.title} ${e.location} ${e.description}`).includes(q))
    .sort((a, b) => (a.end < now) - (b.end < now) || (a.end < now ? b.start - a.start : a.start - b.start)).slice(0, 8);
  const tasks = state.data.tasks.filter((t) => norm(t.title).includes(q)).slice(0, 6);
  const notes = state.data.notes.filter((n) => norm(`${n.title} ${n.text}`).includes(q)).slice(0, 6);
  let html = '';
  if (evs.length) html += '<h5>Eventi</h5>' + evs.map((e) => `<div class="sr" data-kind="ev" data-id="${esc(e.uid + '|' + e.start)}"><span class="dot" style="background:${esc(e.color)}"></span><div><b>${highlight(e.title, q)}</b><small>${esc(relDay(e.start))}${e.allDay ? '' : ' · ' + fmtTime(e.start)}</small></div></div>`).join('');
  if (tasks.length) html += '<h5>Task</h5>' + tasks.map((t) => `<div class="sr" data-kind="task" data-id="${esc(t.id)}"><span>${t.done ? '✅' : '☐'}</span><div><b>${highlight(t.title, q)}</b>${t.due ? `<small>${esc(fmtWhen(t.due))}</small>` : ''}</div></div>`).join('');
  if (notes.length) html += '<h5>Note</h5>' + notes.map((n) => `<div class="sr" data-kind="note" data-id="${esc(n.id)}"><span>🗒️</span><div><b>${highlight(n.title || n.text, q)}</b>${n.title ? `<small>${highlight(n.text, q)}</small>` : ''}</div></div>`).join('');
  box.innerHTML = html || '<div class="sr-hint">Nessun risultato</div>';
}

function openResult(el) {
  if (!el) return;
  const { kind, id } = el.dataset;
  closeSearch();
  if (kind === 'ev') {
    const ev = state.events.find((x) => x.uid + '|' + x.start === id);
    if (ev) { setTab('cal'); state.selected = startOfDay(ev.start); state.view = new Date(ev.start); renderCalendar(); renderAgenda(); openEvent(ev); }
  } else if (kind === 'task') {
    const t = state.data.tasks.find((x) => x.id === id);
    setTab('tasks');
    state.taskFilter = t?.done ? 'done' : 'open';
    $$('#taskFilter button').forEach((x) => x.classList.toggle('active', x.dataset.f === state.taskFilter));
    renderTasks();
    const li = document.querySelector(`.task[data-id="${CSS.escape(id)}"]`);
    if (li) { li.scrollIntoView({ block: 'center' }); li.classList.add('flash'); setTimeout(() => li.classList.remove('flash'), 1600); }
  } else if (kind === 'note') {
    setTab('notes');
    const n = state.data.notes.find((x) => x.id === id);
    if (n) openNote(n);
  }
}

// ---------- Pomodoro ----------
const pomo = { mode: 'focus', running: false, endAt: 0, remaining: 0, round: 0 };
const POMO_LABEL = { focus: 'Concentrazione', short: 'Pausa breve', long: 'Pausa lunga' };
const RING = 2 * Math.PI * 88;

function pomoDur(mode) {
  const p = { focus: 25, short: 5, long: 15, every: 4, ...(state.data.settings.pomo || {}) };
  return Math.max(1, Number(p[mode]) || 1) * 60000;
}
function pomoLeft() { return pomo.running ? Math.max(0, pomo.endAt - Date.now()) : pomo.remaining; }

function setPomoMode(mode, keepStopped = true) {
  pomo.mode = mode;
  if (keepStopped) { pomo.running = false; pomo.remaining = pomoDur(mode); api.pomodoroCancel(); }
  $$('#pomoModes button').forEach((b) => b.classList.toggle('active', b.dataset.m === mode));
  document.documentElement.dataset.pomo = mode;
  renderPomo();
}

function pomoStart() {
  pomo.running = true;
  pomo.endAt = Date.now() + pomo.remaining;
  const task = state.data.tasks.find((t) => t.id === $('#pomoTask').value);
  const body = pomo.mode === 'focus'
    ? `Ottimo lavoro${task ? ' su “' + task.title + '”' : ''}! Prenditi una pausa.`
    : 'Pausa finita: si torna a concentrarsi.';
  api.pomodoroSchedule(pomo.endAt, pomo.mode === 'focus' ? '🍅 Sessione completata' : '☕ Pausa terminata', body);
  renderPomo();
}
function pomoPause() { pomo.remaining = pomoLeft(); pomo.running = false; api.pomodoroCancel(); renderPomo(); }

async function pomoComplete(fromSkip) {
  if (pomo.mode === 'focus' && !fromSkip) {
    const today = new Date().toDateString();
    const st = state.data.settings.pomoStats || {};
    const count = (st.date === today ? st.count : 0) + 1;
    await setSettings({ pomoStats: { date: today, count } });
    pomo.round += 1;
  }
  const every = Number(state.data.settings.pomo?.every) || 4;
  const next = pomo.mode === 'focus' ? (pomo.round > 0 && pomo.round % every === 0 ? 'long' : 'short') : 'focus';
  setPomoMode(next);
}

function renderPomo() {
  const left = pomoLeft();
  const total = pomoDur(pomo.mode);
  const mm = String(Math.floor(left / 60000)).padStart(2, '0');
  const ss = String(Math.floor((left % 60000) / 1000)).padStart(2, '0');
  $('#pomoTime').textContent = `${mm}:${ss}`;
  $('#pomoLabel').textContent = pomo.running ? POMO_LABEL[pomo.mode] : (left === total ? (pomo.mode === 'focus' ? 'Pronto a concentrarti?' : 'Pronto per la pausa?') : 'In pausa');
  const prog = $('#pomoProg');
  prog.style.strokeDasharray = RING;
  prog.style.strokeDashoffset = RING * (1 - left / total);
  $('#pomoPlay').textContent = pomo.running ? 'Pausa' : (left === total ? 'Avvia' : 'Riprendi');
  $('#pomoPlay').classList.toggle('running', pomo.running);
  const mini = $('#pomoMini');
  mini.hidden = !pomo.running && left === total;
  mini.textContent = `${pomo.mode === 'focus' ? '🍅' : '☕'} ${mm}:${ss}`;
  mini.classList.toggle('paused', !pomo.running);
  const st = state.data.settings.pomoStats || {};
  const count = st.date === new Date().toDateString() ? st.count : 0;
  $('#pomoStats').innerHTML = count
    ? `Oggi: ${'🍅'.repeat(Math.min(count, 12))}${count > 12 ? ' +' + (count - 12) : ''} <b>${count}</b> sessioni · ${Math.round(count * (Number(state.data.settings.pomo?.focus) || 25) / 6) / 10} h di focus`
    : 'Nessuna sessione oggi. Si parte!';
  if (pomo.running && left <= 0) { pomo.running = false; pomoComplete(false); }
}

function fillPomoTasks() {
  const sel = $('#pomoTask');
  const cur = sel.value;
  sel.innerHTML = '<option value="">— nessun task —</option>' + state.data.tasks.filter((t) => !t.done)
    .map((t) => `<option value="${esc(t.id)}">${esc(t.title)}</option>`).join('');
  sel.value = state.data.tasks.some((t) => t.id === cur && !t.done) ? cur : '';
}

// ---------- Avvio ----------
function initFeatures() {
  applyTheme();
  // vista
  $('#viewSeg').onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    await setSettings({ calView: b.dataset.v });
    renderCalendar();
  };
  const shift = (dir) => {
    if (state.data.settings.calView === 'week') {
      state.selected = new Date(state.selected.getTime() + dir * 7 * DAY);
      state.view = new Date(state.selected);
      renderAgenda();
    } else state.view = new Date(state.view.getFullYear(), state.view.getMonth() + dir, 1);
    renderCalendar();
  };
  $('#prevMonth').onclick = () => shift(-1);
  $('#nextMonth').onclick = () => shift(1);
  $('#weekView').onclick = (e) => {
    const ev = e.target.closest('[data-ev]');
    if (ev) { const x = state.events.find((y) => y.uid + '|' + y.start === ev.dataset.ev); if (x) openEvent(x); return; }
    if (e.target.closest('.wk-task')) { setTab('tasks'); return; }
    const d = e.target.closest('.wk-day');
    if (d) { state.selected = new Date(Number(d.dataset.d)); renderCalendar(); renderAgenda(); }
  };

  // ricerca
  $('#btnSearch').onclick = () => ($('#searchBox').hidden ? openSearch() : closeSearch());
  $('#searchInput').oninput = runSearch;
  $('#searchInput').onkeydown = (e) => { if (e.key === 'Enter') openResult($('#searchResults .sr')); };
  $('#searchResults').onclick = (e) => openResult(e.target.closest('.sr'));
  document.addEventListener('mousedown', (e) => { if (!$('#searchBox').hidden && !e.target.closest('#searchBox, #btnSearch')) closeSearch(); });

  // impostazioni extra
  $('#themeSeg').onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    await setSettings({ theme: b.dataset.t });
    applyTheme(); openSettingsExtras();
  };
  $('#setBgAlpha').oninput = (e) => { document.documentElement.style.setProperty('--alpha', e.target.value); };
  $('#setBgAlpha').onchange = (e) => setSettings({ bgAlpha: Number(e.target.value) });
  $('#setAtStart').onchange = (e) => setSettings({ notifyAtStart: e.target.checked });

  // pomodoro
  const p = { focus: 25, short: 5, long: 15, every: 4, ...(state.data.settings.pomo || {}) };
  $('#pomoF').value = p.focus; $('#pomoS').value = p.short; $('#pomoL').value = p.long; $('#pomoE').value = p.every;
  const savePomo = async () => {
    await setSettings({ pomo: { focus: Number($('#pomoF').value) || 25, short: Number($('#pomoS').value) || 5, long: Number($('#pomoL').value) || 15, every: Number($('#pomoE').value) || 4 } });
    if (!pomo.running) setPomoMode(pomo.mode);
  };
  ['#pomoF', '#pomoS', '#pomoL', '#pomoE'].forEach((s) => ($(s).onchange = savePomo));
  $('#pomoModes').onclick = (e) => { const b = e.target.closest('button'); if (b) setPomoMode(b.dataset.m); };
  $('#pomoPlay').onclick = () => (pomo.running ? pomoPause() : pomoStart());
  $('#pomoReset').onclick = () => setPomoMode(pomo.mode);
  $('#pomoSkip').onclick = () => { api.pomodoroCancel(); pomoComplete(true); };
  $('#pomoMini').onclick = () => setTab('focus');
  $('.tab[data-tab="focus"]').addEventListener('click', fillPomoTasks);
  setPomoMode('focus');
  setInterval(() => { if (pomo.running) renderPomo(); }, 250);
}
