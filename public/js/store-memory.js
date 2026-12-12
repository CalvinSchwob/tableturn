// Speicher-Implementierung „im Arbeitsspeicher“ auf einem JSON-Dokument.
// Verwendet im Demo-Modus (Browser, localStorage) und vom Server, wenn keine MySQL-Datenbank
// konfiguriert ist (Datei data/db.json). Gleiche Schnittstelle wie store-mysql.js – siehe docs/architektur.md.
//
// Dokument: { tenants: [{ id, slug, status, createdAt, passwordHash, mustChangePassword,
//             data: { floors, tables, bookings, menu, theme, settings, customers, accounts, reports, metafields, events, roles, staff } }],
//             sessions: { [token]: { role, tenantId, customerId, staffId, via, exp } }, seq }

import { migrateRoot } from './core.js';
import { normalizeTheme } from './theme.js';
import { safeSettings } from './settings.js';

const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const toMin = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
const byDateTime = (a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); // wie ORDER BY in store-mysql.js
const brandName = (theme) => {
  try {
    return normalizeTheme(theme || {}).brand.name;
  } catch {
    return '';
  }
};
const MAX_EVENTS = 1000; // shortcut: Protokoll im JSON-Speicher begrenzt – MySQL speichert alles

/**
 * @param {object} root  JSON-Dokument (wird direkt verändert)
 * @param {{onChange?:()=>void, hashPassword:(pw:string)=>string, defaultPassword:string}} opts
 */
export function createMemoryStore(root, { onChange = () => {}, hashPassword, defaultPassword }) {
  if (migrateRoot(root, hashPassword, defaultPassword)) onChange();
  root.sessions ||= {};
  root.seq ||= 1;
  for (const t of root.tenants) {
    for (const k of ['customers', 'accounts', 'reports', 'metafields', 'events', 'roles', 'staff']) t.data[k] ||= [];
  }

  const tenantById = (id) => root.tenants.find((t) => t.id === id);
  const data = (tid) => tenantById(tid).data;
  const row = (t) => t && { id: t.id, slug: t.slug, name: brandName(t.data.theme), status: t.status, createdAt: t.createdAt, passwordHash: t.passwordHash, mustChangePassword: !!t.mustChangePassword };
  const changed = (v) => {
    onChange();
    return v;
  };
  const withTableName = (d, b) => ({ source: 'online', ...clone(b), tableName: d.tables.find((t) => t.id === b.tableId)?.name || '?' });

  /** Gast anhand der E-Mail anlegen/aktualisieren (wie customers in MySQL); Gäste mit Konto behalten ihr Profil. */
  const upsertCustomer = (d, b, { force = false } = {}) => {
    let c = d.customers.find((x) => x.email === b.email);
    if (!c) {
      c = { id: `c${root.seq++}`, email: b.email, createdAt: new Date().toISOString() };
      d.customers.push(c);
    }
    if (force || !c.firstName || !d.accounts.some((a) => a.customerId === c.id)) Object.assign(c, { firstName: b.firstName, lastName: b.lastName });
    return c.id;
  };

  return {
    kind: 'memory',

    // ---------------------------------------------------------- Firmen
    async getTenant({ id, slug } = {}) {
      return row(id ? tenantById(id) : slug ? root.tenants.find((t) => t.slug === slug) : root.tenants[0]) || null;
    },
    async createTenant(t, d) {
      root.tenants.push({ ...t, data: { customers: [], accounts: [], reports: [], metafields: [], events: [], roles: [], staff: [], ...clone(d) } });
      changed();
    },
    async updateTenant(id, patch) {
      const t = tenantById(id);
      for (const k of ['status', 'passwordHash', 'mustChangePassword']) if (patch[k] !== undefined) t[k] = patch[k];
      changed();
    },
    async deleteTenant(id) {
      root.tenants = root.tenants.filter((t) => t.id !== id);
      for (const [k, s] of Object.entries(root.sessions)) if (s.tenantId === id) delete root.sessions[k];
      changed();
    },
    async tenantSummaries(ids) {
      const t0 = today();
      return root.tenants
        .filter((t) => !ids || ids.includes(t.id))
        .map((t) => {
          const d = t.data;
          const upcoming = d.bookings.filter((b) => b.date >= t0);
          return {
            id: t.id,
            slug: t.slug,
            status: t.status,
            createdAt: t.createdAt,
            mustChangePassword: !!t.mustChangePassword,
            name: brandName(d.theme),
            contact: safeSettings(d.settings).contact,
            floors: d.floors.length,
            tables: d.tables.length,
            seats: d.tables.reduce((n, x) => n + x.seats, 0),
            bookings: d.bookings.length,
            upcoming: upcoming.length,
            upcomingOrders: upcoming.filter((b) => b.order).length,
            lastBookingAt: d.bookings.reduce((max, b) => (b.createdAt > max ? b.createdAt : max), ''),
            menuItems: d.menu.items.length,
          };
        });
    },

    // ---------------------------------------------------------- Sitzungen
    async createSession(token, info, expiresAt) {
      root.sessions[token] = { ...info, exp: expiresAt.getTime() };
      changed();
    },
    async getSession(token) {
      const s = root.sessions[token];
      if (s && s.exp > Date.now()) return { role: s.role, tenantId: s.tenantId ?? null, customerId: s.customerId ?? null, staffId: s.staffId ?? null, via: s.via ?? null };
      return null;
    },
    async deleteSession(token) {
      delete root.sessions[token];
      changed();
    },
    /**
     * Admin-Sitzungen einer Firma beenden (Support nur mit includeSupport) – oder mit customerId die eines Gastkontos.
     * staffId: weggelassen = alle Admin-Sitzungen, null = nur Hauptzugang, Id = nur dieses Mitarbeiter-Konto.
     */
    async revokeSessions(tenantId, { includeSupport = false, customerId, staffId } = {}) {
      for (const [k, s] of Object.entries(root.sessions)) {
        if (s.tenantId !== tenantId) continue;
        const admin = s.role === 'tenant' && (includeSupport || s.via !== 'platform') && (staffId === undefined || (s.staffId ?? null) === staffId);
        if (customerId ? s.role === 'customer' && s.customerId === customerId : admin) delete root.sessions[k];
      }
      changed();
    },

    // ---------------------------------------------------------- Mitarbeiter-Konten und Rollen
    async listRoles(tid) {
      return clone(data(tid).roles).sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
    },
    async saveRole(tid, r) {
      const d = data(tid);
      const old = d.roles.find((x) => x.id === r.id);
      if (old) Object.assign(old, { name: r.name, permissions: clone(r.permissions) });
      else d.roles.push({ id: r.id, name: r.name, permissions: clone(r.permissions), createdAt: new Date().toISOString() });
      changed();
    },
    async deleteRole(tid, id) {
      const d = data(tid);
      d.roles = d.roles.filter((r) => r.id !== id);
      for (const a of d.staff) a.roleIds = a.roleIds.filter((r) => r !== id); // wie ON DELETE CASCADE
      changed();
    },
    async listStaff(tid) {
      return data(tid)
        .staff.map(({ passwordHash, ...a }) => ({ ...clone(a), roleIds: [...a.roleIds].sort() }))
        .sort((a, b) => a.name.localeCompare(b.name) || a.username.localeCompare(b.username));
    },
    async getStaff(tid, { id, username }) {
      const a = data(tid).staff.find((x) => (id ? x.id === id : x.username === username));
      return a ? { ...clone(a), roleIds: [...a.roleIds].sort() } : null;
    },
    async saveStaff(tid, a) {
      const d = data(tid);
      const roleIds = a.roleIds.filter((r) => d.roles.some((x) => x.id === r));
      const row = { id: a.id, username: a.username, name: a.name, roleIds, active: !!a.active, mustChangePassword: !!a.mustChangePassword, lastLoginAt: a.lastLoginAt || null, passwordHash: a.passwordHash };
      const i = d.staff.findIndex((x) => x.id === a.id);
      if (i === -1) d.staff.push({ ...row, createdAt: a.createdAt || new Date().toISOString() });
      else d.staff[i] = { ...d.staff[i], ...row };
      changed();
    },
    async deleteStaff(tid, id) {
      const d = data(tid);
      d.staff = d.staff.filter((a) => a.id !== id);
      changed();
    },

    // ---------------------------------------------------------- Gastkonten
    async getAccount(tid, { customerId, email }) {
      const d = data(tid);
      const c = d.customers.find((x) => (customerId ? x.id === customerId : x.email === email));
      const a = c && d.accounts.find((x) => x.customerId === c.id);
      return a ? { customerId: c.id, email: c.email, firstName: c.firstName, lastName: c.lastName, passwordHash: a.passwordHash, createdAt: a.createdAt, lastLoginAt: a.lastLoginAt || null } : null;
    },
    async createAccount(tid, { email, firstName, lastName, passwordHash }) {
      const d = data(tid);
      const c = d.customers.find((x) => x.email === email);
      if (c && d.accounts.some((a) => a.customerId === c.id)) return null;
      const customerId = upsertCustomer(d, { email, firstName, lastName }, { force: true });
      d.accounts.push({ customerId, passwordHash, createdAt: new Date().toISOString(), lastLoginAt: null });
      return changed(customerId);
    },
    async updateAccount(tid, customerId, { firstName, lastName, passwordHash, lastLoginAt }) {
      const d = data(tid);
      if (firstName !== undefined) Object.assign(d.customers.find((c) => c.id === customerId), { firstName, lastName });
      const a = d.accounts.find((x) => x.customerId === customerId);
      if (passwordHash) a.passwordHash = passwordHash;
      if (lastLoginAt) a.lastLoginAt = lastLoginAt;
      changed();
    },

    // ---------------------------------------------------------- Einstellungen, Design, Karte, Grundriss
    async getSettings(tid) {
      return clone(data(tid).settings) || null;
    },
    async saveSettings(tid, s) {
      data(tid).settings = clone(s);
      changed();
    },
    async getTheme(tid) {
      return clone(data(tid).theme) || null;
    },
    async saveTheme(tid, theme) {
      data(tid).theme = clone(theme);
      changed();
    },
    async getMenu(tid) {
      return clone(data(tid).menu);
    },
    async saveMenu(tid, menu) {
      data(tid).menu = clone(menu);
      changed();
    },
    async getFloorplan(tid) {
      const d = data(tid);
      return { floors: clone(d.floors), tables: clone(d.tables) };
    },
    async saveFloorplan(tid, { floors, tables }) {
      const d = data(tid);
      const ids = new Set(tables.map((t) => t.id));
      d.floors = clone(floors);
      d.tables = clone(tables);
      d.bookings = d.bookings.filter((b) => ids.has(b.tableId));
      changed();
    },
    async saveTable(tid, table) {
      const d = data(tid);
      const i = d.tables.findIndex((t) => t.id === table.id);
      if (i === -1) d.tables.push(clone(table));
      else d.tables[i] = clone(table);
      changed();
    },
    async deleteTable(tid, id) {
      const d = data(tid);
      d.tables = d.tables.filter((t) => t.id !== id);
      d.bookings = d.bookings.filter((b) => b.tableId !== id);
      changed();
    },

    // ---------------------------------------------------------- Buchungen
    async listBookings(tid, { from, to, tableId, q, accountId } = {}) {
      const d = data(tid);
      let list = d.bookings
        .filter((b) => (!from || b.date >= from) && (!to || b.date <= to) && (!tableId || b.tableId === tableId) && (!accountId || b.accountId === accountId))
        .map((b) => withTableName(d, b));
      if (q) {
        list = list.filter((b) =>
          [b.firstName, b.lastName, b.email, b.code, b.tableName, `${b.firstName} ${b.lastName}`, ...(b.order?.items || []).map((i) => i.name)].some((v) => String(v).toLowerCase().includes(q))
        );
      }
      return list.sort(byDateTime);
    },
    async getBooking(tid, id) {
      const d = data(tid);
      const b = d.bookings.find((x) => x.id === id);
      return b ? withTableName(d, b) : null;
    },
    async findBooking(tid, { code, lastName }) {
      const d = data(tid);
      const b = d.bookings.find((x) => x.code === code && x.lastName.toLowerCase() === lastName.toLowerCase());
      return b ? withTableName(d, b) : null;
    },
    /** Speichert eine Buchung; false = Tisch in diesem Zeitraum schon belegt. */
    async saveBooking(tid, booking, { isNew }) {
      const d = data(tid);
      const s = toMin(booking.start);
      const e = toMin(booking.end);
      const clash = d.bookings.some((x) => x.id !== booking.id && x.tableId === booking.tableId && x.date === booking.date && toMin(x.start) < e && s < toMin(x.end));
      if (clash) return false;
      const b = { ...clone(booking), customerId: upsertCustomer(d, booking) };
      if (isNew) d.bookings.push(b);
      else d.bookings[d.bookings.findIndex((x) => x.id === b.id)] = b;
      return changed(true);
    },
    async deleteBooking(tid, id) {
      const d = data(tid);
      d.bookings = d.bookings.filter((b) => b.id !== id);
      changed();
    },
    async listCustomers(tid, { q, id } = {}) {
      const d = data(tid);
      return d.customers
        .filter((c) => (!id || c.id === id) && (!q || `${c.firstName} ${c.lastName} ${c.email}`.toLowerCase().includes(q)))
        .map((c) => {
          const visits = d.bookings.filter((b) => b.customerId === c.id || (!b.customerId && b.email === c.email));
          return { ...clone(c), bookings: visits.length, lastVisit: visits.reduce((m, b) => (b.date > m ? b.date : m), '') || null };
        })
        .sort((a, b) => b.bookings - a.bookings || a.lastName.localeCompare(b.lastName));
    },

    // ---------------------------------------------------------- Berichte, Metafields, Ereignisse
    async listReports(tid) {
      return clone(data(tid).reports);
    },
    async saveReport(tid, r) {
      const d = data(tid);
      const old = d.reports.find((x) => x.name === r.name);
      const saved = { ...r, id: old?.id || r.id };
      d.reports = [...d.reports.filter((x) => x.name !== r.name), saved];
      changed();
      return clone(saved);
    },
    async deleteReport(tid, id) {
      const d = data(tid);
      d.reports = d.reports.filter((r) => r.id !== id);
      changed();
    },
    async listMetafields(tid, { ownerType, ownerId, namespace } = {}) {
      return clone(data(tid).metafields.filter((m) => (!ownerType || m.ownerType === ownerType) && (!ownerId || m.ownerId === ownerId) && (!namespace || m.namespace === namespace)));
    },
    async setMetafield(tid, mf) {
      const d = data(tid);
      const now = new Date().toISOString();
      let m = d.metafields.find((x) => x.ownerType === mf.ownerType && x.ownerId === mf.ownerId && x.namespace === mf.namespace && x.key === mf.key);
      if (m) Object.assign(m, { type: mf.type, value: mf.value, updatedAt: now });
      else d.metafields.push((m = { id: root.seq++, ...mf, createdAt: now, updatedAt: now }));
      changed();
      return clone(m);
    },
    async deleteMetafield(tid, id) {
      const d = data(tid);
      const before = d.metafields.length;
      d.metafields = d.metafields.filter((m) => m.id !== id);
      changed();
      return d.metafields.length < before;
    },
    async addEvent(tid, ev) {
      const d = data(tid);
      d.events.push({ id: root.seq++, topic: ev.topic, subjectType: ev.subjectType, subjectId: ev.subjectId || '', actor: ev.actor, who: ev.who ? { user: ev.who.user, name: ev.who.name, roles: ev.who.roles || [] } : null, payload: ev.payload ?? null, createdAt: new Date().toISOString() });
      if (d.events.length > MAX_EVENTS) d.events.splice(0, d.events.length - MAX_EVENTS);
      changed();
    },
    /** Filter: since/before (id), from/to (ISO-Zeitpunkte), actor, user, role, topic ("bookings/" = alle Buchungs-Themen), desc */
    async listEvents(tid, { since = 0, before, limit = 100, topic, from, to, actor, user, role, desc = false } = {}) {
      const t = (iso) => new Date(iso).getTime();
      const list = data(tid).events.filter(
        (e) =>
          e.id > since &&
          (!before || e.id < before) &&
          (!topic || (topic.endsWith('/') ? e.topic.startsWith(topic) : e.topic === topic)) &&
          (!from || t(e.createdAt) >= t(from)) &&
          (!to || t(e.createdAt) < t(to)) &&
          (!actor || e.actor === actor) &&
          (!user || e.who?.user === user) &&
          (!role || !!e.who?.roles.includes(role))
      );
      if (desc) list.reverse();
      return clone(list.slice(0, limit).map((e) => ({ who: null, ...e })));
    },
  };
}
