'use strict';

/*
 * Speicher-Implementierung für MySQL (Schema: db/schema.sql). Gleiche Schnittstelle wie
 * public/js/store-memory.js – die Geschäftslogik (core.js) merkt keinen Unterschied.
 *
 * Abbildung API-Objekt ↔ Tabellen:
 *   settings  → tenant_settings + opening_days + opening_hours + closures
 *   theme     → themes.settings (JSON)
 *   menu      → menu_categories + menu_items + menu_item_allergens/_additives/_tags
 *   floorplan → floors + floor_elements + dining_tables
 *   booking   → bookings (+ customers) + orders + order_line_items
 *   account   → customer_accounts + customers (Profil)
 *
 * Zeiten: DATE/TIME = Ortszeit des Restaurants; DATETIME(3) = UTC (Sitzung läuft mit time_zone '+00:00').
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mysql = require('mysql2/promise');

const SCHEMA_FILE = path.join(__dirname, 'schema.sql');
const MIGRATIONS_DIR = path.join(__dirname, 'migrations'); // 002_*.sql … – je Datei eine Schema-Version
const CHUNK = 1000; // max. IDs je IN (…)

// ---------------------------------------------------------------- Umwandlungen

const time5 = (t) => (t ? String(t).slice(0, 5) : ''); // '19:00:00' → '19:00'
const iso = (dt) => (dt ? `${String(dt).replace(' ', 'T')}Z` : null); // DATETIME (UTC) → ISO
const sqlDate = (isoStr) => (isoStr ? new Date(isoStr).toISOString().replace('T', ' ').replace('Z', '') : null); // ISO → DATETIME
const bool = (v) => v === 1 || v === true || v === '1';
const json = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
// Protokoll: wer gehandelt hat (e.who = { user, name, roles }) – Spalten actor_user, actor_name, actor_roles
const eventWho = (e) => (e.who ? [e.who.user, e.who.name, JSON.stringify(e.who.roles || [])] : [null, null, null]);
const eventOut = (e) => ({
  ...(e.id !== undefined && { id: Number(e.id) }),
  topic: e.topic, subjectType: e.subject_type, subjectId: e.subject_id, actor: e.actor,
  who: e.actor_user ? { user: e.actor_user, name: e.actor_name, roles: json(e.actor_roles) || [] } : null,
  payload: json(e.payload), createdAt: iso(e.created_at),
});
const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');
const chunks = (list) => Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) => list.slice(i * CHUNK, (i + 1) * CHUNK));
const likeEscape = (s) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Erstellt den Store. url = mysql://user:pass@host:port/db; options z. B. { connectTimeout } für fremde Server. */
async function createMysqlStore(url, options = {}) {
  const pool = mysql.createPool({ uri: url, connectionLimit: 10, dateStrings: true, supportBigNumbers: true, bigNumberStrings: false, ...options });
  // Zeitstempel einheitlich in UTC, unabhängig von der Server-Einstellung
  pool.on('connection', (c) => c.query("SET time_zone = '+00:00'"));

  /** Führt fn(conn) in einer Transaktion aus. */
  async function tx(fn) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const result = await fn(conn);
      await conn.commit();
      return result;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }
  // Aufrufer übergeben festes SQL, Werte nur über params
  // nosemgrep: javascript.lang.security.audit.sqli.node-mysql-sqli.node-mysql-sqli
  const rows = async (db, sql, params) => (await db.query(sql, params))[0];

  // -------------------------------------------------------------- Einstellungen

  async function writeSettings(db, tid, s) {
    const b = s.booking;
    const c = s.contact;
    await db.query(
      `INSERT INTO tenant_settings (tenant_id, contact_phone, contact_email, contact_website, contact_address, booking_online, slot_minutes,
         allowed_durations, default_duration, max_days_ahead, lead_minutes, max_guests, guest_note, preorder_enabled, prep_minutes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE contact_phone = VALUES(contact_phone), contact_email = VALUES(contact_email), contact_website = VALUES(contact_website),
         contact_address = VALUES(contact_address), booking_online = VALUES(booking_online), slot_minutes = VALUES(slot_minutes), allowed_durations = VALUES(allowed_durations),
         default_duration = VALUES(default_duration), max_days_ahead = VALUES(max_days_ahead), lead_minutes = VALUES(lead_minutes), max_guests = VALUES(max_guests),
         guest_note = VALUES(guest_note), preorder_enabled = VALUES(preorder_enabled), prep_minutes = VALUES(prep_minutes)`,
      [tid, c.phone, c.email, c.website, c.address, b.online, b.slotMinutes, JSON.stringify(b.durations), b.defaultDuration, b.maxDaysAhead, b.leadMinutes, b.maxGuests, b.guestNote, s.preorder.enabled, s.preorder.prepMinutes]
    );
    await db.query('DELETE FROM opening_days WHERE tenant_id = ?', [tid]); // Zeitfenster per CASCADE
    await db.query('INSERT INTO opening_days (tenant_id, weekday, closed) VALUES ?', [s.hours.map((h, i) => [tid, i, h.closed])]);
    const ranges = s.hours.flatMap((h, i) => h.ranges.map((r, k) => [tid, i, k, r.open, r.close]));
    if (ranges.length) await db.query('INSERT INTO opening_hours (tenant_id, weekday, position, opens_at, closes_at) VALUES ?', [ranges]);
    await db.query('DELETE FROM closures WHERE tenant_id = ?', [tid]);
    if (s.closures.length) await db.query('INSERT INTO closures (tenant_id, position, starts_on, ends_on, note) VALUES ?', [s.closures.map((x, i) => [tid, i, x.from, x.to, x.note])]);
  }

  async function readSettings(db, tid) {
    const [s] = await rows(db, 'SELECT * FROM tenant_settings WHERE tenant_id = ?', [tid]);
    if (!s) return null;
    const days = await rows(db, 'SELECT weekday, closed FROM opening_days WHERE tenant_id = ? ORDER BY weekday', [tid]);
    const hours = await rows(db, 'SELECT weekday, opens_at, closes_at FROM opening_hours WHERE tenant_id = ? ORDER BY weekday, position', [tid]);
    const closures = await rows(db, 'SELECT starts_on, ends_on, note FROM closures WHERE tenant_id = ? ORDER BY position', [tid]);
    return {
      contact: { phone: s.contact_phone, email: s.contact_email, website: s.contact_website, address: s.contact_address },
      hours: days.map((d) => ({ closed: bool(d.closed), ranges: hours.filter((h) => h.weekday === d.weekday).map((h) => ({ open: time5(h.opens_at), close: time5(h.closes_at) })) })),
      closures: closures.map((c) => ({ from: c.starts_on, to: c.ends_on, note: c.note })),
      booking: {
        online: bool(s.booking_online),
        slotMinutes: s.slot_minutes,
        durations: json(s.allowed_durations),
        defaultDuration: s.default_duration,
        maxDaysAhead: s.max_days_ahead,
        leadMinutes: s.lead_minutes,
        maxGuests: s.max_guests,
        guestNote: s.guest_note,
      },
      preorder: { enabled: bool(s.preorder_enabled), prepMinutes: s.prep_minutes },
    };
  }

  async function writeTheme(db, tid, theme) {
    await db.query('INSERT INTO themes (tenant_id, settings) VALUES (?, ?) ON DUPLICATE KEY UPDATE settings = VALUES(settings)', [tid, JSON.stringify(theme)]);
    // Anzeigename der Firma = Markenname im Design (für Übersichten und Abfragen als eigene Spalte)
    if (theme?.brand?.name) await db.query('UPDATE tenants SET name = ? WHERE id = ?', [String(theme.brand.name).slice(0, 80), tid]);
  }

  // -------------------------------------------------------------- Speisekarte

  async function writeMenu(db, tid, menu) {
    await db.query('DELETE FROM menu_items WHERE tenant_id = ?', [tid]); // Allergene/Zusatzstoffe/Tags per CASCADE
    await db.query('DELETE FROM menu_categories WHERE tenant_id = ?', [tid]);
    if (menu.categories.length) {
      await db.query('INSERT INTO menu_categories (tenant_id, id, position, name, kind, description) VALUES ?', [menu.categories.map((c, i) => [tid, c.id, i, c.name, c.kind, c.description || ''])]);
    }
    if (!menu.items.length) return;
    await db.query(
      `INSERT INTO menu_items (tenant_id, id, category_id, position, name, description, price_cents, diet, kcal, sold_out,
         offer_weekdays, offer_from, offer_to, offer_starts_on, offer_ends_on) VALUES ?`,
      [menu.items.map((it, i) => {
        const o = it.offer || {};
        return [tid, it.id, it.categoryId, i, it.name, it.description || '', it.price, it.diet || '', it.kcal ?? null, !!it.soldOut, JSON.stringify(o.days || []), o.from || null, o.to || null, o.dateFrom || null, o.dateTo || null];
      })]
    );
    const allergens = menu.items.flatMap((it) => (it.allergens || []).map((a) => [tid, it.id, a]));
    const additives = menu.items.flatMap((it) => (it.additives || []).map((a) => [tid, it.id, a]));
    const tags = menu.items.flatMap((it) => (it.tags || []).map((t, k) => [tid, it.id, k, t]));
    if (allergens.length) await db.query('INSERT INTO menu_item_allergens (tenant_id, item_id, code) VALUES ?', [allergens]);
    if (additives.length) await db.query('INSERT INTO menu_item_additives (tenant_id, item_id, code) VALUES ?', [additives]);
    if (tags.length) await db.query('INSERT INTO menu_item_tags (tenant_id, item_id, position, tag) VALUES ?', [tags]);
  }

  async function readMenu(db, tid) {
    const cats = await rows(db, 'SELECT id, name, kind, description FROM menu_categories WHERE tenant_id = ? ORDER BY position', [tid]);
    const items = await rows(db, 'SELECT * FROM menu_items WHERE tenant_id = ? ORDER BY position', [tid]);
    const group = async (table, col, order) => {
      const map = new Map();
      for (const r of await rows(db, `SELECT item_id, ${col} AS v FROM ${table} WHERE tenant_id = ? ORDER BY item_id, ${order}`, [tid])) {
        if (!map.has(r.item_id)) map.set(r.item_id, []);
        map.get(r.item_id).push(r.v);
      }
      return map;
    };
    const allergens = await group('menu_item_allergens', 'code', 'code');
    const additives = await group('menu_item_additives', 'code', 'CAST(code AS UNSIGNED)');
    const tags = await group('menu_item_tags', 'tag', 'position');
    return {
      categories: cats.map((c) => ({ id: c.id, name: c.name, kind: c.kind, description: c.description })),
      items: items.map((it) => ({
        id: it.id,
        categoryId: it.category_id,
        name: it.name,
        description: it.description,
        price: it.price_cents,
        diet: it.diet,
        allergens: allergens.get(it.id) || [],
        additives: additives.get(it.id) || [],
        tags: tags.get(it.id) || [],
        kcal: it.kcal,
        soldOut: bool(it.sold_out),
        offer: { days: json(it.offer_weekdays), from: time5(it.offer_from), to: time5(it.offer_to), dateFrom: it.offer_starts_on || '', dateTo: it.offer_ends_on || '' },
      })),
    };
  }

  // -------------------------------------------------------------- Grundriss

  const tableRow = (tid, t, position) => [tid, t.id, t.floorId, position, t.name, t.area || '', t.seats, t.shape, t.x, t.y, t.w, t.h, t.arm ?? null, t.rot ?? null, t.points ? JSON.stringify(t.points) : null];
  const TABLE_COLS = 'tenant_id, id, floor_id, position, name, area, seats, shape, x, y, w, h, arm, rotation, points';
  const TABLE_UPDATE = `floor_id = VALUES(floor_id), position = VALUES(position), name = VALUES(name), area = VALUES(area), seats = VALUES(seats), shape = VALUES(shape),
    x = VALUES(x), y = VALUES(y), w = VALUES(w), h = VALUES(h), arm = VALUES(arm), rotation = VALUES(rotation), points = VALUES(points)`;

  async function writeFloorplan(db, tid, { floors, tables }) {
    // Stockwerke anlegen/aktualisieren (vor den Tischen, die darauf verweisen)
    await db.query('INSERT INTO floors (tenant_id, id, name, position, width, height) VALUES ? ON DUPLICATE KEY UPDATE name = VALUES(name), position = VALUES(position), width = VALUES(width), height = VALUES(height)', [
      floors.map((f, i) => [tid, f.id, f.name, i, f.width, f.height]),
    ]);
    await db.query('DELETE FROM floor_elements WHERE tenant_id = ?', [tid]);
    const els = floors.flatMap((f) => f.elements.map((e, i) => [tid, e.id, f.id, i, e.type, e.x, e.y, e.w, e.h, e.label || '', e.points ? JSON.stringify(e.points) : null]));
    if (els.length) await db.query('INSERT INTO floor_elements (tenant_id, id, floor_id, position, type, x, y, w, h, label, points) VALUES ?', [els]);
    // Tischnamen vorübergehend freigeben, damit Umbenennungen (T1 ↔ T2) nicht am Eindeutigkeits-Index scheitern
    await db.query("UPDATE dining_tables SET name = LEFT(CONCAT('~', id), 20) WHERE tenant_id = ?", [tid]);
    if (tables.length) await db.query(`INSERT INTO dining_tables (${TABLE_COLS}) VALUES ? ON DUPLICATE KEY UPDATE ${TABLE_UPDATE}`, [tables.map((t, i) => tableRow(tid, t, i))]);
    // Entfernte Tische (mit ihren Buchungen per CASCADE), danach entfernte Stockwerke
    await db.query(`DELETE FROM dining_tables WHERE tenant_id = ?${tables.length ? ' AND id NOT IN (?)' : ''}`, [tid, tables.map((t) => t.id)]);
    await db.query('DELETE FROM floors WHERE tenant_id = ? AND id NOT IN (?)', [tid, floors.map((f) => f.id)]);
  }

  async function readFloorplan(db, tid) {
    const floors = await rows(db, 'SELECT id, name, width, height FROM floors WHERE tenant_id = ? ORDER BY position', [tid]);
    const els = await rows(db, 'SELECT * FROM floor_elements WHERE tenant_id = ? ORDER BY floor_id, position', [tid]);
    const tables = await rows(db, 'SELECT * FROM dining_tables WHERE tenant_id = ? ORDER BY position', [tid]);
    return {
      floors: floors.map((f) => ({
        id: f.id,
        name: f.name,
        width: f.width,
        height: f.height,
        elements: els.filter((e) => e.floor_id === f.id).map((e) => ({ id: e.id, type: e.type, x: e.x, y: e.y, w: e.w, h: e.h, label: e.label, ...(e.points ? { points: json(e.points) } : {}) })),
      })),
      tables: tables.map((t) => ({
        id: t.id,
        name: t.name,
        floorId: t.floor_id,
        shape: t.shape,
        x: t.x,
        y: t.y,
        w: t.w,
        h: t.h,
        seats: t.seats,
        area: t.area,
        ...(t.arm !== null ? { arm: t.arm } : {}),
        ...(t.rotation !== null ? { rot: t.rotation } : {}),
        ...(t.points ? { points: json(t.points) } : {}),
      })),
    };
  }

  // -------------------------------------------------------------- Buchungen

  /** Buchungen nach Bedingung lesen, mit Tischname und Vorbestellung. */
  async function readBookings(db, tid, where = '', params = []) {
    const list = await rows(
      db,
      `SELECT b.*, t.name AS table_name FROM bookings b
       JOIN dining_tables t ON t.tenant_id = b.tenant_id AND t.id = b.table_id
       WHERE b.tenant_id = ? ${where} ORDER BY b.booking_date, b.starts_at, b.id`,
      [tid, ...params]
    );
    const orders = new Map();
    for (const ids of chunks(list.map((b) => b.id))) {
      const os = await rows(db, 'SELECT * FROM orders WHERE tenant_id = ? AND booking_id IN (?)', [tid, ids]);
      const lines = os.length ? await rows(db, 'SELECT * FROM order_line_items WHERE tenant_id = ? AND order_id IN (?) ORDER BY order_id, position', [tid, os.map((o) => o.id)]) : [];
      for (const o of os) {
        orders.set(o.booking_id, {
          items: lines.filter((l) => l.order_id === o.id).map((l) => ({ itemId: l.menu_item_id, name: l.name, price: l.unit_price_cents, qty: l.quantity, kind: l.kind, category: l.category_name })),
          note: o.note,
          total: o.subtotal_cents,
        });
      }
    }
    return list.map((b) => ({
      id: b.id,
      code: b.code,
      tableId: b.table_id,
      date: b.booking_date,
      start: time5(b.starts_at),
      end: time5(b.ends_at),
      firstName: b.first_name,
      lastName: b.last_name,
      email: b.email,
      guests: b.guests,
      createdAt: iso(b.created_at),
      ...(b.updated_at ? { updatedAt: iso(b.updated_at) } : {}),
      source: b.source,
      customerId: b.customer_id,
      ...(b.account_id ? { accountId: b.account_id } : {}),
      ...(orders.has(b.id) ? { order: orders.get(b.id) } : {}),
      tableName: b.table_name,
    }));
  }

  /** Gast über die E-Mail anlegen bzw. Namen aktualisieren (nicht bei Gästen mit Konto – dort gilt das Profil); liefert die customer_id. */
  async function upsertCustomer(db, tid, b) {
    // Konto-Prüfung als eigene Abfrage: TiDB kann keine Unterabfrage auf die Zeile in ON DUPLICATE KEY UPDATE
    const keep = (await rows(db, 'SELECT 1 FROM customers c JOIN customer_accounts a ON a.tenant_id = c.tenant_id AND a.customer_id = c.id WHERE c.tenant_id = ? AND c.email = ?', [tid, b.email])).length > 0;
    await db.query(
      `INSERT INTO customers (tenant_id, id, email, first_name, last_name) VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE ${keep ? 'id = id' : 'first_name = VALUES(first_name), last_name = VALUES(last_name)'}`,
      [tid, `c${crypto.randomBytes(8).toString('hex')}`, b.email, b.firstName, b.lastName]
    );
    return (await rows(db, 'SELECT id FROM customers WHERE tenant_id = ? AND email = ?', [tid, b.email]))[0].id;
  }

  async function writeOrder(db, tid, b) {
    await db.query('DELETE FROM orders WHERE tenant_id = ? AND booking_id = ?', [tid, b.id]); // Positionen per CASCADE
    if (!b.order) return;
    const orderId = `o${b.id}`.slice(0, 32);
    await db.query('INSERT INTO orders (tenant_id, id, booking_id, note, subtotal_cents, created_at) VALUES (?, ?, ?, ?, ?, ?)', [tid, orderId, b.id, b.order.note || '', b.order.total, sqlDate(b.updatedAt || b.createdAt)]);
    if (b.order.items.length) {
      await db.query('INSERT INTO order_line_items (tenant_id, order_id, position, menu_item_id, name, category_name, kind, unit_price_cents, quantity) VALUES ?', [
        b.order.items.map((l, i) => [tid, orderId, i, l.itemId || null, l.name, l.category || '', l.kind === 'drink' ? 'drink' : 'food', l.price, l.qty]),
      ]);
    }
  }

  const bookingRow = (tid, b, customerId) => [tid, b.id, b.code, b.tableId, customerId, b.accountId || null, b.date, b.start, b.end, b.guests, b.firstName, b.lastName, b.email, b.source === 'admin' ? 'admin' : 'online', sqlDate(b.createdAt), sqlDate(b.updatedAt)];
  const BOOKING_COLS = 'tenant_id, id, code, table_id, customer_id, account_id, booking_date, starts_at, ends_at, guests, first_name, last_name, email, source, created_at, updated_at';

  // -------------------------------------------------------------- Firma mit allen Daten anlegen (auch Import)

  /** Firma anlegen: t = Zeile der Firmenliste, d = Daten (null = nur Eintrag in der Firmenliste, Daten liegen auf eigenem Server). */
  async function writeTenant(db, t, d) {
    await db.query('INSERT INTO tenants (id, slug, name, status, password_hash, must_change_password, database_url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
      t.id, t.slug, t.name || d?.theme?.brand?.name || t.slug, t.status, t.passwordHash, !!t.mustChangePassword, t.databaseUrl || null, sqlDate(t.createdAt || new Date().toISOString()),
    ]);
    if (d) await writeTenantData(db, t.id, d);
  }

  /** Alle Daten einer Firma schreiben (Firma existiert schon in tenants). */
  async function writeTenantData(db, tid, d) {
    const t = { id: tid };
    await writeSettings(db, t.id, d.settings);
    if (d.theme) await writeTheme(db, t.id, d.theme);
    await writeFloorplan(db, t.id, { floors: d.floors, tables: d.tables });
    await writeMenu(db, t.id, d.menu);
    // Buchungen: Gäste je E-Mail zusammenführen, dann gesammelt einfügen
    const tableIds = new Set(d.tables.map((x) => x.id));
    const bookings = (d.bookings || []).filter((b) => tableIds.has(b.tableId));
    const customers = new Map((d.customers || []).map((c) => [c.email, { id: c.id, b: c }]));
    for (const b of bookings) if (!customers.has(b.email)) customers.set(b.email, { id: `c${crypto.randomBytes(8).toString('hex')}`, b });
    for (const part of chunks([...customers.values()])) {
      await db.query('INSERT INTO customers (tenant_id, id, email, first_name, last_name) VALUES ?', [part.map(({ id, b }) => [t.id, id, b.email, b.firstName, b.lastName])]);
    }
    for (const part of chunks(d.accounts || [])) {
      await db.query('INSERT INTO customer_accounts (tenant_id, customer_id, password_hash, created_at, last_login_at) VALUES ?', [part.map((a) => [t.id, a.customerId, a.passwordHash, sqlDate(a.createdAt), sqlDate(a.lastLoginAt)])]);
    }
    for (const part of chunks(bookings)) {
      await db.query(`INSERT INTO bookings (${BOOKING_COLS}) VALUES ?`, [part.map((b) => bookingRow(t.id, b, customers.get(b.email).id))]);
    }
    const withOrder = bookings.filter((b) => b.order);
    for (const part of chunks(withOrder)) {
      await db.query('INSERT INTO orders (tenant_id, id, booking_id, note, subtotal_cents, created_at) VALUES ?', [part.map((b) => [t.id, `o${b.id}`.slice(0, 32), b.id, b.order.note || '', b.order.total, sqlDate(b.createdAt)])]);
      const lines = part.flatMap((b) => b.order.items.map((l, i) => [t.id, `o${b.id}`.slice(0, 32), i, l.itemId || null, l.name, l.category || '', l.kind === 'drink' ? 'drink' : 'food', l.price, l.qty]));
      if (lines.length) await db.query('INSERT INTO order_line_items (tenant_id, order_id, position, menu_item_id, name, category_name, kind, unit_price_cents, quantity) VALUES ?', [lines]);
    }
    for (const r of d.reports || []) await db.query('INSERT INTO saved_reports (tenant_id, id, name, measure, row_dim, col_dim, view) VALUES (?, ?, ?, ?, ?, ?, ?)', [t.id, r.id, r.name, r.measure, r.rows, r.cols || '', r.view]);
    for (const part of chunks(d.metafields || [])) {
      await db.query('INSERT INTO metafields (tenant_id, owner_type, owner_id, namespace, `key`, type, value) VALUES ?', [part.map((m) => [t.id, m.ownerType, m.ownerId, m.namespace, m.key, m.type, m.value])]);
    }
    for (const part of chunks(d.events || [])) {
      await db.query('INSERT INTO events (tenant_id, topic, subject_type, subject_id, actor, actor_user, actor_name, actor_roles, payload, created_at) VALUES ?', [
        part.map((e) => [t.id, e.topic, e.subjectType, e.subjectId || '', e.actor, ...eventWho(e), e.payload ? JSON.stringify(e.payload) : null, sqlDate(e.createdAt)]),
      ]);
    }
    for (const r of d.roles || []) await db.query('INSERT INTO staff_roles (tenant_id, id, name, permissions, created_at) VALUES (?, ?, ?, ?, ?)', [t.id, r.id, r.name, JSON.stringify(r.permissions), sqlDate(r.createdAt || new Date().toISOString())]);
    for (const a of d.staff || []) await writeStaff(db, t.id, a, true);
  }

  /** Mitarbeiter-Konto mit Rollen schreiben (isNew = INSERT, sonst UPDATE). */
  async function writeStaff(db, tid, a, isNew) {
    const vals = [a.username, a.name, a.passwordHash, !!a.active, !!a.mustChangePassword, sqlDate(a.lastLoginAt)];
    if (isNew) await db.query('INSERT INTO staff_accounts (username, display_name, password_hash, active, must_change_password, last_login_at, tenant_id, id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [...vals, tid, a.id, sqlDate(a.createdAt || new Date().toISOString())]);
    else await db.query('UPDATE staff_accounts SET username = ?, display_name = ?, password_hash = ?, active = ?, must_change_password = ?, last_login_at = ? WHERE tenant_id = ? AND id = ?', [...vals, tid, a.id]);
    await db.query('DELETE FROM staff_account_roles WHERE tenant_id = ? AND account_id = ?', [tid, a.id]);
    if (a.roleIds.length) await db.query('INSERT INTO staff_account_roles (tenant_id, account_id, role_id) VALUES ?', [a.roleIds.map((r) => [tid, a.id, r])]);
  }

  /** Mitarbeiter lesen (where = 'AND …'); mit Passwort-Hash nur für die Anmeldung. */
  async function readStaff(db, tid, where = '', params = [], withHash = false) {
    const list = await rows(db, `SELECT * FROM staff_accounts WHERE tenant_id = ? ${where} ORDER BY display_name, username`, [tid, ...params]);
    if (!list.length) return [];
    const links = await rows(db, 'SELECT account_id, role_id FROM staff_account_roles WHERE tenant_id = ? AND account_id IN (?) ORDER BY role_id', [tid, list.map((a) => a.id)]);
    return list.map((a) => ({
      id: a.id,
      username: a.username,
      name: a.display_name,
      roleIds: links.filter((l) => l.account_id === a.id).map((l) => l.role_id),
      active: bool(a.active),
      mustChangePassword: bool(a.must_change_password),
      lastLoginAt: iso(a.last_login_at),
      createdAt: iso(a.created_at),
      ...(withHash ? { passwordHash: a.password_hash } : {}),
    }));
  }

  const tenantRow = (t) => t && { id: t.id, slug: t.slug, name: t.name, status: t.status, createdAt: iso(t.created_at), passwordHash: t.password_hash, mustChangePassword: bool(t.must_change_password) };

  // -------------------------------------------------------------- Öffentliche Schnittstelle

  return {
    kind: 'mysql',
    pool,

    /** Schema anlegen (idempotent, CREATE TABLE IF NOT EXISTS). */
    async migrate() {
      const conn = await mysql.createConnection({ uri: url, multipleStatements: true, ...options });
      try {
        await conn.query(fs.readFileSync(SCHEMA_FILE, 'utf8'));
        const [done] = await conn.query('SELECT version FROM schema_migrations');
        const have = new Set(done.map((r) => r.version));
        for (const file of fs.readdirSync(MIGRATIONS_DIR).filter((f) => /^\d+_.*\.sql$/.test(f)).sort()) {
          // shortcut: DDL in MySQL ist nicht transaktional – bricht eine Migration ab, muss sie von Hand bereinigt werden
          if (!have.has(parseInt(file, 10))) await conn.query(fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
        }
      } finally {
        await conn.end();
      }
    },
    /** Alle Tabellen löschen (npm run reset). */
    async dropAll() {
      const conn = await mysql.createConnection({ uri: url, multipleStatements: true, ...options });
      try {
        const tables = (await conn.query('SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE()'))[0].map((r) => r.t);
        // Tabellennamen kommen aus information_schema, nicht von außen
        // nosemgrep: javascript.lang.security.audit.sqli.node-mysql-sqli.node-mysql-sqli
        if (tables.length) await conn.query(`SET FOREIGN_KEY_CHECKS = 0; DROP TABLE ${tables.map((t) => `\`${t}\``).join(', ')}; SET FOREIGN_KEY_CHECKS = 1;`);
      } finally {
        await conn.end();
      }
    },
    async isEmpty() {
      return (await rows(pool, 'SELECT COUNT(*) AS n FROM tenants'))[0].n === 0;
    },
    /** Gesamtes JSON-Dokument ({ tenants: [...] }) übernehmen – Erstbefüllung und Umzug aus data/db.json. */
    async importRoot(root) {
      for (const t of root.tenants) await tx((db) => writeTenant(db, { ...t, name: t.data.theme?.brand?.name }, t.data));
    },
    end: () => pool.end(),

    // ---------------------------------------------------------- Eigener Datenbank-Server je Firma (siehe db/tenant-db.js)
    /** Verschlüsselte Verbindung der Firma oder null (= Standard-Server). */
    async getTenantDatabase(tid) {
      const [t] = await rows(pool, 'SELECT database_url FROM tenants WHERE id = ?', [tid]);
      return t?.database_url || null;
    },
    async setTenantDatabase(tid, encrypted) {
      await pool.query('UPDATE tenants SET database_url = ? WHERE id = ?', [encrypted, tid]);
    },
    /** Alle Daten einer Firma im Format des JSON-Speichers (zum Kopieren auf einen anderen Server). */
    async exportTenant(tid) {
      const plan = await readFloorplan(pool, tid);
      const customers = await rows(pool, 'SELECT id, email, first_name, last_name, created_at FROM customers WHERE tenant_id = ?', [tid]);
      const accounts = await rows(pool, 'SELECT customer_id, password_hash, created_at, last_login_at FROM customer_accounts WHERE tenant_id = ?', [tid]);
      const metafields = await rows(pool, 'SELECT owner_type, owner_id, namespace, `key`, type, value FROM metafields WHERE tenant_id = ? ORDER BY id', [tid]);
      const events = await rows(pool, 'SELECT * FROM events WHERE tenant_id = ? ORDER BY id', [tid]);
      const [theme] = await rows(pool, 'SELECT settings FROM themes WHERE tenant_id = ?', [tid]);
      return {
        floors: plan.floors,
        tables: plan.tables,
        bookings: await readBookings(pool, tid),
        menu: await readMenu(pool, tid),
        theme: theme ? json(theme.settings) : null,
        settings: await readSettings(pool, tid),
        customers: customers.map((c) => ({ id: c.id, email: c.email, firstName: c.first_name, lastName: c.last_name, createdAt: iso(c.created_at) })),
        accounts: accounts.map((a) => ({ customerId: a.customer_id, passwordHash: a.password_hash, createdAt: iso(a.created_at), lastLoginAt: iso(a.last_login_at) })),
        reports: await this.listReports(tid),
        metafields: metafields.map((m) => ({ ownerType: m.owner_type, ownerId: m.owner_id, namespace: m.namespace, key: m.key, type: m.type, value: m.value })),
        events: events.map(({ id, ...e }) => eventOut(e)),
        roles: await this.listRoles(tid),
        staff: await readStaff(pool, tid, '', [], true),
      };
    },
    /** Daten einer vorhandenen Firma schreiben (Firmenliste bleibt). */
    importTenantData: (tid, d) => tx((db) => writeTenantData(db, tid, d)),
    /** Alle Daten einer Firma löschen, Eintrag in der Firmenliste bleibt (veraltete Kopie vor dem Zurückholen). */
    deleteTenantData: (tid) =>
      tx(async (db) => {
        await db.query('DELETE FROM bookings WHERE tenant_id = ?', [tid]); // zuerst: verweist auf Tische, Gäste, Konten
        for (const table of ['customers', 'floors', 'menu_categories', 'tenant_settings', 'opening_days', 'closures', 'themes', 'saved_reports', 'metafields', 'events', 'staff_accounts', 'staff_roles']) {
          await db.query(`DELETE FROM ${table} WHERE tenant_id = ?`, [tid]); // abhängige Tabellen per CASCADE
        }
      }),

    // ---------------------------------------------------------- Firmen
    async getTenant({ id, slug } = {}) {
      const [t] = id
        ? await rows(pool, 'SELECT * FROM tenants WHERE id = ?', [id])
        : slug
          ? await rows(pool, 'SELECT * FROM tenants WHERE slug = ?', [slug])
          : await rows(pool, 'SELECT * FROM tenants ORDER BY created_at, id LIMIT 1');
      return tenantRow(t) || null;
    },
    createTenant: (t, d) => tx((db) => writeTenant(db, t, d)),
    async updateTenant(id, patch) {
      const sets = [];
      const params = [];
      if (patch.status !== undefined) sets.push('status = ?') && params.push(patch.status);
      if (patch.passwordHash !== undefined) sets.push('password_hash = ?') && params.push(patch.passwordHash);
      if (patch.mustChangePassword !== undefined) sets.push('must_change_password = ?') && params.push(!!patch.mustChangePassword);
      if (patch.name !== undefined) sets.push('name = ?') && params.push(String(patch.name).slice(0, 80));
      if (sets.length) await pool.query(`UPDATE tenants SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
    },
    deleteTenant: (id) =>
      tx(async (db) => {
        // Buchungen zuerst (verweisen auf Gäste), alles andere per CASCADE über tenants
        await db.query('DELETE FROM bookings WHERE tenant_id = ?', [id]);
        await db.query('DELETE FROM tenants WHERE id = ?', [id]);
      }),
    async tenantSummaries(ids) {
      const d = new Date();
      const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const list = await rows(
        pool,
        `SELECT t.*, s.contact_phone, s.contact_email, s.contact_website, s.contact_address,
           (SELECT COUNT(*) FROM floors f WHERE f.tenant_id = t.id) AS floors,
           (SELECT COUNT(*) FROM dining_tables x WHERE x.tenant_id = t.id) AS tables_count,
           (SELECT COALESCE(SUM(x.seats), 0) FROM dining_tables x WHERE x.tenant_id = t.id) AS seats,
           (SELECT COUNT(*) FROM bookings b WHERE b.tenant_id = t.id) AS bookings,
           (SELECT COUNT(*) FROM bookings b WHERE b.tenant_id = t.id AND b.booking_date >= ?) AS upcoming,
           (SELECT COUNT(*) FROM bookings b JOIN orders o ON o.tenant_id = b.tenant_id AND o.booking_id = b.id
              WHERE b.tenant_id = t.id AND b.booking_date >= ?) AS upcoming_orders,
           (SELECT MAX(b.created_at) FROM bookings b WHERE b.tenant_id = t.id) AS last_booking_at,
           (SELECT COUNT(*) FROM menu_items m WHERE m.tenant_id = t.id) AS menu_items
         FROM tenants t LEFT JOIN tenant_settings s ON s.tenant_id = t.id
         ${ids ? 'WHERE t.id IN (?)' : ''} ORDER BY t.created_at, t.id`,
        ids ? [today, today, ids] : [today, today]
      );
      return list.map((t) => ({
        id: t.id,
        slug: t.slug,
        status: t.status,
        createdAt: iso(t.created_at),
        mustChangePassword: bool(t.must_change_password),
        name: t.name,
        contact: { phone: t.contact_phone || '', email: t.contact_email || '', website: t.contact_website || '', address: t.contact_address || '' },
        floors: Number(t.floors),
        tables: Number(t.tables_count),
        seats: Number(t.seats),
        bookings: Number(t.bookings),
        upcoming: Number(t.upcoming),
        upcomingOrders: Number(t.upcoming_orders),
        lastBookingAt: iso(t.last_booking_at) || '',
        menuItems: Number(t.menu_items),
        ownDatabase: !!t.database_url, // Daten auf eigenem Server (Kennzahlen liefert db/tenant-db.js)
      }));
    },

    // ---------------------------------------------------------- Sitzungen (Token nur als SHA-256 gespeichert)
    async createSession(token, info, expiresAt) {
      await pool.query('DELETE FROM sessions WHERE expires_at < NOW(3) LIMIT 100'); // Aufräumen nebenbei
      await pool.query('INSERT INTO sessions (token_hash, role, tenant_id, customer_id, staff_id, via, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
        hashToken(token), info.role, info.tenantId || null, info.customerId || null, info.staffId || null, info.via || null, sqlDate(expiresAt.toISOString()),
      ]);
    },
    async getSession(token) {
      const [s] = await rows(pool, 'SELECT role, tenant_id, customer_id, staff_id, via FROM sessions WHERE token_hash = ? AND expires_at > NOW(3)', [hashToken(token)]);
      return s ? { role: s.role, tenantId: s.tenant_id, customerId: s.customer_id, staffId: s.staff_id, via: s.via } : null;
    },
    async deleteSession(token) {
      await pool.query('DELETE FROM sessions WHERE token_hash = ?', [hashToken(token)]);
    },
    /**
     * Admin-Sitzungen einer Firma beenden (Support nur mit includeSupport) – oder mit customerId die eines Gastkontos.
     * staffId: weggelassen = alle Admin-Sitzungen, null = nur Hauptzugang, Id = nur dieses Mitarbeiter-Konto.
     */
    async revokeSessions(tenantId, { includeSupport = false, customerId, staffId } = {}) {
      if (customerId) return void (await pool.query("DELETE FROM sessions WHERE tenant_id = ? AND role = 'customer' AND customer_id = ?", [tenantId, customerId]));
      const who = staffId === undefined ? '' : staffId === null ? ' AND staff_id IS NULL' : ' AND staff_id = ?';
      await pool.query(`DELETE FROM sessions WHERE tenant_id = ? AND role = 'tenant'${includeSupport ? '' : ' AND via IS NULL'}${who}`, staffId ? [tenantId, staffId] : [tenantId]);
    },

    // ---------------------------------------------------------- Mitarbeiter-Konten und Rollen
    async listRoles(tid) {
      const list = await rows(pool, 'SELECT id, name, permissions, created_at FROM staff_roles WHERE tenant_id = ? ORDER BY name, id', [tid]);
      return list.map((r) => ({ id: r.id, name: r.name, permissions: json(r.permissions) || [], createdAt: iso(r.created_at) }));
    },
    async saveRole(tid, r) {
      const [old] = await rows(pool, 'SELECT 1 FROM staff_roles WHERE tenant_id = ? AND id = ?', [tid, r.id]);
      if (old) await pool.query('UPDATE staff_roles SET name = ?, permissions = ? WHERE tenant_id = ? AND id = ?', [r.name, JSON.stringify(r.permissions), tid, r.id]);
      else await pool.query('INSERT INTO staff_roles (tenant_id, id, name, permissions) VALUES (?, ?, ?, ?)', [tid, r.id, r.name, JSON.stringify(r.permissions)]);
    },
    async deleteRole(tid, id) {
      await pool.query('DELETE FROM staff_roles WHERE tenant_id = ? AND id = ?', [tid, id]); // Zuordnungen per CASCADE
    },
    listStaff: (tid) => readStaff(pool, tid),
    /** Ein Konto über id oder username – mit Passwort-Hash; null = keins. */
    async getStaff(tid, { id, username }) {
      return (await readStaff(pool, tid, id ? 'AND id = ?' : 'AND username = ?', [id || username], true))[0] || null;
    },
    /** Konto anlegen oder ändern (vollständiges Objekt inkl. passwordHash und roleIds). */
    saveStaff: (tid, a) =>
      tx(async (db) => {
        const [old] = await rows(db, 'SELECT 1 FROM staff_accounts WHERE tenant_id = ? AND id = ? FOR UPDATE', [tid, a.id]);
        await writeStaff(db, tid, a, !old);
      }),
    async deleteStaff(tid, id) {
      await pool.query('DELETE FROM staff_accounts WHERE tenant_id = ? AND id = ?', [tid, id]); // Zuordnungen per CASCADE
    },

    // ---------------------------------------------------------- Gastkonten
    /** Konto über customerId oder E-Mail; null = keins. */
    async getAccount(tid, { customerId, email }) {
      const [a] = await rows(
        pool,
        `SELECT c.id, c.email, c.first_name, c.last_name, a.password_hash, a.created_at, a.last_login_at
         FROM customer_accounts a JOIN customers c ON c.tenant_id = a.tenant_id AND c.id = a.customer_id
         WHERE a.tenant_id = ? AND ${customerId ? 'c.id = ?' : 'c.email = ?'}`,
        [tid, customerId || email]
      );
      return a ? { customerId: a.id, email: a.email, firstName: a.first_name, lastName: a.last_name, passwordHash: a.password_hash, createdAt: iso(a.created_at), lastLoginAt: iso(a.last_login_at) } : null;
    },
    /** Konto anlegen (Gast mit dieser E-Mail wird übernommen); null = E-Mail hat schon ein Konto. */
    createAccount: (tid, { email, firstName, lastName, passwordHash }) =>
      tx(async (db) => {
        await db.query('INSERT INTO customers (tenant_id, id, email, first_name, last_name) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE first_name = VALUES(first_name), last_name = VALUES(last_name)', [
          tid, `c${crypto.randomBytes(8).toString('hex')}`, email, firstName, lastName,
        ]);
        const [{ id }] = await rows(db, 'SELECT id FROM customers WHERE tenant_id = ? AND email = ? FOR UPDATE', [tid, email]);
        const [res] = await db.query('INSERT IGNORE INTO customer_accounts (tenant_id, customer_id, password_hash) VALUES (?, ?, ?)', [tid, id, passwordHash]);
        if (!res.affectedRows) throw Object.assign(new Error('exists'), { code: 'ACCOUNT_EXISTS' }); // Rollback: Namen nicht ändern
        return id;
      }).catch((err) => {
        if (err.code === 'ACCOUNT_EXISTS') return null;
        throw err;
      }),
    async updateAccount(tid, customerId, { firstName, lastName, passwordHash, lastLoginAt }) {
      if (firstName !== undefined) await pool.query('UPDATE customers SET first_name = ?, last_name = ? WHERE tenant_id = ? AND id = ?', [firstName, lastName, tid, customerId]);
      if (passwordHash) await pool.query('UPDATE customer_accounts SET password_hash = ? WHERE tenant_id = ? AND customer_id = ?', [passwordHash, tid, customerId]);
      if (lastLoginAt) await pool.query('UPDATE customer_accounts SET last_login_at = ? WHERE tenant_id = ? AND customer_id = ?', [sqlDate(lastLoginAt), tid, customerId]);
    },

    // ---------------------------------------------------------- Einstellungen, Design, Karte, Grundriss
    getSettings: (tid) => readSettings(pool, tid),
    saveSettings: (tid, s) => tx((db) => writeSettings(db, tid, s)),
    async getTheme(tid) {
      const [t] = await rows(pool, 'SELECT settings FROM themes WHERE tenant_id = ?', [tid]);
      return t ? json(t.settings) : null;
    },
    saveTheme: (tid, theme) => tx((db) => writeTheme(db, tid, theme)),
    getMenu: (tid) => readMenu(pool, tid),
    saveMenu: (tid, menu) => tx((db) => writeMenu(db, tid, menu)),
    getFloorplan: (tid) => readFloorplan(pool, tid),
    saveFloorplan: (tid, plan) => tx((db) => writeFloorplan(db, tid, plan)),
    async saveTable(tid, t) {
      const [{ n }] = await rows(pool, 'SELECT COALESCE(MAX(position) + 1, 0) AS n FROM dining_tables WHERE tenant_id = ?', [tid]);
      const [old] = await rows(pool, 'SELECT position FROM dining_tables WHERE tenant_id = ? AND id = ?', [tid, t.id]);
      await pool.query(`INSERT INTO dining_tables (${TABLE_COLS}) VALUES (?) ON DUPLICATE KEY UPDATE ${TABLE_UPDATE}`, [tableRow(tid, t, old ? old.position : n)]);
    },
    async deleteTable(tid, id) {
      await pool.query('DELETE FROM dining_tables WHERE tenant_id = ? AND id = ?', [tid, id]);
    },

    // ---------------------------------------------------------- Buchungen
    async listBookings(tid, { from, to, tableId, q, accountId } = {}) {
      const where = [];
      const params = [];
      if (accountId) where.push('b.account_id = ?') && params.push(accountId);
      if (from) where.push('b.booking_date >= ?') && params.push(from);
      if (to) where.push('b.booking_date <= ?') && params.push(to);
      if (tableId) where.push('b.table_id = ?') && params.push(tableId);
      if (q) {
        // Suche in Name, E-Mail, Code, Tisch und bestellten Gerichten (Kollation ist ohne Groß-/Kleinschreibung)
        const like = `%${likeEscape(q)}%`;
        where.push(`(b.first_name LIKE ? OR b.last_name LIKE ? OR CONCAT(b.first_name, ' ', b.last_name) LIKE ? OR b.email LIKE ? OR b.code LIKE ? OR t.name LIKE ?
          OR EXISTS (SELECT 1 FROM orders o JOIN order_line_items li ON li.tenant_id = o.tenant_id AND li.order_id = o.id
                     WHERE o.tenant_id = b.tenant_id AND o.booking_id = b.id AND li.name LIKE ?))`);
        params.push(like, like, like, like, like, like, like);
      }
      return readBookings(pool, tid, where.map((w) => `AND ${w}`).join(' '), params);
    },
    async getBooking(tid, id) {
      return (await readBookings(pool, tid, 'AND b.id = ?', [id]))[0] || null;
    },
    async findBooking(tid, { code, lastName }) {
      return (await readBookings(pool, tid, 'AND b.code = ? AND b.last_name = ?', [code, lastName]))[0] || null;
    },
    /** Speichert eine Buchung atomar; false = Tisch in diesem Zeitraum schon belegt. */
    saveBooking: (tid, b, { isNew }) =>
      tx(async (db) => {
        // Zeilensperre auf den Tisch: gleichzeitige Buchungen desselben Tisches laufen nacheinander
        await db.query('SELECT id FROM dining_tables WHERE tenant_id = ? AND id = ? FOR UPDATE', [tid, b.tableId]);
        const clash = await rows(db, 'SELECT 1 FROM bookings WHERE tenant_id = ? AND table_id = ? AND booking_date = ? AND id <> ? AND starts_at < ? AND ends_at > ? LIMIT 1', [tid, b.tableId, b.date, b.id, b.end, b.start]);
        if (clash.length) return false;
        const customerId = await upsertCustomer(db, tid, b);
        if (isNew) await db.query(`INSERT INTO bookings (${BOOKING_COLS}) VALUES (?)`, [bookingRow(tid, b, customerId)]);
        else {
          await db.query(
            `UPDATE bookings SET table_id = ?, customer_id = ?, account_id = ?, booking_date = ?, starts_at = ?, ends_at = ?, guests = ?, first_name = ?, last_name = ?, email = ?, updated_at = ?
             WHERE tenant_id = ? AND id = ?`,
            [b.tableId, customerId, b.accountId || null, b.date, b.start, b.end, b.guests, b.firstName, b.lastName, b.email, sqlDate(b.updatedAt || new Date().toISOString()), tid, b.id]
          );
        }
        await writeOrder(db, tid, b);
        return true;
      }),
    async deleteBooking(tid, id) {
      await pool.query('DELETE FROM bookings WHERE tenant_id = ? AND id = ?', [tid, id]);
    },
    async listCustomers(tid, { q, id } = {}) {
      const where = [];
      const params = [tid];
      if (id) where.push('c.id = ?') && params.push(id);
      if (q) where.push("CONCAT(c.first_name, ' ', c.last_name, ' ', c.email) LIKE ?") && params.push(`%${likeEscape(q)}%`);
      const list = await rows(
        pool,
        `SELECT c.*, COUNT(b.id) AS bookings, MAX(b.booking_date) AS last_visit FROM customers c
         LEFT JOIN bookings b ON b.tenant_id = c.tenant_id AND b.customer_id = c.id
         WHERE c.tenant_id = ? ${where.map((w) => `AND ${w}`).join(' ')}
         GROUP BY c.tenant_id, c.id ORDER BY bookings DESC, c.last_name`,
        params
      );
      return list.map((c) => ({ id: c.id, email: c.email, firstName: c.first_name, lastName: c.last_name, createdAt: iso(c.created_at), bookings: Number(c.bookings), lastVisit: c.last_visit }));
    },

    // ---------------------------------------------------------- Berichte, Metafields, Ereignisse
    async listReports(tid) {
      return (await rows(pool, 'SELECT id, name, measure, row_dim, col_dim, view FROM saved_reports WHERE tenant_id = ? ORDER BY created_at, name', [tid])).map((r) => ({ id: r.id, name: r.name, measure: r.measure, rows: r.row_dim, cols: r.col_dim, view: r.view }));
    },
    async saveReport(tid, r) {
      await pool.query('INSERT INTO saved_reports (tenant_id, id, name, measure, row_dim, col_dim, view) VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE measure = VALUES(measure), row_dim = VALUES(row_dim), col_dim = VALUES(col_dim), view = VALUES(view)', [
        tid, r.id, r.name, r.measure, r.rows, r.cols, r.view,
      ]);
      return (await this.listReports(tid)).find((x) => x.name === r.name);
    },
    async deleteReport(tid, id) {
      await pool.query('DELETE FROM saved_reports WHERE tenant_id = ? AND id = ?', [tid, id]);
    },
    async listMetafields(tid, { ownerType, ownerId, namespace } = {}) {
      const where = [];
      const params = [tid];
      if (ownerType) where.push('owner_type = ?') && params.push(ownerType);
      if (ownerId) where.push('owner_id = ?') && params.push(ownerId);
      if (namespace) where.push('namespace = ?') && params.push(namespace);
      const list = await rows(pool, `SELECT * FROM metafields WHERE tenant_id = ? ${where.map((w) => `AND ${w}`).join(' ')} ORDER BY id`, params);
      return list.map((m) => ({ id: Number(m.id), ownerType: m.owner_type, ownerId: m.owner_id, namespace: m.namespace, key: m.key, type: m.type, value: m.value, createdAt: iso(m.created_at), updatedAt: iso(m.updated_at) }));
    },
    async setMetafield(tid, m) {
      await pool.query('INSERT INTO metafields (tenant_id, owner_type, owner_id, namespace, `key`, type, value) VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE type = VALUES(type), value = VALUES(value)', [
        tid, m.ownerType, m.ownerId, m.namespace, m.key, m.type, m.value,
      ]);
      return (await this.listMetafields(tid, { ownerType: m.ownerType, ownerId: m.ownerId, namespace: m.namespace })).find((x) => x.key === m.key);
    },
    async deleteMetafield(tid, id) {
      const [r] = await pool.query('DELETE FROM metafields WHERE tenant_id = ? AND id = ?', [tid, id]);
      return r.affectedRows > 0;
    },
    async addEvent(tid, e) {
      await pool.query('INSERT INTO events (tenant_id, topic, subject_type, subject_id, actor, actor_user, actor_name, actor_roles, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [tid, e.topic, e.subjectType, e.subjectId || '', e.actor, ...eventWho(e), e.payload ? JSON.stringify(e.payload) : null]);
    },
    /** Filter wie store-memory.js: since/before (id), from/to (ISO-Zeitpunkte), actor, user, role, topic ("bookings/" = alle Buchungs-Themen), desc */
    async listEvents(tid, { since = 0, before, limit = 100, topic, from, to, actor, user, role, desc = false } = {}) {
      const where = ['tenant_id = ?', 'id > ?'];
      const params = [tid, since];
      const add = (sql, v) => v !== undefined && v !== null && v !== '' && (where.push(sql), params.push(v));
      add('id < ?', before);
      add(topic?.endsWith('/') ? 'topic LIKE ?' : 'topic = ?', topic?.endsWith('/') ? `${topic}%` : topic);
      add('created_at >= ?', sqlDate(from));
      add('created_at < ?', sqlDate(to));
      add('actor = ?', actor);
      add('actor_user = ?', user);
      add('JSON_CONTAINS(actor_roles, JSON_QUOTE(?))', role);
      const list = await rows(pool, `SELECT * FROM events WHERE ${where.join(' AND ')} ORDER BY id ${desc ? 'DESC' : ''} LIMIT ?`, [...params, limit]);
      return list.map(eventOut);
    },
  };
}

module.exports = { createMysqlStore };
