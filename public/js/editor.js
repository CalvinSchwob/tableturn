// Grundriss-Editor für das Admin-Tool.
// Bearbeitet einen Entwurf (Stockwerke mit Grundriss-Elementen + Tische); erst "Speichern"
// überträgt alles in einem Schritt an den Server (PUT /api/admin/floorplan).

import { dateStr, esc, formatDateShort, nowMinutes, isBusyAt } from './util.js';
import { LAYOUT_LIMITS, TABLE_LIMITS, ELEMENT_TYPES } from './core.js';
import { ELEMENT_META, svgEl, drawLayout, drawTable, toSvgPoint, chairPositions } from './floorplan.js';

const $ = (s) => document.querySelector(s);
const clone = (o) => JSON.parse(JSON.stringify(o));
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const GRID = 10;
const AREA_TYPES = ['room', 'terrace', 'service', 'bar'];

/**
 * @param {{api:Function, call:Function, toast:(msg:string,type?:string,ms?:number)=>void,
 *          openEdit:(booking:object|null, defaults?:object)=>void, onSaved:(tables:Array)=>void}} ctx
 */
export function createEditor(ctx) {
  const svg = $('#ed-floor');
  const panel = $('#ed-panel');
  const palette = $('#ed-palette');
  const floorBar = $('#ed-floors');

  const E = {
    mode: 'tables', // 'tables' | 'layout'
    work: null, // Entwurf { floors, tables }
    floorId: null, // aktuell bearbeitetes Stockwerk
    savedJson: '',
    savedIds: new Set(),
    sel: null, // { kind: 'table' | 'el', id }
    undo: [],
    redo: [],
    snap: true,
    avail: {},
    drag: null,
    pendingSnap: null,
    bookings: {}, // Cache kommender Buchungen je Tisch
  };

  // ------------------------------------------------------------ Zustand & Verlauf

  const isDirty = () => !!E.work && JSON.stringify(E.work) !== E.savedJson;
  const snapshot = () => JSON.stringify(E.work);
  // L() = aktuelles Stockwerk (Grundfläche + Elemente)
  const L = () => E.work.floors.find((f) => f.id === E.floorId) || E.work.floors[0];
  const floorTables = () => E.work.tables.filter((t) => t.floorId === L().id);

  function fixFloor() {
    if (!E.work.floors.some((f) => f.id === E.floorId)) E.floorId = E.work.floors[0].id;
  }

  function pushUndo(snap = snapshot()) {
    E.undo.push(snap);
    if (E.undo.length > 100) E.undo.shift();
    E.redo = [];
    E.pendingSnap = null;
  }

  function restore(json) {
    E.work = JSON.parse(json);
    fixFloor();
    if (E.sel && !selected()) E.sel = null;
  }

  function undo() {
    if (!E.undo.length) return;
    E.redo.push(snapshot());
    restore(E.undo.pop());
    refreshAll();
  }

  function redo() {
    if (!E.redo.length) return;
    E.undo.push(snapshot());
    restore(E.redo.pop());
    refreshAll();
  }

  function setSaved({ floors, tables }) {
    E.work = clone({ floors, tables });
    fixFloor();
    E.savedJson = JSON.stringify(E.work);
    E.savedIds = new Set(tables.map((t) => t.id));
    E.bookings = {};
    if (E.sel && !selected()) E.sel = null;
  }

  function selected() {
    if (!E.sel || !E.work) return null;
    return E.sel.kind === 'table'
      ? floorTables().find((t) => t.id === E.sel.id)
      : L().elements.find((e) => e.id === E.sel.id);
  }

  function select(kind, id) {
    E.sel = kind ? { kind, id } : null;
  }

  function changed() {
    render();
    renderFloors();
    updateStatus();
  }

  function refreshAll() {
    renderFloors();
    renderPalette();
    render();
    renderPanel();
    updateStatus();
  }

  // ------------------------------------------------------------ Geometrie

  const boxOf = (kind, it) => (kind === 'table' ? { x: it.x - it.w / 2, y: it.y - it.h / 2, w: it.w, h: it.h } : { x: it.x, y: it.y, w: it.w, h: it.h });

  function applyBox(kind, it, b) {
    if (kind === 'table') {
      const w = Math.round(b.w);
      const h = it.shape === 'round' ? w : Math.round(b.h);
      it.w = w;
      it.h = h;
      it.x = Math.round(b.x + w / 2);
      it.y = Math.round(b.y + h / 2);
    } else {
      Object.assign(it, { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) });
    }
  }

  const minSize = (kind, it) => (kind === 'table' ? TABLE_LIMITS.minSize : ELEMENT_META[it.type].min);
  const maxSize = (kind) => (kind === 'table' ? TABLE_LIMITS.maxSize : Infinity);

  function handlePos(b, h) {
    const x = h.includes('w') ? b.x : h.includes('e') ? b.x + b.w : b.x + b.w / 2;
    const y = h.includes('n') ? b.y : h.includes('s') ? b.y + b.h : b.y + b.h / 2;
    return [x, y];
  }

  // Raum/Bereich, in dem ein Punkt liegt (kleinster umgebender Bereich gewinnt)
  const areaAt = (x, y) => areaAtFloor(L(), x, y);
  function areaAtFloor(floor, x, y) {
    const hits = floor.elements.filter(
      (e) => ['room', 'terrace'].includes(e.type) && e.label && x >= e.x && x <= e.x + e.w && y >= e.y && y <= e.y + e.h
    );
    hits.sort((a, b) => a.w * a.h - b.w * b.h);
    return hits[0]?.label || '';
  }

  function nextTableName() {
    const nums = E.work.tables.map((t) => /^T(\d+)$/i.exec(t.name)?.[1]).filter(Boolean).map(Number);
    return `T${Math.max(0, ...nums) + 1}`;
  }

  const tempId = (prefix) => `${prefix}-new-${Math.random().toString(36).slice(2, 8)}`;

  // Tische, deren Tischplatte oder Stühle sich mit einem anderen Tisch überschneiden
  function overlappingTables() {
    const ids = new Set();
    const items = floorTables().map((t) => ({ t, chairs: chairPositions(t).map(([x, y]) => [t.x + x, t.y + y]) }));
    const inBody = (t, x, y, pad) =>
      t.shape === 'round' ? Math.hypot(x - t.x, y - t.y) < t.w / 2 + pad : Math.abs(x - t.x) < t.w / 2 + pad && Math.abs(y - t.y) < t.h / 2 + pad;
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i];
        const b = items[j];
        const bodies =
          a.t.shape === 'round' && b.t.shape === 'round'
            ? Math.hypot(a.t.x - b.t.x, a.t.y - b.t.y) < (a.t.w + b.t.w) / 2
            : Math.abs(a.t.x - b.t.x) < (a.t.w + b.t.w) / 2 && Math.abs(a.t.y - b.t.y) < (a.t.h + b.t.h) / 2;
        const hit =
          bodies ||
          a.chairs.some(([x, y]) => inBody(b.t, x, y, 5)) ||
          b.chairs.some(([x, y]) => inBody(a.t, x, y, 5)) ||
          a.chairs.some(([x, y]) => b.chairs.some(([u, v]) => Math.hypot(x - u, y - v) < 16));
        if (hit) ids.add(a.t.id).add(b.t.id);
      }
    }
    return ids;
  }

  // ------------------------------------------------------------ Zeichnen

  function render() {
    if (!E.work) return;
    const { width, height } = L();
    svg.innerHTML = '';
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('class', `floor editor mode-${E.mode}`);

    const defs = svgEl('defs', {}, svg);
    const minor = svgEl('pattern', { id: 'ed-grid-minor', width: GRID, height: GRID, patternUnits: 'userSpaceOnUse' }, defs);
    svgEl('path', { d: `M ${GRID} 0 L 0 0 0 ${GRID}`, class: 'grid-minor' }, minor);
    const major = svgEl('pattern', { id: 'ed-grid-major', width: GRID * 5, height: GRID * 5, patternUnits: 'userSpaceOnUse' }, defs);
    svgEl('path', { d: `M ${GRID * 5} 0 L 0 0 0 ${GRID * 5}`, class: 'grid-major' }, major);
    svgEl('rect', { x: 0, y: 0, width, height, class: 'canvas' }, svg);
    svgEl('rect', { x: 0, y: 0, width, height, fill: 'url(#ed-grid-minor)', class: 'grid' }, svg);
    svgEl('rect', { x: 0, y: 0, width, height, fill: 'url(#ed-grid-major)', class: 'grid' }, svg);

    const decor = drawLayout(svg, L(), { editing: true });
    if (E.sel?.kind === 'el') decor.querySelector(`[data-el-id="${CSS.escape(E.sel.id)}"]`)?.classList.add('selected');

    const layer = svgEl('g', { class: 'tables' }, svg);
    const now = nowMinutes();
    const overlap = overlappingTables();
    for (const t of floorTables()) {
      const g = drawTable(layer, t, {
        status: isBusyAt(E.avail[t.id] || [], now) ? 'busy' : 'free',
        selected: E.sel?.kind === 'table' && E.sel.id === t.id,
        title: `Tisch ${t.name} · ${t.seats} Plätze${overlap.has(t.id) ? ' · überschneidet sich mit einem anderen Tisch' : ''}`,
      });
      if (overlap.has(t.id)) g.classList.add('overlap');
    }
    const warn = $('#ed-warn');
    if (warn) {
      warn.hidden = !overlap.size;
      warn.textContent = `⚠ ${overlap.size} Tische überschneiden sich`;
    }

    const it = selected();
    if (it) {
      const b = boxOf(E.sel.kind, it);
      const scale = width / Math.max(svg.clientWidth || width, 1);
      const hs = clamp(11 * scale, 8, 40);
      const g = svgEl('g', { class: 'sel-overlay' }, svg);
      svgEl('rect', { x: b.x - 3, y: b.y - 3, width: b.w + 6, height: b.h + 6, class: 'sel-box' }, g);
      for (const h of HANDLES) {
        const [x, y] = handlePos(b, h);
        svgEl('rect', { x: x - hs / 2, y: y - hs / 2, width: hs, height: hs, rx: 2, class: `handle h-${h}`, 'data-handle': h }, g);
      }
    }
  }

  function renderFloors() {
    floorBar.innerHTML =
      E.work.floors
        .map((f) => {
          const n = E.work.tables.filter((t) => t.floorId === f.id).length;
          return `<button type="button" role="tab" data-floor="${esc(f.id)}" class="${f.id === L().id ? 'active' : ''}" aria-selected="${f.id === L().id}">
            ${esc(f.name)} <span class="count" title="Tische">${n}</span></button>`;
        })
        .join('') +
      `<button type="button" class="add" data-add-floor title="Neues Stockwerk anlegen">＋ Stockwerk</button>`;
  }

  function renderPalette() {
    if (E.mode === 'tables') {
      palette.innerHTML = `
        <button type="button" class="btn ghost small" data-add-table="round">＋ Runder Tisch</button>
        <button type="button" class="btn ghost small" data-add-table="rect">＋ Eckiger Tisch</button>
        <span class="ed-warn" id="ed-warn" hidden></span>
        <span class="legend"><span><i class="sw free"></i>Jetzt frei</span><span><i class="sw busy"></i>Jetzt belegt</span></span>`;
    } else {
      palette.innerHTML = ELEMENT_TYPES.map(
        (t) => `<button type="button" class="btn ghost small" data-add-el="${t}"><i class="pal-ico pal-${t}"></i>${esc(ELEMENT_META[t].name)}</button>`
      ).join('');
    }
    for (const b of document.querySelectorAll('.segmented [data-mode]')) b.classList.toggle('active', b.dataset.mode === E.mode);
  }

  function updateStatus() {
    const dirty = isDirty();
    const st = $('#ed-status');
    st.textContent = dirty ? '● Nicht gespeichert' : '✓ Gespeichert';
    st.classList.toggle('dirty', dirty);
    $('#ed-save').disabled = !dirty;
    $('#ed-discard').disabled = !dirty;
    $('#ed-undo').disabled = !E.undo.length;
    $('#ed-redo').disabled = !E.redo.length;
    $('#tab-dirty').hidden = !dirty;
  }

  // ------------------------------------------------------------ Seitenleiste

  const num = (label, f, value, attrs = '') =>
    `<label>${label}<input type="number" data-f="${f}" value="${value}" ${attrs}></label>`;

  function areaOptions() {
    const set = new Set([...E.work.tables.map((t) => t.area), ...L().elements.filter((e) => AREA_TYPES.includes(e.type)).map((e) => e.label)]);
    return [...set].filter(Boolean).map((a) => `<option value="${esc(a)}">`).join('');
  }

  function renderPanel() {
    if (!E.work) return;
    const it = selected();
    if (!it) return renderOverview();
    if (E.sel.kind === 'table') return renderTablePanel(it);
    return renderElementPanel(it);
  }

  function renderOverview() {
    const { width, height, elements } = L();
    const tables = floorTables();
    const seats = tables.reduce((s, t) => s + t.seats, 0);
    const floors = E.work.floors;
    const idx = floors.indexOf(L());
    const list =
      E.mode === 'tables'
        ? [...tables]
            .sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }))
            .map((t) => `<button type="button" class="chip" data-pick="table:${esc(t.id)}">${esc(t.name)} <small>${t.seats} P.</small></button>`)
            .join('')
        : elements
            .map((e) => `<button type="button" class="chip" data-pick="el:${esc(e.id)}"><i class="pal-ico pal-${e.type}"></i>${esc(e.label || ELEMENT_META[e.type].name)}</button>`)
            .join('');

    panel.innerHTML = `
      <h3>${E.mode === 'tables' ? 'Tische &amp; Stühle' : 'Grundriss &amp; Räume'}</h3>
      <p class="muted small">${
        E.mode === 'tables'
          ? 'Tische verschieben, Größe ändern, Stühle hinzufügen oder entfernen. Wählen Sie einen Tisch für Details.'
          : 'Räume, Wände, Küche, Theke, Fenster, Türen und Säulen anpassen – z. B. nach einem Umbau. Wählen Sie ein Element für Details.'
      }</p>
      <h4>Stockwerk</h4>
      <div class="m-form">
        <label>Name<input data-f="name" data-scope="floor" value="${esc(L().name)}" maxlength="30"></label>
        <div class="floor-actions">
          <button type="button" class="btn ghost small" data-act="floor-up" ${idx <= 0 ? 'disabled' : ''} title="In der Reihenfolge nach vorne">◀ Nach vorne</button>
          <button type="button" class="btn ghost small" data-act="floor-down" ${idx >= floors.length - 1 ? 'disabled' : ''} title="In der Reihenfolge nach hinten">Nach hinten ▶</button>
          <button type="button" class="btn ghost small" data-act="floor-dup" title="Stockwerk mit Grundriss kopieren (ohne Tische)">Grundriss kopieren</button>
          <button type="button" class="btn danger small" data-act="floor-delete" ${floors.length < 2 ? 'disabled title="Das letzte Stockwerk kann nicht gelöscht werden"' : ''}>Löschen</button>
        </div>
      </div>
      <div class="stats">
        <div><b>${tables.length}</b><small>Tische</small></div>
        <div><b>${seats}</b><small>Plätze</small></div>
        <div><b>${elements.length}</b><small>Elemente</small></div>
      </div>
      <h4>Grundfläche</h4>
      <div class="m-form">
        <div class="row2">
          ${num('Breite', 'width', width, `min="${LAYOUT_LIMITS.minW}" max="${LAYOUT_LIMITS.maxW}" step="10" data-scope="layout"`)}
          ${num('Höhe', 'height', height, `min="${LAYOUT_LIMITS.minH}" max="${LAYOUT_LIMITS.maxH}" step="10" data-scope="layout"`)}
        </div>
        <label class="check"><input type="checkbox" id="ed-snap" ${E.snap ? 'checked' : ''}> Am Raster ausrichten (${GRID}er-Schritte)</label>
      </div>
      <h4>${E.mode === 'tables' ? 'Tische' : 'Elemente'} auf diesem Stockwerk</h4>
      <div class="chips">${list || '<span class="muted small">Noch nichts vorhanden.</span>'}</div>`;
  }

  function renderTablePanel(t) {
    const isNew = !E.savedIds.has(t.id);
    const { minSize: mn, maxSize: mx, minSeats, maxSeats } = TABLE_LIMITS;
    panel.innerHTML = `
      <div class="panel-head"><h3>Tisch ${esc(t.name)}</h3><button type="button" class="icon-btn" data-act="close" aria-label="Auswahl aufheben">✕</button></div>
      ${isNew ? '<p class="note">Neuer Tisch – wird beim Speichern angelegt.</p>' : ''}
      <div class="m-form">
        <div class="row2">
          <label>Name<input data-f="name" value="${esc(t.name)}" maxlength="20"></label>
          <label>Bereich<input data-f="area" value="${esc(t.area || '')}" maxlength="30" list="ed-areas"></label>
        </div>
        <datalist id="ed-areas">${areaOptions()}</datalist>
        <div class="field">
          <span>Stühle / Plätze</span>
          <div class="stepper">
            <button type="button" class="icon-btn" data-step="-1" aria-label="Stuhl entfernen" ${t.seats <= minSeats ? 'disabled' : ''}>−</button>
            <input type="number" data-f="seats" value="${t.seats}" min="${minSeats}" max="${maxSeats}">
            <button type="button" class="icon-btn" data-step="1" aria-label="Stuhl hinzufügen" ${t.seats >= maxSeats ? 'disabled' : ''}>+</button>
          </div>
        </div>
        ${
          E.work.floors.length > 1
            ? `<label>Stockwerk<select data-f="floorId">${E.work.floors
                .map((f) => `<option value="${esc(f.id)}" ${f.id === t.floorId ? 'selected' : ''}>${esc(f.name)}</option>`)
                .join('')}</select></label>`
            : ''
        }
        <label>Form<select data-f="shape">
          <option value="round" ${t.shape === 'round' ? 'selected' : ''}>Rund</option>
          <option value="rect" ${t.shape === 'rect' ? 'selected' : ''}>Eckig</option>
        </select></label>
        <div class="row2">
          ${num('Breite', 'w', t.w, `min="${mn}" max="${mx}" step="5"`)}
          ${num('Höhe', 'h', t.h, `min="${mn}" max="${mx}" step="5" ${t.shape === 'round' ? 'disabled title="Bei runden Tischen = Breite"' : ''}`)}
        </div>
        <div class="row2">
          ${num('X (Mitte)', 'x', t.x, `min="0" max="${L().width}"`)}
          ${num('Y (Mitte)', 'y', t.y, `min="0" max="${L().height}"`)}
        </div>
        <div class="form-actions">
          <button type="button" class="btn danger small" data-act="delete">Löschen</button>
          <span class="grow"></span>
          <button type="button" class="btn ghost small" data-act="duplicate">Duplizieren</button>
        </div>
      </div>
      ${
        isNew
          ? ''
          : `<h4>Kommende Buchungen</h4>
             <ul class="slots detail" id="ed-bookings"><li class="muted">Lädt …</li></ul>
             <button type="button" class="btn ghost small block" data-act="book">+ Buchung für ${esc(t.name)}</button>`
      }`;
    if (!isNew) loadBookings(t.id);
  }

  function renderElementPanel(e) {
    const meta = ELEMENT_META[e.type];
    panel.innerHTML = `
      <div class="panel-head"><h3><i class="pal-ico pal-${e.type}"></i>${esc(meta.name)}</h3><button type="button" class="icon-btn" data-act="close" aria-label="Auswahl aufheben">✕</button></div>
      <div class="m-form">
        <label>Typ<select data-f="type">
          ${ELEMENT_TYPES.map((t) => `<option value="${t}" ${t === e.type ? 'selected' : ''}>${esc(ELEMENT_META[t].name)}</option>`).join('')}
        </select></label>
        ${meta.hasLabel ? `<label>Beschriftung<input data-f="label" value="${esc(e.label)}" maxlength="40" placeholder="${e.type === 'door' ? 'z. B. ▲ Eingang' : ''}"></label>` : ''}
        <div class="row2">
          ${num('X', 'x', e.x, `step="1"`)}
          ${num('Y', 'y', e.y, `step="1"`)}
        </div>
        <div class="row2">
          ${num('Breite', 'w', e.w, `min="${meta.min}" step="1"`)}
          ${num('Höhe', 'h', e.h, `min="${meta.min}" step="1"`)}
        </div>
        <div class="form-actions">
          <button type="button" class="btn danger small" data-act="delete">Löschen</button>
          <span class="grow"></span>
          <button type="button" class="btn ghost small" data-act="duplicate">Duplizieren</button>
        </div>
      </div>
      <p class="muted small">${elementHint(e.type)}</p>`;
  }

  function elementHint(type) {
    return {
      room: 'Ein Raum mit Außenwänden. Für Wanddurchbrüche eine „Tür / Durchgang“ auf die Wand legen.',
      terrace: 'Außenbereich mit gestrichelter Begrenzung.',
      service: 'Nicht buchbare Fläche, z. B. Küche, WC, Lager oder Garderobe.',
      bar: 'Theke bzw. Tresen.',
      pillar: 'Säule oder anderes festes Hindernis.',
      stairs: 'Treppe zwischen den Stockwerken – am besten auf jedem Stockwerk an derselben Stelle platzieren.',
      window: 'Fenster – auf eine Außenwand legen.',
      door: 'Öffnung in einer Wand. Auf die Wand legen, damit diese an der Stelle unterbrochen wird.',
      label: 'Freie Beschriftung im Plan.',
    }[type];
  }

  async function loadBookings(id) {
    try {
      if (!E.bookings[id]) E.bookings[id] = (await ctx.call(`/api/admin/bookings?from=${dateStr()}&tableId=${encodeURIComponent(id)}`)).bookings;
    } catch {
      return;
    }
    const list = $('#ed-bookings');
    if (!list || E.sel?.id !== id) return;
    const bookings = E.bookings[id];
    list.innerHTML = bookings.length
      ? bookings
          .slice(0, 8)
          .map(
            (b) => `<li><button type="button" class="linkish" data-booking="${esc(b.id)}">
              <span><b>${esc(formatDateShort(b.date))}</b> ${esc(b.start)}–${esc(b.end)}</span>
              <span>${esc(b.firstName)} ${esc(b.lastName)} · ${b.guests} P.</span></button></li>`
          )
          .join('') + (bookings.length > 8 ? `<li class="muted">… und ${bookings.length - 8} weitere</li>` : '')
      : '<li class="muted">Keine kommenden Buchungen.</li>';
  }

  // ------------------------------------------------------------ Aktionen

  function addTable(shape) {
    pushUndo();
    const { width, height } = L();
    const n = floorTables().length % 5;
    const x = Math.round(width / 2 / GRID) * GRID + n * 20;
    const y = Math.round(height / 2 / GRID) * GRID + n * 20;
    const t = {
      id: tempId('t'),
      name: nextTableName(),
      floorId: L().id,
      area: areaAt(x, y),
      shape,
      x,
      y,
      w: shape === 'round' ? 70 : 100,
      h: shape === 'round' ? 70 : 60,
      seats: 4,
    };
    E.work.tables.push(t);
    select('table', t.id);
    refreshAll();
  }

  function addElement(type) {
    pushUndo();
    const m = ELEMENT_META[type];
    const { width, height } = L();
    const e = {
      id: tempId('e'),
      type,
      x: Math.max(0, Math.round((width - m.w) / 2)),
      y: Math.max(0, Math.round((height - m.h) / 2)),
      w: m.w,
      h: m.h,
      label: m.label,
    };
    L().elements.push(e);
    select('el', e.id);
    refreshAll();
  }

  function duplicate() {
    const it = selected();
    if (!it) return;
    pushUndo();
    const c = clone(it);
    const { width, height } = L();
    if (E.sel.kind === 'table') {
      c.id = tempId('t');
      c.name = nextTableName();
      c.x = clamp(c.x + 30, c.w / 2, width - c.w / 2);
      c.y = clamp(c.y + 30, c.h / 2, height - c.h / 2);
      E.work.tables.push(c);
    } else {
      c.id = tempId('e');
      c.x = clamp(c.x + 20, 0, Math.max(0, width - c.w));
      c.y = clamp(c.y + 20, 0, Math.max(0, height - c.h));
      L().elements.push(c);
    }
    select(E.sel.kind, c.id);
    refreshAll();
  }

  async function removeSelected() {
    const it = selected();
    if (!it) return;
    if (E.sel.kind === 'table') {
      if (E.savedIds.has(it.id)) {
        try {
          const { bookings } = await ctx.call(`/api/admin/bookings?from=${dateStr()}&tableId=${encodeURIComponent(it.id)}`);
          if (bookings.length) {
            ctx.toast(`Tisch ${it.name} hat noch ${bookings.length} kommende Buchung(en). Bitte diese zuerst auf einen anderen Tisch verschieben oder löschen.`, 'error', 7000);
            return;
          }
        } catch {
          return;
        }
      }
      pushUndo();
      E.work.tables = E.work.tables.filter((t) => t.id !== it.id);
    } else {
      pushUndo();
      L().elements = L().elements.filter((e) => e.id !== it.id);
    }
    select(null);
    refreshAll();
  }

  function nudge(dx, dy) {
    const it = selected();
    if (!it) return;
    pushUndo();
    const { width, height } = L();
    const b = boxOf(E.sel.kind, it);
    b.x = clamp(b.x + dx, Math.min(0, width - b.w), Math.max(0, width - b.w));
    b.y = clamp(b.y + dy, Math.min(0, height - b.h), Math.max(0, height - b.h));
    applyBox(E.sel.kind, it, b);
    changed();
    renderPanel();
  }

  async function save() {
    if (!isDirty()) return;
    const btn = $('#ed-save');
    btn.disabled = true;
    btn.textContent = 'Speichert …';
    const selName = E.sel?.kind === 'table' ? selected()?.name : null;
    try {
      const res = await ctx.call('/api/admin/floorplan', { method: 'PUT', body: E.work });
      setSaved(res);
      // Neue Tische erhalten vom Server eine endgültige ID -> Auswahl über den Namen wiederherstellen
      if (selName) {
        const t = res.tables.find((x) => x.name === selName);
        select(t ? 'table' : null, t?.id);
      }
      E.undo = [];
      E.redo = [];
      ctx.onSaved(res.tables, res.floors);
      ctx.toast('Grundriss gespeichert – die Buchungsansicht zeigt jetzt den neuen Stand.');
      if (res.warnings?.length) {
        ctx.toast(
          `Achtung: ${res.warnings.length} kommende Buchung(en) haben mehr Gäste als Plätze am Tisch:\n` +
            res.warnings.slice(0, 4).join('\n') +
            (res.warnings.length > 4 ? '\n…' : ''),
          'warn',
          12000
        );
      }
    } catch (err) {
      ctx.toast(err.message, 'error', 9000);
    } finally {
      btn.textContent = 'Speichern';
      refreshAll();
    }
  }

  function discard() {
    if (!isDirty() || !confirm('Alle ungespeicherten Änderungen am Grundriss verwerfen?')) return;
    pushUndo();
    restore(E.savedJson);
    refreshAll();
  }

  // ------------------------------------------------------------ Stockwerke

  function setFloor(id) {
    if (id === L().id) return;
    E.floorId = id;
    select(null);
    refreshAll();
  }

  function uniqueFloorName(base) {
    const names = new Set(E.work.floors.map((f) => f.name.toLowerCase()));
    if (!names.has(base.toLowerCase())) return base;
    for (let i = 2; ; i++) if (!names.has(`${base} (${i})`.toLowerCase())) return `${base} (${i})`;
  }

  function addFloor() {
    if (E.work.floors.length >= LAYOUT_LIMITS.maxFloors) {
      ctx.toast(`Maximal ${LAYOUT_LIMITS.maxFloors} Stockwerke möglich.`, 'error');
      return;
    }
    pushUndo();
    const { width, height } = L();
    const f = {
      id: tempId('f'),
      name: uniqueFloorName(`${E.work.floors.length}. Obergeschoss`),
      width,
      height,
      elements: [{ id: tempId('e'), type: 'room', x: 10, y: 10, w: width - 20, h: height - 20, label: 'Raum' }],
    };
    E.work.floors.push(f);
    E.floorId = f.id;
    E.mode = 'layout';
    select(null);
    refreshAll();
    ctx.toast(`${f.name} angelegt – Name und Grundriss rechts bzw. im Plan anpassen.`);
  }

  // Grundriss (ohne Tische) als neues Stockwerk kopieren, z. B. für gleich geschnittene Etagen
  function duplicateFloor() {
    if (E.work.floors.length >= LAYOUT_LIMITS.maxFloors) {
      ctx.toast(`Maximal ${LAYOUT_LIMITS.maxFloors} Stockwerke möglich.`, 'error');
      return;
    }
    pushUndo();
    const src = L();
    const f = clone(src);
    f.id = tempId('f');
    f.name = uniqueFloorName(`${src.name} (Kopie)`);
    f.elements.forEach((e) => (e.id = tempId('e')));
    E.work.floors.splice(E.work.floors.indexOf(src) + 1, 0, f);
    E.floorId = f.id;
    select(null);
    refreshAll();
  }

  function moveFloor(dir) {
    const fl = E.work.floors;
    const i = fl.indexOf(L());
    const j = i + dir;
    if (j < 0 || j >= fl.length) return;
    pushUndo();
    [fl[i], fl[j]] = [fl[j], fl[i]];
    refreshAll();
  }

  async function deleteFloor() {
    const floor = L();
    if (E.work.floors.length < 2) return;
    const tables = floorTables();
    const saved = tables.filter((t) => E.savedIds.has(t.id));
    if (saved.length) {
      try {
        const { bookings } = await ctx.call(`/api/admin/bookings?from=${dateStr()}`);
        const ids = new Set(saved.map((t) => t.id));
        const hits = bookings.filter((b) => ids.has(b.tableId));
        if (hits.length) {
          const names = [...new Set(hits.map((b) => b.tableName))].join(', ');
          ctx.toast(
            `${floor.name} kann nicht gelöscht werden: Tisch ${names} hat noch ${hits.length} kommende Buchung(en). ` +
              'Bitte zuerst verschieben – oder die Tische vorher auf ein anderes Stockwerk umziehen.',
            'error',
            9000
          );
          return;
        }
      } catch {
        return;
      }
    }
    if (!confirm(`Stockwerk „${floor.name}“ mit ${tables.length} Tisch(en) und ${floor.elements.length} Element(en) löschen?`)) return;
    pushUndo();
    E.work.tables = E.work.tables.filter((t) => t.floorId !== floor.id);
    E.work.floors = E.work.floors.filter((f) => f.id !== floor.id);
    fixFloor();
    select(null);
    refreshAll();
  }

  function setMode(mode) {
    if (E.mode === mode) return;
    E.mode = mode;
    if (E.sel && (E.sel.kind === 'table') !== (mode === 'tables')) select(null);
    refreshAll();
  }

  // ------------------------------------------------------------ Eingaben in der Seitenleiste

  function fieldValue(it, f) {
    if (f === 'width' || f === 'height') return L()[f];
    return it?.[f];
  }

  function applyField(input) {
    const f = input.dataset.f;
    const scope = input.dataset.scope;
    const it = scope ? null : selected();
    if (!it && !scope) return;
    if (E.pendingSnap) pushUndo(E.pendingSnap);

    const raw = input.value;
    const isNum = input.type === 'number';
    const n = Number(raw);
    if (isNum && (raw === '' || !Number.isFinite(n))) return;

    if (scope === 'floor') {
      L().name = raw.slice(0, 30);
    } else if (scope === 'layout') {
      const lim = f === 'width' ? [LAYOUT_LIMITS.minW, LAYOUT_LIMITS.maxW] : [LAYOUT_LIMITS.minH, LAYOUT_LIMITS.maxH];
      L()[f] = clamp(Math.round(n), ...lim);
    } else if (E.sel.kind === 'table') {
      const T = TABLE_LIMITS;
      if (f === 'name' || f === 'area') it[f] = raw.slice(0, f === 'name' ? 20 : 30);
      else if (f === 'shape') {
        it.shape = raw;
        if (raw === 'round') it.h = it.w;
      } else if (f === 'seats') it.seats = clamp(Math.round(n), T.minSeats, T.maxSeats);
      else if (f === 'w' || f === 'h') {
        it[f] = clamp(Math.round(n), T.minSize, T.maxSize);
        if (it.shape === 'round') it.h = it.w;
      } else if (f === 'x') it.x = clamp(Math.round(n), 0, L().width);
      else if (f === 'y') it.y = clamp(Math.round(n), 0, L().height);
      else if (f === 'floorId') {
        // Tisch auf ein anderes Stockwerk verschieben und dorthin wechseln
        const target = E.work.floors.find((fl) => fl.id === raw);
        if (!target) return;
        it.floorId = target.id;
        it.x = clamp(it.x, it.w / 2, target.width - it.w / 2);
        it.y = clamp(it.y, it.h / 2, target.height - it.h / 2);
        it.area = areaAtFloor(target, it.x, it.y) || it.area;
        E.floorId = target.id;
      }
    } else {
      if (f === 'label') it.label = raw.slice(0, 40);
      else if (f === 'type') it.type = raw;
      else if (f === 'w' || f === 'h') it[f] = Math.max(ELEMENT_META[it.type].min, Math.round(n));
      else if (f === 'x' || f === 'y') it[f] = Math.round(n);
    }
    changed();
  }

  // ------------------------------------------------------------ Maus / Touch

  svg.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 || !E.work) return;
    E.pendingSnap = null;
    const handle = ev.target.closest('[data-handle]');
    const tableG = ev.target.closest('.tables [data-id]');
    const elG = ev.target.closest('[data-el-id]');
    const prevSel = JSON.stringify(E.sel);

    let mode = 'move';
    if (handle && selected()) mode = 'resize';
    else if (E.mode === 'tables' && tableG) select('table', tableG.dataset.id);
    else if (E.mode === 'layout' && elG) select('el', elG.dataset.elId);
    else {
      select(null);
      render();
      if (prevSel !== 'null') renderPanel();
      return;
    }

    const it = selected();
    E.drag = {
      mode,
      handle: handle?.dataset.handle,
      start: toSvgPoint(svg, ev),
      orig: boxOf(E.sel.kind, it),
      snap: snapshot(),
      moved: false,
    };
    svg.setPointerCapture(ev.pointerId);
    ev.preventDefault();
    if (JSON.stringify(E.sel) !== prevSel) {
      render();
      renderPanel();
    }
  });

  svg.addEventListener('pointermove', (ev) => {
    const d = E.drag;
    if (!d) return;
    const p = toSvgPoint(svg, ev);
    let dx = p.x - d.start.x;
    let dy = p.y - d.start.y;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
    d.moved = true;
    if (E.snap && !ev.shiftKey) {
      dx = Math.round(dx / GRID) * GRID;
      dy = Math.round(dy / GRID) * GRID;
    }

    const it = selected();
    const kind = E.sel.kind;
    const { width, height } = L();
    let { x, y, w, h } = d.orig;

    if (d.mode === 'move') {
      x = clamp(x + dx, Math.min(0, width - w), Math.max(0, width - w));
      y = clamp(y + dy, Math.min(0, height - h), Math.max(0, height - h));
    } else {
      const mn = minSize(kind, it);
      const mx = maxSize(kind);
      const hd = d.handle;
      if (hd.includes('w')) {
        const right = x + w;
        const nx = clamp(x + dx, Math.max(0, right - mx), right - mn);
        w = right - nx;
        x = nx;
      }
      if (hd.includes('e')) w = clamp(w + dx, mn, Math.min(mx, width - x));
      if (hd.includes('n')) {
        const bottom = y + h;
        const ny = clamp(y + dy, Math.max(0, bottom - mx), bottom - mn);
        h = bottom - ny;
        y = ny;
      }
      if (hd.includes('s')) h = clamp(h + dy, mn, Math.min(mx, height - y));
      if (kind === 'table' && it.shape === 'round') {
        const s = Math.max(w, h);
        if (hd.includes('w')) x = x + w - s;
        if (hd.includes('n')) y = y + h - s;
        w = h = s;
      }
    }
    applyBox(kind, it, { x, y, w, h });
    render();
  });

  function endDrag() {
    const d = E.drag;
    E.drag = null;
    if (!d || !d.moved) return;
    const it = selected();
    // Tisch in einen anderen Raum geschoben -> Bereich automatisch mitziehen
    if (E.sel.kind === 'table' && d.mode === 'move') {
      const before = areaAt(d.orig.x + d.orig.w / 2, d.orig.y + d.orig.h / 2);
      const after = areaAt(it.x, it.y);
      if (after && (it.area || '') === before) it.area = after;
    }
    pushUndo(d.snap);
    updateStatus();
    renderPanel();
  }
  svg.addEventListener('pointerup', endDrag);
  svg.addEventListener('pointercancel', endDrag);

  // ------------------------------------------------------------ Bedienelemente

  document.querySelector('.segmented').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mode]');
    if (b) setMode(b.dataset.mode);
  });
  floorBar.addEventListener('click', (e) => {
    if (e.target.closest('[data-add-floor]')) return addFloor();
    const b = e.target.closest('[data-floor]');
    if (b) setFloor(b.dataset.floor);
  });
  palette.addEventListener('click', (e) => {
    const t = e.target.closest('[data-add-table]');
    if (t) return addTable(t.dataset.addTable);
    const el = e.target.closest('[data-add-el]');
    if (el) addElement(el.dataset.addEl);
  });
  $('#ed-undo').addEventListener('click', undo);
  $('#ed-redo').addEventListener('click', redo);
  $('#ed-save').addEventListener('click', save);
  $('#ed-discard').addEventListener('click', discard);

  panel.addEventListener('focusin', (e) => {
    if (e.target.matches('[data-f]')) E.pendingSnap = snapshot();
  });
  panel.addEventListener('input', (e) => {
    if (e.target.matches('[data-f]')) applyField(e.target);
  });
  panel.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'ed-snap') {
      E.snap = t.checked;
      return;
    }
    if (!t.matches('[data-f]')) return;
    applyField(t);
    if (t.tagName === 'SELECT') {
      renderPanel(); // z. B. Höhe bei runden Tischen sperren, Beschriftungsfeld ein-/ausblenden
    } else if (t.type === 'number') {
      t.value = fieldValue(t.dataset.scope ? null : selected(), t.dataset.f); // korrigierten Wert anzeigen
    }
    if (t.dataset.f === 'name') renderPanel();
  });
  panel.addEventListener('click', (e) => {
    const step = e.target.closest('[data-step]');
    if (step) {
      const it = selected();
      if (!it) return;
      pushUndo();
      it.seats = clamp(it.seats + Number(step.dataset.step), TABLE_LIMITS.minSeats, TABLE_LIMITS.maxSeats);
      changed();
      renderPanel();
      return;
    }
    const pick = e.target.closest('[data-pick]');
    if (pick) {
      const [kind, ...rest] = pick.dataset.pick.split(':');
      select(kind, rest.join(':'));
      refreshAll();
      return;
    }
    const bk = e.target.closest('[data-booking]');
    if (bk) {
      const b = Object.values(E.bookings).flat().find((x) => x.id === bk.dataset.booking);
      if (b) ctx.openEdit(b);
      return;
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') {
      select(null);
      refreshAll();
    } else if (act === 'delete') removeSelected();
    else if (act === 'duplicate') duplicate();
    else if (act === 'floor-up') moveFloor(-1);
    else if (act === 'floor-down') moveFloor(1);
    else if (act === 'floor-dup') duplicateFloor();
    else if (act === 'floor-delete') deleteFloor();
    else if (act === 'book') ctx.openEdit(null, { tableId: E.sel.id, date: dateStr() });
  });

  document.addEventListener('keydown', (e) => {
    if ($('#tab-tables').hidden || !$('#edit-modal').hidden || !E.work) return;
    if (e.target.closest('input, select, textarea')) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && key === 'z') {
      e.preventDefault();
      e.shiftKey ? redo() : undo();
    } else if (mod && key === 'y') {
      e.preventDefault();
      redo();
    } else if (mod && key === 'd') {
      e.preventDefault();
      duplicate();
    } else if (mod && key === 's') {
      e.preventDefault();
      save();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && E.sel) {
      e.preventDefault();
      removeSelected();
    } else if (e.key === 'Escape' && E.sel) {
      select(null);
      refreshAll();
    } else if (e.key.startsWith('Arrow') && E.sel) {
      e.preventDefault();
      const s = e.shiftKey ? GRID : 1;
      const dx = e.key === 'ArrowLeft' ? -s : e.key === 'ArrowRight' ? s : 0;
      const dy = e.key === 'ArrowUp' ? -s : e.key === 'ArrowDown' ? s : 0;
      nudge(dx, dy);
    }
  });

  window.addEventListener('beforeunload', (e) => {
    if (isDirty()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  window.addEventListener('resize', () => {
    if (!$('#tab-tables').hidden) render(); // Griffgröße an Darstellungsgröße anpassen
  });

  // ------------------------------------------------------------ Öffentliche Schnittstelle

  return {
    isDirty,
    /** Lädt Grundriss und Tische – ein ungespeicherter Entwurf bleibt erhalten. */
    async load() {
      E.avail = (await ctx.api(`/api/availability?date=${dateStr()}`)).bookings;
      if (!isDirty()) setSaved(await ctx.api('/api/tables'));
      E.bookings = {};
      refreshAll();
    },
    discardSilently() {
      if (E.work) restore(E.savedJson);
    },
  };
}
