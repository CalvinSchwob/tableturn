import {
  api, toMin, fromMin, dateStr, addDays, nowMinutes, esc, formatDateLong,
  monthLabel, durationLabel, isBusyAt, overlaps,
} from './util.js';
import { renderFloor } from './floorplan.js';
import { applyTheme, normalizeTheme } from './theme.js';

const $ = (s) => document.querySelector(s);
// Vorschau im Design-Editor (Admin): Design kommt per postMessage, Buchungen werden nicht gespeichert
const PREVIEW = new URLSearchParams(location.search).has('preview');

const state = {
  config: null,
  theme: normalizeTheme({}),
  tables: [],
  floors: [],
  floorId: null, // aktuell angezeigtes Stockwerk
  avail: {}, // tableId -> [{start,end}] für state.date
  date: dateStr(),
  time: '12:00',
  guests: 2,
  live: true,
};

const modal = {
  table: null,
  date: null,
  viewMonth: null,
  months: {}, // 'YYYY-MM' -> { 'YYYY-MM-DD': [{start,end}] }
  preferredStart: null,
};

const form = $('#b-form');

// ------------------------------------------------------------ Hilfen

const openMin = () => toMin(state.config.open);
const closeMin = () => toMin(state.config.close);
const maxDate = () => dateStr(addDays(new Date(), state.config.maxDaysAhead));

function setStep(n) {
  for (const li of document.querySelectorAll('#steps li')) {
    const s = Number(li.dataset.step);
    li.classList.toggle('active', s === n);
    li.classList.toggle('done', s < n);
  }
}

function setLiveTime() {
  state.date = dateStr();
  state.time = fromMin(nowMinutes());
  $('#f-date').value = state.date;
  $('#f-time').value = state.time;
}

function setLive(on) {
  state.live = on;
  $('#btn-now').classList.toggle('active', on);
}

// ------------------------------------------------------------ Design / Firmenidentität

function brandHtml(theme, { withName = true } = {}) {
  const b = theme.brand;
  if (b.logo) return `<img class="brand-logo" src="${esc(b.logo)}" alt="${esc(b.name)}">`;
  return `<span class="logo">◎</span>${withName ? `<span>${esc(b.name)}</span>` : ''}`;
}

function applyBranding(theme) {
  state.theme = theme;
  applyTheme(theme);
  $('#brand').innerHTML = brandHtml(theme);
  $('#restaurant-name').textContent = theme.brand.tagline;
  document.title = `${theme.brand.name} – Tisch reservieren`;
  $('#plan-title').textContent = theme.texts.planTitle;
  for (const el of document.querySelectorAll('[data-text]')) {
    if (!(el.id === 'b-submit' && el.disabled)) el.textContent = theme.texts[el.dataset.text];
  }
  $('#legend-soon').hidden = !theme.tables.soon.enabled;
  $('#powered').hidden = !theme.brand.showPoweredBy;
}

/** Beginnt in den nächsten X Minuten eine Reservierung? */
const startsSoon = (slots, t, minutes) => slots.some((s) => toMin(s.start) > t && toMin(s.start) - t <= minutes);

// ------------------------------------------------------------ Übersicht / Sitzplan

async function refresh() {
  const { bookings } = await api(`/api/availability?date=${state.date}`);
  state.avail = bookings;
  render();
}

const currentFloor = () => state.floors.find((f) => f.id === state.floorId) || state.floors[0];
const floorName = (id) => state.floors.find((f) => f.id === id)?.name || '';

function setData({ tables, floors }) {
  state.tables = tables;
  state.floors = floors;
  if (!floors.some((f) => f.id === state.floorId)) state.floorId = floors[0]?.id;
}

function render() {
  const t = toMin(state.time || '00:00');
  const closed = t < openMin() || t >= closeMin();
  const isFree = (tb) => !isBusyAt(state.avail[tb.id] || [], t) && tb.seats >= state.guests;
  const free = state.tables.filter(isFree).length;
  const floor = currentFloor();

  // Stockwerk-Reiter (nur bei mehreren Stockwerken)
  const tabs = $('#floor-tabs');
  tabs.hidden = state.floors.length < 2;
  tabs.innerHTML = state.floors
    .map((f) => {
      const n = state.tables.filter((tb) => tb.floorId === f.id && isFree(tb)).length;
      return `<button type="button" role="tab" data-floor="${esc(f.id)}" aria-selected="${f.id === floor.id}" class="${f.id === floor.id ? 'active' : ''}">
        ${esc(f.name)} <span class="badge-free ${n ? '' : 'none'}">${n} frei</span></button>`;
    })
    .join('');

  renderFloor($('#floor'), floor, state.tables.filter((tb) => tb.floorId === floor.id), {
    getState: (tb) => {
      const slots = state.avail[tb.id] || [];
      const busy = isBusyAt(slots, t);
      const soonCfg = state.theme.tables.soon;
      const soon = !busy && soonCfg.enabled && startsSoon(slots, t, soonCfg.minutes);
      const dim = tb.seats < state.guests;
      const tx = state.theme.texts;
      return {
        status: busy ? 'busy' : soon ? 'soon' : 'free',
        dim,
        selected: modal.table?.id === tb.id,
        title: `Tisch ${tb.name} · ${tb.seats} Plätze · ${busy ? tx.busy : soon ? tx.soon : tx.free} um ${state.time} Uhr`,
      };
    },
    onSelect: openModal,
  });

  const hint = $('#closed-hint');
  hint.hidden = !closed;
  hint.textContent = `Um ${state.time} Uhr ist das Restaurant geschlossen (Öffnungszeiten ${state.config.open}–${state.config.close} Uhr). Sie können trotzdem einen Tisch anklicken und eine Zeit wählen.`;

  $('#summary').innerHTML =
    `<strong>${free}</strong> von ${state.tables.length} Tischen frei` +
    `<span class="muted"> · ${esc(formatDateLong(state.date))}, ${esc(state.time)} Uhr${state.live ? ' (live)' : ''}</span>`;
}

// ------------------------------------------------------------ Modal

async function loadMonth(key, force = false) {
  if (!force && modal.months[key]) return;
  const { days } = await api(`/api/tables/${modal.table.id}/calendar?month=${key}`);
  modal.months[key] = days;
}

const daySlots = (ds) => modal.months[ds.slice(0, 7)]?.[ds] || [];

async function openModal(table) {
  modal.table = table;
  modal.months = {};
  modal.date = state.date < dateStr() ? dateStr() : state.date;
  modal.viewMonth = modal.date.slice(0, 7);
  modal.preferredStart = state.time;

  $('#m-title').textContent = `Tisch ${table.name}`;
  $('#m-sub').textContent = [`${table.seats} Plätze`, table.area, state.floors.length > 1 && floorName(table.floorId)].filter(Boolean).join(' · ');

  form.guests.innerHTML = Array.from({ length: table.seats }, (_, i) => `<option value="${i + 1}">${i + 1} ${i ? 'Personen' : 'Person'}</option>`).join('');
  form.guests.value = String(Math.min(state.guests, table.seats));
  form.duration.innerHTML = state.config.durations.map((d) => `<option value="${d}">${durationLabel(d)}</option>`).join('');
  form.duration.value = '120';
  form.date.min = dateStr();
  form.date.max = maxDate();
  form.date.value = modal.date;
  form.start.innerHTML = '';
  showError('');

  $('#m-body').hidden = false;
  $('#m-confirm').hidden = true;
  $('#modal').hidden = false;
  document.body.classList.add('no-scroll');
  setStep(3);
  render();

  await loadMonth(modal.viewMonth);
  renderModal();
  form.firstName.focus({ preventScroll: true });
}

function closeModal() {
  $('#modal').hidden = true;
  document.body.classList.remove('no-scroll');
  modal.table = null;
  setStep(2);
  render();
}

async function setModalDate(ds) {
  if (!ds || ds < dateStr() || ds > maxDate()) return;
  modal.date = ds;
  modal.viewMonth = ds.slice(0, 7);
  form.date.value = ds;
  await loadMonth(modal.viewMonth);
  renderModal();
}

function renderModal() {
  renderCalendar();
  renderStartOptions();
  renderDay();
}

function renderCalendar() {
  const [y, m] = modal.viewMonth.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const daysInMonth = new Date(y, m, 0).getDate();
  const offset = (first.getDay() + 6) % 7; // Montag = 0
  const today = dateStr();
  const max = maxDate();
  const data = modal.months[modal.viewMonth] || {};
  const dayLen = closeMin() - openMin();
  const curMonth = today.slice(0, 7);

  let html = `<div class="cal-head">
      <button type="button" class="icon-btn" data-nav="-1" ${modal.viewMonth <= curMonth ? 'disabled' : ''} aria-label="Vorheriger Monat">‹</button>
      <strong>${esc(monthLabel(modal.viewMonth))}</strong>
      <button type="button" class="icon-btn" data-nav="1" ${modal.viewMonth >= max.slice(0, 7) ? 'disabled' : ''} aria-label="Nächster Monat">›</button>
    </div><div class="cal-grid">`;
  html += ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d) => `<span class="cal-wd">${d}</span>`).join('');
  html += '<span></span>'.repeat(offset);

  for (let d = 1; d <= daysInMonth; d++) {
    const ds = `${modal.viewMonth}-${String(d).padStart(2, '0')}`;
    const slots = data[ds] || [];
    const booked = slots.reduce((sum, s) => sum + toMin(s.end) - toMin(s.start), 0);
    const load = Math.min(100, Math.round((booked / dayLen) * 100));
    const disabled = ds < today || ds > max;
    const cls = ['cal-day', disabled && 'past', ds === today && 'today', ds === modal.date && 'selected', slots.length && 'has'].filter(Boolean).join(' ');
    const title = slots.length ? `${slots.length} Reservierung(en): ${slots.map((s) => `${s.start}–${s.end}`).join(', ')}` : 'Keine Reservierungen';
    html += `<button type="button" class="${cls}" data-date="${ds}" ${disabled ? 'disabled' : ''} title="${esc(title)}">
        <span>${d}</span>${slots.length ? `<i class="load" style="--load:${Math.max(load, 8)}%"></i>` : ''}
      </button>`;
  }
  html += '</div><p class="cal-legend"><i class="load-demo"></i>Balken = Anteil der bereits reservierten Zeit am Tag</p>';
  $('#cal').innerHTML = html;
}

function renderDay() {
  const slots = daySlots(modal.date);
  $('#day-title').textContent = formatDateLong(modal.date);
  $('#day-slots').innerHTML = slots.length
    ? slots.map((s) => `<li><i class="dot busy"></i>${esc(s.start)}–${esc(s.end)} Uhr <span class="muted">· reserviert</span></li>`).join('')
    : '<li class="muted">Noch keine Reservierungen – der Tisch ist den ganzen Tag frei.</li>';
  renderTimeline();
}

function renderStartOptions() {
  const dur = Number(form.duration.value);
  const slots = daySlots(modal.date);
  const step = state.config.slotMinutes;
  const isToday = modal.date === dateStr();
  const nowM = nowMinutes();

  const prevVal = form.start.value || (modal.preferredStart ? fromMin(Math.ceil(toMin(modal.preferredStart) / step) * step) : null);
  const opts = [];
  for (let s = openMin(); s + dur <= closeMin(); s += step) {
    if (isToday && s <= nowM) continue;
    opts.push({ s, busy: overlaps(slots, s, s + dur) });
  }

  const enabled = opts.filter((o) => !o.busy);
  let chosen = null;
  if (prevVal) {
    const pm = toMin(prevVal);
    chosen = enabled.find((o) => o.s === pm) || enabled.find((o) => o.s >= pm);
  }
  chosen ||= enabled[0];

  form.start.innerHTML = opts.length
    ? opts.map((o) => `<option value="${fromMin(o.s)}" ${o.busy ? 'disabled' : ''}>${fromMin(o.s)} Uhr${o.busy ? ' – belegt' : ''}</option>`).join('')
    : '';
  if (chosen) form.start.value = fromMin(chosen.s);
  else form.start.insertAdjacentHTML('afterbegin', '<option value="" selected>Keine freie Zeit</option>');
  $('#b-submit').disabled = !chosen;
  modal.preferredStart = null;
}

function renderTimeline() {
  const open = openMin();
  const close = closeMin();
  const total = close - open;
  const pct = (m) => `${(((m - open) / total) * 100).toFixed(3)}%`;
  const slots = daySlots(modal.date);

  let track = '';
  for (let h = open; h <= close; h += 60) track += `<span class="tl-grid" style="left:${pct(h)}"></span>`;
  for (const s of slots) {
    const a = toMin(s.start);
    const b = toMin(s.end);
    track += `<span class="tl-blk busy" style="left:${pct(a)};width:calc(${pct(b)} - ${pct(a)})" title="${s.start}–${s.end} reserviert"></span>`;
  }
  if (form.start.value) {
    const a = toMin(form.start.value);
    const b = a + Number(form.duration.value);
    track += `<span class="tl-blk sel" style="left:${pct(a)};width:calc(${pct(b)} - ${pct(a)})"></span>`;
  }
  if (modal.date === dateStr()) {
    const n = nowMinutes();
    if (n >= open && n <= close) track += `<span class="tl-now" style="left:${pct(n)}" title="Jetzt"></span>`;
  }

  let scale = '';
  for (let h = open; h <= close; h += 60) scale += `<span style="left:${pct(h)}">${h / 60}</span>`;

  $('#timeline').innerHTML = `<div class="tl-track" title="Klicken, um eine Startzeit zu wählen">${track}</div><div class="tl-scale">${scale}</div>`;
}

function showError(msg) {
  const el = $('#b-error');
  el.textContent = msg;
  el.hidden = !msg;
}

function showConfirmation(b) {
  $('#m-body').hidden = true;
  const box = $('#m-confirm');
  box.hidden = false;
  box.innerHTML = `
    <div class="pass">
      <div class="pass-main">
        <div class="pass-top">${brandHtml(state.theme)} · ${esc(state.theme.texts.confirmTitle)}</div>
        <div class="pass-row">
          <div><small>Gast</small><b>${esc(b.firstName)} ${esc(b.lastName)}</b></div>
          <div><small>Tisch</small><b class="big">${esc(b.tableName)}</b></div>
        </div>
        <div class="pass-row">
          <div><small>Datum</small><b>${esc(formatDateLong(b.date))}</b></div>
          <div><small>Zeit</small><b>${esc(b.start)} – ${esc(b.end)}</b></div>
          <div><small>Personen</small><b>${b.guests}</b></div>
        </div>
        <div class="pass-row"><div><small>Bestätigung an</small><b>${esc(b.email)}</b></div></div>
      </div>
      <div class="pass-stub">
        <small>Buchungscode</small>
        <b>${esc(b.code)}</b>
        <div class="barcode" aria-hidden="true"></div>
      </div>
    </div>
    <div class="confirm-actions">
      <button type="button" class="btn primary" data-close>Fertig</button>
    </div>`;
  setStep(4);
}

// ------------------------------------------------------------ Events

function bindEvents() {
  $('#f-date').addEventListener('change', (e) => {
    if (!e.target.value) return;
    state.date = e.target.value;
    setLive(false);
    refresh();
  });
  $('#f-time').addEventListener('change', (e) => {
    if (!e.target.value) return;
    state.time = e.target.value;
    setLive(false);
    render();
  });
  $('#f-guests').addEventListener('change', (e) => {
    state.guests = Number(e.target.value);
    render();
  });
  $('#floor-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-floor]');
    if (!b) return;
    state.floorId = b.dataset.floor;
    render();
  });
  $('#btn-now').addEventListener('click', () => {
    setLive(true);
    setLiveTime();
    refresh();
  });

  $('#m-close').addEventListener('click', closeModal);
  $('#modal').addEventListener('click', (e) => {
    if (e.target.id === 'modal' || e.target.closest('[data-close]')) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#modal').hidden) closeModal();
  });

  $('#cal').addEventListener('click', async (e) => {
    const nav = e.target.closest('[data-nav]');
    if (nav) {
      const [y, m] = modal.viewMonth.split('-').map(Number);
      modal.viewMonth = dateStr(new Date(y, m - 1 + Number(nav.dataset.nav), 1)).slice(0, 7);
      await loadMonth(modal.viewMonth);
      renderCalendar();
      return;
    }
    const day = e.target.closest('[data-date]');
    if (day && !day.disabled) setModalDate(day.dataset.date);
  });

  $('#timeline').addEventListener('click', (e) => {
    const track = e.target.closest('.tl-track');
    if (!track) return;
    const r = track.getBoundingClientRect();
    const step = state.config.slotMinutes;
    const m = openMin() + ((e.clientX - r.left) / r.width) * (closeMin() - openMin());
    const val = fromMin(Math.floor(m / step) * step);
    const opt = [...form.start.options].find((o) => o.value === val);
    if (opt && !opt.disabled) {
      form.start.value = val;
      renderTimeline();
    }
  });

  form.date.addEventListener('change', () => setModalDate(form.date.value));
  form.start.addEventListener('change', renderTimeline);
  form.duration.addEventListener('change', () => {
    renderStartOptions();
    renderTimeline();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showError('');
    const fd = Object.fromEntries(new FormData(form));
    if (!fd.firstName.trim() || !fd.lastName.trim()) return showError('Bitte Vor- und Nachnamen angeben.');
    if (!form.email.checkValidity() || !fd.email) return showError('Bitte eine gültige E-Mail-Adresse angeben.');
    if (!fd.start) return showError('Bitte eine freie Uhrzeit wählen.');

    if (PREVIEW) {
      // In der Vorschau nur die Bestätigung zeigen, nichts speichern
      showConfirmation(previewBooking(fd));
      return;
    }
    const btn = $('#b-submit');
    btn.disabled = true;
    btn.textContent = 'Wird reserviert …';
    try {
      const { booking } = await api('/api/bookings', {
        method: 'POST',
        body: {
          tableId: modal.table.id,
          firstName: fd.firstName,
          lastName: fd.lastName,
          email: fd.email,
          date: fd.date,
          start: fd.start,
          duration: Number(fd.duration),
          guests: Number(fd.guests),
        },
      });
      showConfirmation(booking);
      refresh();
    } catch (err) {
      showError(err.message);
      if (err.status === 409) {
        await loadMonth(modal.date.slice(0, 7), true);
        renderModal();
      }
    } finally {
      btn.disabled = false;
      btn.textContent = state.theme.texts.bookButton;
    }
  });
}

// ------------------------------------------------------------ Vorschau (Design-Editor)

function previewBooking(fd = {}) {
  const t = modal.table || state.tables[0];
  const start = fd.start || state.time;
  return {
    firstName: fd.firstName || 'Erika',
    lastName: fd.lastName || 'Mustermann',
    email: fd.email || 'erika@example.com',
    tableName: t?.name || 'T1',
    date: fd.date || state.date,
    start,
    end: fromMin(toMin(start) + Number(fd.duration || 120)),
    guests: Number(fd.guests || state.guests),
    code: 'TT-VORSCHAU',
  };
}

async function previewView(view) {
  if (view === 'plan') {
    if (!$('#modal').hidden) closeModal();
    return;
  }
  const floorTables = state.tables.filter((tb) => tb.floorId === currentFloor().id);
  const t = floorTables.find((tb) => !isBusyAt(state.avail[tb.id] || [], toMin(state.time))) || floorTables[0];
  if (!t) return;
  if (modal.table?.id !== t.id || !$('#m-confirm').hidden) await openModal(t);
  if (view === 'confirm') showConfirmation(previewBooking());
}

function setupPreview() {
  document.documentElement.classList.add('preview');
  $('#top-nav').hidden = true;
  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.source !== window.parent) return;
    const msg = e.data || {};
    if (msg.type === 'tableturn-theme') {
      try {
        applyBranding(normalizeTheme(msg.theme));
        render();
        if (!$('#m-confirm').hidden && modal.table) showConfirmation(previewBooking());
      } catch {
        /* ungültiger Zwischenstand während der Eingabe */
      }
    } else if (msg.type === 'tableturn-view') previewView(msg.view);
  });
  window.parent.postMessage({ type: 'tableturn-preview-ready' }, location.origin);
}

// ------------------------------------------------------------ Start

async function init() {
  state.config = await api('/api/config');
  try {
    applyBranding((await api('/api/theme')).theme);
  } finally {
    document.documentElement.classList.remove('theme-loading');
  }
  setData(await api('/api/tables'));

  const maxSeats = Math.max(...state.tables.map((t) => t.seats), 1);
  $('#f-guests').innerHTML = Array.from({ length: maxSeats }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('');
  $('#f-guests').value = String(Math.min(2, maxSeats));
  $('#f-date').min = dateStr();
  $('#f-date').max = maxDate();

  setLive(true);
  setLiveTime();
  setStep(2);
  bindEvents();
  await refresh();
  if (PREVIEW) setupPreview();

  // Live-Aktualisierung alle 30 Sekunden
  // (inkl. Grundriss, falls ein Admin ihn inzwischen geändert hat)
  setInterval(async () => {
    if (state.live) setLiveTime();
    try {
      if (!modal.table) setData(await api('/api/tables'));
      await refresh();
    } catch {
      /* nächster Versuch in 30 s */
    }
  }, 30_000);
}

init().catch((err) => {
  document.documentElement.classList.remove('theme-loading');
  document.querySelector('main').insertAdjacentHTML('afterbegin', `<div class="card form-error">Fehler beim Laden: ${esc(err.message)}</div>`);
});
