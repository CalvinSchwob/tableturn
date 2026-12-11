// Geometrie für nicht-rechteckige Räume und Tischformen.
// Reine Funktionen ohne DOM – genutzt von Server (Validierung), Sitzplan und Editor.
//
// Vielecke werden als Liste von Eckpunkten [[x, y], ...] relativ zur linken oberen Ecke
// des umgebenden Rechtecks (Bounding Box, Breite w × Höhe h) gespeichert.

export const TABLE_SHAPES = ['round', 'oval', 'rect', 'L', 'U', 'T', 'poly'];
export const PRESET_SHAPES = ['L', 'U', 'T'];
export const TABLE_SHAPE_NAMES = { round: 'Rund', oval: 'Oval', rect: 'Eckig', L: 'L-Form', U: 'U-Form', T: 'T-Form', poly: 'Freie Form' };
// Grundriss-Elemente, die als Vieleck gezeichnet werden können
export const POLY_ELEMENT_TYPES = ['room', 'terrace', 'service', 'bar'];
export const SHAPE_LIMITS = { presetMin: 60, armMin: 20, maxTablePoints: 32, maxElementPoints: 64, minArea: 100 };

const CHAIR_GAP = 13; // Abstand Stuhlmitte zur Tischkante

// ---------------------------------------------------------------- Grundlagen

export function polygonArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

export function pointInPolygon(pts, x, y) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function distToSegment(px, py, [x1, y1], [x2, y2]) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2)) : 0;
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function distToPolygon(pts, x, y) {
  let d = Infinity;
  for (let i = 0; i < pts.length; i++) d = Math.min(d, distToSegment(x, y, pts[i], pts[(i + 1) % pts.length]));
  return d;
}

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

function segmentsIntersect(p1, p2, p3, p4) {
  const d1 = cross(p3, p4, p1);
  const d2 = cross(p3, p4, p2);
  const d3 = cross(p1, p2, p3);
  const d4 = cross(p1, p2, p4);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  const on = (p, q, r) => Math.min(p[0], q[0]) <= r[0] && r[0] <= Math.max(p[0], q[0]) && Math.min(p[1], q[1]) <= r[1] && r[1] <= Math.max(p[1], q[1]);
  return (d1 === 0 && on(p3, p4, p1)) || (d2 === 0 && on(p3, p4, p2)) || (d3 === 0 && on(p1, p2, p3)) || (d4 === 0 && on(p1, p2, p4));
}

/** true, wenn sich keine zwei nicht benachbarten Kanten berühren und die Fläche nicht entartet ist. */
export function isSimplePolygon(pts) {
  const n = pts.length;
  if (n < 3 || Math.abs(polygonArea(pts)) < SHAPE_LIMITS.minArea) return false;
  for (let i = 0; i < n; i++) {
    const [a, b] = [pts[i], pts[(i + 1) % n]];
    if (a[0] === b[0] && a[1] === b[1]) return false; // doppelter Punkt
    for (let j = i + 1; j < n; j++) {
      if (j === i || (j + 1) % n === i || (i + 1) % n === j) continue; // Nachbarkanten
      if (segmentsIntersect(a, b, pts[j], pts[(j + 1) % n])) return false;
    }
  }
  return true;
}

/** Überschneiden sich zwei (einfache) Vielecke? */
export function polygonsIntersect(a, b) {
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      if (segmentsIntersect(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true;
    }
  }
  return pointInPolygon(b, a[0][0], a[0][1]) || pointInPolygon(a, b[0][0], b[0][1]);
}

export const offsetPoints = (pts, dx, dy) => pts.map(([x, y]) => [x + dx, y + dy]);

/** Absolute Punkte -> { x, y, w, h, points (relativ) } mit enger Bounding Box. */
export function fitPoints(abs) {
  const xs = abs.map((p) => p[0]);
  const ys = abs.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y, points: abs.map(([px, py]) => [px - x, py - y]) };
}

/** Um 90° im Uhrzeigersinn drehen: Box (w, h) -> (h, w). */
export const rotatePoints = (pts, w, h) => pts.map(([x, y]) => [h - y, x]);
export const mirrorPoints = (pts, w, h, axis) => pts.map(([x, y]) => (axis === 'x' ? [w - x, y] : [x, h - y])).reverse();
export const scalePoints = (pts, w0, h0, w1, h1) =>
  pts.map(([x, y]) => [Math.round(w0 ? (x * w1) / w0 : 0), Math.round(h0 ? (y * h1) / h0 : 0)]);

// ---------------------------------------------------------------- Vorlagen (L, U, T, …)

function basePreset(shape, W, H, a) {
  switch (shape) {
    case 'L': // senkrechter Schenkel links, waagrechter unten
      return [[0, 0], [a, 0], [a, H - a], [W, H - a], [W, H], [0, H]];
    case 'U': // Öffnung oben
      return [[0, 0], [a, 0], [a, H - a], [W - a, H - a], [W - a, 0], [W, 0], [W, H], [0, H]];
    case 'T': {
      // Balken oben, Steg mittig nach unten
      const l = Math.round((W - a) / 2);
      return [[0, 0], [W, 0], [W, a], [l + a, a], [l + a, H], [l, H], [l, a], [0, a]];
    }
    case 'chamfer': // alle Ecken abgeschrägt
      return [[a, 0], [W - a, 0], [W, a], [W, H - a], [W - a, H], [a, H], [0, H - a], [0, a]];
    default:
      return [[0, 0], [W, 0], [W, H], [0, H]];
  }
}

/** Eckpunkte einer Vorlage in der Box w × h, gedreht um rot (0/90/180/270, im Uhrzeigersinn). */
export function presetPoints(shape, w, h, arm, rot = 0) {
  const turns = (((rot / 90) % 4) + 4) % 4;
  const swap = turns % 2 === 1;
  let W = swap ? h : w;
  let H = swap ? w : h;
  let pts = basePreset(shape, W, H, arm);
  for (let i = 0; i < turns; i++) {
    pts = rotatePoints(pts, W, H);
    [W, H] = [H, W];
  }
  return pts.map(([x, y]) => [Math.round(x), Math.round(y)]);
}

/** Erlaubter Bereich der Schenkelbreite bei L/U/T-Tischen. */
export function armRange(w, h) {
  return [SHAPE_LIMITS.armMin, Math.max(SHAPE_LIMITS.armMin, Math.floor(Math.min(w, h) / 2) - 10)];
}

/** Vorlagen für Räume/Bereiche (kind: rect | L | U | T | chamfer). null = Rechteck. */
export function roomPreset(kind, w, h) {
  const m = Math.min(w, h);
  if (kind === 'L') return presetPoints('L', w, h, Math.round(m * 0.5));
  if (kind === 'U') return presetPoints('U', w, h, Math.round(m * 0.34));
  if (kind === 'T') return presetPoints('T', w, h, Math.round(m * 0.45));
  if (kind === 'chamfer') return presetPoints('chamfer', w, h, Math.round(m * 0.22));
  return null;
}

// ---------------------------------------------------------------- Tische

export const isPolyTable = (t) => PRESET_SHAPES.includes(t.shape) || t.shape === 'poly';

/** Kontur des Tisches relativ zur linken oberen Ecke seiner Box (Kreis/Oval als 24-Eck). */
export function tableOutline(t) {
  if (t.shape === 'round' || t.shape === 'oval') {
    const n = 24;
    return Array.from({ length: n }, (_, i) => {
      const a = (2 * Math.PI * i) / n;
      return [t.w / 2 + (Math.cos(a) * t.w) / 2, t.h / 2 + (Math.sin(a) * t.h) / 2];
    });
  }
  if (PRESET_SHAPES.includes(t.shape)) return presetPoints(t.shape, t.w, t.h, t.arm, t.rot || 0);
  if (t.shape === 'poly' && Array.isArray(t.points)) return t.points;
  return [[0, 0], [t.w, 0], [t.w, t.h], [0, t.h]];
}

/** Kontur in Grundriss-Koordinaten. */
export const tableOutlineAbs = (t) => offsetPoints(tableOutline(t), t.x - t.w / 2, t.y - t.h / 2);

/**
 * Bringt Form-Felder eines Tisches in einen gültigen Zustand (mutiert t).
 * Wirft keine Fehler – ungültige Freiform-Punkte prüft validatePoints.
 */
export function normalizeTableShape(t) {
  if (t.shape === 'round') t.h = t.w;
  if (PRESET_SHAPES.includes(t.shape)) {
    t.w = Math.max(t.w, SHAPE_LIMITS.presetMin);
    t.h = Math.max(t.h, SHAPE_LIMITS.presetMin);
    const [mn, mx] = armRange(t.w, t.h);
    t.arm = Math.round(Math.min(mx, Math.max(mn, Number(t.arm) || 60)));
    t.rot = [0, 90, 180, 270].includes(Number(t.rot)) ? Number(t.rot) : 0;
  } else {
    delete t.arm;
    delete t.rot;
  }
  if (t.shape !== 'poly') delete t.points;
  return t;
}

/**
 * Prüft Eckpunkte (relativ zur Box w × h). Gibt die bereinigten Punkte zurück
 * oder wirft einen Error mit verständlicher Meldung.
 */
export function validatePoints(points, w, h, max) {
  if (!Array.isArray(points) || points.length < 3 || points.length > max) {
    throw new Error(`Eine Form braucht 3 bis ${max} Eckpunkte.`);
  }
  const pts = points.map((p) => {
    if (!Array.isArray(p) || p.length !== 2) throw new Error('Ungültiger Eckpunkt.');
    const [x, y] = p.map(Number);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > w || y > h) {
      throw new Error('Ein Eckpunkt liegt außerhalb der Form.');
    }
    return [Math.round(x), Math.round(y)];
  });
  if (!isSimplePolygon(pts)) throw new Error('Die Form überschneidet sich selbst oder ist zu klein.');
  return pts;
}

// ---------------------------------------------------------------- Stühle

/** Stühle entlang der Kontur eines Vielecks verteilen. pts relativ zur Tischmitte. */
export function polygonChairs(pts, seats) {
  const n = pts.length;
  const sign = Math.sign(polygonArea(pts)) || 1;
  const edges = pts.map((a, i) => {
    const b = pts[(i + 1) % n];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const dir = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    // Außen-Normale: bei positiver Fläche (im SVG-Koordinatensystem im Uhrzeigersinn) links herum
    const normal = [dir[1] * sign, -dir[0] * sign];
    return { a, b, len, dir, normal };
  });
  // Innenecken brauchen mehr Platz, sonst stoßen dort die Stühle zweier Kanten aneinander
  const convex = pts.map((p, i) => cross(pts[(i - 1 + n) % n], p, pts[(i + 1) % n]) * sign > 0);
  for (let i = 0; i < n; i++) {
    const e = edges[i];
    e.from = convex[i] ? 10 : 30;
    const to = convex[(i + 1) % n] ? 10 : 30;
    e.usable = Math.max(0, e.len - e.from - to);
    e.k = 0;
  }
  const pool = edges.some((e) => e.usable > 0) ? edges.filter((e) => e.usable > 0) : edges;
  if (pool === edges) for (const e of edges) (e.from = 0), (e.usable = e.len);
  // Divisor-Verfahren: jeder Stuhl geht an die Kante mit dem größten verbleibenden Abstand
  for (let s = 0; s < seats; s++) {
    let best = pool[0];
    for (const e of pool) if (e.usable / (e.k + 1) > best.usable / (best.k + 1)) best = e;
    best.k++;
  }
  const out = [];
  for (const e of edges) {
    const rot = (Math.atan2(e.normal[1], e.normal[0]) * 180) / Math.PI + 90;
    for (let i = 0; i < e.k; i++) {
      const d = e.from + (e.usable * (i + 0.5)) / e.k;
      out.push([e.a[0] + e.dir[0] * d + e.normal[0] * CHAIR_GAP, e.a[1] + e.dir[1] * d + e.normal[1] * CHAIR_GAP, rot]);
    }
  }
  return out;
}

/** Stühle rund um ein Oval (Halbachsen rx, ry), gleichmäßig nach Umfang verteilt. */
export function ovalChairs(rx, ry, seats) {
  const N = 360;
  const pts = Array.from({ length: N + 1 }, (_, i) => {
    const a = (2 * Math.PI * i) / N - Math.PI / 2;
    return [a, Math.cos(a) * rx, Math.sin(a) * ry];
  });
  const cum = [0];
  for (let i = 1; i <= N; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
  const total = cum[N];
  const out = [];
  let j = 0;
  for (let s = 0; s < seats; s++) {
    const target = (total * s) / seats;
    while (j < N && cum[j + 1] < target) j++;
    const a = pts[j][0];
    const nx = Math.cos(a) / rx;
    const ny = Math.sin(a) / ry;
    const nl = Math.hypot(nx, ny);
    out.push([Math.cos(a) * rx + (nx / nl) * CHAIR_GAP, Math.sin(a) * ry + (ny / nl) * CHAIR_GAP, (Math.atan2(ny, nx) * 180) / Math.PI + 90]);
  }
  return out;
}

// ---------------------------------------------------------------- Beschriftung

/**
 * Gut lesbare Position für eine Beschriftung innerhalb eines Vielecks.
 * top=false: Punkt mit größtem Abstand zum Rand (Tischname),
 * top=true:  möglichst weit oben, aber mit genug Abstand zum Rand (Raumname).
 */
export function labelPoint(pts, { top = false, clearance = 26, avoid = [], halfWidth = 0 } = {}) {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const step = Math.max(2, Math.max(x1 - x0, y1 - y0) / 40);
  const cands = [];
  for (let y = y0 + step / 2; y < y1; y += step) {
    for (let x = x0 + step / 2; x < x1; x += step) {
      if (pointInPolygon(pts, x, y)) cands.push([x, y, distToPolygon(pts, x, y)]);
    }
  }
  // Punkte, an denen die Beschriftung andere Elemente (z. B. Küche) überdecken würde, nach Möglichkeit meiden
  const blocked = ([x, y]) => avoid.some((b) => x > b.x - halfWidth && x < b.x + b.w + halfWidth && y > b.y - 14 && y < b.y + b.h + 14);
  const free = cands.filter((c) => !blocked(c));
  if (free.length) cands.splice(0, cands.length, ...free);
  if (!cands.length) return [(x0 + x1) / 2, (y0 + y1) / 2];
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const maxD = Math.max(...cands.map((c) => c[2]));
  if (!top) {
    // Unter fast gleich guten Punkten den zur Mitte nächsten nehmen (ruhigeres Bild)
    const good = cands.filter((c) => c[2] >= maxD * 0.92);
    good.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy));
    return [good[0][0], good[0][1]];
  }
  const need = Math.min(clearance, maxD * 0.9);
  const good = cands.filter((c) => c[2] >= need);
  const minY = Math.min(...good.map((c) => c[1]));
  const row = good.filter((c) => c[1] <= minY + step * 0.5);
  row.sort((a, b) => b[2] - a[2] || Math.abs(a[0] - cx) - Math.abs(b[0] - cx));
  // In der obersten Zeile den Punkt nahe der Mitte des freien Abschnitts nehmen
  const xsRow = row.map((c) => c[0]);
  const mid = (Math.min(...xsRow) + Math.max(...xsRow)) / 2;
  row.sort((a, b) => Math.abs(a[0] - mid) - Math.abs(b[0] - mid));
  return [row[0][0], row[0][1]];
}
