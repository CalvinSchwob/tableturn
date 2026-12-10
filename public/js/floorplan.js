// Zeichnet den Grundriss des Restaurants inkl. Tischen als SVG (Sitzplan im Airline-Stil).

const NS = 'http://www.w3.org/2000/svg';
export const VIEW_W = 1000;
export const VIEW_H = 670;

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

function drawDecor(svg) {
  const g = svgEl('g', { class: 'decor', 'aria-hidden': 'true' }, svg);

  // Terrasse
  svgEl('rect', { x: 730, y: 10, width: 260, height: 620, rx: 16, class: 'terrace' }, g);
  text(g, 860, 34, 'Terrasse', 'label');

  // Gastraum (Außenwände)
  svgEl('rect', { x: 10, y: 10, width: 700, height: 620, rx: 4, class: 'wall' }, g);
  text(g, 315, 34, 'Gastraum', 'label');

  // Fenster an der linken Wand
  for (const y of [55, 175, 295, 415, 535]) svgEl('line', { x1: 10, y1: y, x2: 10, y2: y + 70, class: 'window' }, g);

  // Küche, Bar, WC
  svgEl('rect', { x: 540, y: 10, width: 170, height: 140, class: 'service hatched' }, g);
  text(g, 625, 85, 'Küche', 'label');
  svgEl('rect', { x: 560, y: 185, width: 130, height: 40, rx: 8, class: 'bar' }, g);
  text(g, 625, 210, 'Bar', 'label light');
  svgEl('rect', { x: 610, y: 560, width: 100, height: 70, class: 'service' }, g);
  text(g, 660, 600, 'WC', 'label');

  // Eingang (Lücke in der unteren Wand)
  svgEl('line', { x1: 125, y1: 630, x2: 205, y2: 630, class: 'door' }, g);
  text(g, 165, 655, '▲ Eingang', 'label');

  // Durchgang zur Terrasse
  svgEl('line', { x1: 710, y1: 285, x2: 710, y2: 355, class: 'door' }, g);
  svgEl('rect', { x: 710, y: 290, width: 20, height: 60, class: 'passage' }, g);
}

function chairPositions(t) {
  const pos = [];
  const n = t.seats;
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

function drawTable(parent, t, st) {
  const cls = ['table', st.status, st.selected && 'selected', st.dim && 'dim'].filter(Boolean).join(' ');
  const g = svgEl('g', { class: cls, transform: `translate(${t.x},${t.y})`, 'data-id': t.id, tabindex: 0, role: 'button' }, parent);
  if (st.title) svgEl('title', {}, g).textContent = st.title;

  for (const [x, y, rot] of chairPositions(t)) {
    svgEl('rect', { x: -10, y: -6, width: 20, height: 12, rx: 4, class: 'chair', transform: `translate(${x},${y}) rotate(${rot})` }, g);
  }
  if (t.shape === 'round') svgEl('circle', { r: t.w / 2, class: 'top' }, g);
  else svgEl('rect', { x: -t.w / 2, y: -t.h / 2, width: t.w, height: t.h, rx: 8, class: 'top' }, g);

  text(g, 0, -5, t.name, 'tname');
  text(g, 0, 12, `${t.seats} P.`, 'tseats');
  return g;
}

function toSvgPoint(svg, ev) {
  const p = svg.createSVGPoint();
  p.x = ev.clientX;
  p.y = ev.clientY;
  return p.matrixTransform(svg.getScreenCTM().inverse());
}

/**
 * @param {SVGSVGElement} svg
 * @param {Array} tables
 * @param {{getState:(t)=>{status:string,selected?:boolean,dim?:boolean,title?:string},
 *          onSelect?:(t)=>void, draggable?:boolean, onMove?:(t,x,y)=>void}} opts
 */
export function renderFloor(svg, tables, opts) {
  svg.innerHTML = '';
  svg.setAttribute('viewBox', `0 0 ${VIEW_W} ${VIEW_H}`);
  drawDecor(svg);
  const layer = svgEl('g', { class: 'tables' }, svg);

  for (const t of tables) {
    const g = drawTable(layer, t, opts.getState(t));

    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        opts.onSelect?.(t);
      }
    });

    if (!opts.draggable) {
      g.addEventListener('click', () => opts.onSelect?.(t));
      continue;
    }

    g.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      const origin = toSvgPoint(svg, ev);
      let moved = false;
      let nx = t.x;
      let ny = t.y;
      g.setPointerCapture(ev.pointerId);
      g.classList.add('dragging');

      const move = (e) => {
        const p = toSvgPoint(svg, e);
        const dx = p.x - origin.x;
        const dy = p.y - origin.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
        nx = Math.min(VIEW_W - 20, Math.max(20, Math.round((t.x + dx) / 5) * 5));
        ny = Math.min(VIEW_H - 20, Math.max(20, Math.round((t.y + dy) / 5) * 5));
        g.setAttribute('transform', `translate(${nx},${ny})`);
      };
      const up = () => {
        g.removeEventListener('pointermove', move);
        g.removeEventListener('pointerup', up);
        g.removeEventListener('pointercancel', up);
        g.classList.remove('dragging');
        if (moved) opts.onMove?.(t, nx, ny);
        else opts.onSelect?.(t);
      };
      g.addEventListener('pointermove', move);
      g.addEventListener('pointerup', up);
      g.addEventListener('pointercancel', up);
    });
  }
}
