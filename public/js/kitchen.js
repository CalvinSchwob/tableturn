// Admin: Küchenplanung – Kalender mit Vorbestellungen, Vorbereitungsliste und Zeitplan je Tag.

import { esc, dateStr, addDays, parseDate, formatDateLong, monthLabel, toMin } from './util.js';
import { formatPrice } from './menu.js';

const $ = (s) => document.querySelector(s);

/** @param {{call:Function, openEdit:(booking:object)=>void}} ctx */
export function createKitchen(ctx) {
  const K = { date: dateStr(), month: dateStr().slice(0, 7), kind: 'food', bookings: {}, tables: () => [] };

  const monthRange = (m) => {
    const [y, mo] = m.split('-').map(Number);
    return [`${m}-01`, dateStr(new Date(y, mo, 0))];
  };

  async function loadMonth(m, force = false) {
    if (!force && K.bookings[m]) return;
    const [from, to] = monthRange(m);
    K.bookings[m] = (await ctx.call(`/api/admin/bookings?from=${from}&to=${to}`)).bookings;
  }

  const dayBookings = (ds) => (K.bookings[ds.slice(0, 7)] || []).filter((b) => b.date === ds && b.order);
  const lineVisible = (l) => K.kind === 'all' || (l.kind || 'food') === K.kind;
  const visibleCount = (b) => b.order.items.filter(lineVisible).reduce((s, l) => s + l.qty, 0);

  // ------------------------------------------------------------ Kalender

  function renderCalendar() {
    const [y, m] = K.month.split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const days = new Date(y, m, 0).getDate();
    const offset = (first.getDay() + 6) % 7;
    const counts = {};
    for (let d = 1; d <= days; d++) {
      const ds = `${K.month}-${String(d).padStart(2, '0')}`;
      const bs = dayBookings(ds);
      counts[ds] = { orders: bs.length, dishes: bs.reduce((s, b) => s + visibleCount(b), 0) };
    }
    const max = Math.max(1, ...Object.values(counts).map((c) => c.dishes));
    const today = dateStr();
    let html = `<div class="cal-head">
        <button type="button" class="icon-btn" data-kmonth="-1" aria-label="Vorheriger Monat">‹</button>
        <strong>${esc(monthLabel(K.month))}</strong>
        <button type="button" class="icon-btn" data-kmonth="1" aria-label="Nächster Monat">›</button>
      </div><div class="cal-grid k-grid">`;
    html += ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d) => `<span class="cal-wd">${d}</span>`).join('');
    html += '<span></span>'.repeat(offset);
    for (let d = 1; d <= days; d++) {
      const ds = `${K.month}-${String(d).padStart(2, '0')}`;
      const c = counts[ds];
      const heat = c.dishes ? 0.12 + 0.6 * (c.dishes / max) : 0;
      html += `<button type="button" class="k-day ${ds === K.date ? 'selected' : ''} ${ds === today ? 'today' : ''} ${ds < today ? 'past' : ''}" data-kdate="${ds}"
          style="--heat:${heat}" title="${c.orders} Vorbestellung(en) · ${c.dishes} ${K.kind === 'drink' ? 'Getränke' : K.kind === 'food' ? 'Gerichte' : 'Positionen'}">
          <span>${d}</span>${c.dishes ? `<b>${c.dishes}</b>` : ''}</button>`;
    }
    html += `</div><p class="cal-legend">Zahl = vorbestellte ${K.kind === 'drink' ? 'Getränke' : K.kind === 'food' ? 'Gerichte' : 'Positionen'} · je dunkler, desto mehr zu tun</p>`;
    $('#k-cal').innerHTML = html;
  }

  // ------------------------------------------------------------ Vorbereitungsliste

  function renderPrep() {
    const bs = dayBookings(K.date);
    const agg = new Map(); // name -> { qty, category, kind, times: Map(start -> qty) }
    for (const b of bs) {
      for (const l of b.order.items.filter(lineVisible)) {
        const key = l.itemId || l.name;
        const a = agg.get(key) || { name: l.name, qty: 0, category: l.category || 'Sonstiges', kind: l.kind || 'food', times: new Map() };
        a.qty += l.qty;
        a.times.set(b.start, (a.times.get(b.start) || 0) + l.qty);
        agg.set(key, a);
      }
    }
    const byCat = new Map();
    for (const a of agg.values()) byCat.set(a.category, [...(byCat.get(a.category) || []), a]);
    const total = [...agg.values()].reduce((s, a) => s + a.qty, 0);
    const value = bs.reduce((s, b) => s + b.order.items.filter(lineVisible).reduce((x, l) => x + l.price * l.qty, 0), 0);

    $('#k-title').textContent = formatDateLong(K.date);
    $('#k-summary').innerHTML = `<b>${bs.length}</b> Reservierung(en) mit Vorbestellung · <b>${total}</b> ${K.kind === 'drink' ? 'Getränke' : K.kind === 'food' ? 'Gerichte' : 'Positionen'} · ${formatPrice(value)}`;
    $('#k-prep').innerHTML = agg.size
      ? [...byCat]
          .map(
            ([c, items]) => `<h4>${esc(c)}</h4><table class="data prep"><tbody>${items
              .sort((a, b) => b.qty - a.qty)
              .map(
                (a) => `<tr><td class="prep-qty">${a.qty}×</td><td><b>${esc(a.name)}</b></td>
                  <td class="prep-times">${[...a.times]
                    .sort(([x], [y]) => x.localeCompare(y))
                    .map(([t, n]) => `<span class="pill">${esc(t)} · ${n}×</span>`)
                    .join('')}</td></tr>`
              )
              .join('')}</tbody></table>`
          )
          .join('')
      : '<p class="muted">Für diesen Tag gibt es (noch) keine Vorbestellungen.</p>';
  }

  // ------------------------------------------------------------ Zeitplan

  function renderTimeline() {
    const bs = dayBookings(K.date)
      .filter((b) => visibleCount(b))
      .sort((a, b) => a.start.localeCompare(b.start));
    const tableName = (id) => K.tables().find((t) => t.id === id)?.name || '?';
    const groups = new Map();
    for (const b of bs) {
      const h = `${b.start.slice(0, 2)}:00`;
      groups.set(h, [...(groups.get(h) || []), b]);
    }
    $('#k-timeline').innerHTML = bs.length
      ? [...groups]
          .map(([h, list]) => {
            const n = list.reduce((s, b) => s + visibleCount(b), 0);
            return `<div class="k-hour"><h4>${h} – ${String(Number(h.slice(0, 2)) + 1).padStart(2, '0')}:00 Uhr <small class="muted">· ${n} ${K.kind === 'drink' ? 'Getränke' : 'Positionen'}</small></h4>
              <div class="k-orders">${list
                .map((b) => {
                  const lead = Math.max(0, toMin(b.start) - ctx.prepMinutes()); // Richtwert aus den Einstellungen
                  const leadStr = `${String(Math.floor(lead / 60)).padStart(2, '0')}:${String(lead % 60).padStart(2, '0')}`;
                  return `<article class="k-order">
                    <header><b class="k-time">fertig ${esc(b.start)}</b><span>Tisch <b>${esc(b.tableName || tableName(b.tableId))}</b> · ${esc(b.lastName)} · ${b.guests} P.</span>
                    <button type="button" class="linkish-btn" data-kopen="${esc(b.id)}">Buchung ↗</button></header>
                    <ul>${b.order.items.filter(lineVisible).map((l) => `<li><b>${l.qty}×</b> ${esc(l.name)}</li>`).join('')}</ul>
                    ${b.order.note ? `<p class="k-note">📝 ${esc(b.order.note)}</p>` : ''}
                    <small class="muted">Zubereitung beginnen ca. ${leadStr} Uhr</small>
                  </article>`;
                })
                .join('')}</div></div>`;
          })
          .join('')
      : '<p class="muted">Keine Vorbestellungen.</p>';
  }

  function renderAll() {
    $('#k-date').value = K.date;
    for (const b of document.querySelectorAll('#k-kind [data-kind]')) b.classList.toggle('active', b.dataset.kind === K.kind);
    renderCalendar();
    renderPrep();
    renderTimeline();
  }

  async function setDate(ds, force = false) {
    if (!ds) return;
    K.date = ds;
    K.month = ds.slice(0, 7);
    await loadMonth(K.month, force);
    renderAll();
  }

  // ------------------------------------------------------------ Events

  $('#k-cal').addEventListener('click', async (e) => {
    const nav = e.target.closest('[data-kmonth]');
    if (nav) {
      const [y, m] = K.month.split('-').map(Number);
      K.month = dateStr(new Date(y, m - 1 + Number(nav.dataset.kmonth), 1)).slice(0, 7);
      await loadMonth(K.month);
      renderCalendar();
      return;
    }
    const day = e.target.closest('[data-kdate]');
    if (day) setDate(day.dataset.kdate);
  });
  $('#k-date').addEventListener('change', (e) => setDate(e.target.value));
  $('#k-prev').addEventListener('click', () => setDate(dateStr(addDays(parseDate(K.date), -1))));
  $('#k-next').addEventListener('click', () => setDate(dateStr(addDays(parseDate(K.date), 1))));
  $('#k-today').addEventListener('click', () => setDate(dateStr()));
  $('#k-kind').addEventListener('click', (e) => {
    const b = e.target.closest('[data-kind]');
    if (!b) return;
    K.kind = b.dataset.kind;
    renderAll();
  });
  $('#k-print').addEventListener('click', () => window.print());
  $('#k-timeline').addEventListener('click', (e) => {
    const o = e.target.closest('[data-kopen]');
    if (!o) return;
    const b = Object.values(K.bookings).flat().find((x) => x.id === o.dataset.kopen);
    if (b) ctx.openEdit(b);
  });

  return {
    /** tables: Getter für die Tischliste (Namen im Zeitplan) */
    async load(tables) {
      K.tables = tables;
      K.bookings = {}; // immer frisch laden – neue Online-Bestellungen
      await setDate(K.date, true);
    },
  };
}
