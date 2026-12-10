// Demo-Modus: Ersetzt den Node-Server durch die gleiche Logik (core.js) im Browser.
// Daten werden in localStorage gespeichert – also nur in diesem Browser sichtbar.
// Wird automatisch aktiv, wenn kein Server erreichbar ist (z. B. auf GitHub Pages).

import { handleApi, seedDb, newToken } from './core.js';

const DB_KEY = 'tableturn-demo-db';
const SESSION_KEY = 'tableturn-demo-sessions';
const DEMO_PASSWORD = 'admin';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function loadDb() {
  const db = readJson(DB_KEY);
  if (db && Array.isArray(db.tables) && Array.isArray(db.bookings)) return db;
  const fresh = seedDb();
  localStorage.setItem(DB_KEY, JSON.stringify(fresh));
  return fresh;
}

const sessions = () => readJson(SESSION_KEY) || {};
const auth = {
  login(password) {
    if (password !== DEMO_PASSWORD) return null;
    const token = newToken();
    localStorage.setItem(SESSION_KEY, JSON.stringify({ ...sessions(), [token]: Date.now() + SESSION_TTL_MS }));
    return token;
  },
  check(token) {
    return (sessions()[token] || 0) > Date.now();
  },
  logout(token) {
    const s = sessions();
    delete s[token];
    localStorage.setItem(SESSION_KEY, JSON.stringify(s));
  },
};

export function mockRequest(method, path, body, token) {
  const url = new URL(path, 'http://demo.local');
  const db = loadDb();
  const result = handleApi(db, { method, path: url.pathname, query: url.searchParams, body: body || {}, token: token || null }, auth);
  if (result.changed) localStorage.setItem(DB_KEY, JSON.stringify(db));
  return JSON.parse(JSON.stringify(result)); // Kopie, wie bei einer echten Netzwerkantwort
}

export function resetDemo() {
  localStorage.removeItem(DB_KEY);
  localStorage.removeItem(SESSION_KEY);
  sessionStorage.removeItem('tt-admin-token');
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
