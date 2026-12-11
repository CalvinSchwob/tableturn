// Gemeinsame Geschäftslogik für tableturn.
// Wird vom Node-Server (server.js) UND vom Demo-Modus im Browser (mock.js) verwendet,
// damit beide sich exakt gleich verhalten.

// Öffnungszeiten, Reservierungsregeln usw. sind pflegbar (db.settings, Reiter „Einstellungen“)
export const CONFIG = {
  restaurant: 'Restaurant „Zur Demo“',
};

import { normalizeTheme } from './theme.js';
import { DEFAULT_SETTINGS, normalizeSettings, safeSettings, dayHours, leadLabel, rangeFor, rangesLabel } from './settings.js';
import { seedMenu, validateMenu, buildOrder } from './menu.js';
import { TABLE_SHAPES, POLY_ELEMENT_TYPES, SHAPE_LIMITS, normalizeTableShape, validatePoints } from './shapes.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Grundriss-Elemente (Reihenfolge = Zeichenreihenfolge von hinten nach vorne)
export const ELEMENT_TYPES = ['terrace', 'room', 'service', 'stairs', 'bar', 'pillar', 'window', 'door', 'label'];
export const LAYOUT_LIMITS = { minW: 400, maxW: 2400, minH: 300, maxH: 1600, maxElements: 300, maxTables: 200, maxFloors: 12 };
export const TABLE_LIMITS = { minSize: 30, maxSize: 300, minSeats: 1, maxSeats: 20 };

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
  return x;6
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
  const T = (n, shape, x, y, w, h, seats, area, floorId = 'f1') => ({ id: `t${n}`, name: `T${n}`, floorId, shape, x, y, w, h, seats, area });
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
    T(10, 'oval', 395, 420, 110, 70, 6, 'Gastraum'),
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
    // 1. Obergeschoss: Galerie + Dachterrasse
    T(21, 'round', 235, 110, 70, 70, 4, 'Galerie', 'f2'),
    T(22, 'round', 395, 110, 70, 70, 4, 'Galerie', 'f2'),
    T(23, 'round', 235, 290, 70, 70, 4, 'Galerie', 'f2'),
    { ...T(24, 'L', 420, 300, 150, 120, 6, 'Galerie', 'f2'), arm: 60, rot: 0 },
    T(25, 'rect', 330, 470, 220, 60, 10, 'Galerie', 'f2'),
    T(26, 'round', 800, 100, 56, 56, 2, 'Dachterrasse', 'f2'),
    T(27, 'round', 920, 100, 56, 56, 2, 'Dachterrasse', 'f2'),
    T(28, 'round', 860, 230, 70, 70, 4, 'Dachterrasse', 'f2'),
  ];
}

function seedBookings() {
  const now = new Date();
  const today = dateStr(now);
  const tomorrow = dateStr(addDays(now, 1));
  const inTwoDays = dateStr(addDays(now, 2));
  const open = toMin(DEFAULT_SETTINGS.hours[0].ranges[0].open);
  const close = toMin(DEFAULT_SETTINGS.hours[0].ranges[0].close);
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
  add('t25', tomorrow, '19:00', '22:30', 'Nina', 'Lang', 9);
  add('t22', today, '18:00', '20:00', 'Felix', 'Braun', 3);
  return list;
}

// Grundriss des Erdgeschosses (auch für die Umstellung älterer Datenbestände)
export function seedLayout() {
  let n = 0;
  const E = (type, x, y, w, h, label = '') => ({ id: `e${++n}`, type, x, y, w, h, label });
  return {
    width: 1000,
    height: 670,
    elements: [
      { ...E('terrace', 730, 10, 260, 620, 'Terrasse'), points: [[0, 0], [260, 0], [260, 540], [180, 620], [0, 620]] },
      E('room', 10, 10, 700, 620, 'Gastraum'),
      E('service', 540, 10, 170, 140, 'Küche'),
      E('bar', 560, 185, 130, 40, 'Bar'),
      E('service', 610, 560, 100, 70, 'WC'),
      ...[55, 175, 295, 415, 535].map((y) => E('window', 6, y, 8, 70)),
      E('door', 125, 624, 80, 12, '▲ Eingang'),
      E('door', 704, 290, 32, 60),
    ],
  };
}

function seedFloors() {
  const eg = seedLayout();
  eg.elements.push({ id: 'e20', type: 'stairs', x: 20, y: 540, w: 90, h: 80, label: 'Treppe ▲' });
  let n = 0;
  const E = (type, x, y, w, h, label = '') => ({ id: `f2e${++n}`, type, x, y, w, h, label });
  return [
    { id: 'f1', name: 'Erdgeschoss', ...eg },
    {
      id: 'f2',
      name: '1. Obergeschoss',
      width: 1000,
      height: 670,
      elements: [
        E('terrace', 730, 10, 260, 320, 'Dachterrasse'),
        // Galerie mit abgeschrägter Ecke über dem Luftraum
        { ...E('room', 10, 10, 700, 620, 'Galerie'), points: [[110, 0], [700, 0], [700, 620], [0, 620], [0, 110]] },
        E('service', 610, 560, 100, 70, 'WC'),
        E('service', 540, 10, 170, 100, 'Lager'),
        E('stairs', 20, 540, 90, 80, 'Treppe ▼'),
        ...[175, 295, 415].map((y) => E('window', 6, y, 8, 70)),
        E('door', 704, 140, 32, 60),
      ],
    },
  ];
}

/** Demo-Restaurant mit Grundriss, Tischen, Speisekarte und Beispielbuchungen. */
function seedRestaurant() {
  const now = new Date();
  const menu = seedMenu(dateStr(now), dateStr(addDays(now, 1)));
  const bookings = seedBookings();
  // Einige Demo-Buchungen mit Vorbestellung (für Küchenplan und Buchungsdetails)
  const orders = {
    t11: { items: [['m-schnitzel', 3], ['m-salmon', 2], ['m-arrabbiata', 2], ['m-burrata', 2], ['m-white', 4], ['m-water', 3]], note: 'Ein Gast hat eine Nussallergie.' },
    t16: { items: [['m-steak', 2], ['m-risotto', 1], ['m-red', 2], ['m-tiramisu', 3]], note: 'Steaks medium.' },
    t22: { items: [['m-salmon', 1], ['m-prawns', 2], ['m-lemonade', 3]], note: '' },
    t25: { items: [['m-schnitzel', 4], ['m-risotto', 3], ['m-arrabbiata', 2], ['m-bruschetta', 3], ['m-beer', 6], ['m-mousse', 4]], note: 'Geburtstag – bitte eine Kerze ins Dessert.' },
    t5: { items: [['m-soup', 2], ['m-schnitzel', 2], ['m-cola', 2]], note: '' },
  };
  for (const b of bookings) {
    const o = orders[b.tableId];
    if (!o || b.start < '17:00') continue;
    b.order = buildOrder(menu, { items: o.items.map(([itemId, qty]) => ({ itemId, qty })), note: o.note }, b.date, b.start, { checkOffer: false });
  }
  const tables = seedTables();
  bookings.push(...seedHistory(tables, menu));
  return { floors: seedFloors(), tables, bookings, menu, settings: normalizeSettings({}) };
}

/**
 * Vergangene Demo-Buchungen der letzten 10 Wochen (mit Vorbestellungen), damit die Auswertung
 * etwas zeigt. Zufall mit festem Startwert: bei jedem Zurücksetzen dieselben Daten (relativ zu heute).
 */
function seedHistory(tables, menu) {
  let seed = 20240607;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const names = [['Anna', 'Becker'], ['Jonas', 'Weber'], ['Lea', 'Hoffmann'], ['Max', 'Schulz'], ['Sophie', 'Wagner'], ['Ben', 'Krüger'], ['Clara', 'Neumann'], ['Elias', 'Schwarz'], ['Hanna', 'Zimmermann'], ['Noah', 'Hartmann'], ['Lina', 'Lange'], ['Finn', 'Werner']];
  const food = ['m-schnitzel', 'm-salmon', 'm-prawns', 'm-arrabbiata', 'm-risotto', 'm-steak', 'm-bruschetta', 'm-burrata', 'm-soup', 'm-carpaccio', 'm-tiramisu', 'm-mousse', 'm-sorbet'];
  const drinks = ['m-water', 'm-lemonade', 'm-cola', 'm-beer', 'm-white', 'm-red', 'm-spritz', 'm-espresso'];
  const slots = { lunch: [['12:00', 60], ['12:30', 90], ['13:00', 60]], dinner: [['17:30', 120], ['18:00', 120], ['19:00', 150], ['20:00', 120]] };
  const list = [];
  for (let back = 70; back >= 1; back--) {
    const day = addDays(new Date(), -back);
    const date = dateStr(day);
    const wd = day.getDay();
    const busy = wd === 5 || wd === 6 ? 0.75 : wd === 0 ? 0.55 : 0.4; // Wochenende voller
    for (const t of tables) {
      for (const [part, chance] of [['lunch', busy * 0.45], ['dinner', busy]]) {
        if (rnd() > chance * (t.floorId === 'f2' ? 0.6 : 1)) continue;
        const [start, dur] = pick(slots[part]);
        const [firstName, lastName] = pick(names);
        const guests = Math.max(1, Math.min(t.seats, Math.round(t.seats * (0.5 + rnd() * 0.5))));
        const b = {
          id: newId(), code: newCode(), tableId: t.id, date, start, end: fromMin(toMin(start) + dur),
          firstName, lastName, email: `${firstName}.${lastName}@example.com`.toLowerCase(), guests,
          createdAt: addDays(day, -Math.floor(rnd() * rnd() * 21)).toISOString(),
          source: rnd() < 0.7 ? 'online' : 'admin',
        };
        if (rnd() < 0.45) {
          const items = [];
          for (let g = 0; g < guests; g++) items.push({ itemId: pick(food), qty: 1 }, { itemId: pick(drinks), qty: 1 + Math.floor(rnd() * 2) });
          b.order = buildOrder(menu, { items: items.slice(0, 20), note: '' }, date, start, { checkOffer: false });
        }
        list.push(b);
      }
    }
  }
  return list;
}

// ---------------------------------------------------------------- Mandanten (Firmen)
//
// Gesamtdatenbestand: { tenants: [Tenant] }
// Tenant = { id, slug, status: 'active'|'suspended', createdAt, passwordHash, mustChangePassword, data }
// data   = Datenbestand eines Restaurants { floors, tables, bookings, menu, theme, settings } –
//          darauf arbeiten alle Restaurant-Routen (route) unverändert.
// Welche Firma gemeint ist, bestimmt das Kürzel (slug) aus ?r=… in der URL (Header X-Tenant);
// ohne Kürzel gilt die erste Firma, damit bestehende Links weiter funktionieren.

export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
export const PASSWORD_MIN = 8;
const DEMO_SLUG = 'zur-demo';

/** Gut ablesbares Startpasswort (ohne verwechselbare Zeichen wie 0/O, 1/l). */
const newPassword = () => {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(randomBytes(14), (b) => alphabet[b % alphabet.length]).join('');
};

/** "Café Müller & Söhne" -> "cafe-mueller-soehne" */
export const slugify = (name) =>
  str(name)
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');

/** Neue Firma: Demo-Grundriss als Startpunkt (im Editor anpassbar), keine Buchungen, leere Karte. */
function seedTenantData(name, contact) {
  return {
    floors: seedFloors(),
    tables: seedTables(),
    bookings: [],
    menu: { categories: [], items: [] },
    theme: normalizeTheme({ brand: { name } }),
    settings: normalizeSettings({ contact }),
  };
}

/** Neuer Datenbestand mit dem Demo-Restaurant als erster Firma. passwordHash = Hash des Admin-Passworts. */
export function seedDb(passwordHash) {
  return {
    tenants: [{ id: newId(), slug: DEMO_SLUG, status: 'active', createdAt: new Date().toISOString(), passwordHash, mustChangePassword: false, data: seedRestaurant() }],
  };
}

/** Ältere Datenbestände (ein Restaurant ohne Mandanten) werden zur ersten Firma „zur-demo“. */
function migrateRoot(root, auth) {
  let changed = false;
  if (!Array.isArray(root.tenants)) {
    const data = {};
    for (const k of Object.keys(root)) {
      data[k] = root[k];
      delete root[k];
    }
    root.tenants = [
      { id: newId(), slug: DEMO_SLUG, status: 'active', createdAt: new Date().toISOString(), passwordHash: auth.hashPassword(auth.defaultAdminPassword), mustChangePassword: false, data },
    ];
    changed = true;
  }
  for (const t of root.tenants) if (migrate(t.data)) changed = true;
  return changed;
}

/** Kennzahlen einer Firma für die Plattform-Übersicht (keine personenbezogenen Buchungsdaten). */
function tenantSummary(t) {
  const today = dateStr(new Date());
  const d = t.data;
  const upcoming = d.bookings.filter((b) => b.date >= today);
  return {
    id: t.id,
    slug: t.slug,
    status: t.status,
    createdAt: t.createdAt,
    mustChangePassword: !!t.mustChangePassword,
    name: currentTheme(d).brand.name,
    contact: safeSettings(d.settings).contact,
    floors: d.floors.length,
    tables: d.tables.length,
    seats: d.tables.reduce((sum, x) => sum + x.seats, 0),
    bookings: d.bookings.length,
    upcoming: upcoming.length,
    upcomingOrders: upcoming.filter((b) => b.order).length,
    lastBookingAt: d.bookings.reduce((max, b) => (b.createdAt > max ? b.createdAt : max), ''),
    menuItems: d.menu.items.length,
  };
}

/** Prüft ein neues Passwort (Mindestlänge, nicht gleich dem bisherigen). */
function validNewPassword(next, current) {
  const pw = String(next ?? '');
  if (pw.length < PASSWORD_MIN) throw new HttpError(400, `Das neue Passwort muss mindestens ${PASSWORD_MIN} Zeichen lang sein.`);
  if (pw.length > 200) throw new HttpError(400, 'Das neue Passwort ist zu lang.');
  if (current !== undefined && pw === current) throw new HttpError(400, 'Das neue Passwort muss sich vom bisherigen unterscheiden.');
  return pw;
}

/** Wandelt ältere Datenbestände (ein einzelner Grundriss) in Stockwerke um. */
function migrate(db) {
  let changed = false;
  if (!Array.isArray(db.floors) || !db.floors.length) {
    db.floors = [{ id: 'f1', name: 'Erdgeschoss', ...(db.layout || seedLayout()) }];
    changed = true;
  }
  if (!db.settings) {
    db.settings = normalizeSettings({});
    changed = true;
  }
  if (!db.menu) {
    const now = new Date();
    db.menu = seedMenu(dateStr(now), dateStr(addDays(now, 1)));
    changed = true;
  }
  if ('layout' in db) {
    delete db.layout;
    changed = true;
  }
  for (const t of db.tables) {
    if (!db.floors.some((f) => f.id === t.floorId)) {
      t.floorId = db.floors[0].id;
      changed = true;
    }
  }
  return changed;
}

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
  const settings = safeSettings(db.settings);
  const rules = settings.booking;
  if (!isAdmin && !rules.online) {
    throw new HttpError(403, `Online-Reservierungen sind derzeit nicht möglich.${settings.contact.phone ? ` Bitte rufen Sie uns an: ${settings.contact.phone}` : ''}`);
  }
  if (input.duration !== undefined && input.end === undefined) {
    const d = Number(input.duration);
    if (!Number.isInteger(d) || d < 15 || d > 360) throw new HttpError(400, 'Ungültige Dauer.');
    if (!isAdmin && !rules.durations.includes(d)) throw new HttpError(400, 'Diese Aufenthaltsdauer ist nicht buchbar.');
    end = fromMin(toMin(src.start) + d);
  } else {
    end = src.end;
  }
  if (!isTime(end)) throw new HttpError(400, 'Ungültige Endzeit.');

  const s = toMin(src.start);
  const e = toMin(end);
  if (e <= s) throw new HttpError(400, 'Die Endzeit muss nach der Startzeit liegen.');
  const hours = dayHours(settings, src.date);
  // Admins dürfen an Schließtagen buchen (z. B. geschlossene Gesellschaft), aber nur innerhalb der üblichen Zeiten
  if (hours.closed && !isAdmin) throw new HttpError(400, `An diesem Tag ist das Restaurant geschlossen (${hours.reason}).`);
  // Die Reservierung muss vollständig in einem Zeitfenster liegen (nicht über eine Mittagspause hinweg)
  const range = rangeFor(hours, s, e);
  if (!range) {
    throw new HttpError(400, `Öffnungszeiten an diesem Tag: ${rangesLabel(hours.ranges)}. Die Reservierung muss innerhalb ${hours.ranges.length > 1 ? 'eines dieser Zeitfenster' : 'dieser Zeit'} beginnen und enden.`);
  }

  const guests = Number(src.guests ?? 1);
  if (!Number.isInteger(guests) || guests < 1) throw new HttpError(400, 'Ungültige Personenanzahl.');
  if (guests > table.seats) {
    throw new HttpError(400, `Tisch ${table.name} bietet Platz für maximal ${table.seats} Personen.`);
  }

  if (!isAdmin) {
    if ((s - toMin(range.open)) % rules.slotMinutes !== 0) throw new HttpError(400, 'Ungültige Uhrzeit.');
    const startAt = new Date(`${src.date}T${src.start}:00`);
    if (startAt <= new Date()) throw new HttpError(400, 'Der gewählte Zeitpunkt liegt in der Vergangenheit.');
    if (startAt < new Date(Date.now() + rules.leadMinutes * 60_000)) {
      throw new HttpError(400, `Online-Reservierungen sind mindestens ${leadLabel(rules.leadMinutes)} im Voraus möglich.`);
    }
    if (startAt > addDays(new Date(), rules.maxDaysAhead)) {
      throw new HttpError(400, `Reservierungen sind maximal ${rules.maxDaysAhead} Tage im Voraus möglich.`);
    }
    if (rules.maxGuests && guests > rules.maxGuests) {
      throw new HttpError(400, `Online sind Reservierungen für bis zu ${rules.maxGuests} Personen möglich.${settings.contact.phone ? ` Für größere Gruppen rufen Sie uns bitte an: ${settings.contact.phone}` : ''}`);
    }
    if (input.order && !settings.preorder.enabled) throw new HttpError(400, 'Vorbestellungen sind derzeit nicht möglich.');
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
    // Herkunft für Auswertungen: online durch den Gast oder vom Personal (z. B. telefonisch) eingetragen
    source: existing?.source || (isAdmin ? 'admin' : 'online'),
  };
  if (existing) booking.updatedAt = new Date().toISOString();

  // Vorbestellung von Speisen & Getränken (Gäste nur innerhalb der Angebotszeiten)
  if (input.order !== undefined) {
    try {
      const order = buildOrder(db.menu, input.order, booking.date, booking.start, { checkOffer: !isAdmin });
      if (order) booking.order = order;
    } catch (err) {
      throw new HttpError(400, err.message);
    }
  } else if (existing?.order) booking.order = existing.order;

  if (hasConflict(db, booking, existing && existing.id)) {
    throw new HttpError(409, `Tisch ${table.name} ist in diesem Zeitraum bereits reserviert.`);
  }
  return booking;
}

const FIELD_NAMES = { x: 'X', y: 'Y', w: 'Breite', h: 'Höhe', seats: 'Plätze', arm: 'Schenkelbreite', width: 'Grundfläche Breite', height: 'Grundfläche Höhe' };

function intIn(value, min, max, key) {
  const v = Number(value);
  if (value === null || value === '' || !Number.isFinite(v) || v < min || v > max) {
    throw new HttpError(400, `Ungültiger Wert für „${FIELD_NAMES[key] || key}“ (${min}–${max}).`);
  }
  return Math.round(v);
}

// Prüft Felder eines Tisches (ohne Namens-Eindeutigkeit, das prüft der Aufrufer)
function validateTable(input, existing, layout) {
  const t = existing ? { ...existing } : { id: 't' + hex(3), shape: 'round', w: 70, h: 70, seats: 4, area: '' };
  const { minSize, maxSize, minSeats, maxSeats } = TABLE_LIMITS;
  const num = (key, min, max) => {
    if (input[key] !== undefined) t[key] = intIn(input[key], min, max, key);
  };

  if (input.name !== undefined) t.name = str(input.name).slice(0, 20);
  if (input.area !== undefined) t.area = str(input.area).slice(0, 30);
  if (input.shape !== undefined) {
    if (!TABLE_SHAPES.includes(input.shape)) throw new HttpError(400, 'Ungültige Tischform.');
    if (input.shape !== t.shape) {
      // Formwechsel: Formangaben der alten Form verwerfen
      delete t.arm;
      delete t.rot;
      delete t.points;
    }
    t.shape = input.shape;
  }
  num('x', 0, layout.width);
  num('y', 0, layout.height);
  num('w', minSize, maxSize);
  num('h', minSize, maxSize);
  num('seats', minSeats, maxSeats);
  if (input.arm !== undefined) t.arm = intIn(input.arm, 0, maxSize, 'arm');
  if (input.rot !== undefined) t.rot = Number(input.rot);
  if (input.points !== undefined) t.points = input.points;

  if (!t.name) throw new HttpError(400, 'Bitte für jeden Tisch einen Namen angeben.');
  if (t.x === undefined || t.y === undefined) throw new HttpError(400, `Tisch ${t.name}: Position fehlt.`);
  normalizeTableShape(t);
  if (t.shape === 'poly') {
    try {
      t.points = validatePoints(t.points, t.w, t.h, SHAPE_LIMITS.maxTablePoints);
    } catch (err) {
      throw new HttpError(400, err.message);
    }
  }
  return t;
}

function buildTable(db, input, existing) {
  const floor = db.floors.find((f) => f.id === (input.floorId ?? existing?.floorId)) || db.floors[0];
  const t = validateTable(input, existing, floor);
  t.floorId = floor.id;
  if (db.tables.some((x) => x.id !== t.id && x.name.toLowerCase() === t.name.toLowerCase())) {
    throw new HttpError(409, `Es gibt bereits einen Tisch mit dem Namen ${t.name}.`);
  }
  return t;
}

const ID_RE = /^[\w-]{1,24}$/;

// ids: über alle Stockwerke gemeinsam genutzte Menge, damit Element-IDs eindeutig bleiben
function validateFloor(input, ids) {
  if (!input || typeof input !== 'object') throw new HttpError(400, 'Ungültiges Stockwerk.');
  const L = LAYOUT_LIMITS;
  if (typeof input.id !== 'string' || !ID_RE.test(input.id)) throw new HttpError(400, 'Ungültige Stockwerk-ID.');
  const name = str(input.name).slice(0, 30);
  if (!name) throw new HttpError(400, 'Bitte jedem Stockwerk einen Namen geben.');
  const width = intIn(input.width, L.minW, L.maxW, 'width');
  const height = intIn(input.height, L.minH, L.maxH, 'height');
  if (!Array.isArray(input.elements) || input.elements.length > L.maxElements) {
    throw new HttpError(400, `${name}: ungültige Grundriss-Elemente (max. ${L.maxElements}).`);
  }
  const elements = input.elements.map((e) => {
    if (!e || !ELEMENT_TYPES.includes(e.type)) throw new HttpError(400, 'Unbekannter Typ eines Grundriss-Elements.');
    let id = typeof e.id === 'string' && ID_RE.test(e.id) ? e.id : '';
    while (!id || ids.has(id)) id = 'e' + hex(4);
    ids.add(id);
    const el = {
      id,
      type: e.type,
      x: intIn(e.x, -L.maxW, width, 'x'),
      y: intIn(e.y, -L.maxH, height, 'y'),
      w: intIn(e.w, 2, L.maxW, 'w'),
      h: intIn(e.h, 2, L.maxH, 'h'),
      label: str(e.label).slice(0, 40),
    };
    // Optionale Eckpunkte für nicht rechteckige Räume/Bereiche
    if (e.points !== undefined && e.points !== null && POLY_ELEMENT_TYPES.includes(e.type)) {
      try {
        el.points = validatePoints(e.points, el.w, el.h, SHAPE_LIMITS.maxElementPoints);
      } catch (err) {
        throw new HttpError(400, `${name}${el.label ? ` (${el.label})` : ''}: ${err.message}`);
      }
    }
    return el;
  });
  return { id: input.id, name, width, height, elements };
}

/** Gespeichertes Design (fehlende Werte mit Standard ergänzt; ungültige Altdaten -> Standard). */
function currentTheme(db) {
  try {
    return normalizeTheme(db.theme || {});
  } catch {
    return normalizeTheme({});
  }
}

// Öffentliche Sicht auf eine Buchung: nur Zeiten, keine personenbezogenen Daten
const publicSlot = (b) => ({ start: b.start, end: b.end });

// ---------------------------------------------------------------- API-Routen

/**
 * Zentrale API – vom Node-Server und vom Demo-Modus im Browser gleichermaßen genutzt.
 * @param {{tenants:Array}} root   Gesamtdatenbestand (wird bei Änderungen direkt verändert)
 * @param {{method:string, path:string, query:URLSearchParams, body:object, token:string|null, tenant:string|null}} req
 *        tenant = Kürzel der Firma (aus ?r=…), leer = erste Firma
 * @param {object} auth  Passwort-Hashing und Sitzungen (Server: scrypt + Speicher, Demo: localStorage):
 *        hashPassword(pw), verifyPassword(pw, hash), platformLogin(pw), createSession(info), session(token),
 *        logout(token), revokeTenant(tenantId, { includeSupport }), defaultAdminPassword
 * @returns {{status:number, data:object, changed:boolean}}
 */
export function handleApi(root, req, auth) {
  // Ältere Datenbestände (ein Restaurant, ohne Stockwerke …) automatisch umstellen
  const migrated = migrateRoot(root, auth);
  try {
    const result = req.path.startsWith('/api/platform/') ? platformRoute(root, req, auth) : tenantRoute(root, req, auth);
    return { ...result, changed: result.changed || migrated };
  } catch (err) {
    if (err instanceof HttpError) return { status: err.status, data: { error: err.message }, changed: migrated };
    throw err;
  }
}

/** Anfragen an ein Restaurant: Firma bestimmen, Zugang prüfen, dann die Restaurant-Routen. */
function tenantRoute(root, req, auth) {
  const { method, path: p, body = {}, token } = req;
  const ok = (data, status = 200, changed = false) => ({ status, data, changed });
  const tenant = req.tenant ? root.tenants.find((t) => t.slug === req.tenant) : root.tenants[0];
  if (!tenant) throw new HttpError(404, 'Restaurant nicht gefunden.');

  // Eine Sitzung gilt nur für genau diese Firma; via = 'platform' kennzeichnet den Support-Zugriff durch tableturn
  const s = token ? auth.session(token) : null;
  const admin = s?.role === 'tenant' && s.tenantId === tenant.id ? s : null;
  const support = admin?.via === 'platform';

  if (tenant.status === 'suspended' && !support) {
    throw new HttpError(
      403,
      p.startsWith('/api/admin/')
        ? 'Der Zugang ist gesperrt. Bitte wenden Sie sich an den tableturn-Support.'
        : 'Dieses Restaurant nimmt derzeit keine Reservierungen über tableturn an.'
    );
  }

  if (method === 'POST' && p === '/api/admin/login') {
    if (!auth.verifyPassword(String(body.password || ''), tenant.passwordHash)) throw new HttpError(401, 'Falsches Passwort.');
    return ok({ token: auth.createSession({ role: 'tenant', tenantId: tenant.id }), mustChangePassword: !!tenant.mustChangePassword });
  }

  if (p.startsWith('/api/admin/')) {
    if (!admin) throw new HttpError(401, 'Nicht angemeldet.');

    if (method === 'GET' && p === '/api/admin/me') {
      return ok({ slug: tenant.slug, name: currentTheme(tenant.data).brand.name, support, mustChangePassword: !!tenant.mustChangePassword && !support });
    }

    if (method === 'PUT' && p === '/api/admin/password') {
      if (support) throw new HttpError(403, 'Im Support-Zugriff bitte „Passwort zurücksetzen“ in der Plattform verwenden.');
      const current = String(body.current ?? '');
      if (!auth.verifyPassword(current, tenant.passwordHash)) throw new HttpError(400, 'Das aktuelle Passwort ist falsch.');
      tenant.passwordHash = auth.hashPassword(validNewPassword(body.next, current));
      tenant.mustChangePassword = false;
      // alle anderen Sitzungen der Firma beenden (z. B. falls das alte Passwort weitergegeben wurde)
      auth.revokeTenant(tenant.id);
      return ok({ token: auth.createSession({ role: 'tenant', tenantId: tenant.id }) }, 200, true);
    }

    // Nach Anlage oder Passwort-Reset wird erst gearbeitet, wenn ein eigenes Passwort gesetzt ist
    if (tenant.mustChangePassword && !support && p !== '/api/admin/logout') {
      throw new HttpError(403, 'Bitte zuerst ein eigenes Passwort festlegen.');
    }
  }

  return route(tenant.data, { ...req, isAdmin: !!admin }, auth);
}

/** Plattform-Verwaltung (tableturn als Anbieter): Firmen anlegen, sperren, Passwort zurücksetzen, Support-Zugriff. */
function platformRoute(root, req, auth) {
  const { method, path: p, body = {}, token } = req;
  const ok = (data, status = 200, changed = false) => ({ status, data, changed });

  if (method === 'POST' && p === '/api/platform/login') {
    if (!auth.platformLogin(String(body.password || ''))) throw new HttpError(401, 'Falsches Passwort.');
    return ok({ token: auth.createSession({ role: 'platform' }) });
  }
  if (!token || auth.session(token)?.role !== 'platform') throw new HttpError(401, 'Nicht angemeldet.');

  if (method === 'POST' && p === '/api/platform/logout') {
    auth.logout(token);
    return ok({ ok: true });
  }

  if (method === 'GET' && p === '/api/platform/tenants') {
    return ok({ tenants: root.tenants.map(tenantSummary) });
  }

  if (method === 'POST' && p === '/api/platform/tenants') {
    const name = str(body.name);
    if (!name || name.length > 80) throw new HttpError(400, 'Bitte einen Firmennamen (max. 80 Zeichen) angeben.');
    let slug = str(body.slug).toLowerCase();
    if (slug) {
      if (!SLUG_RE.test(slug)) throw new HttpError(400, 'Kürzel: nur Kleinbuchstaben, Ziffern und Bindestriche (2–40 Zeichen).');
      if (root.tenants.some((t) => t.slug === slug)) throw new HttpError(409, `Das Kürzel „${slug}“ ist bereits vergeben.`);
    } else {
      const base = slugify(name) || 'restaurant';
      slug = base;
      for (let i = 2; root.tenants.some((t) => t.slug === slug); i++) slug = `${base}-${i}`;
    }
    let data;
    try {
      data = seedTenantData(name, { email: str(body.email), phone: str(body.phone) });
    } catch (err) {
      throw new HttpError(400, err.message);
    }
    const password = newPassword();
    const tenant = { id: newId(), slug, status: 'active', createdAt: new Date().toISOString(), passwordHash: auth.hashPassword(password), mustChangePassword: true, data };
    root.tenants.push(tenant);
    // Das Startpasswort wird nur in dieser Antwort gezeigt – gespeichert ist nur der Hash
    return ok({ tenant: tenantSummary(tenant), password }, 201, true);
  }

  const m = p.match(/^\/api\/platform\/tenants\/([\w-]+)(\/[\w-]+)?$/);
  const tenant = m && root.tenants.find((t) => t.id === m[1]);
  if (m && !tenant) throw new HttpError(404, 'Firma nicht gefunden.');
  const action = m?.[2];

  // Stammdaten (Name, Kontakt) und Status ändern
  if (tenant && method === 'PUT' && !action) {
    const d = tenant.data;
    try {
      if (body.name !== undefined) {
        const name = str(body.name);
        if (!name || name.length > 80) throw new Error('Bitte einen Firmennamen (max. 80 Zeichen) angeben.');
        const theme = currentTheme(d);
        d.theme = normalizeTheme({ ...theme, brand: { ...theme.brand, name } });
      }
      if (body.contact !== undefined) {
        const cur = safeSettings(d.settings);
        d.settings = normalizeSettings({ ...cur, contact: { ...cur.contact, ...body.contact } });
      }
    } catch (err) {
      throw new HttpError(400, err.message);
    }
    if (body.status !== undefined) {
      if (!['active', 'suspended'].includes(body.status)) throw new HttpError(400, 'Ungültiger Status.');
      tenant.status = body.status;
      if (body.status === 'suspended') auth.revokeTenant(tenant.id);
    }
    return ok({ tenant: tenantSummary(tenant) }, 200, true);
  }

  if (tenant && method === 'POST' && action === '/reset-password') {
    const password = newPassword();
    tenant.passwordHash = auth.hashPassword(password);
    tenant.mustChangePassword = true;
    auth.revokeTenant(tenant.id);
    return ok({ password, tenant: tenantSummary(tenant) }, 200, true);
  }

  // Support-Zugriff: Sitzung im Admin-Panel der Firma, dort als solcher gekennzeichnet
  if (tenant && method === 'POST' && action === '/impersonate') {
    return ok({ token: auth.createSession({ role: 'tenant', tenantId: tenant.id, via: 'platform' }), slug: tenant.slug });
  }

  if (tenant && method === 'POST' && action === '/delete') {
    if (str(body.confirm) !== tenant.slug) throw new HttpError(400, `Zur Bestätigung bitte das Kürzel „${tenant.slug}“ eingeben.`);
    root.tenants.splice(root.tenants.indexOf(tenant), 1);
    auth.revokeTenant(tenant.id, { includeSupport: true });
    return ok({ ok: true }, 200, true);
  }

  throw new HttpError(404, 'Unbekannte Anfrage.');
}

/** Routen eines Restaurants. db = Daten der Firma, isAdmin = gültige Admin-Sitzung für genau diese Firma. */
function route(db, { method, path: p, query: q, body = {}, token, isAdmin }, auth) {
  const ok = (data, status = 200, changed = false) => ({ status, data, changed });
  const withTableName = (b) => ({ ...b, tableName: (db.tables.find((t) => t.id === b.tableId) || {}).name || '?' });
  let m;

  // ---- öffentlich
  if (method === 'GET' && p === '/api/config') {
    return ok({ restaurant: currentTheme(db).brand.name, settings: safeSettings(db.settings), serverTime: new Date().toISOString() });
  }

  // Design des Buchungs-Plugins (Farben, Logo, Texte) – öffentlich, enthält keine personenbezogenen Daten
  if (method === 'GET' && p === '/api/theme') {
    return ok({ theme: currentTheme(db) });
  }

  if (method === 'GET' && p === '/api/menu') {
    return ok({ menu: db.menu });
  }

  if (method === 'GET' && p === '/api/tables') {
    return ok({ tables: db.tables, floors: db.floors });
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

  // Eigene Buchung abrufen (für Wallet-Pass, PDF, Kalender) – wie bei Airlines mit Buchungscode + Nachname
  if (method === 'GET' && p === '/api/bookings/lookup') {
    const code = str(q.get('code')).toUpperCase();
    const name = str(q.get('name')).toLowerCase();
    const b = code && name && db.bookings.find((x) => x.code === code && x.lastName.toLowerCase() === name);
    if (!b) throw new HttpError(404, 'Keine Buchung zu diesem Code und Nachnamen gefunden.');
    return ok({ booking: withTableName(b) });
  }

  if (method === 'POST' && p === '/api/bookings') {
    const booking = buildBooking(db, body, null, false);
    db.bookings.push(booking);
    return ok({ booking: withTableName(booking) }, 201, true);
  }

  // ---- Admin
  if (p.startsWith('/api/admin/')) {
    if (!isAdmin) throw new HttpError(401, 'Nicht angemeldet.');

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
          [b.firstName, b.lastName, b.email, b.code, b.tableName, `${b.firstName} ${b.lastName}`, ...(b.order?.items || []).map((i) => i.name)].some((v) =>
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

    // Kompletten Grundriss (alle Stockwerke + Tische) in einem Schritt speichern
    if (method === 'PUT' && p === '/api/admin/menu') {
      let menu;
      try {
        menu = validateMenu(body.menu);
      } catch (err) {
        throw new HttpError(400, err.message);
      }
      db.menu = menu;
      return ok({ menu }, 200, true);
    }

    if (method === 'PUT' && p === '/api/admin/settings') {
      let settings;
      try {
        settings = normalizeSettings(body.settings);
      } catch (err) {
        throw new HttpError(400, err.message);
      }
      db.settings = settings;
      return ok({ settings }, 200, true);
    }

    if (method === 'PUT' && p === '/api/admin/theme') {
      let theme;
      try {
        theme = normalizeTheme(body.theme);
      } catch (err) {
        throw new HttpError(400, err.message);
      }
      db.theme = theme;
      return ok({ theme }, 200, true);
    }

    if (method === 'PUT' && p === '/api/admin/floorplan') {
      if (!Array.isArray(body.floors) || !body.floors.length || body.floors.length > LAYOUT_LIMITS.maxFloors) {
        throw new HttpError(400, `Es muss mindestens ein Stockwerk geben (max. ${LAYOUT_LIMITS.maxFloors}).`);
      }
      const elementIds = new Set();
      const floors = body.floors.map((f) => validateFloor(f, elementIds));
      const floorById = new Map();
      const floorNames = new Set();
      for (const f of floors) {
        if (floorById.has(f.id)) throw new HttpError(400, `Stockwerk ${f.name} ist doppelt vorhanden.`);
        if (floorNames.has(f.name.toLowerCase())) throw new HttpError(409, `Der Stockwerksname „${f.name}“ ist doppelt vergeben.`);
        floorById.set(f.id, f);
        floorNames.add(f.name.toLowerCase());
      }
      if (!Array.isArray(body.tables) || body.tables.length > LAYOUT_LIMITS.maxTables) {
        throw new HttpError(400, 'Ungültige Tischliste.');
      }
      const byId = new Map(db.tables.map((t) => [t.id, t]));
      const kept = new Set();
      const names = new Set();
      const tables = body.tables.map((input) => {
        if (!input || typeof input !== 'object') throw new HttpError(400, 'Ungültige Tischdaten.');
        const existing = byId.get(input.id);
        if (existing && kept.has(existing.id)) throw new HttpError(400, `Tisch ${existing.name} ist doppelt vorhanden.`);
        const floor = floorById.get(input.floorId ?? existing?.floorId);
        if (!floor) throw new HttpError(400, `Tisch ${str(input.name) || existing?.name || ''}: Stockwerk fehlt oder existiert nicht.`);
        let t;
        try {
          t = validateTable(input, existing || null, floor);
        } catch (err) {
          const name = str(input.name) || existing?.name;
          if (err instanceof HttpError && name) throw new HttpError(err.status, `Tisch ${name} (${floor.name}): ${err.message}`);
          throw err;
        }
        t.floorId = floor.id;
        if (!existing) while (byId.has(t.id) || kept.has(t.id)) t.id = 't' + hex(3);
        kept.add(t.id);
        const key = t.name.toLowerCase();
        if (names.has(key)) throw new HttpError(409, `Der Tischname ${t.name} ist doppelt vergeben.`);
        names.add(key);
        return t;
      });

      const today = dateStr(new Date());
      const blocked = db.tables
        .filter((t) => !kept.has(t.id))
        .map((t) => ({ t, n: db.bookings.filter((b) => b.tableId === t.id && b.date >= today).length }))
        .filter((x) => x.n);
      if (blocked.length) {
        throw new HttpError(
          409,
          `Nicht gespeichert: ${blocked.map((x) => `Tisch ${x.t.name} (${x.n} Buchung${x.n > 1 ? 'en' : ''})`).join(', ')} ` +
            `${blocked.length > 1 ? 'haben' : 'hat'} noch kommende Buchungen. Bitte diese zuerst auf einen anderen Tisch verschieben oder löschen.`
        );
      }

      db.floors = floors;
      db.tables = tables;
      db.bookings = db.bookings.filter((b) => kept.has(b.tableId));

      const warnings = db.bookings
        .filter((b) => b.date >= today)
        .map((b) => ({ b, t: tables.find((t) => t.id === b.tableId) }))
        .filter(({ b, t }) => b.guests > t.seats)
        .sort((a, c) => byDateTime(a.b, c.b))
        .map(({ b, t }) => `${b.date} ${b.start} Uhr: ${b.guests} Personen an Tisch ${t.name} (nur ${t.seats} Plätze)`);
      return ok({ floors, tables, warnings }, 200, true);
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
