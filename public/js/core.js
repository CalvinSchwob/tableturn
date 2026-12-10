// Gemeinsame Geschäftslogik für tableturn.
// Wird vom Node-Server (server.js) UND vom Demo-Modus im Browser (mock.js) verwendet,
// damit beide sich exakt gleich verhalten.

export const CONFIG = {
  restaurant: 'Restaurant „Zur Demo“',
  open: '11:00',
  close: '23:00',
  slotMinutes: 15,
  durations: [60, 90, 120, 150, 180],
  maxDaysAhead: 180,
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ---------------------------------------------------------------- Helfer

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
const randomBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));
const hex = (n) => Array.from(randomBytes(n), (b) => b.toString(16).padStart(2, '0')).join('');
export const newToken = () => hex(24);
const newId = () => hex(8);
const newCode = () => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return 'TT-' + Array.from(randomBytes(6), (b) => alphabet[b % alphabet.length]).join('');
};
const byDateTime = (a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start);

// ---------------------------------------------------------------- Demo-Daten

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

export const seedDb = () => ({ tables: seedTables(), bookings: seedBookings() });

// ---------------------------------------------------------------- Validierung

function hasConflict(db, b, excludeId) {
  const s = toMin(b.start);
  const e = toMin(b.end);
  return db.bookings.some(
    (x) => x.id !== excludeId && x.tableId === b.tableId && x.date === b.date && toMin(x.start) < e && s < toMin(x.end)
  );
}

function buildBooking(db, input, existing, isAdmin) {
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

  if (hasConflict(db, booking, existing && existing.id)) {
    throw new HttpError(409, `Tisch ${table.name} ist in diesem Zeitraum bereits reserviert.`);
  }
  return booking;
}

function buildTable(db, input, existing) {
  const t = existing ? { ...existing } : { id: 't' + hex(3) };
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

// ---------------------------------------------------------------- API-Routen

/**
 * Bearbeitet eine API-Anfrage.
 * @param {{tables:Array, bookings:Array}} db   Datenbestand (wird bei Änderungen direkt verändert)
 * @param {{method:string, path:string, query:URLSearchParams, body:object, token:string|null}} req
 * @param {{login:(password:string)=>string|null, check:(token:string)=>boolean, logout:(token:string)=>void}} auth
 * @returns {{status:number, data:object, changed:boolean}}
 */
export function handleApi(db, req, auth) {
  try {
    return route(db, req, auth);
  } catch (err) {
    if (err instanceof HttpError) return { status: err.status, data: { error: err.message }, changed: false };
    throw err;
  }
}

function route(db, { method, path: p, query: q, body = {}, token }, auth) {
  const ok = (data, status = 200, changed = false) => ({ status, data, changed });
  const withTableName = (b) => ({ ...b, tableName: (db.tables.find((t) => t.id === b.tableId) || {}).name || '?' });
  let m;

  // ---- öffentlich
  if (method === 'GET' && p === '/api/config') {
    return ok({ ...CONFIG, serverTime: new Date().toISOString() });
  }

  if (method === 'GET' && p === '/api/tables') {
    return ok({ tables: db.tables });
  }

  if (method === 'GET' && p === '/api/availability') {
    const date = q.get('date');
    if (!isDate(date)) throw new HttpError(400, 'Ungültiges Datum.');
    const out = Object.fromEntries(db.tables.map((t) => [t.id, []]));
    for (const b of db.bookings.filter((x) => x.date === date).sort(byDateTime)) {
      if (out[b.tableId]) out[b.tableId].push(publicSlot(b));
    }
    return ok({ date, bookings: out });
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
    return ok({ tableId: table.id, month, days });
  }

  if (method === 'POST' && p === '/api/bookings') {
    const booking = buildBooking(db, body, null, false);
    db.bookings.push(booking);
    return ok({ booking: withTableName(booking) }, 201, true);
  }

  if (method === 'POST' && p === '/api/admin/login') {
    const newTok = auth.login(String(body.password || ''));
    if (!newTok) throw new HttpError(401, 'Falsches Passwort.');
    return ok({ token: newTok });
  }

  // ---- Admin
  if (p.startsWith('/api/admin/')) {
    if (!token || !auth.check(token)) throw new HttpError(401, 'Nicht angemeldet.');

    if (method === 'POST' && p === '/api/admin/logout') {
      auth.logout(token);
      return ok({ ok: true });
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
      return ok({ bookings: list.sort(byDateTime) });
    }

    if (method === 'POST' && p === '/api/admin/bookings') {
      const booking = buildBooking(db, body, null, true);
      db.bookings.push(booking);
      return ok({ booking: withTableName(booking) }, 201, true);
    }

    if ((m = p.match(/^\/api\/admin\/bookings\/([\w-]+)$/))) {
      const idx = db.bookings.findIndex((b) => b.id === m[1]);
      if (idx === -1) throw new HttpError(404, 'Buchung nicht gefunden.');
      if (method === 'PUT') {
        const booking = buildBooking(db, body, db.bookings[idx], true);
        db.bookings[idx] = booking;
        return ok({ booking: withTableName(booking) }, 200, true);
      }
      if (method === 'DELETE') {
        db.bookings.splice(idx, 1);
        return ok({ ok: true }, 200, true);
      }
    }

    if (method === 'POST' && p === '/api/admin/tables') {
      let n = db.tables.length + 1;
      while (db.tables.some((t) => t.name.toLowerCase() === `t${n}`)) n++;
      const table = buildTable(
        db,
        { name: `T${n}`, shape: 'round', x: 470, y: 330, w: 70, h: 70, seats: 4, area: 'Gastraum', ...body },
        null
      );
      db.tables.push(table);
      return ok({ table }, 201, true);
    }

    if ((m = p.match(/^\/api\/admin\/tables\/([\w-]+)$/))) {
      const idx = db.tables.findIndex((t) => t.id === m[1]);
      if (idx === -1) throw new HttpError(404, 'Tisch nicht gefunden.');
      if (method === 'PUT') {
        const table = buildTable(db, body, db.tables[idx]);
        db.tables[idx] = table;
        return ok({ table }, 200, true);
      }
      if (method === 'DELETE') {
        const today = dateStr(new Date());
        const upcoming = db.bookings.filter((b) => b.tableId === m[1] && b.date >= today).length;
        if (upcoming) {
          throw new HttpError(409, `Der Tisch hat noch ${upcoming} kommende Buchung(en). Bitte diese zuerst verschieben oder löschen.`);
        }
        db.tables.splice(idx, 1);
        db.bookings = db.bookings.filter((b) => b.tableId !== m[1]);
        return ok({ ok: true }, 200, true);
      }
    }
  }

  throw new HttpError(404, 'Nicht gefunden.');
}
