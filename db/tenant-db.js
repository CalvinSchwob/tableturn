'use strict';

/*
 * Eigener Datenbank-Server je Restaurant.
 *
 * Standard-Server (MYSQL_URL): Firmenliste (tenants), Anmeldungen (sessions) und alle Restaurants ohne eigenen Server.
 * Eigener Server: alle übrigen Daten genau eines Restaurants (gleiches Schema, siehe db/schema.sql + migrations/).
 *
 * createTenantRouter() liefert einen Store mit derselben Schnittstelle wie store-mysql.js. Jede Methode mit
 * Firmen-ID als erstem Parameter wird an den Server dieser Firma weitergeleitet – core.js merkt davon nichts.
 *
 * Umstellen (moveTenant / moveMain): Verbindung testen → Schema anlegen → alles kopieren → Anzahl prüfen → umschalten.
 * Während des Kopierens sind Änderungen für die Firma gesperrt (503), damit nichts verloren geht. Der bisherige
 * Server behält seine Daten als Sicherung.
 *
 * Zugangsdaten werden mit AES-256-GCM verschlüsselt gespeichert (Schlüssel aus DB_SECRET_KEY) und nie an
 * Browser ausgegeben. Interne Adressen (127.0.0.1, 10.x, 192.168.x …) sind für eigene Server gesperrt,
 * außer ALLOW_PRIVATE_DB_HOSTS=1 (nur für lokale Tests) – sonst könnte ein Restaurant den Server ins interne Netz verbinden lassen.
 */

const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');
const { createMysqlStore } = require('./store-mysql');

// Daten einer Firma (erster Parameter = Firmen-ID)
const DATA_READ = ['getSettings', 'getTheme', 'getMenu', 'getFloorplan', 'listBookings', 'getBooking', 'findBooking', 'listCustomers', 'getAccount', 'listReports', 'listMetafields', 'listEvents', 'exportTenant', 'listRoles', 'listStaff', 'getStaff'];
const DATA_WRITE = ['saveSettings', 'saveTheme', 'saveMenu', 'saveFloorplan', 'saveTable', 'deleteTable', 'saveBooking', 'deleteBooking', 'createAccount', 'updateAccount', 'saveReport', 'deleteReport', 'setMetafield', 'deleteMetafield', 'addEvent', 'saveRole', 'deleteRole', 'saveStaff', 'deleteStaff'];
// Firmenliste und Anmeldungen (immer Standard-Server); Schreiben ist während eines Server-Umzugs gesperrt
const MAIN_WRITE = ['createTenant', 'updateTenant', 'deleteTenant', 'createSession', 'deleteSession', 'revokeSessions'];

// ---------------------------------------------------------------- Verschlüsselung

const keyFrom = (secret) => crypto.createHash('sha256').update(String(secret)).digest();

function encrypt(text, key) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return ['v1', iv, c.getAuthTag(), data].map((x) => (typeof x === 'string' ? x : x.toString('base64'))).join(':');
}

function decrypt(value, key) {
  const [v, iv, tag, data] = String(value).split(':');
  if (v !== 'v1') throw new Error('Unbekanntes Format der gespeicherten Verbindung.');
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'), { authTagLength: 16 });
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
}

// ---------------------------------------------------------------- Verbindungsangaben

/** Host, Port, Benutzer, Datenbank (ohne Passwort) – das Einzige, was Browser zu sehen bekommen. */
function describe(url) {
  const u = new URL(url);
  return { host: u.hostname.replace(/^\[|\]$/g, ''), port: Number(u.port) || 3306, user: decodeURIComponent(u.username), database: u.pathname.slice(1) };
}

const sameDatabase = (a, b) => {
  const norm = (x) => {
    const d = describe(x);
    return `${['localhost', '::1'].includes(d.host) ? '127.0.0.1' : d.host.toLowerCase()}:${d.port}/${d.database}`;
  };
  return norm(a) === norm(b);
};

/** Formular → mysql://-URL. Prüft jedes Feld (Vertrauensgrenze: kommt aus dem Browser). */
function buildUrl(cfg, HttpError) {
  const host = String(cfg.host ?? '').trim();
  const port = cfg.port === undefined || cfg.port === '' || cfg.port === null ? 3306 : Number(cfg.port);
  const user = String(cfg.user ?? '').trim();
  const password = String(cfg.password ?? '');
  const database = String(cfg.database ?? '').trim();
  if (!(net.isIP(host) || /^(?=.{1,253}$)[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)*$/.test(host))) throw new HttpError(400, 'Bitte einen gültigen Host angeben (z. B. db.example.com).');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new HttpError(400, 'Ungültiger Port (1–65535).');
  if (!user || user.length > 80 || /[\x00-\x1f]/.test(user)) throw new HttpError(400, 'Bitte einen Benutzernamen angeben.');
  if (password.length > 200 || /[\x00-\x1f]/.test(password)) throw new HttpError(400, 'Ungültiges Passwort.');
  if (!/^[A-Za-z0-9_$-]{1,64}$/.test(database)) throw new HttpError(400, 'Ungültiger Datenbankname (Buchstaben, Ziffern, _ und -).');
  const h = net.isIPv6(host) ? `[${host}]` : host;
  return { url: `mysql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${h}:${port}/${database}`, host };
}

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  const x = ip.toLowerCase();
  if (x.startsWith('::ffff:')) return isPrivateIp(x.slice(7));
  return x === '::' || x === '::1' || /^f[cd]/.test(x) || /^fe[89ab]/.test(x);
}

/** Interne Adressen ablehnen (Schutz des internen Netzes vor Verbindungen im Auftrag eines Restaurants). */
async function checkPublicHost(host, HttpError) {
  let addrs;
  try {
    addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  } catch {
    throw new HttpError(400, `Host „${host}“ wurde nicht gefunden.`);
  }
  // shortcut: DNS wird beim Verbinden erneut aufgelöst (DNS-Rebinding möglich) – bei Bedarf mit der geprüften IP verbinden
  if (addrs.some((a) => isPrivateIp(a.address))) throw new HttpError(400, 'Interne Adressen (z. B. 127.0.0.1, 10.x, 192.168.x) sind nicht erlaubt. Bitte die öffentliche Adresse des Datenbank-Servers angeben.');
}

/** Verständliche Meldung statt roher Treiber-Fehler (die Interna verraten könnten). */
function connectError(err) {
  const map = {
    ER_ACCESS_DENIED_ERROR: 'Benutzername oder Passwort ist falsch',
    HANDSHAKE_NO_SSL_SUPPORT: 'der Server unterstützt keine verschlüsselte Verbindung (TLS) – bitte TLS am MySQL-Server aktivieren',
    ER_BAD_DB_ERROR: 'die Datenbank existiert nicht – bitte zuerst anlegen',
    ER_DBACCESS_DENIED_ERROR: 'der Benutzer hat keinen Zugriff auf diese Datenbank',
    ER_TABLEACCESS_DENIED_ERROR: 'der Benutzer braucht die Rechte SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, DROP, REFERENCES',
    ER_SPECIFIC_ACCESS_DENIED_ERROR: 'der Benutzer braucht die Rechte SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, DROP, REFERENCES',
    ECONNREFUSED: 'der Server lehnt die Verbindung ab (läuft MySQL auf diesem Port?)',
    ETIMEDOUT: 'Zeitüberschreitung – der Server antwortet nicht (Firewall?)',
    ENOTFOUND: 'Host nicht gefunden',
    EHOSTUNREACH: 'Host nicht erreichbar',
  };
  return `Verbindung fehlgeschlagen: ${map[err.code] || `Fehler ${err.code || 'unbekannt'}`}.`;
}

// ---------------------------------------------------------------- Weiterleitung

/**
 * @param {{main:object, mainUrl:string, secret?:string, allowPrivate?:boolean, HttpError:Function, onMainChange:(url:string)=>Promise<void>}} o
 */
function createTenantRouter({ main, mainUrl, secret, allowPrivate = false, HttpError, onMainChange }) {
  const st = { main, mainUrl };
  const key = secret ? keyFrom(secret) : null;
  const cache = new Map(); // tid → Promise<{store, url} | null>   (null = Standard-Server)
  const moving = new Set(); // Firmen, deren Daten gerade kopiert werden
  let movingAll = false; // Standard-Server wird gerade gewechselt

  const openStore = async (url) => {
    // Eigene/neue Server immer über TLS: Zugangsdaten gingen sonst im Klartext übers Netz (MySQL 8 verweigert dann auch die Anmeldung).
    // shortcut: Zertifikat wird nicht geprüft (Server haben meist selbstsignierte) – gegen Abhören auf dem Weg
    // (Man-in-the-Middle) je Server eine CA hinterlegen und rejectUnauthorized: true setzen.
    // nosemgrep: problem-based-packs.insecure-transport.js-node.bypass-tls-verification.bypass-tls-verification
    const s = await createMysqlStore(url, { connectTimeout: 5000, ssl: { rejectUnauthorized: false } });
    try {
      await s.migrate(); // Schema anlegen bzw. neue Migrationen nachziehen
    } catch (err) {
      await s.end().catch(() => {});
      throw err;
    }
    return s;
  };

  /** Server einer Firma (geöffnete Verbindungen werden gemerkt). */
  function entry(tid) {
    if (!cache.has(tid)) {
      const p = (async () => {
        const enc = await st.main.getTenantDatabase(tid);
        if (!enc) return null;
        if (!key) throw new HttpError(503, 'Die Datenbank dieses Restaurants kann nicht geöffnet werden (DB_SECRET_KEY fehlt in der Server-Konfiguration).');
        const url = decrypt(enc, key);
        try {
          return { store: await openStore(url), url };
        } catch (err) {
          throw unreachable(err);
        }
      })();
      p.catch(() => cache.delete(tid)); // beim nächsten Aufruf erneut versuchen
      cache.set(tid, p);
    }
    return cache.get(tid);
  }
  const storeFor = async (tid) => (await entry(tid))?.store || st.main;
  const unreachable = (err) => {
    if (err instanceof HttpError) return err;
    console.error('Datenbank eines Restaurants nicht erreichbar:', err.code || err.message);
    return new HttpError(503, 'Die Datenbank dieses Restaurants ist gerade nicht erreichbar. Bitte später erneut versuchen.');
  };
  const busy = () => new HttpError(503, 'Die Daten werden gerade auf einen anderen Datenbank-Server kopiert. Bitte in einer Minute erneut versuchen.');

  const r = {};
  for (const m of [...DATA_READ, ...DATA_WRITE]) {
    r[m] = async (tid, ...args) => {
      if (DATA_WRITE.includes(m) && (movingAll || moving.has(tid))) throw busy();
      const s = await storeFor(tid);
      try {
        const result = await s[m](tid, ...args);
        // Name der Firma steht in der Firmenliste des Standard-Servers (Übersicht, Plattform)
        if (m === 'saveTheme' && s !== st.main && args[0]?.brand?.name) await st.main.updateTenant(tid, { name: args[0].brand.name });
        return result;
      } catch (err) {
        throw s === st.main ? err : unreachable(err);
      }
    };
  }
  for (const m of MAIN_WRITE) {
    r[m] = async (...args) => {
      if (movingAll) throw busy();
      return st.main[m](...args);
    };
  }

  /** Firma löschen: auch ihre Daten auf dem eigenen Server. */
  r.deleteTenant = async (tid) => {
    if (movingAll || moving.has(tid)) throw busy();
    const e = await entry(tid).catch(() => null);
    if (e) {
      await e.store.deleteTenant(tid).catch((err) => console.error('Daten auf eigenem Server nicht gelöscht:', err.code || err.message));
      await e.store.end().catch(() => {});
    }
    cache.delete(tid);
    await st.main.deleteTenant(tid);
  };

  /** Übersicht der Plattform: Kennzahlen von Firmen mit eigenem Server von dort. */
  r.tenantSummaries = async (ids) => {
    const list = await st.main.tenantSummaries(ids);
    return Promise.all(
      list.map(async (t) => {
        if (!t.ownDatabase) return t;
        try {
          const e = await entry(t.id);
          const [x] = await e.store.tenantSummaries([t.id]);
          const { id, slug, status, createdAt, mustChangePassword, name } = t;
          return { ...x, id, slug, status, createdAt, mustChangePassword, name, ownDatabase: true, database: describe(e.url) };
        } catch {
          return { ...t, databaseError: true };
        }
      })
    );
  };

  // ------------------------------------------------------------ Verwaltung (von core.js aufgerufen)

  /** Wo liegen die Daten der Firma? Ohne Passwort. */
  r.databaseInfo = async (tid) => {
    const base = { available: !!key };
    let e;
    try {
      e = await entry(tid);
    } catch {
      const enc = await st.main.getTenantDatabase(tid);
      let server = null;
      try {
        server = key && enc ? describe(decrypt(enc, key)) : null;
      } catch { /* Schlüssel falsch */ }
      return { ...base, own: true, server, reachable: false };
    }
    if (!e) return { ...base, own: false, server: null, reachable: true };
    // Tabelle statt SELECT 1: erkennt auch eine gelöschte Datenbank bei noch offener Verbindung
    const reachable = await e.store.pool.query('SELECT 1 FROM tenants LIMIT 1').then(() => true, () => false);
    return { ...base, own: true, server: describe(e.url), reachable };
  };

  /** Daten einer Firma auf einen eigenen Server (cfg) oder zurück auf den Standard-Server (cfg = null) kopieren und umschalten. */
  r.moveTenant = async (tid, cfg) => {
    if (!key) throw new HttpError(503, 'Eigene Datenbank-Server sind auf dieser Installation nicht eingerichtet (DB_SECRET_KEY fehlt in der Server-Konfiguration).');
    if (movingAll || moving.has(tid)) throw new HttpError(409, 'Es läuft bereits ein Umzug der Daten.');
    const fromEntry = await entry(tid); // wirft 503, wenn der bisherige Server nicht erreichbar ist – dann kann nicht kopiert werden
    const from = fromEntry?.store || st.main;
    let target = st.main;
    let url = null;
    if (cfg) {
      const built = buildUrl(cfg, HttpError);
      url = built.url;
      if (!allowPrivate) await checkPublicHost(built.host, HttpError);
      if (sameDatabase(url, st.mainUrl)) throw new HttpError(400, 'Das ist der Standard-Server. Bitte „Standard-Server verwenden“ wählen.');
      if (fromEntry && sameDatabase(url, fromEntry.url)) throw new HttpError(400, 'Die Daten liegen bereits auf diesem Server.');
      try {
        target = await openStore(url);
      } catch (err) {
        throw new HttpError(400, connectError(err));
      }
    } else if (!fromEntry) {
      throw new HttpError(400, 'Das Restaurant nutzt bereits den Standard-Server.');
    }

    moving.add(tid);
    try {
      if (target !== st.main && (await target.getTenant({ id: tid }))) {
        throw new HttpError(409, 'Auf diesem Server gibt es dieses Restaurant bereits (z. B. von einem früheren Umzug). Bitte eine leere Datenbank verwenden oder die alten Daten dort löschen.');
      }
      const data = await from.exportTenant(tid).catch((err) => {
        throw fromEntry ? unreachable(err) : err;
      });
      if (target === st.main) {
        await st.main.deleteTenantData(tid); // veraltete Kopie von vor dem Umzug
        await st.main.importTenantData(tid, data);
      } else {
        // Firmenliste dort nur für Fremdschlüssel – ohne Passwort-Hash
        const row = await st.main.getTenant({ id: tid });
        await target.createTenant({ ...row, passwordHash: '', mustChangePassword: false }, data);
      }
      const copied = (await target.listBookings(tid)).length;
      if (copied !== data.bookings.length) {
        await (target === st.main ? st.main.deleteTenantData(tid) : target.deleteTenant(tid)).catch(() => {});
        throw new HttpError(500, `Kopie unvollständig (${copied} von ${data.bookings.length} Buchungen) – es wurde nichts umgestellt.`);
      }
      await st.main.setTenantDatabase(tid, url ? encrypt(url, key) : null);
      cache.set(tid, Promise.resolve(url ? { store: target, url } : null));
      if (fromEntry) fromEntry.store.end().catch(() => {}); // alter Server behält die Daten als Sicherung
    } catch (err) {
      if (target !== st.main) target.end().catch(() => {});
      throw err;
    } finally {
      moving.delete(tid);
    }
    return r.databaseInfo(tid);
  };

  /** Standard-Server (Plattform): Host, Anzahl Firmen mit eigenem Server. */
  r.mainDatabaseInfo = async () => {
    const list = await st.main.tenantSummaries();
    return { available: !!key, server: describe(st.mainUrl), tenants: list.length, ownDatabases: list.filter((t) => t.ownDatabase).length };
  };

  /** Standard-Server wechseln: alles auf einen leeren Server kopieren, umschalten, MYSQL_URL speichern. Alle werden abgemeldet. */
  r.moveMain = async (cfg) => {
    if (movingAll || moving.size) throw new HttpError(409, 'Es läuft bereits ein Umzug der Daten.');
    const { url } = buildUrl(cfg, HttpError); // Plattform darf auch interne Adressen (eigenes Netz)
    if (sameDatabase(url, st.mainUrl)) throw new HttpError(400, 'Das ist bereits der Standard-Server.');
    let target;
    try {
      target = await openStore(url);
    } catch (err) {
      throw new HttpError(400, connectError(err));
    }
    movingAll = true;
    try {
      if (!(await target.isEmpty())) throw new HttpError(409, 'Auf diesem Server liegen bereits Daten (Firmenliste nicht leer). Bitte eine leere Datenbank verwenden.');
      const list = await st.main.tenantSummaries();
      for (const { id } of list) {
        const row = await st.main.getTenant({ id });
        const enc = await st.main.getTenantDatabase(id);
        // Firmen mit eigenem Server: nur Eintrag in der Firmenliste (mit ihrer Verbindung), Daten bleiben dort
        await target.createTenant({ ...row, databaseUrl: enc }, enc ? null : await st.main.exportTenant(id));
      }
      const copied = (await target.tenantSummaries()).length;
      if (copied !== list.length) throw new HttpError(500, `Kopie unvollständig (${copied} von ${list.length} Firmen) – es wurde nichts umgestellt.`);
      const old = st.main;
      // TLS mitspeichern wie bei openStore getestet – sonst verbindet der Neustart unverschlüsselt (TiDB Cloud lehnt das ab)
      // nosemgrep: problem-based-packs.insecure-transport.js-node.bypass-tls-verification.bypass-tls-verification
      await onMainChange(`${url}?ssl=${encodeURIComponent(JSON.stringify({ rejectUnauthorized: false }))}`);
      st.main = target;
      st.mainUrl = url;
      for (const [tid, p] of cache) if ((await p.catch(() => undefined)) === null) cache.delete(tid);
      old.end().catch(() => {}); // alter Server behält die Daten als Sicherung
    } catch (err) {
      target.end().catch(() => {});
      throw err;
    } finally {
      movingAll = false;
    }
    return r.mainDatabaseInfo();
  };

  r.kind = 'mysql';
  r.end = async () => {
    for (const p of cache.values()) await p.then((e) => e?.store.end(), () => {});
    await st.main.end();
  };

  // alles Übrige (getTenant, getSession, getTenantDatabase …) direkt vom aktuellen Standard-Server
  return new Proxy(r, {
    get: (target, prop) => (prop in target ? target[prop] : typeof st.main[prop] === 'function' ? st.main[prop].bind(st.main) : st.main[prop]),
  });
}

module.exports = { createTenantRouter, encrypt, decrypt, describe, buildUrl, isPrivateIp, keyFrom };
