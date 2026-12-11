// Auswertung (BI): Kennzahlen aus Buchungen, Vorbestellungen, Tischen und Öffnungszeiten.
// Reine Funktionen ohne DOM – Grundlage für Dashboard und freie Auswertungen (Pivot) im Admin-Reiter „Auswertung“.
//
// Drei Faktentabellen (Grain):
//   booking – eine Zeile je Buchung
//   line    – eine Zeile je bestellter Position (Gericht) einer Buchung, mit allen Buchungsmerkmalen
//   slot    – eine Zeile je Tisch × Tag × Stunde der Öffnungszeit (Kapazität für Auslastung)
// Eine Kennzahl (MEASURES) wird über eine Gruppe von Fakten berechnet, ein Merkmal (DIMENSIONS) gruppiert sie.

import { dayHours } from './settings.js';
import { formatPrice } from './menu.js';

const toMin = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
const pad = (n) => String(n).padStart(2, '0');
const ds = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const day = (s) => new Date(`${s}T00:00:00`);
const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

/** Alle Tage von from bis to (inklusive) als 'YYYY-MM-DD'. */
export function daysBetween(from, to) {
  const out = [];
  for (let d = day(from); ds(d) <= to; d.setDate(d.getDate() + 1)) out.push(ds(d));
  return out;
}

/** ISO-Kalenderwoche als '2025-KW07' (sortierbar). */
export function isoWeek(s) {
  const d = day(s);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7)); // Donnerstag derselben Woche
  const jan4 = new Date(d.getFullYear(), 0, 4);
  const w = 1 + Math.round((Math.round((d - jan4) / 86_400_000) - 3 + ((jan4.getDay() + 6) % 7)) / 7);
  return `${d.getFullYear()}-KW${pad(w)}`;
}

const leadBucket = (days) => (days <= 0 ? '0 · am selben Tag' : days <= 2 ? '1 · 1–2 Tage' : days <= 7 ? '2 · 3–7 Tage' : days <= 14 ? '3 · 8–14 Tage' : '4 · > 14 Tage');
const groupBucket = (g) => (g <= 2 ? '1–2' : g <= 4 ? '3–4' : g <= 6 ? '5–6' : '7+');

/** Gemeinsame Zeit-/Ortsmerkmale einer Fakt-Zeile. */
function base(date, hour, table, floors) {
  return {
    date,
    week: isoWeek(date),
    month: date.slice(0, 7),
    weekday: (day(date).getDay() + 6) % 7, // 0 = Montag
    hour,
    table: table?.name ?? '?',
    floor: floors.find((f) => f.id === table?.floorId)?.name ?? '–',
    area: table?.area || '–',
    seats: table?.seats ?? 0,
  };
}

/**
 * Baut die Faktentabellen für den Zeitraum [from, to].
 * @param {object[]} bookings Buchungen (wie /api/admin/bookings)
 * @param {{tables:object[], floors:object[], settings:object, from:string, to:string}} ctx
 */
export function buildFacts(bookings, { tables, floors, settings, from, to }) {
  const tableById = new Map(tables.map((t) => [t.id, t]));
  const inRange = bookings.filter((b) => b.date >= from && b.date <= to);

  const booking = inRange.map((b) => {
    const t = tableById.get(b.tableId);
    const s = toMin(b.start);
    const lead = Math.max(0, Math.round((day(b.date) - day(String(b.createdAt || b.date).slice(0, 10))) / 86_400_000));
    return {
      ...base(b.date, Math.floor(s / 60), t, floors),
      id: b.id,
      tableId: b.tableId,
      start: s,
      duration: toMin(b.end) - s,
      guests: b.guests,
      group: groupBucket(b.guests),
      source: b.source === 'admin' ? 'Personal' : 'Online',
      hasOrder: !!b.order?.items?.length,
      order: b.order?.items?.length ? 'mit Vorbestellung' : 'ohne Vorbestellung',
      revenue: b.order?.total || 0,
      qty: (b.order?.items || []).reduce((n, i) => n + i.qty, 0),
      lead,
      leadBucket: leadBucket(lead),
    };
  });

  const line = [];
  booking.forEach((f, n) => {
    for (const i of inRange[n].order?.items || []) {
      line.push({ ...f, item: i.name, category: i.category || '–', kind: i.kind === 'drink' ? 'Getränke' : 'Speisen', qty: i.qty, revenue: i.price * i.qty });
    }
  });

  // Kapazität je Tisch und Öffnungsstunde; belegte Minuten aus den Buchungen dieses Tisches an diesem Tag
  const byTableDay = new Map();
  for (const f of booking) {
    const k = `${f.tableId}|${f.date}`;
    if (!byTableDay.has(k)) byTableDay.set(k, []);
    byTableDay.get(k).push(f);
  }
  const slot = [];
  for (const date of daysBetween(from, to)) {
    const h = dayHours(settings, date);
    if (h.closed) continue;
    const ranges = h.ranges.map((r) => [toMin(r.open), toMin(r.close)]);
    for (let hour = Math.floor(ranges[0][0] / 60); hour * 60 < ranges.at(-1)[1]; hour++) {
      const [a, z] = [hour * 60, hour * 60 + 60];
      const open = ranges.reduce((n, [o, c]) => n + Math.max(0, Math.min(z, c) - Math.max(a, o)), 0);
      if (!open) continue;
      for (const t of tables) {
        let used = 0;
        let seatMin = 0;
        let revenue = 0;
        for (const f of byTableDay.get(`${t.id}|${date}`) || []) {
          const m = Math.max(0, Math.min(z, f.start + f.duration) - Math.max(a, f.start));
          used += m;
          seatMin += m * f.guests;
          if (f.hour === hour) revenue += f.revenue; // Umsatz zählt zur Startstunde
        }
        slot.push({ ...base(date, hour, t, floors), tableId: t.id, open, used: Math.min(used, open), seatMin, seatCap: open * t.seats, revenue });
      }
    }
  }
  return { booking, line, slot };
}

// ------------------------------------------------------------ Merkmale & Kennzahlen

/** Merkmale zum Gruppieren. grains = in welchen Faktentabellen es vorkommt; label(v) = Anzeige. */
export const DIMENSIONS = {
  date: { label: 'Tag', grains: ['booking', 'line', 'slot'], show: (v) => day(v).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' }) },
  week: { label: 'Kalenderwoche', grains: ['booking', 'line', 'slot'], show: (v) => v.replace(/^\d+-/, '') },
  month: { label: 'Monat', grains: ['booking', 'line', 'slot'], show: (v) => day(`${v}-01`).toLocaleDateString('de-DE', { month: 'short', year: 'numeric' }) },
  weekday: { label: 'Wochentag', grains: ['booking', 'line', 'slot'], show: (v) => WEEKDAYS[v] },
  hour: { label: 'Uhrzeit (Start)', grains: ['booking', 'line', 'slot'], show: (v) => `${pad(v)}:00` },
  table: { label: 'Tisch', grains: ['booking', 'line', 'slot'] },
  floor: { label: 'Stockwerk', grains: ['booking', 'line', 'slot'] },
  area: { label: 'Bereich', grains: ['booking', 'line', 'slot'] },
  group: { label: 'Gruppengröße', grains: ['booking', 'line'], show: (v) => `${v} Pers.` },
  source: { label: 'Herkunft', grains: ['booking', 'line'] },
  order: { label: 'Vorbestellung', grains: ['booking', 'line'] },
  leadBucket: { label: 'Buchungsvorlauf', grains: ['booking', 'line'], show: (v) => v.slice(4) },
  kind: { label: 'Speisen/Getränke', grains: ['line'] },
  category: { label: 'Kategorie', grains: ['line'] },
  item: { label: 'Gericht', grains: ['line'] },
};
export const dimLabel = (dim, v) => (DIMENSIONS[dim].show ? DIMENSIONS[dim].show(v) : String(v));

const distinct = (rows) => {
  const seen = new Map();
  for (const r of rows) seen.set(r.id, r);
  return [...seen.values()];
};
const sum = (rows, k) => rows.reduce((n, r) => n + r[k], 0);
const ratio = (a, b) => (b ? a / b : null);
const pct = (v) => (v == null ? '–' : `${(v * 100).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`);
const num = (d = 0) => (v) => (v == null ? '–' : v.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d }));

/**
 * Kennzahlen. grain: 'booking' (geht auch auf line) oder 'slot' (Auslastung, braucht Kapazität).
 * calc(rows) bekommt die Fakten einer Gruppe; fmt formatiert den Wert.
 */
export const MEASURES = {
  revenue: { label: 'Umsatz (Vorbestellungen)', grain: 'booking', calc: (r) => sum(r, 'revenue'), fmt: formatPrice },
  bookings: { label: 'Buchungen', grain: 'booking', calc: (r) => distinct(r).length, fmt: num() },
  guests: { label: 'Gäste', grain: 'booking', calc: (r) => sum(distinct(r), 'guests'), fmt: num() },
  qty: { label: 'Bestellte Positionen (Stück)', grain: 'booking', calc: (r) => sum(r, 'qty'), fmt: num() },
  avgTicket: { label: 'Ø Bon je Vorbestellung', grain: 'booking', calc: (r) => ratio(sum(r, 'revenue'), distinct(r).filter((b) => b.hasOrder).length), fmt: (v) => (v == null ? '–' : formatPrice(v)) },
  revenuePerGuest: { label: 'Ø Umsatz je Gast', grain: 'booking', calc: (r) => ratio(sum(r, 'revenue'), sum(distinct(r), 'guests')), fmt: (v) => (v == null ? '–' : formatPrice(v)) },
  orderRate: { label: 'Vorbestellquote', grain: 'booking', calc: (r) => { const d = distinct(r); return ratio(d.filter((b) => b.hasOrder).length, d.length); }, fmt: pct },
  avgGuests: { label: 'Ø Personen je Buchung', grain: 'booking', calc: (r) => { const d = distinct(r); return ratio(sum(d, 'guests'), d.length); }, fmt: num(1) },
  avgDuration: { label: 'Ø Aufenthalt (Min.)', grain: 'booking', calc: (r) => { const d = distinct(r); return ratio(sum(d, 'duration'), d.length); }, fmt: num() },
  avgLead: { label: 'Ø Vorlauf (Tage)', grain: 'booking', calc: (r) => { const d = distinct(r); return ratio(sum(d, 'lead'), d.length); }, fmt: num(1) },
  onlineShare: { label: 'Online-Anteil', grain: 'booking', calc: (r) => { const d = distinct(r); return ratio(d.filter((b) => b.source === 'Online').length, d.length); }, fmt: pct },
  occupancy: { label: 'Tischauslastung', grain: 'slot', calc: (r) => ratio(sum(r, 'used'), sum(r, 'open')), fmt: pct },
  seatOccupancy: { label: 'Sitzplatzauslastung', grain: 'slot', calc: (r) => ratio(sum(r, 'seatMin'), sum(r, 'seatCap')), fmt: pct },
  revpash: { label: 'Umsatz je Platzstunde (RevPASH)', grain: 'slot', calc: (r) => ratio(sum(r, 'revenue') * 60, sum(r, 'seatCap')), fmt: (v) => (v == null ? '–' : formatPrice(v)) },
  bookedHours: { label: 'Belegte Tischstunden', grain: 'slot', calc: (r) => sum(r, 'used') / 60, fmt: num(1) },
};

/** Welche Faktentabelle passt zu Kennzahl + Merkmalen? null = Kombination nicht auswertbar. */
export function grainFor(measure, dims) {
  const m = MEASURES[measure];
  const grain = m.grain === 'slot' ? 'slot' : dims.some((d) => d && !DIMENSIONS[d].grains.includes('booking')) ? 'line' : 'booking';
  return dims.every((d) => !d || DIMENSIONS[d].grains.includes(grain)) ? grain : null;
}

const groupBy = (rows, key) => {
  const g = new Map();
  for (const r of rows) {
    const k = key ? r[key] : '';
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(r);
  }
  return g;
};
const sortKeys = (keys) => [...keys].sort((a, b) => (typeof a === 'number' ? a - b : String(a).localeCompare(String(b), 'de', { numeric: true })));

/**
 * Pivot: Zeilen × (optional) Spalten mit einer Kennzahl, inkl. Summen (über die Fakten berechnet,
 * daher auch für Quoten/Durchschnitte korrekt).
 * @returns {{grain, rows:any[], cols:any[], cell:(r,c)=>number|null, rowTotal:(r)=>number|null, colTotal:(c)=>number|null, total:number|null} | {error:string}}
 */
export function pivot(facts, { rows, cols = '', measure }) {
  const grain = grainFor(measure, [rows, cols]);
  if (!grain) {
    return { error: MEASURES[measure].grain === 'slot'
      ? `„${MEASURES[measure].label}“ lässt sich nur nach Zeit, Tisch, Stockwerk und Bereich aufteilen.`
      : 'Gerichte, Kategorien und Speisen/Getränke lassen sich nur mit Buchungs- und Umsatzkennzahlen kombinieren.' };
  }
  const data = facts[grain];
  const calc = MEASURES[measure].calc;
  const byRow = groupBy(data, rows);
  const byCol = groupBy(data, cols || null);
  const cells = new Map();
  for (const [r, list] of byRow) for (const [c, sub] of groupBy(list, cols || null)) cells.set(`${r}\u0000${c}`, calc(sub));
  return {
    grain,
    rows: sortKeys(byRow.keys()),
    cols: sortKeys(byCol.keys()),
    cell: (r, c) => cells.get(`${r}\u0000${c}`) ?? null,
    rowTotal: (r) => calc(byRow.get(r)),
    colTotal: (c) => calc(byCol.get(c)),
    total: calc(data),
  };
}

/** Vorperiode gleicher Länge direkt vor [from, to]. */
export function previousRange(from, to) {
  const len = daysBetween(from, to).length;
  const end = day(from);
  end.setDate(end.getDate() - 1);
  const start = new Date(end);
  start.setDate(start.getDate() - len + 1);
  return [ds(start), ds(end)];
}
