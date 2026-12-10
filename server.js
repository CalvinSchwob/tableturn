'use strict';

/*
 * tableturn – Demo-Server für Tischreservierungen
 * Ohne externe Abhängigkeiten: Node.js http-Modul + JSON-Datei als Datenspeicher.
 *
 *   npm start                 -> http://localhost:3000        (Buchungsansicht)
 *                                http://localhost:3000/admin  (Admin-Tool)
 *   npm run reset             -> Datenbank mit Demo-Daten neu erzeugen
 *
 * Umgebungsvariablen: PORT (Standard 3000), ADMIN_PASSWORD (Standard "admin")
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin';
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

const CONFIG = {
  restaurant: 'Restaurant „Zur Demo“',
  open: '11:00',
  close: '23:00',
  slotMinutes: 15,
  durations: [60, 90, 120, 150, 180],
  maxDaysAhead: 180,
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const sessions = new Map(); // token -> Ablaufzeitpunkt

// ---------------------------------------------------------------- Helfer

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const pad = (n) => String(n).padStart(2, '0');
const toMin = (s) => {
  const [h, m] = s.split(':').map(Number);
  return h * 60 + m;
};
const fromMin = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
const dateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
const isDate = (s) =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && dateStr(new Date(`${s}T00:00:00`)) === s;
const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const str = (v) => (v === undefined || v === null ? '' : String(v).trim());
const newId = () => crypto.randomBytes(8).toString('hex');
const newCode = () => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  return 'TT-' + Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
};
const byDateTime = (a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start);

// ---------------------------------------------------------------- Datenbank

let db;

function seedTables() {
  const T = (n, shape, x, y, w, h, seats, area) => ({ id: `t${n}`, name: `T${n}`, shape, x, y, w, h, seats, area });
  return [
    // Fensterplätze (linke Wand)
    T(1, 'rect', 80, 90, 60, 60, 2, 'Fenster'),
    T(2, 'rect', 80, 210, 60, 60, 2, 'Fenster'),
    T(3, 'rect', 80, 330, 60, 60, 2, 'Fenster'),
    T(4, 'rect', 80, 450, 60, 60, 2, 'Fenster'),
    // Gastraum Mitte
    T(5, 'round', 235, 100, 70, 70, 4, 'Gastraum'),
    T(6, 'round', 235, 260, 70, 70, 4, 'Gastraum'),
    T(7, 'round', 235, 420, 70, 70, 4, 'Gastraum'),
    T(8, 'round', 395, 100, 70, 70, 4, 'Gastraum'),
    T(9, 'round', 395, 260, 70, 70, 4, 'Gastraum'),
    T(10, 'round', 395, 420, 70, 70, 4, 'Gastraum'),
    // Lange Tafel
    T(11, 'rect', 430, 560, 200, 60, 8, 'Gastraum'),
    // Nischen an der Bar
    T(12, 'rect', 630, 300, 80, 110, 6, 'Bar'),
    T(13, 'rect', 630, 450, 80, 90, 4, 'Bar'),
    // Terrasse
    T(14, 'round', 800, 100, 56, 56, 2, 'Terrasse'),
    T(15, 'round', 920, 100, 56, 56, 2, 'Terrasse'),
    T(16, 'round', 800, 260, 70, 70, 4, 'Terrasse'),
    T(17, 'round', 920, 260, 70, 70, 4, 'Terrasse'),
    T(18, 'round', 800, 410, 70, 70, 4, 'Terrasse'),
    T(19, 'round', 920, 410, 70, 70, 4, 'Terrasse'),
    T(20, 'round', 860, 550, 90, 90, 6, 'Terrasse'),
  ];
}

function seedBookings() {
  const now = new Date();
  const today = dateStr(now);
  const tomorrow = dateStr(addDays(now, 1));
  const inTwoDays = dateStr(addDays(now, 2));
  const open = toMin(CONFIG.open);
  const close = toMin(CONFIG.close);
  const list = [];
  const add = (tableId, date, start, end, firstName, lastName, guests) =>
    list.push({
      id: newId(),
      code: newCode(),
      tableId,
      date,
      start,
      end,
      firstName,
      lastName,
      email: `${firstName}.${lastName}@example.com`.toLowerCase(),
      guests,
      createdAt: now.toISOString(),
    });

  // Einige Buchungen genau um die aktuelle Uhrzeit, damit die Demo rote Tische zeigt
  const nowMin = now.getHours() * 60 + now.getMinutes();
  if (nowMin >= open && nowMin < close - 30) {
    const s = Math.max(open, Math.floor((nowMin - 30) / 15) * 15);
    const e = Math.min(close, s + 120);
    for (const [tid, fn, ln, g] of [
      ['t2', 'Anna', 'Becker', 2],
      ['t5', 'Jonas', 'Weber', 4],
      ['t9', 'Lea', 'Hoffmann', 3],
      ['t12', 'Max', 'Schulz', 5],
      ['t17', 'Sophie', 'Wagner', 4],
    ]) add(tid, today, fromMin(s), fromMin(e), fn, ln, g);
  }
  add('t1', today, '12:00', '13:30', 'Mia', 'Fischer', 2);
  add('t11', today, '19:00', '21:30', 'Peter', 'Klein', 8);
  add('t16', today, '20:00', '22:00', 'Paul', 'Meyer', 4);
  add('t5', tomorrow, '18:30', '20:30', 'Laura', 'Schmitt', 4);
  add('t14', tomorrow, '12:00', '13:00', 'Tim', 'Koch', 2);
  add('t11', tomorrow, '19:00', '22:00', 'Lukas', 'Richter', 7);
  add('t8', inTwoDays, '19:00', '21:00', 'Emma', 'Wolf', 3);
  return list;
}

function save() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

function load() {
  const reset = process.argv.includes('--reset');
  if (!reset && fs.existsSync(DB_FILE)) {
    db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } else {
    db = { tables: seedTables(), bookings: seedBookings() };
    save();
    console.log(reset ? 'Datenbank zurückgesetzt.' : 'Neue Datenbank mit Demo-Daten angelegt.');
  }
}

// ---------------------------------------------------------------- Validierung

function hasConflict(b, excludeId) {
  const s = toMin(b.start);
  const e = toMin(b.end);
  return db.bookings.some(
    (x) => x.id !== excludeId && x.tableId === b.tableId && x.date === b.date && toMin(x.start) < e && s < toMin(x.end)
  );
}

function buildBooking(input, existing, isAdmin) {
  const src = { ...(existing || {}) };
  for (const k of ['tableId', 'firstName', 'lastName', 'email', 'date', 'start', 'end', 'guests']) {
    if (input[k] !== undefined) src[k] = input[k];
  }

  const firstName = str(src.firstName);
  const lastName = str(src.lastName);
  const email = str(src.email).toLowerCase();
  if (!firstName || !lastName) throw new HttpError(400, 'Bitte Vor- und Nachnamen angeben.');
  if (firstName.length > 80 || lastName.length > 80) throw new HttpError(400, 'Name ist zu lang.');
  if (!EMAIL_RE.test(email) || email.length > 200) throw new HttpError(400, 'Bitte eine gültige E-Mail-Adresse angeben.');

  const table = db.tables.find((t) => t.id === src.tableId);
  if (!table) throw new HttpError(400, 'Tisch nicht gefunden.');
  if (!isDate(src.date)) throw new HttpError(400, 'Bitte ein gültiges Datum wählen.');
  if (!isTime(src.start)) throw new HttpError(400, 'Bitte eine gültige Uhrzeit wählen.');

  let end;
  if (input.duration !== undefined && input.end === undefined) {
    const d = Number(input.duration);
    if (!Number.isInteger(d) || d < 15 || d > 360) throw new HttpError(400, 'Ungültige Dauer.');
    end = fromMin(toMin(src.start) + d);
  } else {
    end = src.end;
  }
  if (!isTime(end)) throw new HttpError(400, 'Ungültige Endzeit.');

  const s = toMin(src.start);
  const e = toMin(end);
  if (e <= s) throw new HttpError(400, 'Die Endzeit muss nach der Startzeit liegen.');
  if (s < toMin(CONFIG.open) || e > toMin(CONFIG.close)) {
    throw new HttpError(400, `Reservierungen sind nur zwischen ${CONFIG.open} und ${CONFIG.close} Uhr möglich.`);
  }

  const guests = Number(src.guests ?? 1);
  if (!Number.isInteger(guests) || guests < 1) throw new HttpError(400, 'Ungültige Personenanzahl.');
  if (guests > table.seats) {
    throw new HttpError(400, `Tisch ${table.name} bietet Platz für maximal ${table.seats} Personen.`);
  }

  if (!isAdmin) {
    if (s % CONFIG.slotMinutes !== 0) throw new HttpError(400, 'Ungültige Uhrzeit.');
    const startAt = new Date(`${src.date}T${src.start}:00`);
    if (startAt <= new Date()) throw new HttpError(400, 'Der gewählte Zeitpunkt liegt in der Vergangenheit.');
    if (startAt > addDays(new Date(), CONFIG.maxDaysAhead)) {
      throw new HttpError(400, `Reservierungen sind maximal ${CONFIG.maxDaysAhead} Tage im Voraus möglich.`);
    }
  }

  const booking = {
    id: existing ? existing.id : newId(),
    code: existing ? existing.code : newCode(),
    tableId: table.id,
    date: src.date,
    start: fromMin(s),
    end: fromMin(e),
    firstName,
    lastName,
    email,
    guests,
    createdAt: existing ? existing.createdAt : new Date().toISOString(),
  };
  if (existing) booking.updatedAt = new Date().toISOString();

  if (hasConflict(booking, existing && existing.id)) {
    throw new HttpError(409, `Tisch ${table.name} ist in diesem Zeitraum bereits reserviert.`);
  }
  return booking;
}

function buildTable(input, existing) {
  const t = existing ? { ...existing } : { id: 't' + crypto.randomBytes(3).toString('hex') };
  const num = (key, min, max) => {
    if (input[key] === undefined) return;
    const v = Number(input[key]);
    if (!Number.isFinite(v) || v < min || v > max) throw new HttpError(400, `Ungültiger Wert für „${key}“ (${min}–${max}).`);
    t[key] = Math.round(v);
  };

  if (input.name !== undefined) t.name = str(input.name).slice(0, 20);
  if (input.area !== undefined) t.area = str(input.area).slice(0, 30);
  if (input.shape !== undefined) {
    if (!['round', 'rect'].includes(input.shape)) throw new HttpError(400, 'Ungültige Tischform.');
    t.shape = input.shape;
  }
  num('x', 0, 1000);
  num('y', 0, 660);
  num('w', 30, 300);
  num('h', 30, 300);
  num('seats', 1, 20);

  if (!t.name) throw new HttpError(400, 'Bitte einen Tischnamen angeben.');
  if (db.tables.some((x) => x.id !== t.id && x.name.toLowerCase() === t.name.toLowerCase())) {
    throw new HttpError(409, `Es gibt bereits einen Tisch mit dem Namen ${t.name}.`);
  }
  if (t.shape === 'round') t.h = t.w;
  return t;
}

// Öffentliche Sicht auf eine Buchung: nur Zeiten, keine personenbezogenen Daten
const publicSlot = (b) => ({ start: b.start, end: b.end });
const withTableName = (b) => ({ ...b, tableName: (db.tables.find((t) => t.id === b.tableId) || {}).name || '?' });

// ---------------------------------------------------------------- HTTP

function send(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 100_000) {
        reject(new HttpError(413, 'Anfrage zu groß.'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        reject(new HttpError(400, 'Ungültiges JSON.'));
      }
    });
    req.on('error', reject);
  });
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function requireAdmin(req) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  const exp = m && sessions.get(m[1]);
  if (!exp || exp < Date.now()) {
    if (m) sessions.delete(m[1]);
    throw new HttpError(401, 'Nicht angemeldet.');
  }
  return m[1];
}

async function handleApi(req, res, url) {
  const p = url.pathname;
  const method = req.method;
  const q = url.searchParams;
  let m;

  // ---- öffentlich
  if (method === 'GET' && p === '/api/config') {
    return send(res, 200, { ...CONFIG, serverTime: new Date().toISOString() });
  }

  if (method === 'GET' && p === '/api/tables') {
    return send(res, 200, { tables: db.tables });
  }

  if (method === 'GET' && p === '/api/availability') {
    const date = q.get('date');
    if (!isDate(date)) throw new HttpError(400, 'Ungültiges Datum.');
    const out = Object.fromEntries(db.tables.map((t) => [t.id, []]));
    for (const b of db.bookings.filter((x) => x.date === date).sort(byDateTime)) {
      if (out[b.tableId]) out[b.tableId].push(publicSlot(b));
    }
    return send(res, 200, { date, bookings: out });
  }

  if (method === 'GET' && (m = p.match(/^\/api\/tables\/([\w-]+)\/calendar$/))) {
    const table = db.tables.find((t) => t.id === m[1]);
    if (!table) throw new HttpError(404, 'Tisch nicht gefunden.');
    const month = q.get('month');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month || '')) throw new HttpError(400, 'Ungültiger Monat.');
    const days = {};
    for (const b of db.bookings.filter((x) => x.tableId === table.id && x.date.startsWith(month + '-')).sort(byDateTime)) {
      (days[b.date] ||= []).push(publicSlot(b));
    }
    return send(res, 200, { tableId: table.id, month, days });
  }

  if (method === 'POST' && p === '/api/bookings') {
    const booking = buildBooking(await readBody(req), null, false);
    db.bookings.push(booking);
    save();
    return send(res, 201, { booking: withTableName(booking) });
  }

  if (method === 'POST' && p === '/api/admin/login') {
    const body = await readBody(req);
    if (!safeEqual(body.password || '', ADMIN_PASSWORD)) throw new HttpError(401, 'Falsches Passwort.');
    const token = crypto.randomBytes(24).toString('hex');
    sessions.set(token, Date.now() + SESSION_TTL_MS);
    return send(res, 200, { token });
  }

  // ---- Admin
  if (p.startsWith('/api/admin/')) {
    const token = requireAdmin(req);

    if (method === 'POST' && p === '/api/admin/logout') {
      sessions.delete(token);
      return send(res, 200, { ok: true });
    }

    if (method === 'GET' && p === '/api/admin/bookings') {
      const from = q.get('from');
      const to = q.get('to');
      const tableId = q.get('tableId');
      const search = str(q.get('q')).toLowerCase();
      let list = db.bookings.map(withTableName);
      if (isDate(from)) list = list.filter((b) => b.date >= from);
      if (isDate(to)) list = list.filter((b) => b.date <= to);
      if (tableId) list = list.filter((b) => b.tableId === tableId);
      if (search) {
        list = list.filter((b) =>
          [b.firstName, b.lastName, b.email, b.code, b.tableName, `${b.firstName} ${b.lastName}`].some((v) =>
            String(v).toLowerCase().includes(search)
          )
        );
      }
      return send(res, 200, { bookings: list.sort(byDateTime) });
    }

    if (method === 'POST' && p === '/api/admin/bookings') {
      const booking = buildBooking(await readBody(req), null, true);
      db.bookings.push(booking);
      save();
      return send(res, 201, { booking: withTableName(booking) });
    }

    if ((m = p.match(/^\/api\/admin\/bookings\/([\w-]+)$/))) {
      const idx = db.bookings.findIndex((b) => b.id === m[1]);
      if (idx === -1) throw new HttpError(404, 'Buchung nicht gefunden.');
      if (method === 'PUT') {
        const booking = buildBooking(await readBody(req), db.bookings[idx], true);
        db.bookings[idx] = booking;
        save();
        return send(res, 200, { booking: withTableName(booking) });
      }
      if (method === 'DELETE') {
        db.bookings.splice(idx, 1);
        save();
        return send(res, 200, { ok: true });
      }
    }

    if (method === 'POST' && p === '/api/admin/tables') {
      const body = await readBody(req);
      let n = db.tables.length + 1;
      while (db.tables.some((t) => t.name.toLowerCase() === `t${n}`)) n++;
      const table = buildTable(
        { name: `T${n}`, shape: 'round', x: 470, y: 330, w: 70, h: 70, seats: 4, area: 'Gastraum', ...body },
        null
      );
      db.tables.push(table);
      save();
      return send(res, 201, { table });
    }

    if ((m = p.match(/^\/api\/admin\/tables\/([\w-]+)$/))) {
      const idx = db.tables.findIndex((t) => t.id === m[1]);
      if (idx === -1) throw new HttpError(404, 'Tisch nicht gefunden.');
      if (method === 'PUT') {
        const table = buildTable(await readBody(req), db.tables[idx]);
        db.tables[idx] = table;
        save();
        return send(res, 200, { table });
      }
      if (method === 'DELETE') {
        const today = dateStr(new Date());
        const upcoming = db.bookings.filter((b) => b.tableId === m[1] && b.date >= today).length;
        if (upcoming) {
          throw new HttpError(409, `Der Tisch hat noch ${upcoming} kommende Buchung(en). Bitte diese zuerst verschieben oder löschen.`);
        }
        db.tables.splice(idx, 1);
        db.bookings = db.bookings.filter((b) => b.tableId !== m[1]);
        save();
        return send(res, 200, { ok: true });
      }
    }
  }

  throw new HttpError(404, 'Nicht gefunden.');
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Methode nicht erlaubt.');
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  if (p === '/admin' || p === '/admin/') p = '/admin.html';
  const file = path.join(PUBLIC_DIR, path.normalize(p));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) throw new HttpError(403, 'Verboten.');
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Nicht gefunden');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else serveStatic(req, res, url);
  } catch (err) {
    if (err instanceof HttpError) return send(res, err.status, { error: err.message });
    console.error(err);
    send(res, 500, { error: 'Interner Serverfehler.' });
  }
});

load();
server.listen(PORT, () => {
  console.log(`tableturn läuft auf  http://localhost:${PORT}`);
  console.log(`Admin-Tool:          http://localhost:${PORT}/admin  (Passwort: ${ADMIN_PASSWORD === 'admin' ? 'admin' : '***'})`);
});
