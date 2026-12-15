'use strict';
/* global DeskNLP */
const api = window.deskcal;
const q = document.getElementById('q');
const prev = document.getElementById('qPrev');
const icon = document.getElementById('qIcon');
let forceKind = null;

const fmt = (d) => {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const x = new Date(d); x.setHours(0, 0, 0, 0);
  const diff = Math.round((x - today) / 86400000);
  const day = diff === 0 ? 'oggi' : diff === 1 ? 'domani' : new Date(d).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
  return `${day} alle ${new Date(d).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`;
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function parse() {
  const p = DeskNLP.parse(q.value);
  if (forceKind) p.kind = forceKind;
  return p;
}
function render() {
  const p = parse();
  icon.textContent = p.kind === 'note' ? '🗒️' : '✅';
  if (!q.value.trim()) { prev.innerHTML = '<span class="muted">Scrivi un task o una nota. Le date a parole vengono riconosciute da sole.</span>'; return; }
  const chips = [`<b>${p.kind === 'note' ? 'Nota' : 'Task'}</b>`, esc(p.title || '…')];
  if (p.due) chips.push(`⏰ ${esc(fmt(p.due))}`);
  if (p.repeat !== 'none') chips.push(`🔁 ${esc(DeskNLP.REPEAT_LABEL[p.repeat])}`);
  prev.innerHTML = chips.map((c) => `<span>${c}</span>`).join('');
}

q.addEventListener('input', render);
q.addEventListener('keydown', async (e) => {
  if (e.key === 'Escape') api.closeQuick();
  if (e.key === 'Tab') { e.preventDefault(); forceKind = parse().kind === 'note' ? 'task' : 'note'; render(); }
  if (e.key === 'Enter' && q.value.trim()) {
    const p = parse();
    const due = p.due ? p.due.toISOString() : null;
    if (p.kind === 'note') await api.quickSave('note', { title: p.title, text: '', color: '#7c5cff', remindAt: due, pinned: false });
    else await api.quickSave('task', { title: p.title || q.value.trim(), done: false, due, remindAt: due, priority: 0, repeat: p.repeat, subtasks: [] });
    document.body.classList.add('saved');
    setTimeout(() => api.closeQuick(), 350);
  }
});
api.getData().then((d) => {
  document.documentElement.style.setProperty('--accent', d.settings.accent || '#7c5cff');
  document.documentElement.style.setProperty('--accent-2', d.settings.accent2 || '#22d3ee');
  const t = d.settings.theme === 'auto' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : d.settings.theme;
  document.documentElement.dataset.theme = t || 'dark';
});
render();
q.focus();
