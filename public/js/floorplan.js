// Zeichnet den Grundriss des Restaurants inkl. Tischen als SVG (Sitzplan im Airline-Stil).
// Der Grundriss ist datengetrieben (layout.elements) und im Admin-Editor bearbeitbar.

import { ELEMENT_TYPES } from './core.js';
import { POLY_ELEMENT_TYPES, tableOutline, isPolyTable, polygonChairs, ovalChairs, offsetPoints, labelPoint } from './shapes.js';

const NS = 'http://www.w3.org/2000/svg';

// Anzeigenamen und Standardwerte für neue Grundriss-Elemente
export const ELEMENT_META = {
  room: { name: 'Raum', w: 300, h: 240, label: 'Raum', min: 40, hasLabel: true },
  terrace: { name: 'Außenbereich', w: 240, h: 300, label: 'Terrasse', min: 40, hasLabel: true },
  service: { name: 'Küche / Service', w: 150, h: 110, label: 'Küche', min: 20, hasLabel: true },
  stairs: { name: 'Treppe', w: 90, h: 80, label: 'Treppe', min: 20, hasLabel: true },
  bar: { name: 'Theke', w: 140, h: 40, label: 'Bar', min: 10, hasLabel: true },
  pillar: { name: 'Säule', w: 24, h: 24, label: '', min: 6, hasLabel: false },
  window: { name: 'Fenster', w: 8, h: 70, label: '', min: 4, hasLabel: false },
  door: { name: 'Tür / Durchgang', w: 80, h: 12, label: '', min: 4, hasLabel: true },
  label: { name: 'Beschriftung', w: 140, h: 30, label: 'Text', min: 20, hasLabel: true },
};

export function svgEl(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}

function text(parent, x, y, content, cls) {
  const t = svgEl('text', { x, y, class: cls }, parent);
  t.textContent = content;
  return t;
}

export function toSvgPoint(svg, ev) {
  const p = svg.createSVGPoint();
  p.x = ev.clientX;
  p.y = ev.clientY;
  return p.matrixTransform(svg.getScreenCTM().inverse());
}

// ---------------------------------------------------------------- Grundriss-Elemente

const pointsAttr = (pts) => pts.map(([x, y]) => `${x},${y}`).join(' ');

export function drawElement(parent, e, { editing = false, avoid = [] } = {}) {
  const g = svgEl('g', { class: `el el-${e.type}`, 'data-el-id': e.id }, parent);
  const cx = e.x + e.w / 2;
  const cy = e.y + e.h / 2;

  // Nicht rechteckige Räume/Bereiche als Vieleck
  if (POLY_ELEMENT_TYPES.includes(e.type) && Array.isArray(e.points)) {
    const abs = offsetPoints(e.points, e.x, e.y);
    const cls = { room: 'wall', terrace: 'terrace', service: 'service', bar: 'bar' }[e.type];
    svgEl('polygon', { points: pointsAttr(abs), class: `${cls} shape`, 'stroke-linejoin': e.type === 'terrace' ? 'round' : 'miter' }, g);
    if (e.label) {
      const top = e.type === 'room' || e.type === 'terrace';
      const [lx, ly] = labelPoint(abs, { top, clearance: 22, avoid, halfWidth: e.label.length * 5 + 8 });
      text(g, lx, ly + 5, e.label, e.type === 'bar' ? 'label light' : 'label');
    }
    return g;
  }

  const rect = (cls, extra = {}) => svgEl('rect', { x: e.x, y: e.y, width: e.w, height: e.h, class: cls, ...extra }, g);
  switch (e.type) {
    case 'room':
      rect('wall', { rx: 4 });
      if (e.label) text(g, cx, e.y + 24, e.label, 'label');
      break;
    case 'terrace':
      rect('terrace', { rx: 16 });
      if (e.label) text(g, cx, e.y + 24, e.label, 'label');
      break;
    case 'service':
      rect('service');
      if (e.label) text(g, cx, cy + 5, e.label, 'label');
      break;
    case 'stairs': {
      rect('stairs');
      // Stufen quer zur längeren Seite
      const steps = svgEl('g', { class: 'steps' }, g);
      if (e.w >= e.h) for (let x = e.x + 10; x < e.x + e.w; x += 10) svgEl('line', { x1: x, y1: e.y, x2: x, y2: e.y + e.h }, steps);
      else for (let y = e.y + 10; y < e.y + e.h; y += 10) svgEl('line', { x1: e.x, y1: y, x2: e.x + e.w, y2: y }, steps);
      if (e.label) {
        const lw = Math.min(e.w - 8, e.label.length * 8 + 12);
        if (lw > 20) svgEl('rect', { x: cx - lw / 2, y: cy - 10, width: lw, height: 20, rx: 4, class: 'stairs-tag' }, g);
        text(g, cx, cy + 4, e.label, 'label small');
      }
      break;
    }
    case 'bar':
      rect('bar', { rx: Math.min(8, e.h / 2, e.w / 2) });
      if (e.label) text(g, cx, cy + 5, e.label, 'label light');
      break;
    case 'pillar':
      rect('pillar', { rx: 3 });
      break;
    case 'window':
      rect('window', { rx: Math.min(3, e.w / 2, e.h / 2) });
      break;
    case 'door':
      rect('door');
      if (e.label) {
        if (e.w >= e.h) text(g, cx, e.y + e.h + 17, e.label, 'label');
        else text(g, e.x + e.w + 8, cy + 5, e.label, 'label start');
      }
      break;
    case 'label':
      if (editing) rect('label-box', { rx: 4 });
      text(g, cx, cy + 6, e.label || 'Text', 'label big');
      break;
  }
  return g;
}

export function drawLayout(parent, layout, opts = {}) {
  const g = svgEl('g', { class: 'decor', 'aria-hidden': 'true' }, parent);
  const sorted = layout.elements
    .map((e, i) => [e, i])
    .sort((a, b) => ELEMENT_TYPES.indexOf(a[0].type) - ELEMENT_TYPES.indexOf(b[0].type) || a[1] - b[1]);
  // Flächen, die eine Raumbeschriftung nicht verdecken soll
  const avoid = layout.elements.filter((e) => ['service', 'bar', 'stairs'].includes(e.type));
  for (const [e] of sorted) drawElement(g, e, { ...opts, avoid: avoid.filter((a) => a !== e) });
  return g;
}

// ---------------------------------------------------------------- Tische

/** Stuhlpositionen relativ zur Tischmitte: [x, y, Drehung] */
export function chairPositions(t) {
  const pos = [];
  const n = t.seats;
  if (isPolyTable(t)) return polygonChairs(offsetPoints(tableOutline(t), -t.w / 2, -t.h / 2), n);
  if (t.shape === 'oval') return ovalChairs(t.w / 2, t.h / 2, n);
  if (t.shape === 'round') {
    const r = t.w / 2 + 13;
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n - Math.PI / 2;
      pos.push([Math.cos(a) * r, Math.sin(a) * r, (a * 180) / Math.PI + 90]);
    }
  } else {
    const horiz = t.w >= t.h;
    const len = horiz ? t.w : t.h;
    const off = (horiz ? t.h : t.w) / 2 + 13;
    const place = (count, side) => {
      for (let i = 0; i < count; i++) {
        const p = -len / 2 + (len * (i + 0.5)) / count;
        if (horiz) pos.push([p, side * off, side > 0 ? 180 : 0]);
        else pos.push([side * off, p, side > 0 ? 90 : -90]);
      }
    };
    place(Math.ceil(n / 2), -1);
    place(Math.floor(n / 2), 1);
  }
  return pos;
}

export function drawTable(parent, t, st = {}) {
  const cls = ['table', st.status || 'free', st.selected && 'selected', st.dim && 'dim'].filter(Boolean).join(' ');
  const g = svgEl('g', { class: cls, transform: `translate(${t.x},${t.y})`, 'data-id': t.id, tabindex: 0, role: 'button' }, parent);
  if (st.title) svgEl('title', {}, g).textContent = st.title;

  for (const [x, y, rot] of chairPositions(t)) {
    svgEl('rect', { x: -10, y: -6, width: 20, height: 12, rx: 4, class: 'chair', transform: `translate(${x},${y}) rotate(${rot})` }, g);
  }
  let [lx, ly] = [0, 0];
  if (t.shape === 'round') svgEl('circle', { r: t.w / 2, class: 'top' }, g);
  else if (t.shape === 'oval') svgEl('ellipse', { rx: t.w / 2, ry: t.h / 2, class: 'top' }, g);
  else if (isPolyTable(t)) {
    const pts = offsetPoints(tableOutline(t), -t.w / 2, -t.h / 2);
    svgEl('polygon', { points: pointsAttr(pts), class: 'top', 'stroke-linejoin': 'round' }, g);
    [lx, ly] = labelPoint(pts);
  } else svgEl('rect', { x: -t.w / 2, y: -t.h / 2, width: t.w, height: t.h, rx: 8, class: 'top' }, g);

  text(g, lx, ly - 5, t.name, 'tname');
  text(g, lx, ly + 12, `${t.seats} P.`, 'tseats');
  return g;
}

/**
 * Statischer Sitzplan (Buchungsansicht).
 * @param {SVGSVGElement} svg
 * @param {{width:number,height:number,elements:Array}} layout
 * @param {Array} tables
 * @param {{getState:(t)=>{status:string,selected?:boolean,dim?:boolean,title?:string}, onSelect?:(t)=>void}} opts
 */
export function renderFloor(svg, layout, tables, opts) {
  svg.innerHTML = '';
  svg.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`);
  drawLayout(svg, layout);
  const layer = svgEl('g', { class: 'tables' }, svg);

  for (const t of tables) {
    const g = drawTable(layer, t, opts.getState(t));
    g.addEventListener('click', () => opts.onSelect?.(t));
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        opts.onSelect?.(t);
      }
    });
  }
}
