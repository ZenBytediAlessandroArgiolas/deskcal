'use strict';
/* Interpreta frasi in italiano come "chiamare Marco domani alle 10",
   "nota: idee per il sito", "pagare F24 il 16/1", "palestra ogni lunedì 19".
   Restituisce { kind: 'task'|'note', title, due: Date|null, hasTime, repeat }. */
(function (root) {
  const WEEKDAYS = { domenica: 0, lunedi: 1, martedi: 2, mercoledi: 3, giovedi: 4, venerdi: 5, sabato: 6 };
  const MONTHS = { gennaio: 0, febbraio: 1, marzo: 2, aprile: 3, maggio: 4, giugno: 5, luglio: 6, agosto: 7, settembre: 8, ottobre: 9, novembre: 10, dicembre: 11,
    gen: 0, feb: 1, mar: 2, apr: 3, mag: 4, giu: 5, lug: 6, ago: 7, set: 8, ott: 9, nov: 10, dic: 11 };
  const WD = '(domenica|lunedi|martedi|mercoledi|giovedi|venerdi|sabato)';
  const MO = '(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre|gen|feb|mar|apr|mag|giu|lug|ago|set|ott|nov|dic)';

  const strip = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

  function parse(input, now = new Date()) {
    let text = String(input || '').trim();
    const out = { kind: 'task', title: '', due: null, hasTime: false, repeat: 'none' };

    const noteM = text.match(/^(?:nota|note|appunto)\s*[:\-]\s*/i) || text.match(/^#nota\s+/i);
    if (noteM) { out.kind = 'note'; text = text.slice(noteM[0].length); }
    const taskM = text.match(/^(?:task|todo|da fare)\s*[:\-]\s*/i);
    if (taskM) text = text.slice(taskM[0].length);

    // lavoriamo su una copia senza accenti, togliendo i pezzi riconosciuti dal testo originale
    let low = strip(text.toLowerCase());
    const cut = (re) => {
      const m = low.match(re);
      if (!m) return null;
      const i = m.index;
      text = (text.slice(0, i) + ' ' + text.slice(i + m[0].length));
      low = (low.slice(0, i) + ' ' + low.slice(i + m[0].length));
      return m;
    };

    let day = null;
    let hour = null;
    let minute = 0;
    let m;

    // ricorrenze
    if ((m = cut(new RegExp(`\\bogni\\s+${WD}\\b`)))) { out.repeat = 'weekly'; day = nextWeekday(now, WEEKDAYS[m[1]], true); }
    else if (cut(/\b(ogni giorno|tutti i giorni|ogni di)\b/)) out.repeat = 'daily';
    else if (cut(/\b(nei giorni feriali|giorni feriali|dal lunedi al venerdi)\b/)) out.repeat = 'weekdays';
    else if (cut(/\b(ogni settimana|settimanale)\b/)) out.repeat = 'weekly';
    else if (cut(/\b(ogni mese|mensile)\b/)) out.repeat = 'monthly';
    else if (cut(/\b(ogni anno|annuale)\b/)) out.repeat = 'yearly';

    // tra X minuti/ore/giorni
    if ((m = cut(/\btra\s+(\d+|un|una|mezz)\s*(minuti|minuto|min|ore|ora|giorni|giorno|settimane|settimana)\b/))) {
      const n = /^\d+$/.test(m[1]) ? Number(m[1]) : 1;
      const d = new Date(now);
      if (/^min/.test(m[2])) d.setMinutes(d.getMinutes() + n);
      else if (/^or/.test(m[2])) d.setHours(d.getHours() + n);
      else if (/^giorn/.test(m[2])) d.setDate(d.getDate() + n);
      else d.setDate(d.getDate() + 7 * n);
      out.due = d;
      out.hasTime = /^(min|or)/.test(m[2]);
      if (!out.hasTime) { d.setHours(9, 0, 0, 0); out.hasTime = true; }
    } else if ((m = cut(/\btra\s+mezz'?ora\b/))) {
      out.due = new Date(now.getTime() + 30 * 60000); out.hasTime = true;
    }

    if (!out.due) {
      // giorno
      if (cut(/\bdopodomani\b/)) day = addDays(now, 2);
      else if (cut(/\bdomani\b/)) day = addDays(now, 1);
      else if (cut(/\b(oggi|stamattina|stasera|stanotte|stamani|oggi pomeriggio)\b/)) {
        day = addDays(now, 0);
        if (/stasera|stanotte/.test(low + ' ' + (input || '').toLowerCase())) hour = hour ?? 20;
      } else if ((m = cut(new RegExp(`\\b(?:(prossimo|prossima)\\s+)?${WD}(?:\\s+(prossimo|prossima))?\\b`)))) day = nextWeekday(now, WEEKDAYS[m[2]], false);
      else if ((m = cut(/\b(?:il\s+)?(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?\b/))) {
        let y = m[3] ? Number(m[3]) : now.getFullYear();
        if (y < 100) y += 2000;
        day = new Date(y, Number(m[2]) - 1, Number(m[1]));
        if (!m[3] && day < startOfDayN(now)) day.setFullYear(y + 1);
      } else if ((m = cut(new RegExp(`\\b(?:il\\s+)?(\\d{1,2})\\s+${MO}(?:\\s+(\\d{4}))?\\b`)))) {
        let y = m[3] ? Number(m[3]) : now.getFullYear();
        day = new Date(y, MONTHS[m[2]], Number(m[1]));
        if (!m[3] && day < startOfDayN(now)) day.setFullYear(y + 1);
      } else if ((m = cut(/\b(?:il|entro il)\s+(\d{1,2})\b(?!\s*[:.]\d)/))) {
        day = new Date(now.getFullYear(), now.getMonth(), Number(m[1]));
        if (day < startOfDayN(now)) day.setMonth(day.getMonth() + 1);
      } else if (cut(/\b(settimana prossima|la prossima settimana)\b/)) day = nextWeekday(now, 1, true);
      else if (cut(/\b(fine settimana|weekend)\b/)) day = nextWeekday(now, 6, false);

      // momento della giornata
      if (cut(/\b(stamattina|di mattina|mattina)\b/)) hour = hour ?? 9;
      if (cut(/\b(pomeriggio|nel pomeriggio)\b/)) hour = hour ?? 15;
      if (cut(/\b(stasera|di sera|sera)\b/)) hour = 20;
      if (cut(/\b(a pranzo|pranzo)\b/)) hour = 13;

      // ora
      if ((m = cut(/\b(?:alle|all'|ore|h)\s*(\d{1,2})(?:[:.](\d{2}))?\b/)) || (m = cut(/\b(\d{1,2})[:.](\d{2})\b/))) {
        hour = Number(m[1]); minute = Number(m[2] || 0);
      } else if (day && (m = cut(/\s(\d{1,2})\s*$/))) {
        // "domani 10" → ore 10
        hour = Number(m[1]);
      }
      if (hour !== null && hour <= 7 && /pomeriggio|sera/.test(strip(String(input).toLowerCase()))) hour += 12;

      if (hour !== null && hour < 24 && minute < 60) {
        if (!day) {
          day = addDays(now, 0);
          if (hour * 60 + minute <= now.getHours() * 60 + now.getMinutes()) day = addDays(now, 1);
        }
        day.setHours(hour, minute, 0, 0);
        out.hasTime = true;
      } else if (day) {
        day.setHours(9, 0, 0, 0);
      }
      if (!day && out.repeat !== 'none') { day = addDays(now, out.repeat === 'daily' ? 0 : 0); day.setHours(9, 0, 0, 0); }
      out.due = day;
    }

    out.title = text.replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').replace(/^[\s,;:-]+|[\s,;:-]+$/g, '').trim();
    out.title = out.title.replace(/\s+(il|alle|per|entro|a|da)$/i, '').trim();
    if (out.title) out.title = out.title[0].toUpperCase() + out.title.slice(1);
    return out;
  }

  function startOfDayN(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
  function addDays(d, n) { const x = startOfDayN(d); x.setDate(x.getDate() + n); return x; }
  function nextWeekday(now, wd, allowToday) {
    const x = startOfDayN(now);
    let diff = (wd - x.getDay() + 7) % 7;
    if (diff === 0 && !allowToday) diff = 7;
    x.setDate(x.getDate() + diff);
    return x;
  }

  const REPEAT_LABEL = { none: '', daily: 'ogni giorno', weekdays: 'giorni feriali', weekly: 'ogni settimana', monthly: 'ogni mese', yearly: 'ogni anno' };

  // prossima occorrenza di un task ricorrente
  function nextOccurrence(due, repeat, now = new Date()) {
    const d = new Date(due);
    const step = () => {
      if (repeat === 'daily') d.setDate(d.getDate() + 1);
      else if (repeat === 'weekdays') { do d.setDate(d.getDate() + 1); while (d.getDay() === 0 || d.getDay() === 6); }
      else if (repeat === 'weekly') d.setDate(d.getDate() + 7);
      else if (repeat === 'monthly') d.setMonth(d.getMonth() + 1);
      else if (repeat === 'yearly') d.setFullYear(d.getFullYear() + 1);
    };
    step();
    while (d < now && repeat !== 'none') step();
    return d;
  }

  root.DeskNLP = { parse, nextOccurrence, REPEAT_LABEL };
  if (typeof module !== 'undefined') module.exports = root.DeskNLP;
})(typeof window !== 'undefined' ? window : globalThis);
