// Gemeinsame Geschäftslogik für tableturn (API-Routen, Prüfregeln, Demo-Daten).
// Wird vom Node-Server (server.js) UND vom Demo-Modus im Browser (mock.js) verwendet,
// damit beide sich exakt gleich verhalten. Daten liest/schreibt sie nur über einen „store“
// (MySQL: store-mysql.js, JSON-Datei/Browser: store-memory.js) – siehe docs/architektur.md.

// Öffnungszeiten, Reservierungsregeln usw. sind pflegbar (db.settings, Reiter „Einstellungen“)
export const CONFIG = {
  restaurant: 'Restaurant „Zur Demo“',
};

import { normalizeTheme } from './theme.js';
import { DEFAULT_SETTINGS, normalizeSettings, safeSettings, dayHours, leadLabel, rangeFor, rangesLabel } from './settings.js';
import { seedMenu, validateMenu, buildOrder } from './menu.js';
import { TABLE_SHAPES, POLY_ELEMENT_TYPES, SHAPE_LIMITS, normalizeTableShape, validatePoints } from './shapes.js';
import { PERMISSIONS, PERMISSION_GROUPS, OWNER_USERNAME } from './permissions.js';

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

/** Neue Firma (Plattform „Firma anlegen“): Demo-Grundriss, leere Karte, Startpasswort-Pflicht. */
export { seedTenantData };

/**
 * Ältere JSON-Datenbestände (ein Restaurant ohne Mandanten, ohne Stockwerke …) auf das aktuelle Format bringen.
 * Wird vom JSON-/Demo-Speicher beim Laden und vom Import nach MySQL verwendet.
 * @returns {boolean} geändert
 */
export function migrateRoot(root, hashPassword, defaultPassword) {
  let changed = false;
  if (!Array.isArray(root.tenants)) {
    const data = {};
    for (const k of Object.keys(root)) {
      data[k] = root[k];
      delete root[k];
    }
    root.tenants = [
      { id: newId(), slug: DEMO_SLUG, status: 'active', createdAt: new Date().toISOString(), passwordHash: hashPassword(defaultPassword), mustChangePassword: false, data },
    ];
    changed = true;
  }
  for (const t of root.tenants) if (migrate(t.data)) changed = true;
  return changed;
}

/** Wandelt ältere Datenbestände (ein einzelner Grundriss) in Stockwerke um. */
function migrate(db) {
  let changed = false;
  if (!Array.isArray(db.floors) || !db.floors.length) {
    db.floors = [{ id: 'f1', name: 'Erdgeschoss', ...(db.layout || seedLayout()) }];
    changed = true;
  }
  if (!db.theme) {
    db.theme = normalizeTheme({}); // Name der Firma steht im Design (brand.name)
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

/** Prüft ein neues Passwort (Mindestlänge, nicht gleich dem bisherigen). */
function validNewPassword(next, current) {
  const pw = String(next ?? '');
  if (pw.length < PASSWORD_MIN) throw new HttpError(400, `Das neue Passwort muss mindestens ${PASSWORD_MIN} Zeichen lang sein.`);
  if (pw.length > 200) throw new HttpError(400, 'Das neue Passwort ist zu lang.');
  if (current !== undefined && pw === current) throw new HttpError(400, 'Das neue Passwort muss sich vom bisherigen unterscheiden.');
  return pw;
}

// ---------------------------------------------------------------- Mitarbeiter, Rollen, Rechte

/** Rechte eines Mitarbeiter-Kontos = Vereinigung der Rechte seiner Rollen. */
function staffPermissions(staff, roles) {
  return new Set(roles.filter((r) => staff.roleIds.includes(r.id)).flatMap((r) => r.permissions));
}

// Admin-Routen → nötiges Recht (eines genügt). Was hier fehlt, gibt es nicht (404) – neue Routen also hier eintragen.
const ADMIN_ROUTES = [
  // Belegungsplan, Liste, Küche, Auswertung und Grundriss-Editor (Warnung vor Buchungen) lesen Buchungen
  [/^GET \/api\/admin\/bookings$/, ['bookings.view', 'kitchen.view', 'stats.view', 'floorplan.edit']],
  [/^POST \/api\/admin\/bookings$/, ['bookings.edit']],
  [/^PUT \/api\/admin\/bookings\/[\w-]+$/, ['bookings.edit']],
  [/^DELETE \/api\/admin\/bookings\/[\w-]+$/, ['bookings.delete']],
  [/^GET \/api\/admin\/customers$/, ['bookings.view']],
  [/^PUT \/api\/admin\/menu$/, ['menu.edit']],
  [/^PUT \/api\/admin\/floorplan$/, ['floorplan.edit']],
  [/^(POST|PUT|DELETE) \/api\/admin\/tables(\/[\w-]+)?$/, ['floorplan.edit']],
  [/^PUT \/api\/admin\/theme$/, ['design.edit']],
  [/^PUT \/api\/admin\/settings$/, ['settings.edit']],
  [/^(GET|PUT|DELETE) \/api\/admin\/database$/, ['database.manage']],
  [/^(GET|POST|DELETE) \/api\/admin\/reports(\/[\w-]+)?$/, ['stats.view']],
  [/^(GET|PUT|DELETE) \/api\/admin\/metafields(\/\d+)?$/, ['integrations.manage']],
  [/^GET \/api\/admin\/events$/, ['integrations.manage']],
  [/^(GET|POST|PUT|DELETE) \/api\/admin\/team(\/[\w/-]+)?$/, ['team.manage']],
  [/^GET \/api\/admin\/log$/, ['log.view']],
];
const routePermissions = (method, p) => ADMIN_ROUTES.find(([re]) => re.test(`${method} ${p}`))?.[1] || null;

/** Protokoll: wer handelt – Benutzername, Anzeigename und Rollen zum Zeitpunkt der Aktion. */
function whoOf(staff, roles, support) {
  if (staff) return { user: staff.username, name: staff.name, roles: roles.filter((r) => staff.roleIds.includes(r.id)).map((r) => r.name) };
  return support ? { user: 'support', name: 'tableturn-Support', roles: [] } : { user: OWNER_USERNAME, name: 'Hauptzugang', roles: ['Hauptzugang'] };
}

const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{0,38}[a-z0-9]$/;
const PERMISSION_LABELS = Object.fromEntries(PERMISSION_GROUPS.flatMap((g) => g.items.map(([k, label]) => [k, label])));
const LIMITS = { roles: 50, staff: 200 };

/** Rolle aus dem Editor prüfen; Rechte in Katalog-Reihenfolge. */
function validRole(body, roles, id) {
  const name = str(body.name);
  if (!name || name.length > 40) throw new HttpError(400, 'Bitte einen Rollennamen (max. 40 Zeichen) angeben.');
  if (roles.some((r) => r.id !== id && r.name.toLowerCase() === name.toLowerCase())) throw new HttpError(409, `Die Rolle „${name}“ gibt es bereits.`);
  if (!Array.isArray(body.permissions) || body.permissions.some((k) => !PERMISSIONS.includes(k))) throw new HttpError(400, 'Unbekannte Berechtigung.');
  return { name, permissions: PERMISSIONS.filter((k) => body.permissions.includes(k)) };
}

// ---------------------------------------------------------------- Validierung

/** Vorname, Nachname, E-Mail prüfen (Buchung und Gastkonto). */
function personFields(src) {
  const firstName = str(src.firstName);
  const lastName = str(src.lastName);
  const email = str(src.email).toLowerCase();
  if (!firstName || !lastName) throw new HttpError(400, 'Bitte Vor- und Nachnamen angeben.');
  if (firstName.length > 80 || lastName.length > 80) throw new HttpError(400, 'Name ist zu lang.');
  if (!EMAIL_RE.test(email) || email.length > 200) throw new HttpError(400, 'Bitte eine gültige E-Mail-Adresse angeben.');
  return { firstName, lastName, email };
}

/**
 * Prüft eine Buchung gegen Tische, Öffnungszeiten und Regeln und baut den Datensatz.
 * Die Prüfung auf Überschneidung mit anderen Buchungen macht der Speicher beim Schreiben
 * (atomar, damit zwei gleichzeitige Buchungen nicht denselben Tisch bekommen).
 * @param {{tables:object[], settings:object, menu:()=>Promise<object>}} ctx
 */
async function buildBooking(ctx, input, existing, isAdmin) {
  const src = { ...(existing || {}) };
  for (const k of ['tableId', 'firstName', 'lastName', 'email', 'date', 'start', 'end', 'guests']) {
    if (input[k] !== undefined) src[k] = input[k];
  }

  const { firstName, lastName, email } = personFields(src);

  const table = ctx.tables.find((t) => t.id === src.tableId);
  if (!table) throw new HttpError(400, 'Tisch nicht gefunden.');
  if (!isDate(src.date)) throw new HttpError(400, 'Bitte ein gültiges Datum wählen.');
  if (!isTime(src.start)) throw new HttpError(400, 'Bitte eine gültige Uhrzeit wählen.');

  let end;
  const settings = ctx.settings;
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
  if (existing?.accountId) booking.accountId = existing.accountId; // bleibt im Gastkonto, auch wenn das Personal ändert

  // Vorbestellung von Speisen & Getränken (Gäste nur innerhalb der Angebotszeiten)
  if (input.order !== undefined) {
    try {
      const order = buildOrder(await ctx.menu(), input.order, booking.date, booking.start, { checkOffer: !isAdmin });
      if (order) booking.order = order;
    } catch (err) {
      throw new HttpError(400, err.message);
    }
  } else if (existing?.order) booking.order = existing.order;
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

/** Einzelnen Tisch prüfen (Stockwerk vorhanden, Name eindeutig). plan = { floors, tables } */
function buildTable(plan, input, existing) {
  const floor = plan.floors.find((f) => f.id === (input.floorId ?? existing?.floorId)) || plan.floors[0];
  const t = validateTable(input, existing, floor);
  t.floorId = floor.id;
  if (plan.tables.some((x) => x.id !== t.id && x.name.toLowerCase() === t.name.toLowerCase())) {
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
function currentTheme(raw) {
  try {
    return normalizeTheme(raw || {});
  } catch {
    return normalizeTheme({});
  }
}

// Buchung im Protokoll: ohne E-Mail/Telefon, Tischname mitgespeichert (Tische können später gelöscht werden)
const bookingLog = (b, tables) => ({
  code: b.code, name: `${b.firstName} ${b.lastName}`, date: b.date, start: b.start, end: b.end,
  tableId: b.tableId, table: tables.find((t) => t.id === b.tableId)?.name || '', guests: b.guests, orderTotal: b.order?.total ?? 0,
});

// Öffentliche Sicht auf eine Buchung: nur Zeiten, keine personenbezogenen Daten
const publicSlot = (b) => ({ start: b.start, end: b.end });

// Plugin-Schnittstelle: Zusatzfelder (Metafields) an diesen Objekten
const METAFIELD_OWNERS = ['tenant', 'booking', 'customer', 'table', 'menu_item'];
const METAFIELD_TYPES = ['string', 'integer', 'number', 'boolean', 'json', 'date'];
const KEY_RE = /^[a-z][a-z0-9_]{0,39}$/;

/** Prüft ein Metafield; value wird als Text gespeichert und muss zum Typ passen. */
function validateMetafield(b) {
  if (!METAFIELD_OWNERS.includes(b.ownerType)) throw new HttpError(400, `ownerType: ${METAFIELD_OWNERS.join(', ')}`);
  if (!KEY_RE.test(str(b.namespace)) || !KEY_RE.test(str(b.key))) throw new HttpError(400, 'namespace/key: Kleinbuchstaben, Ziffern, _ (max. 40 Zeichen, Buchstabe zuerst).');
  const type = b.type || 'string';
  if (!METAFIELD_TYPES.includes(type)) throw new HttpError(400, `type: ${METAFIELD_TYPES.join(', ')}`);
  const value = typeof b.value === 'string' ? b.value : JSON.stringify(b.value ?? '');
  if (value.length > 65_000) throw new HttpError(400, 'value ist zu groß (max. 65 000 Zeichen).');
  const bad = {
    integer: () => !/^-?\d{1,18}$/.test(value),
    number: () => !Number.isFinite(Number(value)) || value.trim() === '',
    boolean: () => !['true', 'false'].includes(value),
    date: () => !isDate(value),
    json: () => {
      try {
        JSON.parse(value);
        return false;
      } catch {
        return true;
      }
    },
  }[type];
  if (bad?.()) throw new HttpError(400, `value passt nicht zum Typ ${type}.`);
  return { ownerType: b.ownerType, ownerId: str(b.ownerId), namespace: b.namespace, key: b.key, type, value };
}

// ---------------------------------------------------------------- API-Routen

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

/**
 * Zentrale API – vom Node-Server (MySQL- oder JSON-Speicher) und vom Demo-Modus im Browser genutzt.
 * @param {object} store  Datenzugriff (store-mysql.js oder store-memory.js) – siehe docs/architektur.md
 * @param {{method:string, path:string, query:URLSearchParams, body:object, token:string|null, tenant:string|null}} req
 *        tenant = Kürzel der Firma (aus ?r=…), leer = erste Firma
 * @param {object} auth  Passwörter: hashPassword(pw), verifyPassword(pw, hash), platformLogin(pw)
 * @returns {Promise<{status:number, data:object}>}
 */
export async function handleApi(store, req, auth) {
  try {
    return await (req.path.startsWith('/api/platform/') ? platformRoute(store, req, auth) : tenantRoute(store, req, auth));
  } catch (err) {
    if (err instanceof HttpError) return { status: err.status, data: { error: err.message } };
    throw err;
  }
}

const ok = (data, status = 200) => ({ status, data });

// Datenbank-Server ändern geht nur mit dem MySQL-Speicher des Servers (db/tenant-db.js), nicht im Demo-Modus/mit JSON-Datei
const NO_DB_SERVER = 'Datenbank-Server lassen sich nur im Server-Betrieb mit MySQL ändern (nicht im Demo-Modus oder mit JSON-Datei).';

/** GET/PUT/DELETE auf die Datenbank einer Firma (Restaurant-Admin und Plattform). body = { host, port, user, password, database } */
async function tenantDatabaseRoute(store, tid, method, body, actor, who = null) {
  if (method === 'GET') return ok({ database: store.databaseInfo ? await store.databaseInfo(tid) : null });
  if (!store.moveTenant) throw new HttpError(400, NO_DB_SERVER);
  if (method !== 'PUT' && method !== 'DELETE') throw new HttpError(405, 'Methode nicht erlaubt.');
  const database = await store.moveTenant(tid, method === 'PUT' ? body : null);
  await store.addEvent(tid, { topic: 'tenant/database_update', subjectType: 'tenant', subjectId: tid, actor, who, payload: { own: database.own, host: database.server?.host || null } });
  return ok({ database });
}

async function newSession(store, info) {
  const token = newToken();
  await store.createSession(token, info, new Date(Date.now() + SESSION_TTL_MS));
  return token;
}

/** Anfragen an ein Restaurant: Firma bestimmen, Zugang prüfen, dann die Restaurant-Routen. */
async function tenantRoute(store, req, auth) {
  const { method, path: p, body = {}, token } = req;
  const tenant = await store.getTenant(req.tenant ? { slug: req.tenant } : {});
  if (!tenant) throw new HttpError(404, 'Restaurant nicht gefunden.');

  // Eine Sitzung gilt nur für genau diese Firma; via = 'platform' kennzeichnet den Support-Zugriff durch tableturn
  const s = token ? await store.getSession(token) : null;
  let admin = s?.role === 'tenant' && s.tenantId === tenant.id ? s : null;
  const customerId = s?.role === 'customer' && s.tenantId === tenant.id ? s.customerId : null; // Gastkonto dieser Firma
  // Mitarbeiter-Konto (staffId) – ohne: Hauptzugang „admin“ oder Support, beide mit allen Rechten
  const staff = admin?.staffId ? await store.getStaff(tenant.id, { id: admin.staffId }) : null;
  if (admin?.staffId && !staff?.active) admin = null; // gelöscht oder deaktiviert: Sitzung gilt nicht mehr
  const support = admin?.via === 'platform';
  // Rechte bei jeder Anfrage neu aus den Rollen – Änderungen an Rollen wirken sofort
  const roles = staff ? await store.listRoles(tenant.id) : [];
  const perms = !admin ? new Set() : staff ? staffPermissions(staff, roles) : new Set(PERMISSIONS);
  const who = admin ? whoOf(staff, roles, support) : null;
  const mustChange = support ? false : staff ? staff.mustChangePassword : !!tenant.mustChangePassword;

  if (tenant.status === 'suspended' && !support) {
    throw new HttpError(
      403,
      p.startsWith('/api/admin/')
        ? 'Der Zugang ist gesperrt. Bitte wenden Sie sich an den tableturn-Support.'
        : 'Dieses Restaurant nimmt derzeit keine Reservierungen über tableturn an.'
    );
  }

  // Anmeldung: ohne Benutzername (oder „admin“) mit dem Restaurant-Passwort, sonst mit einem Mitarbeiter-Konto
  if (method === 'POST' && p === '/api/admin/login') {
    const username = str(body.username).toLowerCase();
    const password = String(body.password || '');
    if (!username || username === OWNER_USERNAME) {
      if (!auth.verifyPassword(password, tenant.passwordHash)) throw new HttpError(401, username ? 'Benutzername oder Passwort ist falsch.' : 'Falsches Passwort.');
      await store.addEvent(tenant.id, { topic: 'auth/login', subjectType: 'tenant', subjectId: tenant.id, actor: 'admin', who: whoOf(null) });
      return ok({ token: await newSession(store, { role: 'tenant', tenantId: tenant.id }), mustChangePassword: !!tenant.mustChangePassword });
    }
    const acc = await store.getStaff(tenant.id, { username });
    // auch ohne Konto ein Passwort prüfen, damit die Antwortzeit nicht verrät, ob es den Benutzer gibt
    if (!auth.verifyPassword(password, acc ? acc.passwordHash : tenant.passwordHash) || !acc) throw new HttpError(401, 'Benutzername oder Passwort ist falsch.');
    if (!acc.active) throw new HttpError(403, 'Dieses Konto ist deaktiviert. Bitte wenden Sie sich an Ihre Restaurantleitung.');
    await store.saveStaff(tenant.id, { ...acc, lastLoginAt: new Date().toISOString() });
    await store.addEvent(tenant.id, { topic: 'auth/login', subjectType: 'staff', subjectId: acc.id, actor: 'admin', who: whoOf(acc, await store.listRoles(tenant.id)) });
    return ok({ token: await newSession(store, { role: 'tenant', tenantId: tenant.id, staffId: acc.id }), mustChangePassword: acc.mustChangePassword });
  }

  if (p.startsWith('/api/admin/')) {
    if (!admin) throw new HttpError(401, 'Nicht angemeldet.');

    if (method === 'GET' && p === '/api/admin/me') {
      const user = staff ? { id: staff.id, username: staff.username, name: staff.name, owner: false } : { id: null, username: OWNER_USERNAME, name: support ? 'tableturn-Support' : 'Hauptzugang', owner: !support };
      return ok({ slug: tenant.slug, name: tenant.name, support, mustChangePassword: mustChange, user, permissions: PERMISSIONS.filter((k) => perms.has(k)) });
    }

    if (method === 'PUT' && p === '/api/admin/password') {
      if (support) throw new HttpError(403, 'Im Support-Zugriff bitte „Passwort zurücksetzen“ in der Plattform verwenden.');
      const current = String(body.current ?? '');
      if (!auth.verifyPassword(current, staff ? staff.passwordHash : tenant.passwordHash)) throw new HttpError(400, 'Das aktuelle Passwort ist falsch.');
      const passwordHash = auth.hashPassword(validNewPassword(body.next, current));
      if (staff) await store.saveStaff(tenant.id, { ...staff, passwordHash, mustChangePassword: false });
      else await store.updateTenant(tenant.id, { passwordHash, mustChangePassword: false });
      // alle anderen Sitzungen dieses Zugangs beenden (z. B. falls das alte Passwort weitergegeben wurde)
      await store.revokeSessions(tenant.id, { includeSupport: false, staffId: staff ? staff.id : null });
      await store.addEvent(tenant.id, { topic: 'tenant/password_changed', subjectType: staff ? 'staff' : 'tenant', subjectId: staff ? staff.id : tenant.id, actor: 'admin', who, payload: { username: staff ? staff.username : OWNER_USERNAME } });
      return ok({ token: await newSession(store, { role: 'tenant', tenantId: tenant.id, staffId: staff?.id }) });
    }

    // Nach Anlage oder Passwort-Reset wird erst gearbeitet, wenn ein eigenes Passwort gesetzt ist
    if (mustChange && p !== '/api/admin/logout') {
      throw new HttpError(403, 'Bitte zuerst ein eigenes Passwort festlegen.');
    }
  }

  return route(store, tenant, { ...req, isAdmin: !!admin, perms, staffId: staff?.id || null, who, customerId, actor: support ? 'support' : admin ? 'admin' : 'guest' }, auth);
}

/** Plattform-Verwaltung (tableturn als Anbieter): Firmen anlegen, sperren, Passwort zurücksetzen, Support-Zugriff. */
async function platformRoute(store, req, auth) {
  const { method, path: p, body = {}, token } = req;

  if (method === 'POST' && p === '/api/platform/login') {
    if (!auth.platformLogin(String(body.password || ''))) throw new HttpError(401, 'Falsches Passwort.');
    return ok({ token: await newSession(store, { role: 'platform' }) });
  }
  if (!token || (await store.getSession(token))?.role !== 'platform') throw new HttpError(401, 'Nicht angemeldet.');

  if (method === 'POST' && p === '/api/platform/logout') {
    await store.deleteSession(token);
    return ok({ ok: true });
  }

  const summary = async (id) => (await store.tenantSummaries([id]))[0];

  if (method === 'GET' && p === '/api/platform/tenants') {
    return ok({ tenants: await store.tenantSummaries() });
  }

  if (method === 'POST' && p === '/api/platform/tenants') {
    const name = str(body.name);
    if (!name || name.length > 80) throw new HttpError(400, 'Bitte einen Firmennamen (max. 80 Zeichen) angeben.');
    let slug = str(body.slug).toLowerCase();
    if (slug) {
      if (!SLUG_RE.test(slug)) throw new HttpError(400, 'Kürzel: nur Kleinbuchstaben, Ziffern und Bindestriche (2–40 Zeichen).');
      if (await store.getTenant({ slug })) throw new HttpError(409, `Das Kürzel „${slug}“ ist bereits vergeben.`);
    } else {
      const base = slugify(name) || 'restaurant';
      slug = base;
      for (let i = 2; await store.getTenant({ slug }); i++) slug = `${base}-${i}`;
    }
    let data;
    try {
      data = seedTenantData(name, { email: str(body.email), phone: str(body.phone) });
    } catch (err) {
      throw new HttpError(400, err.message);
    }
    const password = newPassword();
    const tenant = { id: newId(), slug, name, status: 'active', createdAt: new Date().toISOString(), passwordHash: auth.hashPassword(password), mustChangePassword: true };
    await store.createTenant(tenant, data);
    await store.addEvent(tenant.id, { topic: 'tenant/create', subjectType: 'tenant', subjectId: tenant.id, actor: 'platform' });
    // Das Startpasswort wird nur in dieser Antwort gezeigt – gespeichert ist nur der Hash
    return ok({ tenant: await summary(tenant.id), password }, 201);
  }

  // ---- Standard-Datenbank-Server (Firmenliste, Anmeldungen und Firmen ohne eigenen Server)
  if (p === '/api/platform/database') {
    if (method === 'GET') return ok({ database: store.mainDatabaseInfo ? await store.mainDatabaseInfo() : null });
    if (method === 'PUT') {
      if (!store.moveMain) throw new HttpError(400, NO_DB_SERVER);
      // Anmeldungen werden nicht kopiert – danach meldet sich jeder neu an
      return ok({ database: await store.moveMain(body), relogin: true });
    }
  }

  const m = p.match(/^\/api\/platform\/tenants\/([\w-]+)(\/[\w-]+)?$/);
  const tenant = m && (await store.getTenant({ id: m[1] }));
  if (m && !tenant) throw new HttpError(404, 'Firma nicht gefunden.');
  const action = m?.[2];
  const event = (topic, payload) => store.addEvent(tenant.id, { topic, subjectType: 'tenant', subjectId: tenant.id, actor: 'platform', payload });

  // Stammdaten (Name, Kontakt) und Status ändern
  if (tenant && method === 'PUT' && !action) {
    let theme;
    let settings;
    try {
      if (body.name !== undefined) {
        const name = str(body.name);
        if (!name || name.length > 80) throw new Error('Bitte einen Firmennamen (max. 80 Zeichen) angeben.');
        const cur = currentTheme(await store.getTheme(tenant.id));
        theme = normalizeTheme({ ...cur, brand: { ...cur.brand, name } });
      }
      if (body.contact !== undefined) {
        const cur = safeSettings(await store.getSettings(tenant.id));
        settings = normalizeSettings({ ...cur, contact: { ...cur.contact, ...body.contact } });
      }
    } catch (err) {
      throw new HttpError(400, err.message);
    }
    if (body.status !== undefined && !['active', 'suspended'].includes(body.status)) throw new HttpError(400, 'Ungültiger Status.');
    if (theme) await store.saveTheme(tenant.id, theme);
    if (settings) await store.saveSettings(tenant.id, settings);
    if (body.status !== undefined) {
      await store.updateTenant(tenant.id, { status: body.status });
      if (body.status === 'suspended') await store.revokeSessions(tenant.id, { includeSupport: false });
    }
    await event('tenant/update', { fields: Object.keys(body) });
    return ok({ tenant: await summary(tenant.id) });
  }

  if (tenant && method === 'POST' && action === '/reset-password') {
    const password = newPassword();
    await store.updateTenant(tenant.id, { passwordHash: auth.hashPassword(password), mustChangePassword: true });
    await store.revokeSessions(tenant.id, { includeSupport: false });
    await event('tenant/password_reset');
    return ok({ password, tenant: await summary(tenant.id) });
  }

  // Support-Zugriff: Sitzung im Admin-Panel der Firma, dort als solcher gekennzeichnet
  if (tenant && action === '/database') return tenantDatabaseRoute(store, tenant.id, method, body, 'platform');

  if (tenant && method === 'POST' && action === '/impersonate') {
    await event('tenant/support_access');
    return ok({ token: await newSession(store, { role: 'tenant', tenantId: tenant.id, via: 'platform' }), slug: tenant.slug });
  }

  if (tenant && method === 'POST' && action === '/delete') {
    if (str(body.confirm) !== tenant.slug) throw new HttpError(400, `Zur Bestätigung bitte das Kürzel „${tenant.slug}“ eingeben.`);
    await store.deleteTenant(tenant.id);
    return ok({ ok: true });
  }

  throw new HttpError(404, 'Unbekannte Anfrage.');
}

/**
 * Mitarbeiter-Konten und Rollen (Reiter „Team“, Recht team.manage).
 * Niemand vergibt oder entzieht Rechte, die er selbst nicht hat, und niemand ändert ein Konto mit mehr Rechten.
 */
async function teamRoute(store, tid, { method, p, body, perms, staffId, actor, who }, auth) {
  const roles = await store.listRoles(tid);
  const event = (topic, subjectType, subjectId, payload) => store.addEvent(tid, { topic, subjectType, subjectId, actor, who, payload });
  const permsOf = (roleIds) => roles.filter((r) => roleIds.includes(r.id)).flatMap((r) => r.permissions);
  const mayGrant = (keys) => {
    const missing = [...new Set(keys)].filter((k) => !perms.has(k));
    if (missing.length) throw new HttpError(403, `Sie können nur Rechte vergeben oder entziehen, die Ihr eigenes Konto hat (fehlt: ${missing.map((k) => PERMISSION_LABELS[k]).join(', ')}).`);
  };
  const publicStaff = ({ passwordHash, ...a }) => a;
  const validName = (v) => {
    const n = str(v);
    if (!n || n.length > 80) throw new HttpError(400, 'Bitte einen Namen (max. 80 Zeichen) angeben.');
    return n;
  };
  const validRoleIds = (ids) => {
    if (!Array.isArray(ids) || ids.some((id) => !roles.some((r) => r.id === id))) throw new HttpError(400, 'Unbekannte Rolle.');
    return [...new Set(ids)];
  };
  let m;

  if (method === 'GET' && p === '/api/admin/team') return ok({ roles, staff: await store.listStaff(tid) });

  // ---- Rollen
  if (method === 'POST' && p === '/api/admin/team/roles') {
    if (roles.length >= LIMITS.roles) throw new HttpError(400, `Höchstens ${LIMITS.roles} Rollen möglich.`);
    const role = { id: newId(), ...validRole(body, roles) };
    mayGrant(role.permissions);
    await store.saveRole(tid, role);
    await event('team/role_create', 'role', role.id, { name: role.name, permissions: role.permissions });
    return ok({ role }, 201);
  }
  if ((m = p.match(/^\/api\/admin\/team\/roles\/([\w-]+)$/))) {
    const old = roles.find((r) => r.id === m[1]);
    if (!old) throw new HttpError(404, 'Rolle nicht gefunden.');
    mayGrant(old.permissions);
    if (method === 'PUT') {
      const role = { id: old.id, ...validRole(body, roles, old.id) };
      mayGrant(role.permissions);
      await store.saveRole(tid, role);
      await event('team/role_update', 'role', role.id, { name: role.name, permissions: role.permissions });
      return ok({ role });
    }
    if (method === 'DELETE') {
      await store.deleteRole(tid, old.id);
      await event('team/role_delete', 'role', old.id, { name: old.name });
      return ok({ ok: true });
    }
  }

  // ---- Mitarbeiter
  if (method === 'POST' && p === '/api/admin/team/staff') {
    const all = await store.listStaff(tid);
    if (all.length >= LIMITS.staff) throw new HttpError(400, `Höchstens ${LIMITS.staff} Mitarbeiter-Konten möglich.`);
    const username = str(body.username).toLowerCase();
    if (!USERNAME_RE.test(username)) throw new HttpError(400, 'Benutzername: 2–40 Zeichen, nur Kleinbuchstaben, Ziffern, Punkt, Binde- und Unterstrich.');
    if (username === OWNER_USERNAME) throw new HttpError(409, '„admin“ ist der Hauptzugang des Restaurants – bitte einen anderen Benutzernamen wählen.');
    if (all.some((a) => a.username === username)) throw new HttpError(409, `Den Benutzernamen „${username}“ gibt es bereits.`);
    const roleIds = validRoleIds(body.roleIds ?? []);
    mayGrant(permsOf(roleIds));
    const password = newPassword();
    const acc = { id: newId(), username, name: validName(body.name), roleIds, active: true, mustChangePassword: true, lastLoginAt: null, passwordHash: auth.hashPassword(password) };
    await store.saveStaff(tid, acc);
    await event('team/staff_create', 'staff', acc.id, { username, roleIds });
    // Startpasswort nur in dieser Antwort – gespeichert ist nur der Hash
    return ok({ staff: publicStaff(await store.getStaff(tid, { id: acc.id })), password }, 201);
  }
  if ((m = p.match(/^\/api\/admin\/team\/staff\/([\w-]+)(\/reset-password)?$/))) {
    const acc = await store.getStaff(tid, { id: m[1] });
    if (!acc) throw new HttpError(404, 'Mitarbeiter nicht gefunden.');
    mayGrant(permsOf(acc.roleIds));
    const self = acc.id === staffId;
    if (method === 'POST' && m[2]) {
      const password = newPassword();
      await store.saveStaff(tid, { ...acc, passwordHash: auth.hashPassword(password), mustChangePassword: true });
      await store.revokeSessions(tid, { staffId: acc.id });
      await event('team/staff_password_reset', 'staff', acc.id, { username: acc.username });
      return ok({ staff: publicStaff(await store.getStaff(tid, { id: acc.id })), password });
    }
    if (method === 'PUT' && !m[2]) {
      const next = { ...acc };
      if (body.name !== undefined) next.name = validName(body.name);
      if (body.roleIds !== undefined) {
        next.roleIds = validRoleIds(body.roleIds);
        mayGrant(permsOf(next.roleIds));
      }
      if (body.active !== undefined) {
        if (self && !body.active) throw new HttpError(400, 'Sie können Ihr eigenes Konto nicht deaktivieren.');
        next.active = !!body.active;
      }
      await store.saveStaff(tid, next);
      if (!next.active) await store.revokeSessions(tid, { staffId: acc.id });
      await event('team/staff_update', 'staff', acc.id, { username: acc.username, fields: Object.keys(body) });
      return ok({ staff: publicStaff(await store.getStaff(tid, { id: acc.id })) });
    }
    if (method === 'DELETE' && !m[2]) {
      if (self) throw new HttpError(400, 'Sie können Ihr eigenes Konto nicht löschen.');
      await store.revokeSessions(tid, { staffId: acc.id });
      await store.deleteStaff(tid, acc.id);
      await event('team/staff_delete', 'staff', acc.id, { username: acc.username });
      return ok({ ok: true });
    }
  }
  throw new HttpError(404, 'Nicht gefunden.');
}

/** Routen eines Restaurants. isAdmin = gültige Admin-Sitzung für genau diese Firma, actor = wer handelt (Protokoll). */
async function route(store, tenant, { method, path: p, query: q, body = {}, token, isAdmin, perms = new Set(), staffId = null, who = null, customerId, actor }, auth) {
  const tid = tenant.id;
  let m;
  const event = (topic, subjectType, subjectId, payload) => store.addEvent(tid, { topic, subjectType, subjectId, actor, who, payload });
  const settings = async () => safeSettings(await store.getSettings(tid));
  const plan = () => store.getFloorplan(tid);
  const bookingCtx = async () => ({ tables: (await plan()).tables, settings: await settings(), menu: () => store.getMenu(tid) });
  // Buchung speichern; der Speicher prüft Überschneidungen atomar
  const saveBooking = async (booking, isNew, ctx, old) => {
    if (!(await store.saveBooking(tid, booking, { isNew }))) {
      const table = ctx.tables.find((t) => t.id === booking.tableId);
      throw new HttpError(409, `Tisch ${table.name} ist in diesem Zeitraum bereits reserviert.`);
    }
    const saved = await store.getBooking(tid, booking.id);
    // Protokoll: Name ja, Kontaktdaten nein; bei Änderungen die alten Werte unter before
    const entry = bookingLog(booking, ctx.tables);
    if (old) {
      const prev = bookingLog(old, ctx.tables);
      entry.before = Object.fromEntries(Object.keys(entry).filter((k) => prev[k] !== entry[k]).map((k) => [k, prev[k]]));
    }
    await event(isNew ? 'bookings/create' : 'bookings/update', 'booking', booking.id, entry);
    return saved;
  };

  // ---- öffentlich
  if (method === 'GET' && p === '/api/config') {
    return ok({ restaurant: currentTheme(await store.getTheme(tid)).brand.name, settings: await settings(), serverTime: new Date().toISOString() });
  }

  // Design des Buchungs-Plugins (Farben, Logo, Texte) – öffentlich, enthält keine personenbezogenen Daten
  if (method === 'GET' && p === '/api/theme') {
    return ok({ theme: currentTheme(await store.getTheme(tid)) });
  }

  if (method === 'GET' && p === '/api/menu') {
    return ok({ menu: await store.getMenu(tid) });
  }

  if (method === 'GET' && p === '/api/tables') {
    const { tables, floors } = await plan();
    return ok({ tables, floors });
  }

  if (method === 'GET' && p === '/api/availability') {
    const date = q.get('date');
    if (!isDate(date)) throw new HttpError(400, 'Ungültiges Datum.');
    const { tables } = await plan();
    const out = Object.fromEntries(tables.map((t) => [t.id, []]));
    for (const b of await store.listBookings(tid, { from: date, to: date })) {
      if (out[b.tableId]) out[b.tableId].push(publicSlot(b));
    }
    return ok({ date, bookings: out });
  }

  if (method === 'GET' && (m = p.match(/^\/api\/tables\/([\w-]+)\/calendar$/))) {
    const table = (await plan()).tables.find((t) => t.id === m[1]);
    if (!table) throw new HttpError(404, 'Tisch nicht gefunden.');
    const month = q.get('month');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month || '')) throw new HttpError(400, 'Ungültiger Monat.');
    const days = {};
    for (const b of await store.listBookings(tid, { tableId: table.id, from: `${month}-01`, to: `${month}-31` })) {
      (days[b.date] ||= []).push(publicSlot(b));
    }
    return ok({ tableId: table.id, month, days });
  }

  // Eigene Buchung abrufen (für Wallet-Pass, PDF, Kalender) – wie bei Airlines mit Buchungscode + Nachname
  if (method === 'GET' && p === '/api/bookings/lookup') {
    const code = str(q.get('code')).toUpperCase();
    const name = str(q.get('name'));
    const b = code && name ? await store.findBooking(tid, { code, lastName: name }) : null;
    if (!b) throw new HttpError(404, 'Keine Buchung zu diesem Code und Nachnamen gefunden.');
    return ok({ booking: b });
  }

  if (method === 'POST' && p === '/api/bookings') {
    const ctx = await bookingCtx();
    const account = customerId && (await store.getAccount(tid, { customerId }));
    // Angemeldet: Name und E-Mail kommen aus dem Konto, die Buchung erscheint unter „Meine Buchungen“
    const input = account ? { ...body, firstName: account.firstName, lastName: account.lastName, email: account.email } : body;
    const booking = await buildBooking(ctx, input, null, false);
    if (account) booking.accountId = account.customerId;
    return ok({ booking: await saveBooking(booking, true, ctx) }, 201);
  }

  // ---- Gastkonto (je Restaurant, wie Kundenkonten bei Shopify)
  if (p.startsWith('/api/account')) {
    const profile = (a) => ({ email: a.email, firstName: a.firstName, lastName: a.lastName, createdAt: a.createdAt });
    const login = async (a) => {
      await store.updateAccount(tid, a.customerId, { lastLoginAt: new Date().toISOString() });
      return newSession(store, { role: 'customer', tenantId: tid, customerId: a.customerId });
    };

    if (method === 'POST' && p === '/api/account/register') {
      const person = personFields(body);
      const passwordHash = auth.hashPassword(validNewPassword(body.password));
      const id = await store.createAccount(tid, { ...person, passwordHash });
      if (!id) throw new HttpError(409, 'Für diese E-Mail gibt es bereits ein Konto. Bitte melden Sie sich an.');
      const account = await store.getAccount(tid, { customerId: id });
      await store.addEvent(tid, { topic: 'accounts/create', subjectType: 'customer', subjectId: id, actor: 'guest' });
      return ok({ token: await login(account), account: profile(account) }, 201);
    }

    if (method === 'POST' && p === '/api/account/login') {
      const account = await store.getAccount(tid, { email: str(body.email).toLowerCase() });
      if (!account || !auth.verifyPassword(String(body.password || ''), account.passwordHash)) throw new HttpError(401, 'E-Mail oder Passwort ist falsch.');
      return ok({ token: await login(account), account: profile(account) });
    }

    const account = customerId && (await store.getAccount(tid, { customerId }));
    if (!account) throw new HttpError(401, 'Bitte melden Sie sich an.');

    if (method === 'POST' && p === '/api/account/logout') {
      await store.deleteSession(token);
      return ok({ ok: true });
    }

    if (method === 'GET' && p === '/api/account') {
      return ok({ account: profile(account), bookings: await store.listBookings(tid, { accountId: account.customerId }) });
    }

    if (method === 'PUT' && p === '/api/account') {
      const { firstName, lastName } = personFields({ ...body, email: account.email });
      const patch = { firstName, lastName };
      let newToken;
      if (body.next) {
        if (!auth.verifyPassword(String(body.current ?? ''), account.passwordHash)) throw new HttpError(400, 'Das aktuelle Passwort ist falsch.');
        patch.passwordHash = auth.hashPassword(validNewPassword(body.next, String(body.current)));
      }
      await store.updateAccount(tid, account.customerId, patch);
      if (patch.passwordHash) {
        // andere Geräte abmelden, dieses bleibt mit neuem Token angemeldet
        await store.revokeSessions(tid, { customerId: account.customerId });
        newToken = await newSession(store, { role: 'customer', tenantId: tid, customerId: account.customerId });
      }
      await store.addEvent(tid, { topic: 'accounts/update', subjectType: 'customer', subjectId: account.customerId, actor: 'guest' });
      return ok({ account: profile({ ...account, firstName, lastName }), ...(newToken ? { token: newToken } : {}) });
    }
    throw new HttpError(404, 'Unbekannte Anfrage.');
  }

  // ---- Admin
  if (p.startsWith('/api/admin/')) {
    if (!isAdmin) throw new HttpError(401, 'Nicht angemeldet.');

    if (method === 'POST' && p === '/api/admin/logout') {
      await store.deleteSession(token);
      return ok({ ok: true });
    }

    // Rechte prüfen (Mitarbeiter-Konten); der Hauptzugang und der Support haben alle Rechte
    const need = routePermissions(method, p);
    if (!need) throw new HttpError(404, 'Nicht gefunden.');
    if (!need.some((k) => perms.has(k))) throw new HttpError(403, 'Dafür fehlt Ihrem Konto die Berechtigung. Bitte wenden Sie sich an Ihre Restaurantleitung.');

    if (p.startsWith('/api/admin/team')) return teamRoute(store, tid, { method, p, body, perms, staffId, actor, who }, auth);

    if (method === 'GET' && p === '/api/admin/bookings') {
      const from = q.get('from');
      const to = q.get('to');
      return ok({
        bookings: await store.listBookings(tid, {
          from: isDate(from) ? from : undefined,
          to: isDate(to) ? to : undefined,
          tableId: q.get('tableId') || undefined,
          q: str(q.get('q')).toLowerCase() || undefined,
        }),
      });
    }

    if (method === 'POST' && p === '/api/admin/bookings') {
      const ctx = await bookingCtx();
      const booking = await buildBooking(ctx, body, null, true);
      return ok({ booking: await saveBooking(booking, true, ctx) }, 201);
    }

    if ((m = p.match(/^\/api\/admin\/bookings\/([\w-]+)$/))) {
      const existing = await store.getBooking(tid, m[1]);
      if (!existing) throw new HttpError(404, 'Buchung nicht gefunden.');
      if (method === 'PUT') {
        const ctx = await bookingCtx();
        const booking = await buildBooking(ctx, body, existing, true);
        return ok({ booking: await saveBooking(booking, false, ctx, existing) });
      }
      if (method === 'DELETE') {
        await store.deleteBooking(tid, existing.id);
        await event('bookings/delete', 'booking', existing.id, bookingLog(existing, (await plan()).tables));
        return ok({ ok: true });
      }
    }

    if (method === 'PUT' && p === '/api/admin/menu') {
      let menu;
      try {
        menu = validateMenu(body.menu);
      } catch (err) {
        throw new HttpError(400, err.message);
      }
      await store.saveMenu(tid, menu);
      await event('menu/update', 'menu', '', { categories: menu.categories.length, items: menu.items.length });
      return ok({ menu });
    }

    // ---- Eigener Datenbank-Server des Restaurants (Reiter „Einstellungen“)
    if (p === '/api/admin/database') return tenantDatabaseRoute(store, tid, method, body, actor, who);

    if (method === 'PUT' && p === '/api/admin/settings') {
      let s;
      try {
        s = normalizeSettings(body.settings);
      } catch (err) {
        throw new HttpError(400, err.message);
      }
      await store.saveSettings(tid, s);
      await event('settings/update', 'settings', '');
      return ok({ settings: s });
    }

    if (method === 'PUT' && p === '/api/admin/theme') {
      let theme;
      try {
        theme = normalizeTheme(body.theme);
      } catch (err) {
        throw new HttpError(400, err.message);
      }
      await store.saveTheme(tid, theme);
      await event('theme/update', 'theme', '');
      return ok({ theme });
    }

    // Kompletten Grundriss (alle Stockwerke + Tische) in einem Schritt speichern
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
      const current = await plan();
      const byId = new Map(current.tables.map((t) => [t.id, t]));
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
      const upcoming = await store.listBookings(tid, { from: today });
      const blocked = current.tables
        .filter((t) => !kept.has(t.id))
        .map((t) => ({ t, n: upcoming.filter((b) => b.tableId === t.id).length }))
        .filter((x) => x.n);
      if (blocked.length) {
        throw new HttpError(
          409,
          `Nicht gespeichert: ${blocked.map((x) => `Tisch ${x.t.name} (${x.n} Buchung${x.n > 1 ? 'en' : ''})`).join(', ')} ` +
            `${blocked.length > 1 ? 'haben' : 'hat'} noch kommende Buchungen. Bitte diese zuerst auf einen anderen Tisch verschieben oder löschen.`
        );
      }

      // entfernte Tische verlieren ihre (vergangenen) Buchungen – wie bisher
      await store.saveFloorplan(tid, { floors, tables });
      await event('floorplan/update', 'floorplan', '', { floors: floors.length, tables: tables.length });

      const warnings = upcoming
        .map((b) => ({ b, t: tables.find((t) => t.id === b.tableId) }))
        .filter(({ b, t }) => t && b.guests > t.seats)
        .sort((a, c) => byDateTime(a.b, c.b))
        .map(({ b, t }) => `${b.date} ${b.start} Uhr: ${b.guests} Personen an Tisch ${t.name} (nur ${t.seats} Plätze)`);
      return ok({ floors, tables, warnings });
    }

    if (method === 'POST' && p === '/api/admin/tables') {
      const current = await plan();
      let n = current.tables.length + 1;
      while (current.tables.some((t) => t.name.toLowerCase() === `t${n}`)) n++;
      const table = buildTable(current, { name: `T${n}`, shape: 'round', x: 470, y: 330, w: 70, h: 70, seats: 4, area: 'Gastraum', ...body }, null);
      while (current.tables.some((t) => t.id === table.id)) table.id = 't' + hex(3);
      await store.saveTable(tid, table);
      await event('tables/create', 'table', table.id);
      return ok({ table }, 201);
    }

    if ((m = p.match(/^\/api\/admin\/tables\/([\w-]+)$/))) {
      const current = await plan();
      const existing = current.tables.find((t) => t.id === m[1]);
      if (!existing) throw new HttpError(404, 'Tisch nicht gefunden.');
      if (method === 'PUT') {
        const table = buildTable(current, body, existing);
        await store.saveTable(tid, table);
        await event('tables/update', 'table', table.id);
        return ok({ table });
      }
      if (method === 'DELETE') {
        const upcoming = (await store.listBookings(tid, { tableId: m[1], from: dateStr(new Date()) })).length;
        if (upcoming) {
          throw new HttpError(409, `Der Tisch hat noch ${upcoming} kommende Buchung(en). Bitte diese zuerst verschieben oder löschen.`);
        }
        await store.deleteTable(tid, m[1]);
        await event('tables/delete', 'table', m[1]);
        return ok({ ok: true });
      }
    }

    // ---- Gäste (aus den Buchungen über die E-Mail zusammengeführt)
    if (method === 'GET' && p === '/api/admin/customers') {
      return ok({ customers: await store.listCustomers(tid, { q: str(q.get('q')).toLowerCase() || undefined }) });
    }

    // ---- Gespeicherte Berichte der Auswertung
    if (method === 'GET' && p === '/api/admin/reports') {
      return ok({ reports: await store.listReports(tid) });
    }
    if (method === 'POST' && p === '/api/admin/reports') {
      const name = str(body.name).slice(0, 80);
      const dim = /^[a-zA-Z]{0,32}$/;
      if (!name) throw new HttpError(400, 'Bitte einen Namen für den Bericht angeben.');
      if (!/^[a-zA-Z]{1,32}$/.test(str(body.measure)) || !/^[a-zA-Z]{1,32}$/.test(str(body.rows)) || !dim.test(str(body.cols))) throw new HttpError(400, 'Ungültiger Bericht.');
      const report = { id: newId(), name, measure: str(body.measure), rows: str(body.rows), cols: str(body.cols), view: body.view === 'bar' ? 'bar' : 'table' };
      return ok({ report: await store.saveReport(tid, report) }, 201);
    }
    if (method === 'DELETE' && (m = p.match(/^\/api\/admin\/reports\/([\w-]+)$/))) {
      await store.deleteReport(tid, m[1]);
      return ok({ ok: true });
    }

    // ---- Plugin-Schnittstelle: Metafields (Zusatzfelder) und Ereignisprotokoll
    if (method === 'GET' && p === '/api/admin/metafields') {
      return ok({ metafields: await store.listMetafields(tid, { ownerType: q.get('ownerType') || undefined, ownerId: q.get('ownerId') || undefined, namespace: q.get('namespace') || undefined }) });
    }
    if (method === 'PUT' && p === '/api/admin/metafields') {
      const mf = validateMetafield(body);
      if (mf.ownerType === 'tenant') mf.ownerId = tid;
      const exists = {
        tenant: () => true,
        booking: async () => !!(await store.getBooking(tid, mf.ownerId)),
        table: async () => (await plan()).tables.some((t) => t.id === mf.ownerId),
        menu_item: async () => (await store.getMenu(tid)).items.some((i) => i.id === mf.ownerId),
        customer: async () => (await store.listCustomers(tid, { id: mf.ownerId })).length > 0,
      }[mf.ownerType];
      if (!(await exists())) throw new HttpError(404, `${mf.ownerType} „${mf.ownerId}“ nicht gefunden.`);
      const saved = await store.setMetafield(tid, mf);
      await event('metafields/update', mf.ownerType, mf.ownerId, { namespace: mf.namespace, key: mf.key });
      return ok({ metafield: saved });
    }
    if (method === 'DELETE' && (m = p.match(/^\/api\/admin\/metafields\/(\d+)$/))) {
      if (!(await store.deleteMetafield(tid, Number(m[1])))) throw new HttpError(404, 'Metafield nicht gefunden.');
      return ok({ ok: true });
    }
    // Protokoll im Admin-Tool: neueste zuerst, Filter nach Zeit, Benutzer, Rolle und Bereich; weiter blättern mit before=<id>
    if (method === 'GET' && p === '/api/admin/log') {
      const topic = q.get('topic') || undefined;
      if (topic && !/^[a-z_]+\/[a-z_]*$/.test(topic)) throw new HttpError(400, 'Ungültiger Bereich.');
      const time = (k) => {
        const v = q.get(k);
        if (v && Number.isNaN(Date.parse(v))) throw new HttpError(400, `Ungültiger Zeitpunkt: ${k}`);
        return v ? new Date(v).toISOString() : undefined;
      };
      const opt = (k) => q.get(k) || undefined;
      const limit = Math.min(200, Math.max(1, Number(q.get('limit')) || 50));
      const events = await store.listEvents(tid, { desc: true, limit, before: Number(q.get('before')) || undefined, topic, from: time('from'), to: time('to'), actor: opt('actor'), user: opt('user'), role: opt('role') });
      const users = (await store.listStaff(tid)).map((a) => ({ username: a.username, name: a.name }));
      return ok({ events, users, roles: (await store.listRoles(tid)).map((r) => r.name) });
    }
    if (method === 'GET' && p === '/api/admin/events') {
      const since = Number(q.get('since')) || 0;
      const limit = Math.min(500, Math.max(1, Number(q.get('limit')) || 100));
      return ok({ events: await store.listEvents(tid, { since, limit, topic: q.get('topic') || undefined }) });
    }
  }

  throw new HttpError(404, 'Nicht gefunden.');
}
