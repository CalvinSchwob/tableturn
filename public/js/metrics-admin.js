// Admin-Reiter „Auswertung“: Dashboard mit Kennzahlen (inkl. Vergleich zur Vorperiode), Diagrammen
// und einer freien Auswertung (Pivot: Kennzahl × Zeilen × Spalten) mit gespeicherten Berichten und CSV-Export.
// Die Berechnung steckt in metrics.js; hier nur Laden, Filter und Darstellung (HTML/CSS, ohne Diagramm-Bibliothek).

import { esc, dateStr, addDays } from './util.js';
import { DEFAULT_SETTINGS } from './settings.js';
import { buildFacts, pivot, previousRange, daysBetween, DIMENSIONS, MEASURES, dimLabel } from './metrics.js';

const $ = (s) => document.querySelector(s);

// Kennzahlen-Kacheln oben im Dashboard
const KPIS = ['revenue', 'bookings', 'guests', 'occupancy', 'seatOccupancy', 'revpash', 'avgTicket', 'revenuePerGuest', 'orderRate', 'avgGuests', 'avgDuration', 'onlineShare'];
// Kennzahlen, deren Wert ein Anteil ist: Veränderung in Prozentpunkten statt in Prozent
const RATES = new Set(['occupancy', 'seatOccupancy', 'orderRate', 'onlineShare']);

// Vorlagen für die freie Auswertung (zusätzlich zu selbst gespeicherten)
const PRESETS = [
  { name: 'Umsatz je Kategorie und Woche', measure: 'revenue', rows: 'category', cols: 'week', view: 'table' },
  { name: 'Gäste je Wochentag', measure: 'guests', rows: 'weekday', cols: '', view: 'bar' },
  { name: 'Auslastung je Stockwerk und Uhrzeit', measure: 'occupancy', rows: 'floor', cols: 'hour', view: 'table' },
  { name: 'Buchungen online vs. Personal je Woche', measure: 'bookings', rows: 'week', cols: 'source', view: 'table' },
  { name: 'Meistbestellte Gerichte (Stück)', measure: 'qty', rows: 'item', cols: '', view: 'bar' },
  { name: 'Umsatz je Gast nach Gruppengröße', measure: 'revenuePerGuest', rows: 'group', cols: '', view: 'bar' },
];

// Sequenzielle Blau-Skala (hell = wenig, dunkel = viel) für die Heatmaps
const HEAT = ['#eef5fe', '#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#1b64be', '#0e3d7e'];
const heat = (v, max) => {
  if (v == null || !max) return '';
  const i = Math.min(HEAT.length - 1, Math.round((v / max) * (HEAT.length - 1)));
  return `background:${HEAT[i]};color:${i >= 4 ? '#fff' : 'inherit'}`;
};

/** @param {{call:Function, tables:()=>object[], floors:()=>object[], settings:()=>object}} ctx */
export function createMetrics(ctx) {
  const X = { range: '30', from: '', to: '', floor: '', trend: 'revenue', tableSort: ['revenue', -1], facts: null, prev: null, pv: { ...PRESETS[0] }, reports: [] };
  // gespeicherte Berichte der Firma (Datenbank, /api/admin/reports)
  const savedReports = () => X.reports;
  const loadReports = async () => {
    X.reports = (await ctx.call('/api/admin/reports')).reports;
    fillPivotControls();
  };

  // ------------------------------------------------------------ Zeitraum & Daten

  function applyRange() {
    const today = new Date();
    const r = X.range;
    if (r === 'custom') return;
    if (r === 'month') [X.from, X.to] = [dateStr(new Date(today.getFullYear(), today.getMonth(), 1)), dateStr(today)];
    else if (r === 'lastmonth') [X.from, X.to] = [dateStr(new Date(today.getFullYear(), today.getMonth() - 1, 1)), dateStr(new Date(today.getFullYear(), today.getMonth(), 0))];
    else if (r === 'next14') [X.from, X.to] = [dateStr(today), dateStr(addDays(today, 13))];
    else [X.from, X.to] = [dateStr(addDays(today, -Number(r) + 1)), dateStr(today)];
  }

  async function load() {
    applyRange();
    $('#mx-from').value = X.from;
    $('#mx-to').value = X.to;
    const floors = ctx.floors();
    $('#mx-floor').innerHTML = `<option value="">Alle Stockwerke</option>${floors.map((f) => `<option value="${esc(f.id)}">${esc(f.name)}</option>`).join('')}`;
    $('#mx-floor').value = X.floor;
    if (X.from > X.to) {
      $('#mx-note').textContent = '„Von“ liegt nach „Bis“.';
      return;
    }
    const [pFrom, pTo] = previousRange(X.from, X.to);
    // shortcut: alle Buchungen des Zeitraums werden im Browser ausgewertet – bei sehr vielen Buchungen serverseitig aggregieren
    const [{ bookings }] = await Promise.all([ctx.call(`/api/admin/bookings?from=${pFrom}&to=${X.to}`), loadReports()]);
    const tables = ctx.tables().filter((t) => !X.floor || t.floorId === X.floor);
    const ids = new Set(tables.map((t) => t.id));
    const mine = bookings.filter((b) => ids.has(b.tableId));
    const base = { tables, floors, settings: ctx.settings() || DEFAULT_SETTINGS };
    X.facts = buildFacts(mine, { ...base, from: X.from, to: X.to });
    X.prev = buildFacts(mine, { ...base, from: pFrom, to: pTo });
    $('#mx-note').textContent = `${daysBetween(X.from, X.to).length} Tage · Vergleich mit ${new Date(`${pFrom}T00:00`).toLocaleDateString('de-DE')} – ${new Date(`${pTo}T00:00`).toLocaleDateString('de-DE')}`;
    render();
  }

  // ------------------------------------------------------------ Darstellung

  const total = (facts, m) => pivot(facts, { rows: '', measure: m }).total;

  function renderKpis() {
    $('#mx-kpis').innerHTML = KPIS.map((m) => {
      const M = MEASURES[m];
      const v = total(X.facts, m);
      const p = total(X.prev, m);
      let delta = '';
      if (v != null && p != null && (RATES.has(m) || p !== 0)) {
        const d = RATES.has(m) ? (v - p) * 100 : ((v - p) / Math.abs(p)) * 100;
        const txt = `${d >= 0 ? '+' : '−'}${Math.abs(d).toLocaleString('de-DE', { maximumFractionDigits: 1 })} ${RATES.has(m) ? 'Pp.' : '%'}`;
        delta = `<small class="mx-delta" title="Vorperiode: ${esc(M.fmt(p))}">${d > 0.05 ? '▲' : d < -0.05 ? '▼' : '■'} ${txt}</small>`;
      }
      return `<div class="mx-kpi" data-kpi="${m}"><span>${esc(M.label)}</span><b>${esc(M.fmt(v))}</b>${delta}</div>`;
    }).join('');
  }

  /** Horizontale Balken: [{label, value, text}] – eine Reihe, Wert rechts als Text. */
  function hbars(items) {
    const max = Math.max(0, ...items.map((i) => i.value || 0));
    if (!items.length) return '<p class="muted small">Keine Daten im Zeitraum.</p>';
    return `<div class="mx-hbars">${items.map((i) => `
      <div class="mx-hbar" title="${esc(`${i.label}: ${i.text}`)}"><span class="mx-l">${esc(i.label)}</span><span class="mx-track"><i style="width:${max ? ((i.value || 0) / max) * 100 : 0}%"></i></span><span class="mx-v">${esc(i.text)}</span></div>`).join('')}</div>`;
  }

  /** Säulen über die Zeit (eine Kennzahl, eine Achse). */
  function renderTrend() {
    const dim = daysBetween(X.from, X.to).length > 62 ? 'week' : 'date';
    const p = pivot(X.facts, { rows: dim, measure: X.trend });
    const M = MEASURES[X.trend];
    // Tage ohne Buchungen als 0 zeigen (Lücken sind Information)
    const keys = dim === 'date' ? daysBetween(X.from, X.to) : p.rows;
    const vals = keys.map((k) => p.rows.includes(k) ? p.rowTotal(k) : M.grain === 'slot' ? null : 0);
    const max = Math.max(0, ...vals.map((v) => v || 0));
    const every = Math.ceil(keys.length / 12);
    $('#mx-trend').innerHTML = keys.length ? `
      <div class="mx-cols" style="--n:${keys.length}">
        <span class="mx-max">${esc(M.fmt(max))}</span>
        ${keys.map((k, i) => `<div class="mx-col" title="${esc(`${dimLabel(dim, k)}: ${M.fmt(vals[i])}`)}"><i style="height:${max ? ((vals[i] || 0) / max) * 100 : 0}%"></i></div>`).join('')}
      </div>
      <div class="mx-xlabels" style="--n:${keys.length}">${keys.map((k, i) => `<span>${i % every ? '' : esc(dimLabel(dim, k))}</span>`).join('')}</div>
      <p class="muted small">Gesamt: <b>${esc(M.fmt(p.total))}</b> · ${dim === 'week' ? 'je Kalenderwoche' : 'je Tag'}</p>` : '<p class="muted small">Keine Daten im Zeitraum.</p>';
  }

  /** Heatmap Wochentag × Uhrzeit (Tischauslastung). */
  function renderHeat() {
    const p = pivot(X.facts, { rows: 'weekday', cols: 'hour', measure: 'occupancy' });
    if (!p.rows.length) return ($('#mx-heat').innerHTML = '<p class="muted small">Im Zeitraum war nicht geöffnet.</p>');
    $('#mx-heat').innerHTML = heatTable(p, 'weekday', 'hour', 'occupancy', { totals: false, compactCols: true });
  }

  /** Tabelle (Pivot) mit Heat-Schattierung je Zelle. */
  function heatTable(p, rows, cols, measure, { totals = true, compactCols = false } = {}) {
    const M = MEASURES[measure];
    const vals = p.rows.flatMap((r) => p.cols.map((c) => p.cell(r, c))).filter((v) => v != null);
    const max = Math.max(0, ...vals);
    const colHead = (c) => (cols ? esc(compactCols && cols === 'hour' ? String(c) : dimLabel(cols, c)) : esc(M.label));
    return `<div class="table-wrap"><table class="data mx-pivot${compactCols ? ' compact' : ''}">
      <thead><tr><th>${rows ? esc(DIMENSIONS[rows].label) : ''}</th>${p.cols.map((c) => `<th>${colHead(c)}</th>`).join('')}${totals && cols ? '<th>Gesamt</th>' : ''}</tr></thead>
      <tbody>${p.rows.map((r) => `<tr><th>${esc(rows ? dimLabel(rows, r) : 'Gesamt')}</th>${p.cols.map((c) => {
        const v = p.cell(r, c);
        return `<td style="${cols ? heat(v, max) : ''}" title="${esc(`${rows ? dimLabel(rows, r) : ''} ${cols ? `· ${dimLabel(cols, c)}` : ''}: ${M.fmt(v)}`)}">${compactCols ? (v == null ? '' : Math.round(v * 100)) : esc(M.fmt(v))}</td>`;
      }).join('')}${totals && cols ? `<td><b>${esc(M.fmt(p.rowTotal(r)))}</b></td>` : ''}</tr>`).join('')}</tbody>
      ${totals && rows ? `<tfoot><tr><th>Gesamt</th>${p.cols.map((c) => `<td><b>${esc(M.fmt(cols ? p.colTotal(c) : p.total))}</b></td>`).join('')}${cols ? `<td><b>${esc(M.fmt(p.total))}</b></td>` : ''}</tr></tfoot>` : ''}
    </table></div>${compactCols ? `<div class="mx-legend"><span>0 %</span>${HEAT.map((c) => `<i style="background:${c}"></i>`).join('')}<span>${Math.round(max * 100)} %</span><small class="muted">Anteil der Öffnungszeit, in der Tische belegt sind (Werte in %)</small></div>` : ''}`;
  }

  function renderTop() {
    const p = pivot(X.facts, { rows: 'item', measure: 'revenue' });
    const qty = pivot(X.facts, { rows: 'item', measure: 'qty' });
    const items = p.rows.map((r) => ({ label: r, value: p.rowTotal(r), text: `${MEASURES.revenue.fmt(p.rowTotal(r))} · ${qty.rowTotal(r)}×` }));
    $('#mx-top').innerHTML = hbars(items.sort((a, b) => b.value - a.value).slice(0, 10));
  }

  function renderDistribution(el, dim) {
    const p = pivot(X.facts, { rows: dim, measure: 'bookings' });
    $(el).innerHTML = hbars(p.rows.map((r) => ({ label: dimLabel(dim, r), value: p.rowTotal(r), text: `${p.rowTotal(r)} (${Math.round((p.rowTotal(r) / p.total) * 100)} %)` })));
  }

  /** Kennzahlen je Tisch – sortierbar per Klick auf die Spalte. */
  function renderTables() {
    // kurze Spaltenköpfe, voller Name als Tooltip
    const short = { bookings: 'Buchungen', guests: 'Gäste', bookedHours: 'Belegt (Std.)', occupancy: 'Tischauslastung', seatOccupancy: 'Platzauslastung', revenue: 'Umsatz', revpash: 'RevPASH' };
    const cols = Object.keys(short);
    const ps = Object.fromEntries(cols.map((m) => [m, pivot(X.facts, { rows: 'table', measure: m })]));
    const names = ctx.tables().filter((t) => !X.floor || t.floorId === X.floor).map((t) => t.name);
    const val = (m, n) => (ps[m].rows.includes(n) ? ps[m].rowTotal(n) : null);
    const [key, dir] = X.tableSort;
    const sorted = [...names].sort((a, b) => (key === 'table' ? a.localeCompare(b, 'de', { numeric: true }) : (val(key, a) ?? -1) - (val(key, b) ?? -1)) * dir);
    const maxOcc = Math.max(0, ...names.map((n) => val('occupancy', n) || 0));
    const th = (k, label) => `<th title="${esc(MEASURES[k]?.label || label)}"><button type="button" class="mx-sort" data-sort="${k}">${esc(label)}${key === k ? (dir > 0 ? ' ▲' : ' ▼') : ''}</button></th>`;
    $('#mx-tables').innerHTML = `<div class="table-wrap"><table class="data mx-pivot">
      <thead><tr>${th('table', 'Tisch')}${cols.map((m) => th(m, short[m])).join('')}</tr></thead>
      <tbody>${sorted.map((n) => `<tr><th>${esc(n)}</th>${cols.map((m) => {
        const v = val(m, n);
        if (m === 'occupancy') return `<td><span class="mx-inline"><i style="width:${maxOcc ? ((v || 0) / maxOcc) * 100 : 0}%"></i></span>${esc(MEASURES[m].fmt(v))}</td>`;
        return `<td>${esc(MEASURES[m].fmt(v ?? (MEASURES[m].grain === 'slot' ? null : 0)))}</td>`;
      }).join('')}</tr>`).join('')}</tbody>
    </table></div>`;
  }

  // ------------------------------------------------------------ Freie Auswertung (Pivot)

  function fillPivotControls() {
    const opts = (obj, empty) => (empty ? `<option value="">${empty}</option>` : '') + Object.entries(obj).map(([k, d]) => `<option value="${k}">${esc(d.label)}</option>`).join('');
    $('#pv-measure').innerHTML = opts(MEASURES);
    $('#pv-rows').innerHTML = opts(DIMENSIONS);
    $('#pv-cols').innerHTML = opts(DIMENSIONS, '– keine –');
    const saved = savedReports();
    $('#pv-saved').innerHTML = `<option value="">Bericht wählen …</option><optgroup label="Vorlagen">${PRESETS.map((r, i) => `<option value="p${i}">${esc(r.name)}</option>`).join('')}</optgroup>${saved.length ? `<optgroup label="Meine Berichte">${saved.map((r, i) => `<option value="s${i}">${esc(r.name)}</option>`).join('')}</optgroup>` : ''}`;
  }

  function renderPivot() {
    const { measure, rows, cols, view } = X.pv;
    $('#pv-measure').value = measure;
    $('#pv-rows').value = rows;
    $('#pv-cols').value = cols;
    $('#pv-view').value = view;
    $('#pv-delete').hidden = !X.pv.name || !savedReports().some((r) => r.name === X.pv.name);
    const p = pivot(X.facts, { rows, cols, measure });
    X.lastPivot = p;
    if (p.error) return ($('#pv-out').innerHTML = `<p class="hint">${esc(p.error)}</p>`);
    if (!p.rows.length) return ($('#pv-out').innerHTML = '<p class="muted small">Keine Daten im Zeitraum.</p>');
    const M = MEASURES[measure];
    $('#pv-out').innerHTML = view === 'bar' && !cols
      ? hbars(p.rows.map((r) => ({ label: dimLabel(rows, r), value: p.rowTotal(r), text: M.fmt(p.rowTotal(r)) }))) + `<p class="muted small">Gesamt: <b>${esc(M.fmt(p.total))}</b></p>`
      : (view === 'bar' ? '<p class="muted small">Balken gibt es nur ohne Spalten-Merkmal – Darstellung als Tabelle.</p>' : '') + heatTable(p, rows, cols, measure);
  }

  function exportPivotCsv() {
    const p = X.lastPivot;
    if (!p || p.error) return;
    const { rows, cols, measure } = X.pv;
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    // Zahlen roh (Cent → Euro, Anteile als Dezimalzahl) mit Komma, damit Excel rechnen kann
    const n = (v) => (v == null ? '' : String(['revenue', 'avgTicket', 'revenuePerGuest', 'revpash'].includes(measure) ? (v / 100).toFixed(2) : Math.round(v * 10000) / 10000).replace('.', ','));
    const head = [DIMENSIONS[rows].label, ...(cols ? p.cols.map((c) => dimLabel(cols, c)) : [MEASURES[measure].label]), ...(cols ? ['Gesamt'] : [])];
    const lines = p.rows.map((r) => [dimLabel(rows, r), ...(cols ? p.cols.map((c) => n(p.cell(r, c))) : [n(p.rowTotal(r))]), ...(cols ? [n(p.rowTotal(r))] : [])]);
    lines.push(['Gesamt', ...(cols ? p.cols.map((c) => n(p.colTotal(c))) : []), n(p.total)]);
    const blob = new Blob(['﻿' + [head, ...lines].map((l) => l.map(q).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `auswertung-${measure}-${X.from}_${X.to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function render() {
    renderKpis();
    renderTrend();
    renderHeat();
    renderTop();
    renderTables();
    renderDistribution('#mx-groups', 'group');
    renderDistribution('#mx-lead', 'leadBucket');
    renderPivot();
  }

  // ------------------------------------------------------------ Ereignisse

  $('#mx-trend-measure').innerHTML = ['revenue', 'bookings', 'guests', 'occupancy', 'avgTicket'].map((m) => `<option value="${m}">${esc(MEASURES[m].label)}</option>`).join('');
  fillPivotControls();

  $('#mx-range').addEventListener('change', (e) => {
    X.range = e.target.value;
    if (X.range !== 'custom') load();
  });
  for (const id of ['#mx-from', '#mx-to']) {
    $(id).addEventListener('change', () => {
      X.range = 'custom';
      $('#mx-range').value = 'custom';
      X.from = $('#mx-from').value;
      X.to = $('#mx-to').value;
      if (X.from && X.to) load();
    });
  }
  $('#mx-floor').addEventListener('change', (e) => {
    X.floor = e.target.value;
    load();
  });
  $('#mx-trend-measure').addEventListener('change', (e) => {
    X.trend = e.target.value;
    renderTrend();
  });
  $('#mx-tables').addEventListener('click', (e) => {
    const k = e.target.closest('[data-sort]')?.dataset.sort;
    if (!k) return;
    X.tableSort = [k, X.tableSort[0] === k ? -X.tableSort[1] : k === 'table' ? 1 : -1];
    renderTables();
  });

  for (const [id, key] of [['#pv-measure', 'measure'], ['#pv-rows', 'rows'], ['#pv-cols', 'cols'], ['#pv-view', 'view']]) {
    $(id).addEventListener('change', (e) => {
      X.pv = { ...X.pv, [key]: e.target.value, name: '' };
      $('#pv-saved').value = '';
      renderPivot();
    });
  }
  $('#pv-saved').addEventListener('change', (e) => {
    const v = e.target.value;
    if (!v) return;
    X.pv = { ...(v[0] === 'p' ? PRESETS : savedReports())[Number(v.slice(1))] };
    renderPivot();
  });
  $('#pv-save').addEventListener('click', async () => {
    const name = prompt('Name des Berichts:', X.pv.name || `${MEASURES[X.pv.measure].label} je ${DIMENSIONS[X.pv.rows].label}`)?.trim();
    if (!name) return;
    const { measure, rows, cols, view } = X.pv;
    await ctx.call('/api/admin/reports', { method: 'POST', body: { name, measure, rows, cols, view } });
    X.pv = { ...X.pv, name };
    await loadReports();
    $('#pv-saved').value = `s${savedReports().findIndex((r) => r.name === name)}`;
    renderPivot();
  });
  $('#pv-delete').addEventListener('click', async () => {
    if (!confirm(`Bericht „${X.pv.name}“ löschen?`)) return;
    const r = savedReports().find((x) => x.name === X.pv.name);
    if (r) await ctx.call(`/api/admin/reports/${encodeURIComponent(r.id)}`, { method: 'DELETE' });
    X.pv = { ...X.pv, name: '' };
    await loadReports();
    renderPivot();
  });
  $('#pv-csv').addEventListener('click', exportPivotCsv);

  return { load };
}
