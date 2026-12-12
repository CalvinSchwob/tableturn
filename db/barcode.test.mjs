// Code 128: Tabelle, Erzeugen → Lesen (unscharf, verrauscht, verkleinert, gedreht). Aufruf: node --test db/barcode.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { code128, decodeRow, decodeImage, QUIET } from '../public/js/barcode.js';

// Zeile wie von einer Kamera: Module mit `px` Pixeln, leichte Unschärfe, Rauschen, wenig Kontrast
function render(text, px, { noise = 0, low = 0, high = 255 } = {}) {
  const widths = code128(text);
  const mods = [];
  for (let i = 0; i < QUIET; i++) mods.push(0);
  widths.forEach((w, i) => { for (let k = 0; k < w; k++) mods.push(i % 2 === 0 ? 1 : 0); });
  for (let i = 0; i < QUIET; i++) mods.push(0);
  const n = Math.floor(mods.length * px);
  const raw = Array.from({ length: n }, (_, x) => (mods[Math.floor(x / px)] ? low : high));
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  return Uint8ClampedArray.from(raw, (v, x) => ((raw[x - 1] ?? v) + 2 * v + (raw[x + 1] ?? v)) / 4 + noise * rnd());
}

test('Code 128: Tabelle und Erzeugen', () => {
  const w = code128('TT-ABC234');
  assert.equal(w.reduce((a, b) => a + b, 0), 11 * 11 + 13); // Start + 9 Zeichen + Prüfzeichen + Stopp
  assert.throws(() => code128('ä'));
});

test('Code 128: Lesen', () => {
  for (const code of ['TT-ABC234', 'TT-ZZZZZZ', 'TT-2Q95MN', 'X1']) {
    assert.equal(decodeRow(render(code, 3)), code, `${code} scharf`);
    assert.equal(decodeRow(render(code, 2, { noise: 25, low: 60, high: 190 })), code, `${code} 2 px/Modul, verrauscht, kontrastarm`);
    assert.equal(decodeRow(render(code, 3.7, { noise: 10 })), code, `${code} krumme Modulbreite`);
    // Licht von links: rechts ist das Weiß dunkler als links das Schwarz
    const lit = render(code, 3, { noise: 8 });
    assert.equal(decodeRow(lit.map((v, x) => v * (1 - 0.75 * x / lit.length) + 20)), code, `${code} Helligkeitsverlauf`);
    assert.equal(decodeRow(render(code, 2.3).reverse()), null, 'gespiegelt nur über decodeImage');
  }
  assert.equal(decodeRow(new Uint8ClampedArray(400).fill(128)), null);
  // Prüfzeichen falsch → nichts
  const bad = render('TT-ABC234', 3);
  bad.fill(255, 30 + 11 * 3 * 3, 30 + 11 * 3 * 3 + 6); // ein Strich gelöscht
  assert.notEqual(decodeRow(bad), 'TT-ABC234');
});

test('Code 128: Bild, auch um 180° gedreht', () => {
  const row = render('TT-ABC234', 2.5, { noise: 15 });
  const width = row.length + 40;
  const height = 60;
  const img = (flip) => {
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    for (let y = 20; y < 45; y++) for (let x = 0; x < row.length; x++) {
      const v = row[flip ? row.length - 1 - x : x];
      data.set([v, v, v], (y * width + x + 20) * 4);
    }
    return { data, width, height };
  };
  assert.equal(decodeImage(img(false)), 'TT-ABC234');
  assert.equal(decodeImage(img(true)), 'TT-ABC234');
});
