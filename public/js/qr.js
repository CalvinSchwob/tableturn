// QR-Code für Buchungscodes (Bestätigung, PDF) – ohne Bibliothek.
// Nach ISO/IEC 18004: Byte-Modus, Fehlerkorrektur M, Version 1–3 (bis 42 Zeichen, ein Block). Wallet-Pässe zeichnen
// ihren QR-Code selbst (Apple/Google); gelesen wird im Scanner (scan-admin.js).

// Version → [Datenbytes, Prüfbytes] bei Stufe M
const VERSIONS = { 1: [16, 10], 2: [28, 16], 3: [44, 26] };

// Multiplikation in GF(256), Polynom 0x11d
function mul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

/** Reed-Solomon-Prüfbytes für data. */
function reedSolomon(data, degree) {
  const divisor = new Array(degree).fill(0);
  divisor[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      divisor[j] = mul(divisor[j], root);
      if (j + 1 < degree) divisor[j] ^= divisor[j + 1];
    }
    root = mul(root, 2);
  }
  const rest = new Array(degree).fill(0);
  for (const b of data) {
    const factor = b ^ rest.shift();
    rest.push(0);
    divisor.forEach((c, i) => (rest[i] ^= mul(c, factor)));
  }
  return rest;
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

// Strafpunkte einer fertigen Matrix (Regeln 1–4), die Maske mit den wenigsten wird genommen
function penalty(m) {
  const n = m.length;
  const lines = [...m.map((r) => r.map(Number).join('')), ...m.map((_, x) => m.map((r) => Number(r[x])).join(''))];
  let p = 0;
  for (const l of lines) {
    for (const run of l.match(/0{5,}|1{5,}/g) || []) p += run.length - 2;
    p += 40 * ((l.match(/(?=1011101(0000))|(?=(0000)1011101)/g) || []).length);
  }
  for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) if (m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) p += 3;
  const dark = m.flat().filter(Boolean).length;
  return p + 10 * Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5);
}

/** QR-Matrix (Zeilen von true = dunkel) für text. */
export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(text)];
  const v = Object.keys(VERSIONS).map(Number).find((k) => bytes.length <= VERSIONS[k][0] - 2);
  if (!v) throw new Error('Text zu lang für den QR-Code (max. 42 Bytes).');
  const [dataLen, ecLen] = VERSIONS[v];

  // Datenbits: Modus „Byte“ (0100), Länge (8 Bit), Bytes, Abschluss, Füllbytes
  let bits = '0100' + bytes.length.toString(2).padStart(8, '0') + bytes.map((b) => b.toString(2).padStart(8, '0')).join('');
  bits += '0'.repeat(Math.min(4, dataLen * 8 - bits.length));
  bits += '0'.repeat((8 - (bits.length % 8)) % 8);
  const data = bits.match(/.{8}/g).map((b) => parseInt(b, 2));
  for (let i = 0; data.length < dataLen; i++) data.push(i % 2 ? 0x11 : 0xec);
  const codewords = [...data, ...reedSolomon(data, ecLen)];

  const n = 17 + 4 * v;
  const m = Array.from({ length: n }, () => new Array(n).fill(false));
  const fixed = Array.from({ length: n }, () => new Array(n).fill(false)); // Funktionsmuster, werden nicht maskiert
  const set = (x, y, dark) => {
    m[y][x] = dark;
    fixed[y][x] = true;
  };
  for (let i = 0; i < n; i++) set(6, i, i % 2 === 0), set(i, 6, i % 2 === 0); // Taktlinien
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
    // Suchmuster mit hellem Rand
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const [x, y] = [cx + dx, cy + dy];
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      if (x >= 0 && x < n && y >= 0 && y < n) set(x, y, d !== 2 && d !== 4);
    }
  }
  if (v > 1) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(n - 7 + dx, n - 7 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); // Ausrichtungsmuster

  const format = (mask) => {
    const d = mask; // Stufe M = 00
    let rem = d;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const f = ((d << 10) | rem) ^ 0x5412;
    const bit = (i) => ((f >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
    set(8, n - 8, true); // festes dunkles Modul
  };
  format(0); // reserviert die Formatfelder

  // Daten im Zickzack von unten rechts, Spalte 6 (Taktlinie) wird übersprungen
  let i = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < n; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = ((right + 1) & 2) === 0 ? n - 1 - vert : vert;
        if (!fixed[y][x] && i < codewords.length * 8) {
          m[y][x] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
          i++;
        }
      }
    }
  }

  let best = null;
  MASKS.forEach((fn, mask) => {
    const c = m.map((row, y) => row.map((dark, x) => (fixed[y][x] ? dark : dark !== fn(x, y))));
    const saved = m.map((r) => [...r]);
    m.splice(0, n, ...c);
    format(mask);
    const score = penalty(m);
    if (!best || score < best.score) best = { score, matrix: m.map((r) => [...r]) };
    m.splice(0, n, ...saved);
  });
  return best.matrix;
}

/** QR-Code als SVG mit heller Ruhezone (4 Module); module = Pixel je Modul (ganze Zahl → scharfe Kanten). */
export function qrSvg(text, { module = 4 } = {}) {
  const mx = qrMatrix(text);
  const size = mx.length + 8;
  let path = '';
  mx.forEach((row, y) => row.forEach((dark, x) => dark && (path += `M${x + 4} ${y + 4}h1v1h-1z`)));
  return `<svg class="qr-svg" width="${size * module}" height="${size * module}" viewBox="0 0 ${size} ${size}" role="img" aria-label="QR-Code ${text}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}
