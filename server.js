'use strict';

/*
 * tableturn – Demo-Server für Tischreservierungen
 * Ohne externe Abhängigkeiten: Node.js http-Modul + JSON-Datei als Datenspeicher.
 * Die Geschäftslogik liegt in public/js/core.js und wird auch vom Demo-Modus
 * im Browser (GitHub Pages) verwendet.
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
const { pathToFileURL } = require('url');

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin';
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

let core;
let db;
const sessions = new Map(); // token -> Ablaufzeitpunkt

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
    db = core.seedDb();
    save();
    console.log(reset ? 'Datenbank zurückgesetzt.' : 'Neue Datenbank mit Demo-Daten angelegt.');
  }
}

// ---------------------------------------------------------------- Admin-Sessions

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

const auth = {
  login(password) {
    if (!safeEqual(password, ADMIN_PASSWORD)) return null;
    const token = core.newToken();
    sessions.set(token, Date.now() + SESSION_TTL_MS);
    return token;
  },
  check(token) {
    const exp = sessions.get(token);
    if (exp && exp > Date.now()) return true;
    sessions.delete(token);
    return false;
  },
  logout(token) {
    sessions.delete(token);
  },
};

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

async function handleRequest(req, res) {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url);

    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    const body = req.method === 'POST' || req.method === 'PUT' ? await readBody(req) : {};
    const result = core.handleApi(db, { method: req.method, path: url.pathname, query: url.searchParams, body, token: m && m[1] }, auth);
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
    console.log(`Admin-Tool:          http://localhost:${PORT}/admin  (Passwort: ${ADMIN_PASSWORD === 'admin' ? 'admin' : '***'})`);
  });
}

main();
