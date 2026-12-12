// Reiter „Scanner“: Buchungscode (QR-Code auf Bestätigung, PDF, Wallet) mit der Kamera lesen und die Buchung anzeigen.
// Erkennung (QR-Code) über den BarcodeDetector des Browsers, sonst mit jsQR (vendor/, z. B. Chrome/Edge unter Windows).
import { esc, dateStr, formatDateLong } from './util.js';
import { orderSummary, formatPrice } from './menu.js';

const $ = (s) => document.querySelector(s);
const INTERVAL_MS = 120;
const REPEAT_MS = 4000; // derselbe Code wird erst danach erneut ausgewertet

export function createScanner({ call, tables }) {
  const C = { stream: null, timer: null, detector: null, last: '', lastAt: 0, busy: false };
  const video = $('#sc-video');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const status = (msg) => ($('#sc-status').textContent = msg);
  const panelVisible = () => !$('#tab-scan').closest('[hidden]');

  async function detector() {
    if (!('BarcodeDetector' in window)) return null;
    try {
      const formats = await window.BarcodeDetector.getSupportedFormats();
      return formats.includes('qr_code') ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;
    } catch {
      return null;
    }
  }

  async function start() {
    if (C.stream) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      status(window.isSecureContext ? 'Dieser Browser bietet keinen Kamerazugriff. Code bitte unten eingeben.' : 'Die Kamera geht nur über HTTPS (oder localhost). Code bitte unten eingeben.');
      return;
    }
    status('Kamera wird gestartet …');
    try {
      const deviceId = $('#sc-camera').value;
      C.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: deviceId ? { deviceId: { exact: deviceId }, width: { ideal: 1280 } } : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
      });
    } catch (err) {
      status(err.name === 'NotAllowedError' ? 'Kamerazugriff wurde abgelehnt – bitte in den Browser-Einstellungen erlauben.' : `Keine Kamera verfügbar (${err.name}). Code bitte unten eingeben.`);
      return;
    }
    if (!panelVisible()) return stop(); // Reiter inzwischen verlassen
    video.srcObject = C.stream;
    await video.play().catch(() => {});
    C.detector ??= await detector();
    if (!C.detector && !self.jsQR) await import('./vendor/jsQR.js'); // setzt self.jsQR, wird nur hier geladen
    await fillCameras();
    $('#sc-toggle').textContent = 'Kamera aus';
    status('QR-Code in den Rahmen halten …');
    C.timer = setInterval(tick, INTERVAL_MS);
  }

  function stop() {
    clearInterval(C.timer);
    C.timer = null;
    for (const t of C.stream?.getTracks() || []) t.stop();
    C.stream = null;
    video.srcObject = null;
    $('#sc-toggle').textContent = 'Kamera an';
  }

  // Kameraliste erst nach der Freigabe vollständig (Namen), Auswahl bleibt erhalten
  async function fillCameras() {
    const sel = $('#sc-camera');
    const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    const current = C.stream?.getVideoTracks()[0]?.getSettings().deviceId || sel.value;
    sel.innerHTML = cams.map((d, i) => `<option value="${esc(d.deviceId)}">${esc(d.label || `Kamera ${i + 1}`)}</option>`).join('');
    sel.value = current;
    sel.hidden = cams.length < 2;
  }

  async function tick() {
    if (!panelVisible() || document.hidden) return stop();
    if (C.busy || video.readyState < 2) return;
    C.busy = true;
    try {
      let text = null;
      if (C.detector) {
        text = (await C.detector.detect(video))[0]?.rawValue || null;
      } else {
        // auf höchstens 800 px Breite verkleinert – reicht für QR-Codes und hält jsQR schnell
        const f = Math.min(1, 800 / video.videoWidth);
        [canvas.width, canvas.height] = [Math.round(video.videoWidth * f), Math.round(video.videoHeight * f)];
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        text = self.jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' })?.data || null;
      }
      if (text && (text !== C.last || Date.now() - C.lastAt > REPEAT_MS)) {
        C.last = text;
        C.lastAt = Date.now();
        navigator.vibrate?.(80);
        await lookup(text);
      }
    } finally {
      C.busy = false;
    }
  }

  async function lookup(raw) {
    const code = raw.trim().toUpperCase();
    const box = $('#sc-result');
    box.className = 'card scan-result';
    box.innerHTML = `<p class="muted">Suche ${esc(code)} …</p>`;
    let booking;
    try {
      const { bookings } = await call(`/api/admin/bookings?q=${encodeURIComponent(code)}`);
      booking = bookings.find((b) => b.code.toUpperCase() === code);
    } catch (err) {
      box.innerHTML = `<p class="hint">${esc(err.message)}</p>`;
      return;
    }
    if (!booking) {
      box.classList.add('bad');
      box.innerHTML = `<div class="scan-verdict">✕ Keine Buchung gefunden</div><p>Gescannt: <code>${esc(code)}</code></p>`;
      return;
    }
    const b = booking;
    const today = dateStr(new Date());
    const verdict = b.date === today ? ['ok', '✓ Buchung für heute'] : b.date < today ? ['bad', '✕ Buchung liegt in der Vergangenheit'] : ['warn', '! Buchung für einen anderen Tag'];
    box.classList.add(verdict[0]);
    const table = tables().find((t) => t.id === b.tableId)?.name || b.tableId;
    box.innerHTML = `
      <div class="scan-verdict">${verdict[1]}</div>
      <div class="scan-name">${esc(b.firstName)} ${esc(b.lastName)}</div>
      <dl class="scan-facts">
        <div><dt>Tisch</dt><dd>${esc(table)}</dd></div>
        <div><dt>Zeit</dt><dd>${esc(b.start)} – ${esc(b.end)}</dd></div>
        <div><dt>Personen</dt><dd>${esc(b.guests)}</dd></div>
        <div><dt>Datum</dt><dd>${esc(formatDateLong(b.date))}</dd></div>
      </dl>
      <p class="muted small">Code <code>${esc(b.code)}</code></p>
      ${b.order?.items?.length ? `<p><b>Vorbestellung (${esc(formatPrice(b.order.total))}):</b> ${esc(orderSummary(b.order))}</p>` : ''}`;
  }

  $('#sc-toggle').addEventListener('click', () => (C.stream ? (stop(), status('Kamera aus.')) : start()));
  $('#sc-camera').addEventListener('change', () => {
    stop();
    start();
  });
  $('#sc-manual').addEventListener('submit', (e) => {
    e.preventDefault();
    const code = e.target.code.value.trim();
    if (code) lookup(code);
    e.target.code.select();
  });

  return { load: start, stop };
}
