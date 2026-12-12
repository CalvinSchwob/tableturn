import {
  api, toMin, fromMin, dateStr, addDays, nowMinutes, esc, formatDateLong,
  monthLabel, durationLabel, isBusyAt, overlaps, withTenant, tenantSlug,
} from './util.js';
import { icsFor, googleCalendarUrl, pdfFor, download } from './ticket.js';
import { qrSvg } from './qr.js';
import { initAccount, currentAccount, accountToken, onAccountChange, openAccount } from './account.js';
import { renderFloor } from './floorplan.js';
import { dayHours, isOpenAt, rangesLabel } from './settings.js';
import { applyTheme, normalizeTheme } from './theme.js';
import { ALLERGENS, ADDITIVES, DIETS, tagLabel, formatPrice, offerLabel, offerStatus, matchesFilter, orderListHtml, orderBreakdown } from './menu.js';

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
  cart: new Map(), // itemId -> Menge (Vorbestellung)
  note: '',
};

// Digitale Speisekarte + Filter der Gästeansicht
const menu = { data: { categories: [], items: [] }, diet: '', exclude: [], q: '', onlyOffered: false };

const form = $('#b-form');

// ------------------------------------------------------------ Hilfen

const settings = () => state.config.settings;
const hoursOf = (ds) => dayHours(settings(), ds);
const openMin = (ds) => toMin(hoursOf(ds).open);
const closeMin = (ds) => toMin(hoursOf(ds).close);
const maxDate = () => dateStr(addDays(new Date(), settings().booking.maxDaysAhead));
const phoneHint = () => (settings().contact.phone ? ` Telefon: ${settings().contact.phone}` : '');

/** Nächster Tag (ab ds), an dem geöffnet ist – sonst ds selbst. */
function nextOpenDate(ds) {
  for (let i = 0, d = new Date(`${ds}T00:00:00`); i < 60; i++, d = addDays(d, 1)) {
    if (dateStr(d) > maxDate()) break;
    if (!hoursOf(dateStr(d)).closed) return dateStr(d);
  }
  return ds;
}

/** Stundenraster für Zeitachsen (volle Stunden, auch wenn um :30 geöffnet wird). */
function hourMarks(open, close) {
  const marks = [];
  for (let h = Math.ceil(open / 60) * 60; h <= close; h += 60) marks.push(h);
  return marks;
}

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
  const hours = hoursOf(state.date);
  const closed = !isOpenAt(hours, t);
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
  hint.textContent = !settings().booking.online
    ? `Online-Reservierungen sind derzeit nicht möglich.${phoneHint()}`
    : hours.closed
      ? `Am ${formatDateLong(state.date)} ist das Restaurant geschlossen (${hours.reason}). Sie können trotzdem einen Tisch anklicken und einen anderen Tag wählen.`
      : `Um ${state.time} Uhr ist das Restaurant geschlossen (Öffnungszeiten an diesem Tag: ${rangesLabel(hours.ranges)}). Sie können trotzdem einen Tisch anklicken und eine Zeit wählen.`;
  hint.hidden = !closed && settings().booking.online;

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
  modal.date = nextOpenDate(state.date < dateStr() ? dateStr() : state.date);
  modal.viewMonth = modal.date.slice(0, 7);
  modal.preferredStart = state.time;

  $('#m-title').textContent = `Tisch ${table.name}`;
  $('#m-sub').textContent = [`${table.seats} Plätze`, table.area, state.floors.length > 1 && floorName(table.floorId)].filter(Boolean).join(' · ');

  const maxGuests = settings().booking.maxGuests ? Math.min(table.seats, settings().booking.maxGuests) : table.seats;
  form.guests.innerHTML = Array.from({ length: maxGuests }, (_, i) => `<option value="${i + 1}">${i + 1} ${i ? 'Personen' : 'Person'}</option>`).join('');
  form.guests.value = String(Math.min(state.guests, maxGuests));
  form.duration.innerHTML = settings().booking.durations.map((d) => `<option value="${d}">${durationLabel(d)}</option>`).join('');
  form.duration.value = String(settings().booking.defaultDuration);
  $('#guest-note').hidden = !settings().booking.guestNote;
  $('#guest-note').textContent = settings().booking.guestNote;
  form.date.min = dateStr();
  form.date.max = maxDate();
  form.date.value = modal.date;
  form.start.innerHTML = '';
  showError('');
  modal.cart = new Map();
  modal.note = '';
  try {
    menu.data = settings().preorder.enabled ? (await api('/api/menu')).menu : { categories: [], items: [] };
  } catch {
    /* ohne Karte weiter buchbar */
  }
  renderMenuFilters();

  $('#m-body').hidden = false;
  $('#m-confirm').hidden = true;
  $('#modal').hidden = false;
  document.body.classList.add('no-scroll');
  setStep(3);
  render();

  await loadMonth(modal.viewMonth);
  renderModal();
  fillFromAccount();
  if (!currentAccount()) form.firstName.focus({ preventScroll: true });
}

/** Angemeldet: Name und E-Mail aus dem Gastkonto eintragen (nicht änderbar – die Buchung gehört zum Konto). */
function fillFromAccount() {
  const a = PREVIEW ? null : currentAccount();
  for (const k of ['firstName', 'lastName', 'email']) {
    if (a) form[k].value = a[k];
    else if (form[k].readOnly) form[k].value = ''; // nach dem Abmelden leeren
    form[k].readOnly = !!a;
  }
  const note = $('#b-account');
  note.hidden = PREVIEW;
  note.innerHTML = a
    ? `Angemeldet als <b>${esc(a.firstName)} ${esc(a.lastName)}</b> – die Reservierung erscheint in Ihrem Konto.`
    : 'Schon Gast bei uns? <button type="button" class="link-btn" data-acc="login">Anmelden</button> und Ihre Daten werden eingetragen.';
  note.querySelector('[data-acc]')?.addEventListener('click', () => openAccount('login'));
}

function closeModal() {
  $('#modal').hidden = true;
  document.body.classList.remove('no-scroll');
  modal.table = null;
  setStep(2);
  render();
}

async function setModalDate(ds) {
  if (!ds || ds < dateStr() || ds > maxDate() || hoursOf(ds).closed) {
    form.date.value = modal.date;
    if (ds && hoursOf(ds).closed) showError(`Am ${formatDateLong(ds)} ist das Restaurant geschlossen (${hoursOf(ds).reason}).`);
    return;
  }
  showError('');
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
  renderMenu();
}

// ------------------------------------------------------------ Speisekarte & Vorbestellung

const itemById = (id) => menu.data.items.find((i) => i.id === id);
const offerNow = (item) => offerStatus(item, modal.date, form.start.value);

function renderMenuFilters() {
  const section = $('#menu-section');
  section.hidden = !menu.data.items.length;
  if (section.hidden) return;
  $('#menu-filters').innerHTML = `
    <div class="segmented small" role="radiogroup" aria-label="Ernährungsform">
      <button type="button" data-diet="" class="${menu.diet ? '' : 'active'}">Alle</button>
      ${['pescetarian', 'vegetarian', 'vegan']
        .map((d) => `<button type="button" data-diet="${d}" class="${menu.diet === d ? 'active' : ''}">${DIETS[d].icon} ${DIETS[d].name}</button>`)
        .join('')}
    </div>
    <details class="allergen-filter">
      <summary>Ohne Allergene${menu.exclude.length ? ` <b class="count">${menu.exclude.length}</b>` : ''}</summary>
      <div class="allergen-grid">
        ${Object.entries(ALLERGENS)
          .map(([k, n]) => `<label class="check"><input type="checkbox" data-exclude="${k}" ${menu.exclude.includes(k) ? 'checked' : ''}> <b>${k}</b> ${n}</label>`)
          .join('')}
      </div>
    </details>
    <input type="search" id="menu-q" placeholder="Gericht suchen …" value="${esc(menu.q)}" aria-label="Gericht suchen">
    <label class="check small"><input type="checkbox" id="menu-only" ${menu.onlyOffered ? 'checked' : ''}> Nur zu meiner Uhrzeit bestellbar</label>`;
}

function dishHtml(item) {
  const st = offerNow(item);
  const qty = modal.cart.get(item.id) || 0;
  const diet = DIETS[item.diet];
  const label = offerLabel(item);
  const meta = [
    item.allergens.length && `Allergene: ${item.allergens.map((a) => `<abbr title="${esc(ALLERGENS[a])}">${a}</abbr>`).join(', ')}`,
    item.additives.length && `Zusatzstoffe: ${item.additives.map((a) => `<abbr title="${esc(ADDITIVES[a])}">${a}</abbr>`).join(', ')}`,
    item.kcal && `${item.kcal} kcal`,
  ].filter(Boolean);
  return `<article class="dish ${st.ok ? '' : 'off'} ${qty ? 'in-cart' : ''}" data-item="${esc(item.id)}">
    <div class="dish-main">
      <div class="dish-title"><b>${esc(item.name)}</b>
        ${diet && item.diet !== 'meat' ? `<span class="diet diet-${item.diet}" title="${esc(diet.name)}">${diet.icon} ${esc(diet.short)}</span>` : ''}
        ${item.tags.map((t) => `<span class="tag">${esc(tagLabel(t))}</span>`).join('')}
      </div>
      ${item.description ? `<p class="dish-desc">${esc(item.description)}</p>` : ''}
      ${meta.length ? `<div class="dish-meta">${meta.join(' · ')}</div>` : ''}
      ${label && st.ok ? `<div class="dish-offer">⏰ ${esc(label)}</div>` : ''}
      ${st.ok ? '' : `<div class="dish-reason">⏰ ${esc(st.reason)} – zu Ihrem Termin (${esc(formatDateLong(modal.date))}, ${esc(form.start.value || '–')} Uhr) nicht bestellbar</div>`}
    </div>
    <div class="dish-side">
      <span class="price">${formatPrice(item.price)}</span>
      ${
        qty
          ? `<div class="qty"><button type="button" class="icon-btn" data-dec="${esc(item.id)}" aria-label="Eins weniger">−</button><b>${qty}</b>
             <button type="button" class="icon-btn" data-inc="${esc(item.id)}" aria-label="Eins mehr" ${st.ok ? '' : 'disabled'}>+</button></div>`
          : `<button type="button" class="btn ghost small" data-inc="${esc(item.id)}" ${st.ok ? '' : 'disabled'}>+ Hinzufügen</button>`
      }
    </div>
  </article>`;
}

function renderMenu() {
  if ($('#menu-section').hidden) return renderCart();
  const filter = { diet: menu.diet, exclude: menu.exclude, q: menu.q };
  let shown = 0;
  let total = 0;
  const groups = menu.data.categories
    .map((c) => {
      const items = menu.data.items.filter((i) => i.categoryId === c.id);
      total += items.length;
      const vis = items.filter((i) => matchesFilter(i, c, filter) && (!menu.onlyOffered || offerNow(i).ok));
      shown += vis.length;
      return { c, vis };
    })
    .filter((g) => g.vis.length);
  $('#menu-cats').innerHTML = groups.map(({ c }) => `<button type="button" class="chip" data-cat="${esc(c.id)}">${esc(c.name)}</button>`).join('');
  $('#menu-list').innerHTML = groups.length
    ? `<p class="muted small">${shown} von ${total} Gerichten & Getränken${shown < total ? ' (gefiltert)' : ''}</p>` +
      groups
        .map(
          ({ c, vis }) => `<div class="menu-cat" id="menu-cat-${esc(c.id)}">
            <h4>${esc(c.name)}</h4>${c.description ? `<p class="muted small">${esc(c.description)}</p>` : ''}
            ${vis.map(dishHtml).join('')}</div>`
        )
        .join('') +
      `<p class="muted small legend-note">Allergene: ${Object.entries(ALLERGENS).map(([k, n]) => `${k} = ${esc(n)}`).join(' · ')}</p>`
    : '<p class="muted">Keine passenden Gerichte – bitte Filter anpassen.</p>';
  renderCart();
}

function cartLines() {
  return [...modal.cart].map(([id, qty]) => ({ item: itemById(id), qty })).filter((l) => l.item);
}

function renderCart() {
  const box = $('#cart');
  if (!menu.data.items.length) {
    box.innerHTML = '';
    return;
  }
  const lines = cartLines();
  if (!lines.length) {
    box.innerHTML = `<button type="button" class="btn ghost block" data-goto-menu>🍽 Speisen &amp; Getränke vorbestellen <small class="muted">(optional)</small></button>`;
    return;
  }
  const order = {
    items: lines.map(({ item, qty }) => ({
      id: item.id,
      name: item.name,
      price: item.price,
      qty,
      kind: menu.data.categories.find((c) => c.id === item.categoryId)?.kind,
      warn: offerNow(item).ok ? '' : `${offerNow(item).reason} – bitte entfernen oder Uhrzeit ändern`,
    })),
  };
  const total = order.items.reduce((s, l) => s + l.price * l.qty, 0);
  box.innerHTML = `<div class="cart-box">
      <div class="cart-head"><b>🍽 Ihre Vorbestellung</b><button type="button" class="linkish-btn" data-goto-menu>Weitere hinzufügen ↓</button></div>
      ${orderListHtml(
        order.items,
        (l) => `<span class="qty mini"><button type="button" data-dec="${esc(l.id)}" aria-label="${esc(l.name)}: eins weniger">−</button><b>${l.qty}</b><button type="button" data-inc="${esc(l.id)}" aria-label="${esc(l.name)}: eins mehr" ${l.warn ? 'disabled' : ''}>+</button></span>`
      )}
      <div class="cart-total"><span>${orderBreakdown(order)} · zahlbar vor Ort</span><b>${formatPrice(total)}</b></div>
      <label>Anmerkungen zur Bestellung<textarea name="orderNote" rows="2" maxlength="300" placeholder="z. B. ohne Zwiebeln, Steak medium">${esc(modal.note)}</textarea></label>
    </div>`;
}

function changeQty(id, delta) {
  const item = itemById(id);
  if (!item) return;
  const qty = Math.max(0, Math.min(50, (modal.cart.get(id) || 0) + delta));
  if (delta > 0 && !offerNow(item).ok) return;
  if (qty) modal.cart.set(id, qty);
  else modal.cart.delete(id);
  showError('');
  renderMenu();
}

function orderPayload() {
  const items = cartLines().map(({ item, qty }) => ({ itemId: item.id, qty }));
  return items.length ? { items, note: modal.note } : undefined;
}

function renderCalendar() {
  const [y, m] = modal.viewMonth.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const daysInMonth = new Date(y, m, 0).getDate();
  const offset = (first.getDay() + 6) % 7; // Montag = 0
  const today = dateStr();
  const max = maxDate();
  const data = modal.months[modal.viewMonth] || {};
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
    const hours = hoursOf(ds);
    const openTotal = hours.ranges.reduce((sum, r) => sum + toMin(r.close) - toMin(r.open), 0);
    const load = Math.min(100, Math.round((booked / openTotal) * 100));
    const disabled = ds < today || ds > max || hours.closed;
    const cls = ['cal-day', disabled && 'past', hours.closed && ds >= today && 'closed', ds === today && 'today', ds === modal.date && 'selected', slots.length && 'has'].filter(Boolean).join(' ');
    const title = hours.closed ? `Geschlossen (${hours.reason})` : slots.length ? `${slots.length} Reservierung(en): ${slots.map((s) => `${s.start}–${s.end}`).join(', ')}` : 'Keine Reservierungen';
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
  const step = settings().booking.slotMinutes;
  const earliest = Date.now() + settings().booking.leadMinutes * 60_000;

  const prevVal = form.start.value || (modal.preferredStart ? fromMin(Math.ceil(toMin(modal.preferredStart) / step) * step) : null);
  const opts = [];
  const hours = hoursOf(modal.date);
  // Startzeiten je Zeitfenster (Raster ab Öffnung des Fensters); die Reservierung muss im Fenster enden
  for (const r of hours.closed ? [] : hours.ranges) {
    for (let s = toMin(r.open); s + dur <= toMin(r.close); s += step) {
      if (new Date(`${modal.date}T${fromMin(s)}:00`).getTime() <= earliest) continue;
      opts.push({ s, busy: overlaps(slots, s, s + dur) });
    }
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
  else form.start.insertAdjacentHTML('afterbegin', `<option value="" selected>${hours.closed ? 'Geschlossen' : 'Keine freie Zeit'}</option>`);
  $('#b-submit').disabled = !chosen || !settings().booking.online;
  if (!settings().booking.online) showError(`Online-Reservierungen sind derzeit nicht möglich.${phoneHint()}`);
  modal.preferredStart = null;
}

function renderTimeline() {
  const slots = daySlots(modal.date);
  // Achse = Öffnungszeiten, erweitert um ältere Buchungen außerhalb (falls Zeiten geändert wurden)
  const open = Math.min(openMin(modal.date), ...slots.map((s) => toMin(s.start)));
  const close = Math.max(closeMin(modal.date), ...slots.map((s) => toMin(s.end)));
  const total = close - open;
  const pct = (m) => `${(((m - open) / total) * 100).toFixed(3)}%`;

  let track = '';
  for (const h of hourMarks(open, close)) track += `<span class="tl-grid" style="left:${pct(h)}"></span>`;
  // Pausen zwischen den Zeitfenstern (z. B. Mittagspause) schraffiert
  const ranges = hoursOf(modal.date).ranges;
  for (let k = 1; k < ranges.length; k++) {
    const a = toMin(ranges[k - 1].close);
    const b = toMin(ranges[k].open);
    track += `<span class="tl-blk pause" style="left:${pct(a)};width:calc(${pct(b)} - ${pct(a)})" title="Geschlossen ${ranges[k - 1].close}–${ranges[k].open} Uhr"></span>`;
  }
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
  for (const h of hourMarks(open, close)) scale += `<span style="left:${pct(h)}">${h / 60}</span>`;
  modal.axis = [open, close];

  $('#timeline').innerHTML = `<div class="tl-track" title="Klicken, um eine Startzeit zu wählen">${track}</div><div class="tl-scale">${scale}</div>`;
}

/** Kontaktdaten des Restaurants (Einstellungen) als Links. */
function contactHtml() {
  const c = settings().contact;
  return [
    c.phone && `<a href="tel:${esc(c.phone.replace(/[^\d+]/g, ''))}">☎ ${esc(c.phone)}</a>`,
    c.email && `<a href="mailto:${esc(c.email)}">✉ ${esc(c.email)}</a>`,
    c.website && `<a href="${esc(c.website)}" target="_blank" rel="noopener">${esc(c.website.replace(/^https?:\/\//i, ''))}</a>`,
    c.address && `<span>📍 ${esc(c.address)}</span>`,
  ]
    .filter(Boolean)
    .join(' · ');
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
        <div class="qr">${qrSvg(b.code, { module: 5 })}</div>
      </div>
    </div>
    ${
      b.order
        ? `<div class="pass-order">
            <h3>🍽 Ihre Vorbestellung – fertig zu Ihrer Ankunft um ${esc(b.start)} Uhr</h3>
            ${orderListHtml(b.order.items)}
            ${b.order.note ? `<p class="k-note">📝 ${esc(b.order.note)}</p>` : ''}
            <div class="cart-total"><span>${orderBreakdown(b.order)} · zahlbar vor Ort</span><b>${formatPrice(b.order.total)}</b></div>
          </div>`
        : ''
    }
    ${contactHtml() ? `<p class="pass-contact">Fragen oder Änderungen? ${contactHtml()}</p>` : ''}
    ${exportHtml(b)}
    <div class="confirm-actions">
      <button type="button" class="btn primary" data-close>Fertig</button>
    </div>`;
  setStep(4);
  modal.confirmed = b;
}

// ------------------------------------------------------------ Bestätigung speichern (Kalender, Wallet, PDF)

/** Angaben zum Restaurant für Kalender/PDF/Wallet. */
const ticketInfo = () => ({ restaurant: state.config.restaurant, contact: settings().contact, color: state.theme?.colors?.header });

/** Links zu Wallet-Pässen (Server prüft Buchungscode + Nachname). */
const walletUrl = (kind, b) => `/api/wallet/${kind}?${new URLSearchParams({ r: tenantSlug(), code: b.code, name: b.lastName })}`;

function exportHtml(b) {
  const w = state.wallet || {};
  // in der Design-Vorschau gibt es die Buchung nicht wirklich
  const off = PREVIEW ? ' aria-disabled="true" tabindex="-1"' : '';
  return `
    <div class="pass-export" aria-label="Buchung speichern">
      <button type="button" class="btn ghost small" data-export="ics">📅 Kalender (.ics)</button>
      <a class="btn ghost small" href="${esc(googleCalendarUrl(b, ticketInfo()))}" target="_blank" rel="noopener"${off}>Google Kalender</a>
      <button type="button" class="btn ghost small" data-export="pdf">📄 PDF</button>
      ${w.apple ? `<a class="btn ghost small" href="${esc(walletUrl('apple', b))}"${off}>Apple Wallet</a>` : ''}
      ${w.google ? `<a class="btn ghost small" href="${esc(walletUrl('google', b))}" target="_blank" rel="noopener"${off}>Google Wallet</a>` : ''}
    </div>`;
}

function exportBooking(kind) {
  const b = modal.confirmed;
  if (!b) return;
  if (kind === 'ics') download(icsFor(b, ticketInfo()), `reservierung-${b.code}.ics`, 'text/calendar;charset=utf-8');
  else download(pdfFor(b, ticketInfo()), `reservierung-${b.code}.pdf`, 'application/pdf');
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
  $('#m-confirm').addEventListener('click', (e) => {
    const kind = e.target.closest('[data-export]')?.dataset.export;
    if (kind) exportBooking(kind);
    if (e.target.closest('[aria-disabled="true"]')) e.preventDefault();
  });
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
    const step = settings().booking.slotMinutes;
    const [open, close] = modal.axis;
    const m = open + ((e.clientX - r.left) / r.width) * (close - open);
    // letzte Startzeit vor der Klickposition (Raster hängt vom Zeitfenster ab)
    const opt = [...form.start.options].filter((o) => o.value && toMin(o.value) <= m && m < toMin(o.value) + step).pop();
    if (opt && !opt.disabled) {
      form.start.value = opt.value;
      renderTimeline();
      renderMenu();
    }
  });

  form.date.addEventListener('change', () => setModalDate(form.date.value));
  form.start.addEventListener('change', () => {
    renderTimeline();
    renderMenu(); // Angebotszeiten hängen von der Uhrzeit ab
  });
  form.duration.addEventListener('change', () => {
    renderStartOptions();
    renderTimeline();
    renderMenu();
  });

  // Speisekarte: Mengen, Filter, Kategorien
  $('#m-body').addEventListener('click', (e) => {
    const inc = e.target.closest('[data-inc]');
    const dec = e.target.closest('[data-dec]');
    if (inc || dec) {
      e.preventDefault();
      changeQty((inc || dec).dataset.inc || (inc || dec).dataset.dec, inc ? 1 : -1);
      return;
    }
    if (e.target.closest('[data-goto-menu]')) {
      $('#menu-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const cat = e.target.closest('[data-cat]');
    if (cat) document.getElementById(`menu-cat-${cat.dataset.cat}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const diet = e.target.closest('[data-diet]');
    if (diet) {
      menu.diet = diet.dataset.diet;
      for (const b of document.querySelectorAll('[data-diet]')) b.classList.toggle('active', b === diet);
      renderMenu();
    }
  });
  $('#m-body').addEventListener('change', (e) => {
    const ex = e.target.closest('[data-exclude]');
    if (ex) {
      menu.exclude = [...document.querySelectorAll('[data-exclude]:checked')].map((x) => x.dataset.exclude);
      const sum = document.querySelector('.allergen-filter summary');
      sum.innerHTML = `Ohne Allergene${menu.exclude.length ? ` <b class="count">${menu.exclude.length}</b>` : ''}`;
      renderMenu();
    } else if (e.target.id === 'menu-only') {
      menu.onlyOffered = e.target.checked;
      renderMenu();
    }
  });
  $('#m-body').addEventListener('input', (e) => {
    if (e.target.id === 'menu-q') {
      menu.q = e.target.value.trim();
      renderMenu();
    } else if (e.target.name === 'orderNote') modal.note = e.target.value;
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showError('');
    const fd = Object.fromEntries(new FormData(form));
    if (!fd.firstName.trim() || !fd.lastName.trim()) return showError('Bitte Vor- und Nachnamen angeben.');
    if (!form.email.checkValidity() || !fd.email) return showError('Bitte eine gültige E-Mail-Adresse angeben.');
    if (!fd.start) return showError('Bitte eine freie Uhrzeit wählen.');
    const blocked = cartLines().filter((l) => !offerNow(l.item).ok);
    if (blocked.length) {
      return showError(`Zu Ihrem Termin nicht bestellbar: ${blocked.map((l) => l.item.name).join(', ')}. Bitte aus der Vorbestellung entfernen oder eine andere Uhrzeit wählen.`);
    }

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
        token: accountToken(),
        body: {
          tableId: modal.table.id,
          firstName: fd.firstName,
          lastName: fd.lastName,
          email: fd.email,
          date: fd.date,
          start: fd.start,
          duration: Number(fd.duration),
          guests: Number(fd.guests),
          order: orderPayload(),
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
    order: (() => {
      const lines = cartLines();
      if (!lines.length) return undefined;
      const items = lines.map(({ item, qty }) => ({ name: item.name, price: item.price, qty }));
      return { items, note: modal.note, total: items.reduce((s, i) => s + i.price * i.qty, 0) };
    })(),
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
  $('#top-nav a').href = withTenant('admin.html');
  state.config = await api('/api/config');
  try {
    applyBranding((await api('/api/theme')).theme);
  } finally {
    document.documentElement.classList.remove('theme-loading');
  }
  setData(await api('/api/tables'));
  if (PREVIEW) $('#account-btn').hidden = true;
  else await initAccount();
  onAccountChange(() => {
    if (modal.table) fillFromAccount();
  });
  // Welche Wallet-Pässe bietet der Server an? (Demo-Modus: keine)
  state.wallet = await api('/api/wallet').catch(() => ({}));

  const maxSeats = Math.max(...state.tables.map((t) => t.seats), 1);
  $('#f-guests').innerHTML = Array.from({ length: maxSeats }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('');
  $('#f-guests').value = String(Math.min(2, maxSeats));
  $('#f-date').min = dateStr();
  $('#f-date').max = maxDate();
  $('#contact-line').innerHTML = contactHtml();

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
  // Die Meldung ist mit esc() maskiert
  // nosemgrep: typescript.react.security.audit.react-unsanitized-method.react-unsanitized-method
  document.querySelector('main').insertAdjacentHTML('afterbegin', `<div class="card form-error">Fehler beim Laden: ${esc(err.message)}</div>`);
});
