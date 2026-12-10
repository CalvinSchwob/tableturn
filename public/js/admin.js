import { api, toMin, fromMin, dateStr, addDays, nowMinutes, esc, formatDateLong, formatDateShort, parseDate, isBusyAt } from './util.js';
import { renderFloor } from './floorplan.js';

const $ = (s) => document.querySelector(s);

const S = {
  token: sessionStorage.getItem('tt-admin-token'),
  config: null,
  tables: [],
  tab: 'plan',
  planDate: dateStr(),
  planBookings: [],
  listBookings: [],
  selectedTableId: null,
  editing: null, // aktuell bearbeitete Buchung (null = neu)
};

const eForm = $('#e-form');

// ------------------------------------------------------------ Allgemein

async function call(path, opts = {}) {
  try {
    return await api(path, { ...opts, token: S.token });
  } catch (err) {
    if (err.status === 401) showLogin('Sitzung abgelaufen – bitte erneut anmelden.');
    throw err;
  }
}

let toastTimer;
function toast(msg, type = 'ok') {
  const el = $('#toast');
  el.textContent = msg;
  el.className = `toast ${type}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 3500);
}

const openMin = () => toMin(S.config.open);
const closeMin = () => toMin(S.config.close);
const tableName = (id) => S.tables.find((t) => t.id === id)?.name || '?';

async function loadTables() {
  S.tables = (await api('/api/tables')).tables;
}

// ------------------------------------------------------------ Login

function showLogin(msg = '') {
  S.token = null;
  sessionStorage.removeItem('tt-admin-token');
  $('#app-view').hidden = true;
  $('#logout').hidden = true;
  $('#login-view').hidden = false;
  $('#edit-modal').hidden = true;
  const err = $('#login-error');
  err.textContent = msg;
  err.hidden = !msg;
  $('#login-form').password.focus();
}

async function enterApp() {
  $('#login-view').hidden = true;
  $('#app-view').hidden = false;
  $('#logout').hidden = false;
  await loadTables();
  await switchTab(S.tab);
}

// ------------------------------------------------------------ Tabs

async function switchTab(tab) {
  S.tab = tab;
  for (const b of document.querySelectorAll('.tab')) b.classList.toggle('active', b.dataset.tab === tab);
  for (const p of document.querySelectorAll('.tab-panel')) p.hidden = p.id !== `tab-${tab}`;
  await reloadCurrent();
}

async function reloadCurrent() {
  if (S.tab === 'plan') await loadPlan();
  else if (S.tab === 'list') await loadList();
  else await loadTablesTab();
}

// ------------------------------------------------------------ Belegungsplan (Gantt)

async function loadPlan() {
  $('#plan-date').value = S.planDate;
  const { bookings } = await call(`/api/admin/bookings?from=${S.planDate}&to=${S.planDate}`);
  S.planBookings = bookings;
  renderGantt();
}

function renderGantt() {
  const open = openMin();
  const close = closeMin();
  const total = close - open;
  const pct = (m) => `${(((m - open) / total) * 100).toFixed(3)}%`;
  const isToday = S.planDate === dateStr();
  const now = nowMinutes();

  let grid = '';
  for (let h = open; h <= close; h += 60) grid += `<span class="g-grid" style="left:${pct(h)}"></span>`;
  const nowLine = isToday && now >= open && now <= close ? `<span class="g-now" style="left:${pct(now)}"></span>` : '';

  let html = `<div class="g-row g-head"><div class="g-label">Tisch</div><div class="g-track">`;
  for (let h = open; h <= close; h += 60) html += `<span class="g-hour" style="left:${pct(h)}">${String(h / 60).padStart(2, '0')}:00</span>`;
  html += `</div></div>`;

  for (const t of S.tables) {
    const items = S.planBookings.filter((b) => b.tableId === t.id);
    const busyNow = isToday && isBusyAt(items, now);
    html += `<div class="g-row">
      <div class="g-label"><i class="dot ${busyNow ? 'busy' : 'free'}"></i><b>${esc(t.name)}</b><small>${t.seats} P. · ${esc(t.area || '')}</small></div>
      <div class="g-track" data-table="${t.id}">${grid}${nowLine}`;
    for (const b of items) {
      const a = toMin(b.start);
      const e = toMin(b.end);
      html += `<button type="button" class="g-blk" data-id="${b.id}" style="left:${pct(a)};width:calc(${pct(e)} - ${pct(a)})"
          title="${esc(`${b.start}–${b.end} · ${b.firstName} ${b.lastName} · ${b.guests} Pers. · ${b.email}`)}">
          <b>${esc(b.start)}–${esc(b.end)}</b> ${esc(b.lastName)} (${b.guests})</button>`;
    }
    html += `</div></div>`;
  }
  $('#gantt').innerHTML = html;

  const guests = S.planBookings.reduce((s, b) => s + b.guests, 0);
  $('#plan-summary').innerHTML = `<strong>${esc(formatDateLong(S.planDate))}</strong><span class="muted"> · ${S.planBookings.length} Buchungen · ${guests} Gäste</span>`;
}

function setPlanDate(ds) {
  if (!ds) return;
  S.planDate = ds;
  loadPlan();
}

// ------------------------------------------------------------ Liste

async function loadList() {
  const from = $('#l-from').value;
  const to = $('#l-to').value;
  const q = $('#l-q').value.trim();
  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  if (q) params.set('q', q);
  const { bookings } = await call(`/api/admin/bookings?${params}`);
  S.listBookings = bookings;

  $('#l-body').innerHTML = bookings.length
    ? bookings
        .map(
          (b) => `<tr>
        <td>${esc(formatDateShort(b.date))}</td>
        <td>${esc(b.start)}–${esc(b.end)}</td>
        <td><b>${esc(b.tableName)}</b></td>
        <td>${esc(b.firstName)} ${esc(b.lastName)}</td>
        <td><a href="mailto:${esc(b.email)}">${esc(b.email)}</a></td>
        <td>${b.guests}</td>
        <td><code>${esc(b.code)}</code></td>
        <td class="actions"><button type="button" class="btn ghost small" data-edit="${b.id}">Bearbeiten</button></td>
      </tr>`
        )
        .join('')
    : '<tr><td colspan="8" class="muted center">Keine Buchungen gefunden.</td></tr>';
  $('#l-count').textContent = `${bookings.length} Buchung(en)`;
}

function exportCsv() {
  const head = ['Datum', 'Von', 'Bis', 'Tisch', 'Vorname', 'Nachname', 'E-Mail', 'Personen', 'Code', 'Erstellt'];
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = S.listBookings.map((b) => [b.date, b.start, b.end, b.tableName, b.firstName, b.lastName, b.email, b.guests, b.code, b.createdAt].map(q).join(';'));
  const blob = new Blob(['﻿' + [head.join(';'), ...rows].join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `buchungen-${dateStr()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

// ------------------------------------------------------------ Tische & Grundriss

let todayAvail = {};

async function loadTablesTab() {
  await loadTables();
  todayAvail = (await api(`/api/availability?date=${dateStr()}`)).bookings;
  renderAdminFloor();
  await renderTablePanel();
}

function renderAdminFloor() {
  const now = nowMinutes();
  renderFloor($('#admin-floor'), S.tables, {
    draggable: true,
    getState: (t) => ({
      status: isBusyAt(todayAvail[t.id] || [], now) ? 'busy' : 'free',
      selected: t.id === S.selectedTableId,
      title: `Tisch ${t.name} – ziehen zum Verschieben`,
    }),
    onSelect: (t) => {
      S.selectedTableId = t.id;
      renderAdminFloor();
      renderTablePanel();
    },
    onMove: async (t, x, y) => {
      try {
        const { table } = await call(`/api/admin/tables/${t.id}`, { method: 'PUT', body: { x, y } });
        Object.assign(t, table);
        S.selectedTableId = t.id;
        toast(`Tisch ${t.name} verschoben.`);
      } catch (err) {
        toast(err.message, 'error');
      }
      renderAdminFloor();
      renderTablePanel();
    },
  });
}

async function renderTablePanel() {
  const panel = $('#table-panel');
  const t = S.tables.find((x) => x.id === S.selectedTableId);
  if (!t) {
    const seats = S.tables.reduce((s, x) => s + x.seats, 0);
    const busy = S.tables.filter((x) => isBusyAt(todayAvail[x.id] || [], nowMinutes())).length;
    panel.innerHTML = `<h3>Übersicht</h3>
      <div class="stats">
        <div><b>${S.tables.length}</b><small>Tische</small></div>
        <div><b>${seats}</b><small>Plätze</small></div>
        <div><b>${busy}</b><small>jetzt belegt</small></div>
      </div>
      <p class="muted">Wählen Sie einen Tisch im Grundriss, um Details zu sehen und ihn zu bearbeiten.</p>`;
    return;
  }

  panel.innerHTML = `
    <div class="panel-head"><h3>Tisch ${esc(t.name)}</h3><button type="button" class="icon-btn" id="tp-close" aria-label="Auswahl aufheben">✕</button></div>
    <form id="t-form" class="m-form">
      <div class="row2">
        <label>Name<input name="name" value="${esc(t.name)}" maxlength="20" required></label>
        <label>Bereich<input name="area" value="${esc(t.area || '')}" maxlength="30" list="areas"></label>
      </div>
      <datalist id="areas">${[...new Set(S.tables.map((x) => x.area).filter(Boolean))].map((a) => `<option value="${esc(a)}">`).join('')}</datalist>
      <div class="row2">
        <label>Plätze<input type="number" name="seats" min="1" max="20" value="${t.seats}" required></label>
        <label>Form<select name="shape">
          <option value="round" ${t.shape === 'round' ? 'selected' : ''}>Rund</option>
          <option value="rect" ${t.shape === 'rect' ? 'selected' : ''}>Eckig</option>
        </select></label>
      </div>
      <div class="row2">
        <label>Breite<input type="number" name="w" min="30" max="300" step="5" value="${t.w}"></label>
        <label>Höhe<input type="number" name="h" min="30" max="300" step="5" value="${t.h}" ${t.shape === 'round' ? 'disabled' : ''}></label>
      </div>
      <div class="form-actions">
        <button type="button" class="btn danger" id="t-delete">Löschen</button>
        <span class="grow"></span>
        <button type="submit" class="btn primary">Speichern</button>
      </div>
    </form>
    <h4>Kommende Buchungen</h4>
    <ul class="slots detail" id="t-bookings"><li class="muted">Lädt …</li></ul>
    <button type="button" class="btn ghost small block" id="t-new">+ Buchung für ${esc(t.name)}</button>`;

  const tf = $('#t-form');
  tf.shape.addEventListener('change', () => (tf.h.disabled = tf.shape.value === 'round'));
  $('#tp-close').addEventListener('click', () => {
    S.selectedTableId = null;
    renderAdminFloor();
    renderTablePanel();
  });
  $('#t-new').addEventListener('click', () => openEdit(null, { tableId: t.id, date: dateStr() }));
  tf.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(tf));
    try {
      const { table } = await call(`/api/admin/tables/${t.id}`, {
        method: 'PUT',
        body: { name: fd.name, area: fd.area, seats: Number(fd.seats), shape: fd.shape, w: Number(fd.w), ...(fd.h ? { h: Number(fd.h) } : {}) },
      });
      Object.assign(t, table);
      toast(`Tisch ${t.name} gespeichert.`);
      renderAdminFloor();
      renderTablePanel();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  $('#t-delete').addEventListener('click', async () => {
    if (!confirm(`Tisch ${t.name} wirklich löschen?`)) return;
    try {
      await call(`/api/admin/tables/${t.id}`, { method: 'DELETE' });
      S.tables = S.tables.filter((x) => x.id !== t.id);
      S.selectedTableId = null;
      toast(`Tisch ${t.name} gelöscht.`);
      renderAdminFloor();
      renderTablePanel();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  const { bookings } = await call(`/api/admin/bookings?from=${dateStr()}&tableId=${t.id}`);
  const list = $('#t-bookings');
  if (!list) return;
  list.innerHTML = bookings.length
    ? bookings
        .slice(0, 10)
        .map(
          (b) => `<li><button type="button" class="linkish" data-edit="${b.id}">
            <span><b>${esc(formatDateShort(b.date))}</b> ${esc(b.start)}–${esc(b.end)}</span>
            <span>${esc(b.firstName)} ${esc(b.lastName)} · ${b.guests} P.</span></button></li>`
        )
        .join('') + (bookings.length > 10 ? `<li class="muted">… und ${bookings.length - 10} weitere</li>` : '')
    : '<li class="muted">Keine kommenden Buchungen.</li>';
  S.panelBookings = bookings;
}

async function addTable() {
  try {
    const { table } = await call('/api/admin/tables', { method: 'POST', body: {} });
    S.tables.push(table);
    S.selectedTableId = table.id;
    toast(`Tisch ${table.name} angelegt – zum Platzieren verschieben.`);
    renderAdminFloor();
    renderTablePanel();
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ------------------------------------------------------------ Buchung bearbeiten

function openEdit(booking, defaults = {}) {
  S.editing = booking;
  const b = booking || {
    tableId: S.tables[0]?.id,
    date: S.planDate,
    start: '18:00',
    end: '20:00',
    guests: 2,
    firstName: '',
    lastName: '',
    email: '',
    ...defaults,
  };
  eForm.tableId.innerHTML = S.tables.map((t) => `<option value="${t.id}">${esc(t.name)} (${t.seats} P. · ${esc(t.area || '')})</option>`).join('');
  for (const k of ['tableId', 'date', 'start', 'end', 'guests', 'firstName', 'lastName', 'email']) eForm[k].value = b[k] ?? '';
  eForm.start.min = eForm.end.min = S.config.open;
  eForm.start.max = eForm.end.max = S.config.close;

  $('#e-title').textContent = booking ? 'Buchung bearbeiten' : 'Neue Buchung';
  $('#e-sub').innerHTML = booking
    ? `Code <code>${esc(booking.code)}</code> · erstellt ${esc(new Date(booking.createdAt).toLocaleString('de-DE'))}${booking.updatedAt ? ` · geändert ${esc(new Date(booking.updatedAt).toLocaleString('de-DE'))}` : ''}`
    : 'Wird direkt im System angelegt.';
  $('#e-delete').hidden = !booking;
  showEditError('');
  $('#edit-modal').hidden = false;
  (booking ? eForm.start : eForm.firstName).focus();
}

function closeEdit() {
  $('#edit-modal').hidden = true;
  S.editing = null;
}

function showEditError(msg) {
  const el = $('#e-error');
  el.textContent = msg;
  el.hidden = !msg;
}

const findBooking = (id) =>
  [...S.planBookings, ...S.listBookings, ...(S.panelBookings || [])].find((b) => b.id === id);

// ------------------------------------------------------------ Events

function bindEvents() {
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const { token } = await api('/api/admin/login', { method: 'POST', body: { password: e.target.password.value } });
      S.token = token;
      sessionStorage.setItem('tt-admin-token', token);
      e.target.reset();
      await enterApp();
    } catch (err) {
      const el = $('#login-error');
      el.textContent = err.message;
      el.hidden = false;
    }
  });

  $('#logout').addEventListener('click', async () => {
    await call('/api/admin/logout', { method: 'POST' }).catch(() => {});
    showLogin();
  });

  for (const b of document.querySelectorAll('.tab')) b.addEventListener('click', () => switchTab(b.dataset.tab));

  // Plan
  $('#plan-date').addEventListener('change', (e) => setPlanDate(e.target.value));
  $('#day-prev').addEventListener('click', () => setPlanDate(dateStr(addDays(parseDate(S.planDate), -1))));
  $('#day-next').addEventListener('click', () => setPlanDate(dateStr(addDays(parseDate(S.planDate), 1))));
  $('#day-today').addEventListener('click', () => setPlanDate(dateStr()));
  $('#new-booking').addEventListener('click', () => openEdit(null));
  $('#gantt').addEventListener('click', (e) => {
    const blk = e.target.closest('.g-blk');
    if (blk) return openEdit(findBooking(blk.dataset.id));
    const track = e.target.closest('.g-track[data-table]');
    if (!track) return;
    const r = track.getBoundingClientRect();
    const m = openMin() + ((e.clientX - r.left) / r.width) * (closeMin() - openMin());
    const start = Math.min(closeMin() - 60, Math.floor(m / 30) * 30);
    const end = Math.min(closeMin(), start + 120);
    openEdit(null, { tableId: track.dataset.table, date: S.planDate, start: fromMin(start), end: fromMin(end) });
  });

  // Liste
  let debounce;
  $('#l-from').addEventListener('change', loadList);
  $('#l-to').addEventListener('change', loadList);
  $('#l-q').addEventListener('input', () => {
    clearTimeout(debounce);
    debounce = setTimeout(loadList, 250);
  });
  $('#l-csv').addEventListener('click', exportCsv);
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-edit]');
    if (btn) openEdit(findBooking(btn.dataset.edit));
  });

  // Tische
  $('#add-table').addEventListener('click', addTable);

  // Bearbeiten-Dialog
  $('#edit-modal').addEventListener('click', (e) => {
    if (e.target.id === 'edit-modal' || e.target.closest('[data-close]')) closeEdit();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#edit-modal').hidden) closeEdit();
  });
  eForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showEditError('');
    const fd = Object.fromEntries(new FormData(eForm));
    const body = { ...fd, guests: Number(fd.guests) };
    try {
      if (S.editing) await call(`/api/admin/bookings/${S.editing.id}`, { method: 'PUT', body });
      else await call('/api/admin/bookings', { method: 'POST', body });
      toast(S.editing ? 'Buchung gespeichert.' : 'Buchung angelegt.');
      closeEdit();
      await reloadCurrent();
    } catch (err) {
      showEditError(err.message);
    }
  });
  $('#e-delete').addEventListener('click', async () => {
    const b = S.editing;
    if (!b || !confirm(`Buchung von ${b.firstName} ${b.lastName} (${b.date}, ${b.start}) wirklich löschen?`)) return;
    try {
      await call(`/api/admin/bookings/${b.id}`, { method: 'DELETE' });
      toast('Buchung gelöscht.');
      closeEdit();
      await reloadCurrent();
    } catch (err) {
      showEditError(err.message);
    }
  });
}

// ------------------------------------------------------------ Start

async function init() {
  S.config = await api('/api/config');
  $('#restaurant-name').textContent = S.config.restaurant;
  $('#l-from').value = dateStr();
  bindEvents();

  if (S.token) {
    try {
      await enterApp();
    } catch {
      /* showLogin wurde bei 401 bereits aufgerufen */
    }
  } else showLogin();

  // Belegungsplan regelmäßig aktualisieren (neue Online-Buchungen)
  setInterval(() => {
    if (S.token && $('#edit-modal').hidden && S.tab === 'plan') loadPlan().catch(() => {});
  }, 30_000);
}

init();
