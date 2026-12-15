'use strict';
/* Funzioni della versione 0.4: modifica task (ricorrenze, sotto-attività), date a parole,
   widget separati, incolla al desktop, import/export, backup, aggiornamenti, statistiche Focus. */

const WIDGET = new URLSearchParams(location.search).get('widget');
const WIDGET_TITLE = { agenda: 'Agenda', notes: 'Note', focus: 'Pomodoro' };

// ---------- Anteprima date a parole ----------
function describeParse(p) {
  const bits = [];
  if (p.kind === 'note') bits.push('🗒️ nota');
  if (p.due) bits.push(`⏰ ${relDay(p.due)}${p.hasTime ? ' alle ' + fmtTime(p.due) : ''}`);
  if (p.repeat && p.repeat !== 'none') bits.push('🔁 ' + DeskNLP.REPEAT_LABEL[p.repeat]);
  return bits;
}
function updateTaskHint() {
  const v = $('#taskInput').value.trim();
  const hint = $('#taskHint');
  if (!v || $('#taskDue').value) { hint.textContent = ''; return; }
  const bits = describeParse(DeskNLP.parse(v));
  hint.innerHTML = bits.length ? bits.map((b) => `<span>${esc(b)}</span>`).join('') : '';
}

// ---------- Modale task ----------
let editingTask = null;
function openTaskModal(t) {
  editingTask = JSON.parse(JSON.stringify(t));
  editingTask.subtasks = editingTask.subtasks || [];
  $('#tmTitle').value = t.title;
  $('#tmDue').value = toLocalInput(t.due);
  $('#tmRepeat').value = t.repeat || 'none';
  $('#tmNotes').value = t.notes || '';
  setPrio(t.priority || 0);
  renderSubs();
  $('#taskModal').hidden = false;
}
function setPrio(p) {
  editingTask.priority = p;
  $$('#tmPrio button').forEach((b) => b.classList.toggle('active', Number(b.dataset.p) === p));
}
function renderSubs() {
  const subs = editingTask.subtasks;
  const dn = subs.filter((x) => x.done).length;
  $('#tmSubCount').textContent = subs.length ? `${dn}/${subs.length}` : '';
  $('#tmSubs').innerHTML = subs.map((st, i) => `<li class="${st.done ? 'done' : ''}" data-i="${i}">
      <input type="checkbox" ${st.done ? 'checked' : ''} />
      <span class="st-text" contenteditable="true" spellcheck="false">${esc(st.text)}</span>
      <button class="st-del" title="Rimuovi">✕</button></li>`).join('');
}
async function saveTaskModal() {
  const t = editingTask;
  $$('#tmSubs li').forEach((li) => { const st = t.subtasks[Number(li.dataset.i)]; if (st) st.text = li.querySelector('.st-text').textContent.trim() || st.text; });
  const due = fromLocalInput($('#tmDue').value);
  const item = { ...t, title: $('#tmTitle').value.trim() || t.title, due, remindAt: due, repeat: $('#tmRepeat').value, notes: $('#tmNotes').value };
  if (item.repeat !== 'none' && !item.due) { const d = new Date(); d.setHours(9, 0, 0, 0); if (d < new Date()) d.setDate(d.getDate() + 1); item.due = item.remindAt = d.toISOString(); }
  await saveTask(item);
  closeModal('#taskModal');
}

// ---------- Widget ----------
function setupWidgetMode() {
  if (!WIDGET) return;
  document.documentElement.dataset.widget = WIDGET;
  document.querySelector('.brand').lastChild.textContent = WIDGET_TITLE[WIDGET] || 'DeskCal';
  $('#btnHide').title = 'Chiudi widget';
  $('#btnHide').innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  $('#btnHide').onclick = () => api.closeWidget();
  setTab(WIDGET === 'agenda' ? 'cal' : WIDGET);
}

// ---------- Impostazioni ----------
const prettyAcc = (a) => String(a || '').replace('CommandOrControl', 'Ctrl');
function toAccelerator(v) {
  return String(v).split('+').map((k) => k.trim()).filter(Boolean).map((k) => {
    const l = k.toLowerCase();
    if (l === 'ctrl' || l === 'control') return 'CommandOrControl';
    if (l === 'alt') return 'Alt';
    if (l === 'shift' || l === 'maiusc') return 'Shift';
    if (l === 'win' || l === 'super') return 'Super';
    return k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1);
  }).join('+');
}

function openSettingsExtras2() {
  const s = state.data.settings;
  $$('#widgetToggles input').forEach((cb) => (cb.checked = (s.openWidgets || []).includes(cb.dataset.w)));
  $('#setPinned').checked = !!s.pinned;
  $('#setTop').disabled = !!s.pinned;
  $('#setShortcut').value = prettyAcc(s.quickShortcut || 'CommandOrControl+Alt+N');
  $('#shortcutStatus').className = 'cal-test' + (s.shortcutOk === false ? ' err' : '');
  $('#shortcutStatus').textContent = s.shortcutOk === false ? 'Questa scorciatoia è già usata da un altro programma: scegline un\'altra.' : '';
  $('#setBackup').checked = s.backupEnabled !== false;
  renderBackupInfo();
  api.updateStatus().then(renderUpdate);
}

function renderBackupInfo() {
  const s = state.data.settings;
  const dir = s.backupDirEffective || '';
  $('#backupDir').innerHTML = `${/onedrive/i.test(dir) ? '☁️ OneDrive · ' : '📁 '}<span title="${esc(dir)}">${esc(dir)}</span>`;
  const st = $('#bkStatus');
  if (s.backupError) { st.className = 'cal-test err'; st.textContent = `Ultimo backup non riuscito: ${s.backupError}`; }
  else if (s.lastBackup) { st.className = 'cal-test'; st.textContent = `Ultimo backup: ${relDay(s.lastBackup)} alle ${fmtTime(s.lastBackup)}`; }
  else st.textContent = '';
}

function renderUpdate(u) {
  if (!u) return;
  $('#updText').textContent = `Versione ${u.current}${u.message ? ' · ' + u.message : ''}`;
  $('#updInstall').hidden = u.state !== 'ready';
}

// ---------- Statistiche Focus ----------
function lastDays(n) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = startOfDay(new Date()); d.setDate(d.getDate() - i);
    out.push(d);
  }
  return out;
}
const dk = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function barChart(days, values, unit, fmt) {
  const W = 300; const H = 92; const top = 14; const base = H - 18;
  const max = Math.max(1, ...values);
  const slot = W / days.length;
  const bw = Math.min(22, slot * 0.5);
  const iMax = values.indexOf(Math.max(...values));
  let svg = `<svg viewBox="0 0 ${W} ${H}" class="bars" role="img">`;
  svg += `<line x1="0" x2="${W}" y1="${base + 0.5}" y2="${base + 0.5}" class="axis"/>`;
  days.forEach((d, i) => {
    const v = values[i];
    const h = v ? Math.max(3, ((base - top) * v) / max) : 0;
    const x = i * slot + (slot - bw) / 2;
    const isToday = i === days.length - 1;
    const label = `${d.toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'short' })}: ${fmt(v)}`;
    svg += `<g class="bar-g${isToday ? ' today' : ''}" data-tip="${esc(label)}">`;
    svg += `<rect class="hit" x="${i * slot}" y="0" width="${slot}" height="${H}" />`;
    if (h) svg += `<path class="bar" d="M${x},${base} v${-(h - 4)} q0,-4 4,-4 h${bw - 8} q4,0 4,4 v${h - 4} z" />`;
    if (v && (isToday || i === iMax)) svg += `<text x="${x + bw / 2}" y="${base - h - 4}" class="val">${v}</text>`;
    svg += `<text x="${x + bw / 2}" y="${H - 4}" class="lbl">${d.toLocaleDateString(LOCALE, { weekday: 'narrow' }).toUpperCase()}</text></g>`;
  });
  return svg + '</svg>';
}

function renderFocusStats() {
  const days = lastDays(7);
  const fl = state.data.focusLog || {};
  const dl = state.data.doneLog || {};
  const pomos = days.map((d) => (fl[dk(d)] || {}).pomos || 0);
  const mins = days.map((d) => (fl[dk(d)] || {}).minutes || 0);
  const done = days.map((d) => dl[dk(d)] || 0);
  const weekH = mins.reduce((a, b) => a + b, 0) / 60;
  const today = pomos[6];
  const streak = (() => { let n = 0; for (let i = 6; i >= 0 && pomos[i] > 0; i--) n++; return n; })();
  $('#pomoStats').innerHTML = '';
  $('#focusStats').innerHTML = `
    <div class="tiles">
      <div class="tile"><b>${today}</b><span>🍅 oggi</span></div>
      <div class="tile"><b>${weekH.toLocaleString(LOCALE, { maximumFractionDigits: 1 })} h</b><span>focus in 7 giorni</span></div>
      <div class="tile"><b>${done.reduce((a, b) => a + b, 0)}</b><span>task completati</span></div>
    </div>
    <div class="chart"><div class="ch-t">Pomodori al giorno ${streak > 1 ? `<small>🔥 ${streak} giorni di fila</small>` : ''}</div>${barChart(days, pomos, 'pomodori', (v) => `${v} pomodor${v === 1 ? 'o' : 'i'}`)}</div>
    <div class="chart"><div class="ch-t">Task completati</div>${barChart(days, done, 'task', (v) => `${v} task`)}</div>
    <div class="tip" id="chartTip" hidden></div>`;
}

// ---------- Link di prenotazione ----------
function renderBooking() {
  const links = state.data.settings.bookingLinks || [];
  const row = $('#bookRow');
  row.hidden = !links.length || WIDGET === 'notes' || WIDGET === 'focus';
  row.innerHTML = links.map((l, i) => `<span class="book-chip" data-i="${i}" title="${esc(l.url)}">🔗 ${esc(l.name || 'Prenotazione')}
      <button data-act="copy">Copia</button><button data-act="open" title="Apri">↗</button></span>`).join('');
  $('#bookList').innerHTML = links.map((l, i) => `<li class="cal-item" data-i="${i}"><span>🔗</span>
      <div class="nm"><b>${esc(l.name || 'Prenotazione')}</b><small>${esc(l.url)}</small></div>
      <button class="cal-del" data-act="del" title="Rimuovi">✕</button></li>`).join('');
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); return ok;
  }
}

// ---------- Avvio ----------
function initFeatures2() {
  setupWidgetMode();

  // date a parole
  $('#taskInput').addEventListener('input', updateTaskHint);
  $('#taskDue').addEventListener('input', updateTaskHint);

  // modale task
  $('#tmPrio').onclick = (e) => { const b = e.target.closest('button'); if (b) setPrio(Number(b.dataset.p)); };
  $('#tmSubForm').onsubmit = (e) => {
    e.preventDefault();
    const v = $('#tmSubInput').value.trim(); if (!v) return;
    editingTask.subtasks.push({ id: uid(), text: v, done: false });
    $('#tmSubInput').value = '';
    renderSubs();
  };
  $('#tmSubs').onclick = (e) => {
    const li = e.target.closest('li'); if (!li) return;
    const i = Number(li.dataset.i);
    if (e.target.matches('input[type=checkbox]')) { editingTask.subtasks[i].done = e.target.checked; li.classList.toggle('done', e.target.checked); renderSubs(); }
    if (e.target.closest('.st-del')) { editingTask.subtasks.splice(i, 1); renderSubs(); }
  };
  $('#tmSubs').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('.st-text')) { e.preventDefault(); e.target.blur(); } });
  $('#tmSave').onclick = saveTaskModal;
  $('#tmCancel').onclick = () => closeModal('#taskModal');
  $('#tmDelete').onclick = async () => { state.data = await api.deleteItem('tasks', editingTask.id); closeModal('#taskModal'); renderTasks(); renderCalendar(); renderAgenda(); };
  $('#taskModal').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.ctrlKey) saveTaskModal(); });

  // link di prenotazione
  $('#bookHowto').onclick = (e) => { e.preventDefault(); $('#bookHowtoBox').hidden = !$('#bookHowtoBox').hidden; };
  $('#bookForm').onsubmit = async (e) => {
    e.preventDefault();
    let url = $('#bookUrl').value.trim(); if (!url) return;
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    const links = [...(state.data.settings.bookingLinks || []), { name: $('#bookName').value.trim() || 'Prenota una consulenza', url }];
    await setSettings({ bookingLinks: links });
    $('#bookName').value = ''; $('#bookUrl').value = '';
    renderBooking();
  };
  $('#bookList').onclick = async (e) => {
    const b = e.target.closest('[data-act="del"]'); if (!b) return;
    const i = Number(b.closest('li').dataset.i);
    await setSettings({ bookingLinks: (state.data.settings.bookingLinks || []).filter((_, j) => j !== i) });
    renderBooking();
  };
  $('#bookRow').onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const l = (state.data.settings.bookingLinks || [])[Number(b.closest('.book-chip').dataset.i)]; if (!l) return;
    if (b.dataset.act === 'open') api.openExternal(l.url);
    else if (await copyText(l.url)) { b.textContent = '✓ Copiato'; setTimeout(() => (b.textContent = 'Copia'), 1500); }
  };
  renderBooking();
  api.on('data:changed', renderBooking);

  // impostazioni: widget, desktop, scorciatoia
  $('#widgetToggles').onchange = async (e) => { state.data = await api.toggleWidget(e.target.dataset.w, e.target.checked); };
  $('#setPinned').onchange = async (e) => { await setSettings({ pinned: e.target.checked }); openSettingsExtras2(); };
  $('#setShortcut').onchange = async (e) => {
    const acc = toAccelerator(e.target.value || 'Ctrl+Alt+N');
    await setSettings({ quickShortcut: acc });
    state.data = await api.getData();
    openSettingsExtras2();
  };

  // import / export
  const io = (cls, msg) => { $('#ioStatus').className = 'cal-test ' + cls; $('#ioStatus').textContent = msg; };
  const imported = (r) => { if (r) { io('ok', `✓ Importati ${r.added} task${r.skipped ? ` (${r.skipped} già presenti)` : ''}`); renderTasks(); renderCalendar(); } };
  $('#ioHowto').onclick = (e) => { e.preventDefault(); $('#ioHowtoBox').hidden = !$('#ioHowtoBox').hidden; };
  $('#ioImport').onclick = async () => { try { imported(await api.importTasksFile()); } catch (err) { io('err', cleanErr(err)); } };
  $('#ioPaste').onclick = () => { $('#pasteText').value = ''; $('#pasteModal').hidden = false; setTimeout(() => $('#pasteText').focus(), 50); };
  $('#pasteCancel').onclick = () => closeModal('#pasteModal');
  $('#pasteOk').onclick = async () => { const r = await api.importTasksText($('#pasteText').value); closeModal('#pasteModal'); imported(r); };
  const exp = async (f) => { try { const r = await api.exportTasks(f); if (r) io('ok', `✓ Esportati ${r.count} task in ${r.file}`); } catch (err) { io('err', cleanErr(err)); } };
  $('#ioIcs').onclick = () => exp('ics');
  $('#ioCsv').onclick = () => exp('csv');

  // backup
  $('#setBackup').onchange = (e) => setSettings({ backupEnabled: e.target.checked });
  $('#bkNow').onclick = async () => {
    try { const f = await api.backupNow(); state.data = await api.getData(); renderBackupInfo(); $('#bkStatus').className = 'cal-test ok'; $('#bkStatus').textContent = `✓ Salvato: ${f}`; } catch (err) { $('#bkStatus').className = 'cal-test err'; $('#bkStatus').textContent = cleanErr(err); }
  };
  $('#bkDir').onclick = async () => { state.data = await api.backupChooseDir(); renderBackupInfo(); };
  $('#bkOpen').onclick = () => api.backupOpen();
  $('#bkRestore').onclick = async () => {
    try {
      const r = await api.backupRestore();
      if (!r) return;
      state.data = await api.getData();
      renderAll();
      $('#bkStatus').className = 'cal-test ok';
      $('#bkStatus').textContent = `✓ Ripristinati ${r.tasks} task, ${r.notes} note e ${r.calendars} calendari (lo stato precedente è stato salvato in un backup)`;
    } catch (err) { $('#bkStatus').className = 'cal-test err'; $('#bkStatus').textContent = cleanErr(err); }
  };

  // aggiornamenti
  $('#updCheck').onclick = async () => renderUpdate(await api.updateCheck());
  $('#updInstall').onclick = () => api.updateInstall();
  $('#updPage').onclick = () => api.openExternal('https://github.com/ZenBytediAlessandroArgiolas/deskcal/releases');
  api.on('update:status', (u) => { renderUpdate(u); if (u.state === 'ready' && !WIDGET) toast(`⬆️ Aggiornamento ${u.version || ''} pronto: si installa alla chiusura`); });

  // tooltip dei grafici
  $('#focusStats').addEventListener('mousemove', (e) => {
    const g = e.target.closest('.bar-g');
    const tip = $('#chartTip'); if (!tip) return;
    if (!g) { tip.hidden = true; return; }
    tip.hidden = false;
    tip.textContent = g.dataset.tip;
    const box = $('#focusStats').getBoundingClientRect();
    tip.style.left = `${Math.min(box.width - 150, Math.max(0, e.clientX - box.left - 60))}px`;
    tip.style.top = `${e.clientY - box.top - 34}px`;
  });
  $('#focusStats').addEventListener('mouseleave', () => { const t = $('#chartTip'); if (t) t.hidden = true; });

  // il pulsante impostazioni mostra anche le sezioni nuove
  const prevOpen = window.openSettingsExtras;
  window.openSettingsExtras = function () { prevOpen(); openSettingsExtras2(); };
  api.on('data:changed', () => { if (state.tab === 'focus') renderFocusStats(); if (!$('#settingsModal').hidden) openSettingsExtras2(); });
  renderFocusStats();
  if (!WIDGET) api.justUpdated().then((v) => { if (v) toast(`🎉 DeskCal aggiornato alla versione ${v}`); });
}
