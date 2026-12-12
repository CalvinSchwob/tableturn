import { api, toMin, fromMin, dateStr, addDays, nowMinutes, esc, formatDateLong, formatDateShort, parseDate, isBusyAt, tenantSlug, withTenant } from './util.js';
import { createEditor } from './editor.js';
import { createDesignEditor } from './design.js';
import { createMenuEditor } from './menu-admin.js';
import { createKitchen } from './kitchen.js';
import { createSettingsEditor } from './settings-admin.js';
import { createDatabasePanel } from './database-admin.js';
import { createMetrics } from './metrics-admin.js';
import { createTeamEditor } from './team-admin.js';
import { createLog } from './log-admin.js';
import { createScanner } from './scan-admin.js';
import { TAB_PERMISSIONS } from './permissions.js';
import { dayHours, rangesLabel } from './settings.js';
import { formatPrice, orderCount, orderSummary, orderListHtml, orderBreakdown, offerStatus } from './menu.js';

const $ = (s) => document.querySelector(s);

// Anmeldung gilt pro Firma (Kürzel aus ?r=…) und pro Browser-Tab
const TOKEN_KEY = `tt-admin-token:${tenantSlug()}`;

// Support-Zugriff aus der Plattform: Token kommt im URL-Fragment (#support=…), wird nie an den Server geschickt
// und sofort aus der Adresszeile entfernt
{
  const support = new URLSearchParams(location.hash.slice(1)).get('support');
  if (support) {
    sessionStorage.setItem(TOKEN_KEY, support);
    history.replaceState(null, '', location.pathname + location.search);
  }
}

const S = {
  token: sessionStorage.getItem(TOKEN_KEY),
  me: null, // { slug, name, support, mustChangePassword, user: { id, username, name, owner }, permissions }
  perms: new Set(), // Rechte des angemeldeten Kontos (Server prüft selbst, hier nur für die Anzeige)
  config: null,
  tables: [],
  floors: [],
  tab: 'plan',
  planDate: dateStr(),
  planBookings: [],
  listBookings: [],
  editing: null, // aktuell bearbeitete Buchung (null = neu)
};

const eForm = $('#e-form');
const can = (k) => S.perms.has(k);
const tabAllowed = (tab) => (TAB_PERMISSIONS[tab] || []).some(can);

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
function toast(msg, type = 'ok', ms = 3500) {
  const el = $('#toast');
  el.textContent = msg;
  el.className = `toast ${type}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), ms);
}

const planHours = () => dayHours(S.config.settings, S.planDate);
// Achse = Öffnungszeiten des Tages, erweitert um Buchungen außerhalb (z. B. nach geänderten Zeiten)
const openMin = () => Math.min(toMin(planHours().open), ...(S.planBookings || []).map((b) => toMin(b.start)));
const closeMin = () => Math.max(toMin(planHours().close), ...(S.planBookings || []).map((b) => toMin(b.end)));
const floorName = (id) => S.floors.find((f) => f.id === id)?.name || '';
const floorOf = (tableId) => floorName(S.tables.find((t) => t.id === tableId)?.floorId);

// Tische in Stockwerks-Reihenfolge; _prevFloor markiert den Wechsel zum nächsten Stockwerk
function tablesByFloor() {
  const order = new Map(S.floors.map((f, i) => [f.id, i]));
  const sorted = [...S.tables].sort((a, b) => (order.get(a.floorId) ?? 99) - (order.get(b.floorId) ?? 99));
  return sorted.map((t, i) => ({ ...t, _prevFloor: sorted[i - 1]?.floorId }));
}

async function loadTables() {
  ({ tables: S.tables, floors: S.floors } = await api('/api/tables'));
}

// ------------------------------------------------------------ Login

function showLogin(msg = '') {
  S.token = null;
  S.me = null;
  S.perms = new Set();
  sessionStorage.removeItem(TOKEN_KEY);
  $('#user-name').hidden = true;
  $('#app-view').hidden = true;
  $('#logout').hidden = true;
  $('#change-pw').hidden = true;
  $('#support-banner').hidden = true;
  $('#pw-modal').hidden = true;
  $('#login-view').hidden = false;
  $('#edit-modal').hidden = true;
  const err = $('#login-error');
  err.textContent = msg;
  err.hidden = !msg;
  $('#login-form').password.focus();
}

async function enterApp() {
  // Wer bin ich? (Firma, Support-Zugriff, muss das Startpasswort noch geändert werden?)
  S.me = await call('/api/admin/me');
  S.perms = new Set(S.me.permissions);
  $('#restaurant-name').textContent = S.me.name;
  $('#user-name').textContent = S.me.user.owner ? 'Hauptzugang (admin)' : `${S.me.user.name} (${S.me.user.username})`;
  $('#user-name').hidden = S.me.support;
  $('#support-banner').hidden = !S.me.support;
  $('#support-name').textContent = `${S.me.name} (${S.me.slug})`;
  $('#change-pw').hidden = S.me.support;
  $('#logout').hidden = false;
  if (S.me.mustChangePassword) {
    $('#login-view').hidden = true;
    return openPasswordDialog({ forced: true });
  }
  $('#login-view').hidden = true;
  $('#app-view').hidden = false;
  $('#logout').hidden = false;
  await loadTables();
  // Nur Reiter zeigen, für die das Konto Rechte hat
  for (const b of document.querySelectorAll('.tab')) b.hidden = !tabAllowed(b.dataset.tab) || (SCAN_ONLY && b.dataset.tab !== 'scan');
  $('.tabs').hidden = SCAN_ONLY;
  const first = [...document.querySelectorAll('.tab')].find((b) => !b.hidden)?.dataset.tab;
  $('#no-access').hidden = !!first;
  $('#new-booking').hidden = !can('bookings.edit');
  if (!first) {
    for (const p of document.querySelectorAll('.tab-panel')) p.hidden = true;
    return;
  }
  await switchTab(SCAN_ONLY ? first : tabAllowed(S.tab) ? S.tab : first);
}

// ------------------------------------------------------------ Tabs

async function switchTab(tab) {
  if (tab !== 'scan') scanner?.stop(); // Kamera nur im Reiter Scanner
  S.tab = tab;
  for (const b of document.querySelectorAll('.tab')) b.classList.toggle('active', b.dataset.tab === tab);
  for (const p of document.querySelectorAll('.tab-panel')) p.hidden = p.id !== `tab-${tab}`;
  await reloadCurrent();
}

async function reloadCurrent() {
  if (S.tab === 'plan') await loadPlan();
  else if (S.tab === 'list') await loadList();
  else if (S.tab === 'design') await design.load();
  else if (S.tab === 'menu') await menuEditor.load();
  else if (S.tab === 'kitchen') await kitchen.load(() => S.tables);
  else if (S.tab === 'settings') {
    // Einstellungen und Datenbank-Server sind getrennte Rechte
    for (const el of [$('#st-form'), $('.st-toolbar')]) el.hidden = !can('settings.edit');
    $('#st-db').hidden = !can('database.manage');
    await Promise.all([can('settings.edit') && settingsEditor.load(), can('database.manage') && dbPanel.load()]);
  } else if (S.tab === 'team') await team.load();
  else if (S.tab === 'log') await log.load();
  else if (S.tab === 'scan') await scanner.load();
  else if (S.tab === 'stats') await metrics.load();
  else await editor.load();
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

  const hourMarks = [];
  for (let h = Math.ceil(open / 60) * 60; h <= close; h += 60) hourMarks.push(h);
  let grid = '';
  for (const h of hourMarks) grid += `<span class="g-grid" style="left:${pct(h)}"></span>`;
  // Pausen zwischen den Zeitfenstern (z. B. Mittagspause) schraffiert
  const ranges = planHours().ranges;
  for (let k = 1; k < ranges.length; k++) {
    const a = toMin(ranges[k - 1].close);
    const b = toMin(ranges[k].open);
    grid += `<span class="g-pause" style="left:${pct(a)};width:calc(${pct(b)} - ${pct(a)})" title="Geschlossen ${ranges[k - 1].close}–${ranges[k].open} Uhr"></span>`;
  }
  const nowLine = isToday && now >= open && now <= close ? `<span class="g-now" style="left:${pct(now)}"></span>` : '';

  let html = `<div class="g-row g-head"><div class="g-label">Tisch</div><div class="g-track">`;
  for (const h of hourMarks) html += `<span class="g-hour" style="left:${pct(h)}">${String(h / 60).padStart(2, '0')}:00</span>`;
  html += `</div></div>`;

  // Tische nach Stockwerken gruppiert (Reihenfolge wie im Editor)
  const multi = S.floors.length > 1;
  for (const t of tablesByFloor()) {
    if (multi && t.floorId !== t._prevFloor) {
      html += `<div class="g-row g-floor"><div class="g-label">${esc(floorName(t.floorId))}</div><div></div></div>`;
    }
    const items = S.planBookings.filter((b) => b.tableId === t.id);
    const busyNow = isToday && isBusyAt(items, now);
    html += `<div class="g-row">
      <div class="g-label"><i class="dot ${busyNow ? 'busy' : 'free'}"></i><b>${esc(t.name)}</b><small>${t.seats} P. · ${esc(t.area || '')}</small></div>
      <div class="g-track" data-table="${t.id}">${grid}${nowLine}`;
    for (const b of items) {
      const a = toMin(b.start);
      const e = toMin(b.end);
      html += `<button type="button" class="g-blk" data-id="${b.id}" style="left:${pct(a)};width:calc(${pct(e)} - ${pct(a)})"
          title="${esc(`${b.start}–${b.end} · ${b.firstName} ${b.lastName} · ${b.guests} Pers. · ${b.email}\nZiehen: verschieben · Ränder ziehen: Dauer ändern · Klick: bearbeiten`)}">
          <span class="g-rs l" aria-hidden="true"></span><span class="g-rs r" aria-hidden="true"></span><b>${esc(b.start)}–${esc(b.end)}</b> ${esc(b.lastName)} (${b.guests})${b.order ? ` <span class="g-order" title="${esc(orderSummary(b.order))}">🍽 ${orderCount(b.order)}</span>` : ''}</button>`;
    }
    html += `</div></div>`;
  }
  $('#gantt').innerHTML = html;

  const guests = S.planBookings.reduce((s, b) => s + b.guests, 0);
  const h = planHours();
  $('#plan-summary').innerHTML = `<strong>${esc(formatDateLong(S.planDate))}</strong>${h.closed ? ` <span class="pill pill-off">geschlossen · ${esc(h.reason)}</span>` : ''}<span class="muted"> · ${esc(rangesLabel(h.ranges))} · ${S.planBookings.length} Buchungen · ${guests} Gäste</span>`;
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
        <td><b>${esc(b.tableName)}</b>${S.floors.length > 1 ? `<br><small class="muted">${esc(floorOf(b.tableId))}</small>` : ''}</td>
        <td>${esc(b.firstName)} ${esc(b.lastName)}</td>
        <td><a href="mailto:${esc(b.email)}">${esc(b.email)}</a></td>
        <td>${b.guests}</td>
        <td><code>${esc(b.code)}</code></td>
        <td>${b.order ? `<button type="button" class="pill pill-btn" data-edit="${b.id}" title="${esc(orderSummary(b.order))}">🍽 ${formatPrice(b.order.total)}</button><br><small class="muted">${orderBreakdown(b.order)}${b.order.note ? ' · mit Anmerkung' : ''}</small>` : '<span class="muted">–</span>'}</td>
        <td class="actions"><button type="button" class="btn ghost small" data-edit="${b.id}">Bearbeiten</button></td>
      </tr>`
        )
        .join('')
    : '<tr><td colspan="9" class="muted center">Keine Buchungen gefunden.</td></tr>';
  $('#l-count').textContent = `${bookings.length} Buchung(en)`;
}

function exportCsv() {
  const head = ['Datum', 'Von', 'Bis', 'Tisch', 'Stockwerk', 'Vorname', 'Nachname', 'E-Mail', 'Personen', 'Code', 'Vorbestellung', 'Anmerkung', 'Summe (EUR)', 'Erstellt'];
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = S.listBookings.map((b) => [b.date, b.start, b.end, b.tableName, floorOf(b.tableId), b.firstName, b.lastName, b.email, b.guests, b.code, orderSummary(b.order), b.order?.note || '', b.order ? (b.order.total / 100).toFixed(2).replace('.', ',') : '', b.createdAt].map(q).join(';'));
  const blob = new Blob(['﻿' + [head.join(';'), ...rows].join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `buchungen-${dateStr()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

// ------------------------------------------------------------ Grundriss-Editor

let editor;
let design;
let menuEditor;
let settingsEditor;
let dbPanel; // Datenbank-Server des Restaurants (Reiter „Einstellungen“)
let kitchen;
let metrics;
let team; // Mitarbeiter und Rollen (team-admin.js)
let log; // Protokoll (log-admin.js)
let scanner; // Scanner für Buchungscodes (scan-admin.js)
// admin.html?view=scan: nur der Scanner, z. B. für ein Gerät am Einlass
const SCAN_ONLY = new URLSearchParams(location.search).get('view') === 'scan';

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
  const opt = (t) => `<option value="${t.id}">${esc(t.name)} (${t.seats} P. · ${esc(t.area || '')})</option>`;
  eForm.tableId.innerHTML =
    S.floors.length > 1
      ? S.floors
          .map((f) => `<optgroup label="${esc(f.name)}">${S.tables.filter((t) => t.floorId === f.id).map(opt).join('')}</optgroup>`)
          .join('')
      : S.tables.map(opt).join('');
  for (const k of ['tableId', 'date', 'start', 'end', 'guests', 'firstName', 'lastName', 'email']) eForm[k].value = b[k] ?? '';
  // ohne Recht „Buchungen ändern“ nur ansehen
  const readOnly = !can('bookings.edit');
  for (const el of eForm.querySelectorAll('input, select')) el.disabled = readOnly;
  eForm.querySelector('[type=submit]').hidden = readOnly;
  setEditHours();

  $('#e-title').textContent = booking ? 'Buchung bearbeiten' : 'Neue Buchung';
  $('#e-sub').innerHTML = booking
    ? `Code <code>${esc(booking.code)}</code> · erstellt ${esc(new Date(booking.createdAt).toLocaleString('de-DE'))}${booking.updatedAt ? ` · geändert ${esc(new Date(booking.updatedAt).toLocaleString('de-DE'))}` : ''}`
    : 'Wird direkt im System angelegt.';
  $('#e-delete').hidden = !booking || !can('bookings.delete');
  $('#e-order').innerHTML = booking?.order
    ? `<div class="e-order">
        <div class="cart-head"><b>🍽 Vorbestellung</b><span class="muted small">fertig zur Ankunft um ${esc(booking.start)} Uhr</span></div>
        ${orderListHtml(booking.order.items)}
        ${booking.order.note ? `<p class="k-note">📝 ${esc(booking.order.note)}</p>` : ''}
        <div class="cart-total"><span>${orderBreakdown(booking.order)} · zahlbar vor Ort</span><b>${formatPrice(booking.order.total)}</b></div>
      </div>`
    : '';
  if (!booking && !readOnly) {
    // Neue Buchung (z. B. telefonisch): Vorbestellung direkt miterfassen
    S.newOrder = { items: new Map(), note: '', menu: null };
    call('/api/menu')
      .then(({ menu }) => {
        if (S.editing || $('#edit-modal').hidden) return;
        S.newOrder.menu = menu;
        renderNewOrder();
      })
      .catch(() => ($('#e-order').innerHTML = '<p class="muted small">Speisekarte konnte nicht geladen werden.</p>'));
  }
  showEditError('');
  $('#edit-modal').hidden = false;
  if (!readOnly) (booking ? eForm.start : eForm.firstName).focus();
}

/** Bestellformular für neue Buchungen. Admins dürfen auch außerhalb der Angebotszeit eintragen – Hinweis statt Sperre. */
function renderNewOrder() {
  const { menu, items, note } = S.newOrder;
  if (!menu?.items.length) return ($('#e-order').innerHTML = '');
  const hint = (it) => (it.soldOut ? 'ausverkauft' : offerStatus(it, eForm.date.value, eForm.start.value).ok ? '' : `nicht im Angebot zu dieser Zeit`);
  const lines = [...items].map(([id, qty]) => {
    const it = menu.items.find((i) => i.id === id);
    return { id, name: it.name, price: it.price, qty, kind: menu.categories.find((c) => c.id === it.categoryId)?.kind, warn: hint(it) };
  });
  const total = lines.reduce((sum, l) => sum + l.price * l.qty, 0);
  const order = { items: lines };
  $('#e-order').innerHTML = `<div class="e-order">
      <div class="cart-head"><b>🍽 Vorbestellung</b><span class="muted small">optional · fertig zur Ankunft</span></div>
      <div class="ed-toolbar">
        <select id="e-dish" class="grow" aria-label="Gericht oder Getränk">
          <option value="">Gericht oder Getränk wählen …</option>
          ${menu.categories
            .map((c) => {
              const opts = menu.items.filter((i) => i.categoryId === c.id);
              return opts.length
                ? `<optgroup label="${esc(c.name)}">${opts.map((i) => `<option value="${esc(i.id)}">${esc(i.name)} – ${formatPrice(i.price)}${hint(i) ? ` (${hint(i)})` : ''}</option>`).join('')}</optgroup>`
                : '';
            })
            .join('')}
        </select>
        <button type="button" class="btn ghost small" data-order="add">Hinzufügen</button>
      </div>
      ${lines.length
        ? `${orderListHtml(lines, (l) => `<span class="qty mini"><button type="button" data-order="dec" data-id="${esc(l.id)}" aria-label="${esc(l.name)}: eins weniger">−</button><b>${l.qty}</b><button type="button" data-order="inc" data-id="${esc(l.id)}" aria-label="${esc(l.name)}: eins mehr">+</button></span>`)}
          <div class="cart-total"><span>${orderBreakdown(order)} · zahlbar vor Ort</span><b>${formatPrice(total)}</b></div>`
        : ''}
      <label>Anmerkungen zur Bestellung<textarea id="e-order-note" rows="2" maxlength="300" placeholder="z. B. ohne Zwiebeln, Steak medium">${esc(note)}</textarea></label>
    </div>`;
}

function changeNewOrder(id, delta) {
  const qty = Math.max(0, Math.min(50, (S.newOrder.items.get(id) || 0) + delta));
  if (qty) S.newOrder.items.set(id, qty);
  else S.newOrder.items.delete(id);
  renderNewOrder();
}

/** Erlaubte Zeiten im Bearbeiten-Dialog = Öffnungszeiten des gewählten Tages. */
function setEditHours() {
  const h = dayHours(S.config.settings, eForm.date.value || S.planDate);
  eForm.start.min = eForm.end.min = h.open;
  eForm.start.max = eForm.end.max = h.close;
  $('#e-closed').hidden = !h.closed;
  $('#e-closed').textContent = `Hinweis: An diesem Tag ist geschlossen (${h.reason}). Admins können trotzdem buchen, z. B. für eine geschlossene Gesellschaft.`;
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
  [...S.planBookings, ...S.listBookings].find((b) => b.id === id);

// ------------------------------------------------------------ Events

function bindEvents() {
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const { token } = await api('/api/admin/login', { method: 'POST', body: { username: e.target.username.value.trim(), password: e.target.password.value } });
      S.token = token;
      sessionStorage.setItem(TOKEN_KEY, token);
      e.target.reset();
      await enterApp();
    } catch (err) {
      const el = $('#login-error');
      el.textContent = err.message;
      el.hidden = false;
    }
  });

  $('#logout').addEventListener('click', async () => {
    if (editor.isDirty() && !confirm('Der Grundriss hat ungespeicherte Änderungen. Trotzdem abmelden und verwerfen?')) return;
    if (design.isDirty() && !confirm('Das Design hat ungespeicherte Änderungen. Trotzdem abmelden und verwerfen?')) return;
    if (menuEditor.isDirty() && !confirm('Die Speisekarte hat ungespeicherte Änderungen. Trotzdem abmelden und verwerfen?')) return;
    if (settingsEditor.isDirty() && !confirm('Die Einstellungen haben ungespeicherte Änderungen. Trotzdem abmelden und verwerfen?')) return;
    design.discardSilently();
    menuEditor.discardSilently();
    settingsEditor.discardSilently();
    editor.discardSilently();
    await call('/api/admin/logout', { method: 'POST' }).catch(() => {});
    showLogin();
  });

  for (const b of document.querySelectorAll('.tab')) b.addEventListener('click', () => switchTab(b.dataset.tab));

  // Passwort ändern
  $('#change-pw').addEventListener('click', () => openPasswordDialog());
  $('#pw-close').addEventListener('click', () => ($('#pw-modal').hidden = true));
  $('#pw-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const err = $('#pw-error');
    err.hidden = true;
    if (f.next.value !== f.repeat.value) {
      err.textContent = 'Die beiden neuen Passwörter stimmen nicht überein.';
      err.hidden = false;
      return;
    }
    try {
      const { token } = await call('/api/admin/password', { method: 'PUT', body: { current: f.current.value, next: f.next.value } });
      S.token = token;
      sessionStorage.setItem(TOKEN_KEY, token);
      f.reset();
      $('#pw-modal').hidden = true;
      toast('Passwort geändert – andere angemeldete Geräte wurden abgemeldet.');
      if (S.me?.mustChangePassword) await enterApp();
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
    }
  });

  // Support-Zugriff beenden: Sitzung abmelden und Tab schließen (wurde aus der Plattform geöffnet)
  $('#support-end').addEventListener('click', async () => {
    await call('/api/admin/logout', { method: 'POST' }).catch(() => {});
    showLogin();
    window.close();
  });

  // Plan
  $('#plan-date').addEventListener('change', (e) => setPlanDate(e.target.value));
  $('#day-prev').addEventListener('click', () => setPlanDate(dateStr(addDays(parseDate(S.planDate), -1))));
  $('#day-next').addEventListener('click', () => setPlanDate(dateStr(addDays(parseDate(S.planDate), 1))));
  $('#day-today').addEventListener('click', () => setPlanDate(dateStr()));
  $('#new-booking').addEventListener('click', () => openEdit(null));
  // Buchungen per Drag & Drop verschieben (auch auf einen anderen Tisch), an den Rändern die Dauer ändern.
  // Gesendet werden nur Tisch, Start und Ende – der Server übernimmt alle übrigen Daten der Buchung.
  const SNAP = 15; // Minuten-Raster beim Ziehen
  const MIN_LEN = 30; // kürzeste Dauer beim Ziehen am Rand (kürzere Buchungen werden nicht weiter verkürzt)
  let drag = null;
  let dragged = false; // unterdrückt den Klick (Dialog/neue Buchung) direkt nach einem Ziehen
  $('#gantt').addEventListener('pointerdown', (e) => {
    dragged = false;
    const blk = e.target.closest('.g-blk');
    if (!blk || e.button !== 0 || !can('bookings.edit')) return;
    const b = findBooking(blk.dataset.id);
    // Modus nach Position: Randzone (max. 10 px, bei kurzen Blöcken je ein Drittel) = Dauer ändern, Mitte = verschieben
    const br = blk.getBoundingClientRect();
    const off = e.clientX - br.left;
    const edge = Math.min(10, br.width / 3);
    drag = {
      blk, b, x: e.clientX, y: e.clientY, moved: false,
      mode: off >= br.width - edge ? 'r' : off <= edge ? 'l' : 'move',
      w: blk.parentElement.getBoundingClientRect().width, open: openMin(), close: closeMin(),
      start: toMin(b.start), end: toMin(b.end), tableId: b.tableId,
    };
    blk.setPointerCapture(e.pointerId);
  });
  $('#gantt').addEventListener('pointermove', (e) => {
    const d = drag;
    if (!d || (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4)) return;
    d.moved = true;
    d.blk.classList.add('dragging');
    const dm = Math.round((((e.clientX - d.x) / d.w) * (d.close - d.open)) / SNAP) * SNAP;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    let s = toMin(d.b.start);
    let en = toMin(d.b.end);
    if (d.mode === 'move') {
      s = clamp(s + dm, d.open, d.close - (en - s));
      en = s + (toMin(d.b.end) - toMin(d.b.start));
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('.g-track[data-table]');
      if (over && over !== d.blk.parentElement) over.append(d.blk);
      d.tableId = d.blk.parentElement.dataset.table;
    } else if (d.mode === 'l') s = clamp(s + dm, d.open, en - MIN_LEN);
    else en = clamp(en + dm, s + MIN_LEN, d.close);
    d.start = s;
    d.end = en;
    const pct = (m) => `${(((m - d.open) / (d.close - d.open)) * 100).toFixed(3)}%`;
    d.blk.style.left = pct(s);
    d.blk.style.width = `calc(${pct(en)} - ${pct(s)})`;
    d.blk.querySelector('b').textContent = `${fromMin(s)}–${fromMin(en)}`;
  });
  const endDrag = async () => {
    const d = drag;
    drag = null;
    if (!d?.moved) return;
    dragged = true;
    const { b } = d;
    if (d.start === toMin(b.start) && d.end === toMin(b.end) && d.tableId === b.tableId) return d.blk.classList.remove('dragging');
    try {
      await call(`/api/admin/bookings/${b.id}`, { method: 'PUT', body: { tableId: d.tableId, start: fromMin(d.start), end: fromMin(d.end) } });
      toast(d.mode === 'move' ? `Buchung ${b.lastName} verschoben.` : `Dauer geändert: ${fromMin(d.start)}–${fromMin(d.end)} Uhr.`);
    } catch (err) {
      toast(err.message, 'error', 6000); // z. B. Überschneidung oder zu wenige Plätze – Plan zeigt wieder den alten Stand
    }
    await loadPlan();
  };
  $('#gantt').addEventListener('pointerup', endDrag);
  $('#gantt').addEventListener('pointercancel', endDrag);
  $('#gantt').addEventListener('click', (e) => {
    if (dragged) return (dragged = false);
    const blk = e.target.closest('.g-blk');
    if (blk) return openEdit(findBooking(blk.dataset.id));
    const track = e.target.closest('.g-track[data-table]');
    if (!track || !can('bookings.edit')) return;
    const r = track.getBoundingClientRect();
    const m = openMin() + ((e.clientX - r.left) / r.width) * (closeMin() - openMin());
    // Zeitfenster an der Klickposition (in einer Pause: das nächste danach, sonst das letzte)
    const ranges = planHours().ranges.map((x) => [toMin(x.open), toMin(x.close)]);
    const [open, close] = ranges.find(([, c]) => m < c) || ranges.at(-1);
    const dur = S.config.settings.booking.defaultDuration;
    const start = Math.max(open, Math.min(close - 60, Math.floor(m / 30) * 30));
    const end = Math.min(close, start + dur);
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
    if (!S.editing && S.newOrder && (S.newOrder.items.size || S.newOrder.note.trim())) {
      body.order = { items: [...S.newOrder.items].map(([itemId, qty]) => ({ itemId, qty })), note: S.newOrder.note };
    }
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
  $('#e-order').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-order]');
    if (!btn || S.editing) return;
    if (btn.dataset.order === 'add') {
      const id = $('#e-dish').value;
      if (!id) return $('#e-dish').focus();
      changeNewOrder(id, 1);
      $('#e-dish').focus();
    } else changeNewOrder(btn.dataset.id, btn.dataset.order === 'inc' ? 1 : -1);
  });
  $('#e-order').addEventListener('input', (e) => {
    if (e.target.id === 'e-order-note') S.newOrder.note = e.target.value;
  });
  // Hinweise „nicht im Angebot“ an Datum/Uhrzeit anpassen
  eForm.addEventListener('change', (e) => {
    if (e.target === eForm.date) setEditHours();
    if (!S.editing && S.newOrder?.menu && (e.target === eForm.date || e.target === eForm.start)) renderNewOrder();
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

/** Firma existiert nicht (falsches Kürzel in ?r=…): nur Hinweis anzeigen. */
function showFatal(msg) {
  $('#login-view').hidden = true;
  $('#app-view').hidden = true;
  document.querySelector('main').insertAdjacentHTML('afterbegin', `<div class="card form-error">${esc(msg)} Bitte den Link prüfen.</div>`);
}

/** Dialog „Passwort ändern“. forced = nach Anlage/Reset: nicht schließbar, App erst danach nutzbar. */
function openPasswordDialog({ forced = false } = {}) {
  $('#pw-form').reset();
  $('#pw-error').hidden = true;
  $('#pw-close').hidden = forced;
  $('#pw-sub').textContent = forced
    ? `Sie sind mit einem Startpasswort ${S.me?.user?.owner === false ? 'Ihrer Restaurantleitung' : 'von tableturn'} angemeldet. Bitte legen Sie jetzt Ihr eigenes Passwort fest.`
    : 'Danach werden alle anderen angemeldeten Geräte abgemeldet.';
  $('#pw-modal').hidden = false;
  $('#pw-form').current.focus();
}

// ------------------------------------------------------------ Start

async function init() {
  // Links zwischen Buchungsseite und Admin-Panel behalten die Firma (?r=…)
  $('#booking-link').href = withTenant('./');
  $('#admin-home').href = withTenant('admin.html');
  try {
    // mit Token: bei Support-Zugriff auf eine gesperrte Firma liefert der Server sonst 403
    S.config = await api('/api/config', { token: S.token });
  } catch (err) {
    // unbekannte oder gesperrte Firma: Login zeigt die Meldung
    if (err.status === 404) return showFatal(err.message);
    S.config = { restaurant: '', settings: null };
  }
  $('#restaurant-name').textContent = S.config.restaurant;
  $('#l-from').value = dateStr();
  editor = createEditor({
    api,
    call,
    toast,
    openEdit,
    onSaved: (tables, floors) => {
      S.tables = tables;
      S.floors = floors;
    },
  });
  menuEditor = createMenuEditor({ api, call, toast, onSaved: () => {} });
  kitchen = createKitchen({ call, openEdit, prepMinutes: () => S.config.settings.preorder.prepMinutes });
  metrics = createMetrics({ call, tables: () => S.tables, floors: () => S.floors, settings: () => S.config.settings });
  dbPanel = createDatabasePanel($('#st-db'), { call, toast, path: '/api/admin/database', scope: 'tenant' });
  settingsEditor = createSettingsEditor({
    call,
    toast,
    getSettings: () => S.config.settings,
    onSaved: (settings) => {
      S.config.settings = settings;
    },
  });
  design = createDesignEditor({
    api,
    call,
    toast,
    onSaved: (theme) => {
      $('#restaurant-name').textContent = theme.brand.name;
    },
  });
  team = createTeamEditor({ call, toast, me: () => S.me });
  log = createLog({ call, toast });
  scanner = createScanner({ call, tables: () => S.tables });
  bindEvents();

  if (S.token) {
    try {
      await enterApp();
    } catch (err) {
      // 401: showLogin lief bereits; sonst (z. B. 403 Firma gesperrt) Meldung im Login zeigen statt leerer Seite
      if (err.status !== 401) showLogin(err.message);
    }
  } else showLogin();

  // Belegungsplan regelmäßig aktualisieren (neue Online-Buchungen)
  setInterval(() => {
    if (S.token && $('#edit-modal').hidden && S.tab === 'plan' && !document.querySelector('.g-blk.dragging')) loadPlan().catch(() => {});
  }, 30_000);
}

init();
