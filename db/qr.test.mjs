// QR-Code: erzeugen (public/js/qr.js) → lesen mit jsQR (wie der Scanner ohne BarcodeDetector). Aufruf: node --test db/qr.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { qrMatrix } from '../public/js/qr.js';

globalThis.self = globalThis; // jsQR (UMD) hängt sich an self
await import('../public/js/vendor/jsQR.js');

// Matrix als Graustufenbild (RGBA), px Pixel je Modul, 4 Module Ruhezone, optional Rauschen
function image(mx, px, noise = 0) {
  const n = (mx.length + 8) * px;
  const data = new Uint8ClampedArray(n * n * 4);
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const [mxX, mxY] = [Math.floor(x / px) - 4, Math.floor(y / px) - 4];
    const dark = mx[mxY]?.[mxX];
    const v = (dark ? 30 : 230) + noise * rnd();
    data.set([v, v, v, 255], (y * n + x) * 4);
  }
  return { data, width: n, height: n };
}

test('QR: Größe nach Textlänge, zu lang → Fehler', () => {
  assert.equal(qrMatrix('TT-ABC234').length, 21); // Version 1
  assert.equal(qrMatrix('x'.repeat(20)).length, 25); // Version 2
  assert.equal(qrMatrix('x'.repeat(42)).length, 29); // Version 3
  assert.throws(() => qrMatrix('x'.repeat(43)));
});

test('QR: mit jsQR lesbar', () => {
  for (const text of ['TT-ABC234', 'TT-ZZZZZZ', 'TT-2Q95MN', 'Buchung äöü €', 'x'.repeat(20), 'https://example.org/' + 'a'.repeat(22)]) {
    const { data, width, height } = image(qrMatrix(text), 4, 30);
    assert.equal(self.jsQR(data, width, height)?.data, text, text);
  }
});
