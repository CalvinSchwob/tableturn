// Demo-Modus: Ersetzt den Node-Server durch die gleiche Logik (core.js) im Browser.
// Daten werden in localStorage gespeichert – also nur in diesem Browser sichtbar.
// Wird automatisch aktiv, wenn kein Server erreichbar ist (z. B. auf GitHub Pages).

import { handleApi, seedDb, newToken } from './core.js';

const DB_KEY = 'tableturn-demo-db';
const SESSION_KEY = 'tableturn-demo-sessions';
const DEMO_PASSWORD = 'admin'; // Startpasswort des Demo-Restaurants
const PLATFORM_PASSWORD = 'platform';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

// shortcut: Im Demo-Modus liegt alles im Browser des Nutzers – echte Passwortsicherheit ist hier nicht möglich,
// daher nur eine einfache Kennzeichnung statt Hash. Der Node-Server verwendet scrypt.
const demoHash = (pw) => `demo$${pw}`;

function loadDb() {
  const db = readJson(DB_KEY);
  // neues Format { tenants } oder älteres (ein Restaurant) – core.js stellt Letzteres automatisch um
  if (db && (Array.isArray(db.tenants) || (Array.isArray(db.tables) && Array.isArray(db.bookings)))) return db;
  const fresh = seedDb(demoHash(DEMO_PASSWORD));
  localStorage.setItem(DB_KEY, JSON.stringify(fresh));
  return fresh;
}

const sessions = () => readJson(SESSION_KEY) || {};
const saveSessions = (s) => localStorage.setItem(SESSION_KEY, JSON.stringify(s));

// Gleiche Schnittstelle wie im Server (siehe core.handleApi)
const auth = {
  defaultAdminPassword: DEMO_PASSWORD,
  hashPassword: demoHash,
  verifyPassword: (pw, stored) => demoHash(pw) === stored,
  platformLogin: (pw) => pw === PLATFORM_PASSWORD,
  createSession(info) {
    const token = newToken();
    saveSessions({ ...sessions(), [token]: { ...info, exp: Date.now() + SESSION_TTL_MS } });
    return token;
  },
  session(token) {
    const s = sessions()[token];
    return s && s.exp > Date.now() ? s : null;
  },
  logout(token) {
    const s = sessions();
    delete s[token];
    saveSessions(s);
  },
  revokeTenant(tenantId, { includeSupport = false } = {}) {
    const s = sessions();
    for (const [t, x] of Object.entries(s)) if (x.tenantId === tenantId && (includeSupport || x.via !== 'platform')) delete s[t];
    saveSessions(s);
  },
};

export function mockRequest(method, path, body, token, tenant) {
  const url = new URL(path, 'http://demo.local');
  const db = loadDb();
  const result = handleApi(db, { method, path: url.pathname, query: url.searchParams, body: body || {}, token: token || null, tenant: tenant || null }, auth);
  if (result.changed) localStorage.setItem(DB_KEY, JSON.stringify(db));
  return JSON.parse(JSON.stringify(result)); // Kopie, wie bei einer echten Netzwerkantwort
}

export function resetDemo() {
  localStorage.removeItem(DB_KEY);
  localStorage.removeItem(SESSION_KEY);
  for (const k of Object.keys(sessionStorage)) if (k.startsWith('tt-')) sessionStorage.removeItem(k);
}

export function showDemoBanner() {
  if (document.getElementById('demo-banner')) return;
  const bar = document.createElement('div');
  bar.id = 'demo-banner';
  bar.className = 'demo-banner';
  bar.innerHTML =
    '<strong>Demo-Modus</strong> – ohne Server: Buchungen werden nur in diesem Browser gespeichert. ' +
    '<button type="button">Demo-Daten zurücksetzen</button>';
  bar.querySelector('button').addEventListener('click', () => {
    if (!confirm('Alle Demo-Buchungen und Tisch-Änderungen in diesem Browser zurücksetzen?')) return;
    resetDemo();
    location.reload();
  });
  document.body.prepend(bar);
}
