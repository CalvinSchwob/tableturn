'use strict';

/*
 * tableturn – Demo-Server für Tischreservierungen
 * Ohne externe Abhängigkeiten: Node.js http-Modul + JSON-Datei als Datenspeicher.
 * Die Geschäftslogik liegt in public/js/core.js und wird auch vom Demo-Modus
 * im Browser (GitHub Pages) verwendet.
 *
 *   npm start                 -> http://localhost:3000           (Buchungsansicht, ?r=<kürzel> für eine bestimmte Firma)
 *                                http://localhost:3000/admin     (Admin-Tool eines Restaurants)
 *                                http://localhost:3000/platform  (Plattform-Verwaltung für tableturn)
 *   npm run reset             -> Datenbank mit Demo-Daten neu erzeugen
 *
 * Umgebungsvariablen: PORT (Standard 3000),
 *   ADMIN_PASSWORD    (Startpasswort des Demo-Restaurants, Standard "admin" – nur beim Anlegen/Umstellen der Datenbank verwendet),
 *   PLATFORM_PASSWORD (Passwort der Plattform-Verwaltung, Standard "platform"),
 *   APPLE_* / GOOGLE_WALLET_* (Wallet-Pässe, optional – siehe wallet.js)
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const wallet = require('./wallet');

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin';
const PLATFORM_PASSWORD = process.env.PLATFORM_PASSWORD || 'platform';
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

let core;
let db;
const sessions = new Map(); // token -> { exp, role: 'tenant'|'platform', tenantId?, via? }

// ---------------------------------------------------------------- Persistenz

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
    db = core.seedDb(auth.hashPassword(ADMIN_PASSWORD));
    save();
    console.log(reset ? 'Datenbank zurückgesetzt.' : 'Neue Datenbank mit Demo-Daten angelegt.');
  }
}

// ---------------------------------------------------------------- Passwörter & Sitzungen

/** Vergleich in konstanter Zeit (verhindert Rückschlüsse über die Antwortzeit). */
function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// Schnittstelle, die core.handleApi erwartet (siehe dort)
const auth = {
  defaultAdminPassword: ADMIN_PASSWORD,
  /** Passwort-Hash im Format "scrypt$<salt>$<hash>" – Klartext-Passwörter werden nie gespeichert. */
  hashPassword(password) {
    const salt = crypto.randomBytes(16);
    return `scrypt$${salt.toString('hex')}$${crypto.scryptSync(String(password), salt, 32).toString('hex')}`;
  },
  verifyPassword(password, stored) {
    const [alg, salt, hash] = String(stored || '').split('$');
    if (alg !== 'scrypt' || !salt || !hash) return false;
    const expected = Buffer.from(hash, 'hex');
    const actual = crypto.scryptSync(String(password), Buffer.from(salt, 'hex'), expected.length);
    return crypto.timingSafeEqual(actual, expected);
  },
  platformLogin(password) {
    return safeEqual(password, PLATFORM_PASSWORD);
  },
  createSession(info) {
    const token = core.newToken();
    sessions.set(token, { ...info, exp: Date.now() + SESSION_TTL_MS });
    return token;
  },
  session(token) {
    const s = sessions.get(token);
    if (s && s.exp > Date.now()) return s;
    sessions.delete(token);
    return null;
  },
  logout(token) {
    sessions.delete(token);
  },
  /** Sitzungen einer Firma beenden (Passwort-Reset, Sperre); Support-Zugriffe nur beim Löschen. */
  revokeTenant(tenantId, { includeSupport = false } = {}) {
    for (const [token, s] of sessions) if (s.tenantId === tenantId && (includeSupport || s.via !== 'platform')) sessions.delete(token);
  },
};

// Schutz gegen Passwort-Raten: nach 10 Fehlversuchen pro IP 15 Minuten Sperre für Anmeldungen
const LOGIN_MAX_FAILS = 10;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
const loginFails = new Map(); // ip -> { count, until }

function loginLocked(ip) {
  const f = loginFails.get(ip);
  if (f && f.until > Date.now()) return true;
  if (f && f.until && f.until <= Date.now()) loginFails.delete(ip);
  return false;
}

function recordLogin(ip, success) {
  if (success) return loginFails.delete(ip);
  const f = loginFails.get(ip) || { count: 0, until: 0 };
  f.count += 1;
  if (f.count >= LOGIN_MAX_FAILS) Object.assign(f, { count: 0, until: Date.now() + LOGIN_LOCK_MS });
  loginFails.set(ip, f);
}

// ---------------------------------------------------------------- HTTP

function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 400_000) { // genug für ein Logo im Design-Editor
        reject(new core.HttpError(413, 'Anfrage zu groß.'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        reject(new core.HttpError(400, 'Ungültiges JSON.'));
      }
    });
    req.on('error', reject);
  });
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
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new core.HttpError(405, 'Methode nicht erlaubt.');
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  if (p === '/admin') p = '/admin.html';
  if (p === '/platform') p = '/platform.html';
  const file = path.join(PUBLIC_DIR, path.normalize(p));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) throw new core.HttpError(403, 'Verboten.');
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

/**
 * Wallet-Pass einer Buchung: GET /api/wallet/apple|google?r=<firma>&code=<Buchungscode>&name=<Nachname>.
 * Wird per Link aufgerufen (kein X-Tenant-Header möglich), daher die Firma als ?r=.
 */
function sendWallet(res, kind, q) {
  const text = (status, msg) => {
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(msg);
  };
  if (!wallet.status()[kind]) return text(404, `${kind === 'apple' ? 'Apple' : 'Google'} Wallet ist auf diesem Server nicht eingerichtet.`);
  const get = (path, query = new URLSearchParams()) => core.handleApi(db, { method: 'GET', path, query, body: {}, token: null, tenant: q.get('r') || null }, auth);
  const found = get('/api/bookings/lookup', q);
  if (found.status !== 200) return text(found.status, found.data.error);
  const config = get('/api/config').data;
  const { colors } = get('/api/theme').data.theme;
  const info = { restaurant: config.restaurant, contact: config.settings.contact, color: colors.header, textColor: colors.headerText };
  const b = found.data.booking;
  if (kind === 'google') {
    res.writeHead(302, { Location: wallet.googleSaveUrl(b, info), 'Cache-Control': 'no-store' });
    return res.end();
  }
  res.writeHead(200, {
    'Content-Type': 'application/vnd.apple.pkpass',
    'Content-Disposition': `attachment; filename="reservierung-${b.code}.pkpass"`,
    'Cache-Control': 'no-store',
  });
  res.end(wallet.applePass(b, info));
}

async function handleRequest(req, res) {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url);
    if (req.method === 'GET' && url.pathname === '/api/wallet') return send(res, 200, wallet.status());
    const w = req.method === 'GET' && /^\/api\/wallet\/(apple|google)$/.exec(url.pathname);
    if (w) return sendWallet(res, w[1], url.searchParams);

    const isLogin = req.method === 'POST' && url.pathname.endsWith('/login');
    const ip = req.socket.remoteAddress;
    if (isLogin && loginLocked(ip)) return send(res, 429, { error: 'Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen.' });

    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    const body = req.method === 'POST' || req.method === 'PUT' ? await readBody(req) : {};
    // Firma (Mandant) aus dem Header X-Tenant – kommt aus ?r=… der aufrufenden Seite
    const tenant = String(req.headers['x-tenant'] || '').toLowerCase() || null;
    const result = core.handleApi(db, { method: req.method, path: url.pathname, query: url.searchParams, body, token: m && m[1], tenant }, auth);
    if (isLogin) recordLogin(ip, result.status < 400);
    if (result.changed) save();
    send(res, result.status, result.data);
  } catch (err) {
    if (core && err instanceof core.HttpError) return send(res, err.status, { error: err.message });
    console.error(err);
    send(res, 500, { error: 'Interner Serverfehler.' });
  }
}

async function main() {
  core = await import(pathToFileURL(path.join(PUBLIC_DIR, 'js', 'core.js')).href);
  load();
  http.createServer(handleRequest).listen(PORT, () => {
    console.log(`tableturn läuft auf  http://localhost:${PORT}`);
    console.log(`Admin-Tool:          http://localhost:${PORT}/admin     (Demo-Restaurant, Startpasswort: ${ADMIN_PASSWORD === 'admin' ? 'admin' : '***'})`);
    console.log(`Plattform:           http://localhost:${PORT}/platform  (Passwort: ${PLATFORM_PASSWORD === 'platform' ? 'platform – bitte PLATFORM_PASSWORD setzen' : '***'})`);
  });
}

main();
