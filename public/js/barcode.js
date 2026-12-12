// Code 128 (Zeichensatz B) für Buchungscodes: Erzeugen (SVG, PDF) und Lesen aus einem Kamerabild.
// Ohne Bibliothek: der Browser-eigene BarcodeDetector fehlt u. a. in Chrome/Edge unter Windows.

// Breiten von Strich/Lücke je Symbol 0–106 (6 Elemente = 11 Module; 106 = Stopp, 7 Elemente = 13 Module)
const PATTERNS = (
  '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 ' +
  '123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 ' +
  '232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 ' +
  '313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 ' +
  '111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 ' +
  '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 ' +
  '114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'
)
  .split(' ')
  .map((p) => [...p].map(Number));
const START_B = 104;
const STOP = 106;
export const QUIET = 10; // Ruhezone links/rechts in Modulen

/** Modulbreiten (Strich, Lücke, Strich, …) für Text aus ASCII 32–126. */
export function code128(text) {
  const values = [...text].map((ch) => {
    const v = ch.charCodeAt(0) - 32;
    if (v < 0 || v > 94) throw new Error(`Zeichen „${ch}“ nicht in Code 128 B`);
    return v;
  });
  const check = values.reduce((sum, v, i) => sum + v * (i + 1), START_B) % 103;
  return [START_B, ...values, check, STOP].flatMap((v) => PATTERNS[v]);
}

/** Barcode als SVG (schwarz auf weiß mit Ruhezone); ganze Pixel je Modul, sonst rastert der Bildschirm die Striche ungleich. */
export function barcodeSvg(text, { height = 56, module = 2 } = {}) {
  const widths = code128(text);
  const total = widths.reduce((a, b) => a + b, 0) + 2 * QUIET;
  let x = QUIET;
  let path = '';
  widths.forEach((w, i) => {
    if (i % 2 === 0) path += `M${x} 0h${w}v${height}h-${w}z`;
    x += w;
  });
  return `<svg class="barcode-svg" width="${total * module}" height="${height}" viewBox="0 0 ${total} ${height}" preserveAspectRatio="none" role="img" aria-label="Barcode ${text}" shape-rendering="crispEdges"><rect width="${total}" height="${height}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}

// ---------------------------------------------------------------- Lesen

// Bestes Symbol für n Elementbreiten (normiert auf die Modulzahl) – null, wenn keins gut genug passt
function match(widths, from, n, modules) {
  let sum = 0;
  for (let i = 0; i < n; i++) sum += widths[from + i];
  const unit = sum / modules;
  let best = -1;
  let bestErr = Infinity;
  const candidates = n === 7 ? [STOP] : PATTERNS.keys();
  for (const s of candidates) {
    if (n === 6 && s === STOP) continue;
    let err = 0;
    for (let i = 0; i < n; i++) err += Math.abs(widths[from + i] / unit - PATTERNS[s][i]);
    if (err < bestErr) [best, bestErr] = [s, err];
  }
  return bestErr < 0.4 * n ? best : null;
}

/** Eine Bildzeile (Helligkeiten 0–255) als Code 128 B lesen; null, wenn nichts Gültiges gefunden wird. */
export function decodeRow(lum) {
  let min = 255;
  let max = 0;
  for (const v of lum) [min, max] = [Math.min(min, v), Math.max(max, v)];
  if (max - min < 40) return null; // kein Kontrast
  const mid = (min + max) / 2;
  // erst eine Schwelle für die ganze Zeile, dann eine örtliche (ungleichmäßiges Licht, Schatten, Spiegelungen)
  const sum = [0];
  for (const v of lum) sum.push(sum.at(-1) + v);
  const r = Math.max(16, Math.round(lum.length / 40));
  const local = (x) => {
    const [from, to] = [Math.max(0, x - r), Math.min(lum.length, x + r)];
    return (sum[to] - sum[from]) / (to - from);
  };
  return decodeRuns(lum, () => mid) || decodeRuns(lum, local);
}

function decodeRuns(lum, threshold) {
  // Kanten mit Subpixel-Lage (linear zwischen zwei Pixeln am Schwellwert); Breiten zwischen den Kanten,
  // gerade Indizes = dunkel, beginnend mit dem ersten dunklen Lauf
  const edges = [];
  for (let x = 1; x < lum.length; x++) {
    const [a, b, t] = [lum[x - 1], lum[x], threshold(x)];
    if ((a < t) !== (b < t) && (edges.length || b < t)) edges.push(x - 1 + (t - a) / (b - a));
  }
  const runs = edges.slice(1).map((e, i) => e - edges[i]);
  for (let start = 0; start + 6 * 3 + 7 <= runs.length; start += 2) {
    if (match(runs, start, 6, 11) !== START_B) continue;
    const values = [];
    for (let i = start + 6; i + 7 <= runs.length; i += 6) {
      // Stopp nur, wenn das Prüfzeichen stimmt – ein Zeichen plus folgender Strich kann wie Stopp aussehen
      if (values.length >= 2 && match(runs, i, 7, 13) === STOP) {
        const data = values.slice(0, -1);
        const ok = data.every((v) => v <= 94) && data.reduce((sum, v, k) => sum + v * (k + 1), START_B) % 103 === values.at(-1);
        if (ok) return String.fromCharCode(...data.map((v) => v + 32));
      }
      const v = match(runs, i, 6, 11);
      if (v === null || v > 102) break;
      values.push(v);
    }
  }
  return null;
}

/** Kamerabild (ImageData) zeilenweise absuchen, auch um 180° gedreht; liefert den Text oder null. */
export function decodeImage({ data, width, height }) {
  for (let k = 0; k <= 16; k++) {
    // von der Mitte nach außen: 50 %, 47 %, 53 %, 44 % …
    const y = Math.round(height * (0.5 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.03));
    if (y < 0 || y >= height) continue;
    const row = new Uint8ClampedArray(width);
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      row[x] = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
    }
    const text = decodeRow(row) || decodeRow(row.reverse());
    if (text) return text;
  }
  return null;
}
