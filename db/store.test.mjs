// Vertragstest: JSON-Speicher (store-memory.js) und MySQL (store-mysql.js) müssen sich gleich verhalten.
// Aufruf: npm test (nur JSON-Speicher) · npm run test:int (zusätzlich MySQL in einem Wegwerf-Container)
// Legt in MySQL eine eigene Test-Firma an und löscht sie am Ende wieder – andere Firmen bleiben unberührt.

import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { seedDb, migrateRoot } from '../public/js/core.js';
import { createMemoryStore } from '../public/js/store-memory.js';

const hash = (p) => `x$${p}`;
const newId = () => randomBytes(8).toString('hex');
const seeded = seedDb(hash('admin'));
migrateRoot(seeded, hash, 'admin');
const demo = seeded.tenants[0].data; // Demo-Restaurant mit ~70 Tagen Buchungen
const copy = (v) => JSON.parse(JSON.stringify(v));
// Werte, die je Speicher anders vergeben werden (Gast-Id), nicht vergleichen
const norm = (list) => list.map(({ customerId, ...b }) => b);

async function stores() {
  const list = [['memory', createMemoryStore({ tenants: [] }, { hashPassword: hash, defaultPassword: 'admin' })]];
  if (process.env.MYSQL_URL) {
    const { createMysqlStore } = createRequire(import.meta.url)('./store-mysql.js');
    const s = await createMysqlStore(process.env.MYSQL_URL);
    await s.migrate();
    list.push(['mysql', s]);
  }
  return list;
}

test('JSON- und MySQL-Speicher liefern dieselben Daten', async () => {
  const results = {};
  for (const [name, s] of await stores()) {
    const id = newId();
    const slug = `vertragstest-${id.slice(0, 8)}`;
    await s.createTenant({ id, slug, name: demo.theme.brand.name, status: 'active', createdAt: new Date().toISOString(), passwordHash: hash('pw'), mustChangePassword: true }, copy(demo));
    try {
      const r = {};
      r.tenant = (({ createdAt, slug: _s, ...t }) => t)(await s.getTenant({ slug }));
      r.tenant.id = r.tenant.id === id;
      r.settings = await s.getSettings(id);
      r.theme = await s.getTheme(id);
      r.menu = await s.getMenu(id);
      r.plan = await s.getFloorplan(id);
      const all = await s.listBookings(id);
      r.bookings = norm(all);

      // Neue Buchung, Doppelbuchung, Suche, Gäste
      const b0 = all.find((b) => b.date >= '2000-01-01');
      const nb = { ...copy(b0), id: 'vertragsbuchung1', code: 'TESTCODE', email: 'neu@example.org', lastName: 'Vertragsgast' };
      delete nb.order;
      delete nb.tableName;
      delete nb.customerId;
      r.conflict = await s.saveBooking(id, nb, { isNew: true }); // gleicher Tisch, gleiche Zeit -> false
      nb.date = '2099-12-24';
      r.saved = await s.saveBooking(id, nb, { isNew: true });
      r.found = norm([await s.findBooking(id, { code: 'TESTCODE', lastName: 'vertragsgast' })]);
      r.search = (await s.listBookings(id, { q: 'vertragsgast' })).map((b) => b.code);
      r.customers = (await s.listCustomers(id, { q: 'neu@example.org' })).map(({ id: _, createdAt, ...c }) => c);
      await s.deleteBooking(id, nb.id);
      r.afterDelete = await s.getBooking(id, nb.id);

      // Berichte, Metafelder, Ereignisse, Sitzungen
      await s.saveReport(id, { id: 'r1', name: 'A', measure: 'revenue', rows: 'week', cols: '', view: 'table' });
      await s.saveReport(id, { id: 'r2', name: 'A', measure: 'guests', rows: 'week', cols: '', view: 'bar' }); // gleicher Name -> ersetzt
      r.reports = await s.listReports(id);
      await s.setMetafield(id, { ownerType: 'tenant', ownerId: id, namespace: 'app', key: 'k', type: 'json', value: '{"a":1}' });
      await s.setMetafield(id, { ownerType: 'tenant', ownerId: id, namespace: 'app', key: 'k', type: 'json', value: '{"a":2}' });
      r.metafields = (await s.listMetafields(id, { namespace: 'app' })).map(({ id: _, ownerId, createdAt, updatedAt, ...m }) => m);
      await s.addEvent(id, { topic: 'bookings/create', subjectType: 'booking', subjectId: 'b1', actor: 'guest', payload: { x: 1 } });
      r.events = (await s.listEvents(id, { topic: 'bookings/create' })).map(({ id: _, createdAt, ...e }) => e);
      // Protokoll: wer gehandelt hat und Filter (neueste zuerst)
      const who = { user: 'anna', name: 'Anna K.', roles: ['Service'] };
      await s.addEvent(id, { topic: 'bookings/delete', subjectType: 'booking', subjectId: 'b1', actor: 'admin', who, payload: { code: 'X' } });
      await s.addEvent(id, { topic: 'team/role_create', subjectType: 'role', subjectId: 'r1', actor: 'admin', who: { ...who, user: 'bert', roles: [] } });
      const topics = async (f) => (await s.listEvents(id, { desc: true, ...f })).map((e) => e.topic);
      r.logFilters = {
        all: await topics({}),
        prefix: await topics({ topic: 'bookings/' }),
        user: await topics({ user: 'anna' }),
        role: await topics({ role: 'Service' }),
        actor: await topics({ actor: 'guest' }),
        future: await topics({ from: new Date(Date.now() + 60_000).toISOString() }),
        past: await topics({ to: new Date(Date.now() - 60_000).toISOString() }),
        who: (await s.listEvents(id, { user: 'anna' }))[0].who,
      };
      await s.createSession('tok-' + id, { role: 'tenant', tenantId: id }, new Date(Date.now() + 60_000));
      r.session = await s.getSession('tok-' + id);
      r.session.tenantId = r.session.tenantId === id;
      await s.revokeSessions(id);
      r.revoked = await s.getSession('tok-' + id);

      // Gastkonten
      const acc = { email: 'konto@example.org', firstName: 'Kim', lastName: 'Konto', passwordHash: 'x$pw' };
      const cid = await s.createAccount(id, acc);
      r.duplicate = await s.createAccount(id, { ...acc, firstName: 'Anders' }); // null, Name bleibt
      const strip = (a) => a && (({ customerId, createdAt, lastLoginAt, ...x }) => ({ ...x, same: customerId === cid }))(a);
      r.account = strip(await s.getAccount(id, { email: 'konto@example.org' }));
      const ab = { ...nb, id: 'kontobuchung1', code: 'KONTO1', email: acc.email, firstName: 'Kim', lastName: 'Konto', accountId: cid };
      r.accountSaved = await s.saveBooking(id, ab, { isNew: true });
      await s.saveBooking(id, { ...ab, id: 'gastbuchung1', code: 'GAST1', start: '20:00', end: '21:00', firstName: 'Fremd', accountId: undefined }, { isNew: true });
      r.accountBookings = (await s.listBookings(id, { accountId: cid })).map((b) => [b.code, b.accountId === cid]);
      r.profileKept = strip(await s.getAccount(id, { customerId: cid }));
      await s.updateAccount(id, cid, { firstName: 'Kimberly', lastName: 'Konto', passwordHash: 'x$neu', lastLoginAt: new Date().toISOString() });
      r.updated = strip(await s.getAccount(id, { customerId: cid }));
      await s.createSession('admin-' + id, { role: 'tenant', tenantId: id }, new Date(Date.now() + 60_000));
      await s.createSession('gast-' + id, { role: 'customer', tenantId: id, customerId: cid }, new Date(Date.now() + 60_000));
      r.customerSession = (({ tenantId, customerId, ...x }) => ({ ...x, same: customerId === cid }))(await s.getSession('gast-' + id));
      await s.revokeSessions(id); // nur Admin-Sitzungen
      r.afterAdminRevoke = [!!(await s.getSession('admin-' + id)), !!(await s.getSession('gast-' + id))];
      await s.revokeSessions(id, { customerId: cid });
      r.afterCustomerRevoke = !!(await s.getSession('gast-' + id));

      // Mitarbeiter-Konten und Rollen
      const noCreated = ({ createdAt, ...x }) => x;
      await s.saveRole(id, { id: 'rolle1', name: 'Service', permissions: ['bookings.view', 'bookings.edit'] });
      await s.saveRole(id, { id: 'rolle2', name: 'Küche', permissions: ['kitchen.view'] });
      await s.saveRole(id, { id: 'rolle1', name: 'Service', permissions: ['bookings.view'] }); // ändern
      r.roles = (await s.listRoles(id)).map(noCreated);
      const st = { id: 'konto1', username: 'anna', name: 'Anna', roleIds: ['rolle2', 'rolle1'], active: true, mustChangePassword: true, lastLoginAt: null, passwordHash: 'x$st' };
      await s.saveStaff(id, st);
      await s.saveStaff(id, { ...st, name: 'Anna K.', mustChangePassword: false, lastLoginAt: '2026-01-02T03:04:05.000Z' });
      await s.saveStaff(id, { ...st, id: 'konto2', username: 'bert', name: 'Bert', roleIds: [], active: false });
      r.staff = (await s.listStaff(id)).map(noCreated);
      r.staffByName = noCreated(await s.getStaff(id, { username: 'anna' }));
      r.noStaff = await s.getStaff(id, { username: 'niemand' });
      if (s.exportTenant) {
        // Umzug auf einen anderen Server (db/tenant-db.js): Export → neue Firma → gleiche Konten und Rollen
        const id2 = newId();
        await s.createTenant({ id: id2, slug: `${slug}-k`, name: 'Kopie', status: 'active', passwordHash: 'x$k', mustChangePassword: false }, await s.exportTenant(id));
        try {
          assert.deepEqual((await s.listRoles(id2)).map(noCreated), r.roles);
          assert.deepEqual((await s.listStaff(id2)).map(noCreated), r.staff);
          assert.equal((await s.getStaff(id2, { id: 'konto1' })).passwordHash, 'x$st');
          assert.deepEqual((await s.listEvents(id2, { user: 'anna' }))[0].who, r.logFilters.who); // Protokoll zieht mit um
        } finally {
          await s.deleteTenant(id2);
        }
      }
      await s.deleteRole(id, 'rolle2');
      r.afterRoleDelete = (await s.getStaff(id, { id: 'konto1' })).roleIds;
      const soon = new Date(Date.now() + 60_000);
      await s.createSession('owner-' + id, { role: 'tenant', tenantId: id }, soon);
      await s.createSession('staff-' + id, { role: 'tenant', tenantId: id, staffId: 'konto1' }, soon);
      r.staffSession = (({ tenantId, ...x }) => x)(await s.getSession('staff-' + id));
      await s.revokeSessions(id, { staffId: null }); // nur Hauptzugang
      r.afterOwnerRevoke = [!!(await s.getSession('owner-' + id)), !!(await s.getSession('staff-' + id))];
      await s.revokeSessions(id, { staffId: 'konto1' });
      r.afterStaffRevoke = !!(await s.getSession('staff-' + id));
      await s.deleteStaff(id, 'konto1');
      r.staffAfterDelete = (await s.listStaff(id)).map((a) => a.username);
      results[name] = r;
    } finally {
      await s.deleteTenant(id);
    }
    assert.equal(await s.getTenant({ slug }), null);
    if (name === 'mysql') await s.end();
  }
  const m = results.memory;
  assert.deepEqual(m.logFilters, {
    all: ['team/role_create', 'bookings/delete', 'bookings/create'], prefix: ['bookings/delete', 'bookings/create'], user: ['bookings/delete'],
    role: ['bookings/delete'], actor: ['bookings/create'], future: [], past: [], who: { user: 'anna', name: 'Anna K.', roles: ['Service'] },
  });
  assert.equal(m.conflict, false);
  assert.equal(m.saved, true);
  assert.deepEqual(m.search, ['TESTCODE']);
  assert.equal(m.reports.length, 1);
  assert.equal(m.metafields[0].value, '{"a":2}');
  assert.equal(m.revoked, null);
  assert.equal(m.duplicate, null);
  assert.deepEqual(m.accountBookings, [['KONTO1', true]]);
  assert.equal(m.profileKept.firstName, 'Kim');
  assert.equal(m.updated.firstName, 'Kimberly');
  assert.equal(m.updated.passwordHash, 'x$neu');
  assert.deepEqual(m.afterAdminRevoke, [false, true]);
  assert.equal(m.afterCustomerRevoke, false);
  assert.deepEqual(m.roles, [{ id: 'rolle2', name: 'Küche', permissions: ['kitchen.view'] }, { id: 'rolle1', name: 'Service', permissions: ['bookings.view'] }]);
  assert.deepEqual(m.staff.map((a) => [a.username, a.name, a.roleIds.join(), a.active, a.mustChangePassword, 'passwordHash' in a]), [['anna', 'Anna K.', 'rolle1,rolle2', true, false, false], ['bert', 'Bert', '', false, true, false]]);
  assert.equal(m.staffByName.passwordHash, 'x$st');
  assert.equal(m.staffByName.lastLoginAt, '2026-01-02T03:04:05.000Z');
  assert.equal(m.noStaff, null);
  assert.deepEqual(m.afterRoleDelete, ['rolle1']);
  assert.equal(m.staffSession.staffId, 'konto1');
  assert.deepEqual(m.afterOwnerRevoke, [false, true]);
  assert.equal(m.afterStaffRevoke, false);
  assert.deepEqual(m.staffAfterDelete, ['bert']);
  if (results.mysql) for (const k of Object.keys(m)) assert.deepEqual(results.mysql[k], m[k], `Unterschied bei ${k}`);
});
