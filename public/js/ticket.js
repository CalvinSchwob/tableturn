// Buchungsbestätigung exportieren: Kalendereintrag (.ics / Google Kalender) und PDF – komplett im Browser,
// ohne Bibliotheken (funktioniert auch im Demo-Modus). Wallet-Pässe erzeugt der Server (wallet.js).
//
// booking = Buchung wie von der API (mit tableName, order), info = { restaurant, contact, color }

import { formatDateLong } from './util.js';
import { formatPrice } from './menu.js';
import { qrMatrix } from './qr.js';

const stamp = (date, time) => `${date.replace(/-/g, '')}T${time.replace(':', '')}00`;
const orderText = (o) => (o?.items || []).map((i) => `${i.qty}× ${i.name}`).join(', ');

/** Text für Kalender-/Wallet-Beschreibungen. */
export function bookingDetails(b, info) {
  return [
    `Buchungscode: ${b.code}`,
    `Tisch ${b.tableName} · ${b.guests} ${b.guests === 1 ? 'Person' : 'Personen'}`,
    b.order && `Vorbestellung: ${orderText(b.order)} (${formatPrice(b.order.total)}, zahlbar vor Ort)`,
    b.order?.note && `Anmerkung: ${b.order.note}`,
    info.contact?.phone && `Telefon: ${info.contact.phone}`,
  ].filter(Boolean).join('\n');
}

// ------------------------------------------------------------ Kalender

/**
 * iCalendar-Datei (RFC 5545) – öffnet sich in Apple Kalender, Outlook, Google Kalender (Import) usw.
 * Zeiten ohne Zeitzone („floating“): 19:00 bleibt 19:00 Ortszeit, egal wo das Telefon gerade ist.
 */
export function icsFor(b, info) {
  const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  // Zeilen > 75 Bytes falten (Folgezeile beginnt mit Leerzeichen)
  const fold = (line) => {
    const out = [];
    let cur = '';
    for (const ch of line) {
      if (new TextEncoder().encode(cur + ch).length > 74) {
        out.push(cur);
        cur = ' ';
      }
      cur += ch;
    }
    return [...out, cur].join('\r\n');
  };
  const now = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//tableturn//Reservierung//DE',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${b.id}@tableturn`,
    `DTSTAMP:${now}`,
    `DTSTART:${stamp(b.date, b.start)}`,
    `DTEND:${stamp(b.date, b.end)}`,
    `SUMMARY:${esc(`Tischreservierung ${info.restaurant}`)}`,
    `DESCRIPTION:${esc(bookingDetails(b, info))}`,
    `LOCATION:${esc(info.contact?.address || info.restaurant)}`,
    info.contact?.website && `URL:${info.contact.website}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'TRIGGER:-PT2H',
    `DESCRIPTION:${esc(`Reservierung ${info.restaurant} um ${b.start} Uhr`)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean).map(fold).join('\r\n') + '\r\n';
}

/** Link „In Google Kalender eintragen“ (öffnet den vorausgefüllten Termin). */
export function googleCalendarUrl(b, info) {
  const p = new URLSearchParams({
    action: 'TEMPLATE',
    text: `Tischreservierung ${info.restaurant}`,
    dates: `${stamp(b.date, b.start)}/${stamp(b.date, b.end)}`,
    details: bookingDetails(b, info),
    location: info.contact?.address || info.restaurant,
  });
  return `https://calendar.google.com/calendar/render?${p}`;
}

// ------------------------------------------------------------ PDF

// Zeichenbreiten von Helvetica (1/1000 em) für Rechtsbündigkeit bei Preisen; sonst Näherung
const WIDTHS = { ' ': 278, ',': 278, '.': 278, '€': 556, '×': 584, '–': 556, ':': 278 };
const textWidth = (s, size, bold) => [...s].reduce((w, ch) => w + (WIDTHS[ch] ?? (/\d/.test(ch) ? 556 : bold ? 600 : 540)), 0) * (size / 1000);

// PDF-Standardschriften kennen nur WinAnsi (≈ Latin-1 + €, –, „“ …); alles andere wird zu „?“
const WIN = { '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97 };
const winAnsi = (s) => [...s].map((ch) => {
  const c = WIN[ch] ?? ch.charCodeAt(0);
  return c < 256 && ch.length === 1 ? String.fromCharCode(c) : '?';
}).join('');
const pdfStr = (s) => `(${winAnsi(s).replace(/[\\()]/g, '\\$&')})`;

const rgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => (v / 255).toFixed(3)).join(' ');
};

/** Kleiner PDF-Baukasten: Text, Rechtecke, Linien auf A4-Seiten mit automatischem Seitenumbruch. */
function pdfDoc() {
  const W = 595;
  const H = 842;
  const pages = [];
  let ops;
  let y;
  const newPage = () => {
    ops = [];
    pages.push(ops);
    y = H - 50;
  };
  newPage();
  const api = {
    W,
    get y() { return y; },
    set y(v) { y = v; },
    need(h) { if (y - h < 50) newPage(); },
    text(x, yy, s, { size = 11, bold = false, color = '#1d2433', right = false } = {}) {
      const xx = right ? x - textWidth(s, size, bold) : x;
      ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgb(color)} rg ${xx.toFixed(1)} ${yy.toFixed(1)} Td ${pdfStr(s)} Tj ET`);
    },
    rect(x, yy, w, h, color) { ops.push(`${rgb(color)} rg ${x} ${yy} ${w} ${h} re f`); },
    line(x1, yy, x2, color = '#dde3ec') { ops.push(`${rgb(color)} RG 0.8 w ${x1} ${yy} m ${x2} ${yy} l S`); },
    /** Fließtext mit Umbruch nach Breite; gibt die Zeilen aus und rückt y weiter. */
    para(x, s, maxW, opts = {}) {
      const size = opts.size || 11;
      for (const raw of String(s).split('\n')) {
        let line = '';
        for (const word of raw.split(' ')) {
          const next = line ? `${line} ${word}` : word;
          if (line && textWidth(next, size, opts.bold) > maxW) {
            api.need(size * 1.5);
            api.text(x, y, line, opts);
            y -= size * 1.4;
            line = word;
          } else line = next;
        }
        api.need(size * 1.5);
        api.text(x, y, line, opts);
        y -= size * 1.4;
      }
    },
    /** Fertiges PDF als Bytes (Objekte + Querverweistabelle). */
    bytes() {
      const objs = [];
      const add = (s) => objs.push(s) && objs.length;
      const catalog = add('');
      const pagesObj = add('');
      const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
      const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
      const kids = pages.map((p) => {
        const content = p.join('\n');
        const c = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
        return add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${c} 0 R >>`);
      });
      objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
      objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
      let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
      const offsets = objs.map((o, i) => {
        const at = out.length;
        out += `${i + 1} 0 obj\n${o}\nendobj\n`;
        return at;
      });
      const xref = out.length;
      out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
      out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
      // alle Zeichen sind bereits einzelne Bytes (WinAnsi), daher 1:1 übernehmen
      return Uint8Array.from(out, (ch) => ch.charCodeAt(0));
    },
  };
  return api;
}

/** Reservierungsbestätigung als PDF (A4). */
export function pdfFor(b, info) {
  const d = pdfDoc();
  const color = info.color || '#0b1f3a';
  const L = 50;
  const R = d.W - 50;
  // Kopfband mit Restaurantname
  d.rect(0, 842 - 110, d.W, 110, color);
  d.text(L, 842 - 55, info.restaurant, { size: 22, bold: true, color: '#ffffff' });
  d.text(L, 842 - 80, 'Reservierungsbestätigung', { size: 12, color: '#ffffff' });
  d.y = 842 - 150;
  // Buchungscode groß
  d.text(L, d.y, 'BUCHUNGSCODE', { size: 9, color: '#667085' });
  d.text(L, d.y - 30, b.code, { size: 28, bold: true });
  // QR-Code rechts daneben (3 pt je Modul, Ruhezone = weißes Papier) – zum Scannen am Einlass
  const qr = qrMatrix(b.code);
  const s = 3;
  const [qx, qy] = [R - qr.length * s, d.y + 10];
  qr.forEach((row, y) => row.forEach((dark, x) => dark && d.rect(qx + x * s, qy - (y + 1) * s, s, s, '#000000')));
  d.y -= 70;
  d.line(L, d.y, R);
  d.y -= 28;
  const field = (x, label, value) => {
    d.text(x, d.y, label.toUpperCase(), { size: 9, color: '#667085' });
    d.text(x, d.y - 17, value, { size: 13, bold: true });
  };
  field(L, 'Datum', formatDateLong(b.date));
  field(L + 290, 'Uhrzeit', `${b.start} – ${b.end} Uhr`);
  d.y -= 48;
  field(L, 'Gast', `${b.firstName} ${b.lastName}`);
  field(L + 290, 'Tisch', b.tableName);
  field(L + 400, 'Personen', String(b.guests));
  d.y -= 48;
  d.line(L, d.y, R);
  d.y -= 30;

  if (b.order?.items?.length) {
    d.text(L, d.y, 'Ihre Vorbestellung – fertig zu Ihrer Ankunft', { size: 13, bold: true });
    d.y -= 24;
    for (const kind of ['food', 'drink']) {
      const lines = b.order.items.filter((i) => (i.kind || 'food') === kind);
      if (!lines.length) continue;
      d.need(30);
      d.text(L, d.y, kind === 'food' ? 'Speisen' : 'Getränke', { size: 10, bold: true, color: '#667085' });
      d.y -= 18;
      for (const i of lines) {
        d.need(20);
        d.text(L, d.y, `${i.qty}×`, { size: 11, bold: true });
        d.text(L + 30, d.y, i.name.length > 70 ? `${i.name.slice(0, 69)}…` : i.name, { size: 11 });
        d.text(R, d.y, formatPrice(i.price * i.qty), { size: 11, right: true });
        d.y -= 17;
      }
      d.y -= 6;
    }
    d.need(40);
    d.line(L, d.y + 6, R);
    d.y -= 12;
    d.text(L, d.y, 'Summe (zahlbar vor Ort)', { size: 12, bold: true });
    d.text(R, d.y, formatPrice(b.order.total), { size: 12, bold: true, right: true });
    d.y -= 24;
    if (b.order.note) d.para(L, `Anmerkung: ${b.order.note}`, R - L, { size: 10, color: '#475467' });
    d.y -= 10;
  }

  const c = info.contact || {};
  const contact = [c.address, c.phone && `Telefon ${c.phone}`, c.email, c.website].filter(Boolean);
  if (contact.length) {
    d.need(60);
    d.text(L, d.y, 'Fragen oder Änderungen?', { size: 11, bold: true });
    d.y -= 18;
    d.para(L, contact.join(' · '), R - L, { size: 10, color: '#475467' });
  }
  d.need(30);
  d.y -= 10;
  d.para(L, 'Bitte nennen Sie bei Ankunft Ihren Buchungscode.', R - L, { size: 9, color: '#667085' });
  return d.bytes();
}

/** Datei im Browser herunterladen. */
export function download(data, filename, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
