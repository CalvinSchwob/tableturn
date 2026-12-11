// Demo-Modus: Ersetzt den Node-Server durch die gleiche Logik (core.js) im Browser.
// Daten werden in localStorage gespeichert – also nur in diesem Browser sichtbar.
// Wird automatisch aktiv, wenn kein Server erreichbar ist (z. B. auf GitHub Pages).

import { handleApi, seedDb } from './core.js';
import { createMemoryStore } from './store-memory.js';

const DB_KEY = 'tableturn-demo-db';
const DEMO_PASSWORD = 'admin'; // Startpasswort des Demo-Restaurants
const PLATFORM_PASSWORD = 'platform';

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
  // neues Format { tenants } oder älteres (ein Restaurant) – migrateRoot (core.js) stellt Letzteres automatisch um
  if (db && (Array.isArray(db.tenants) || (Array.isArray(db.tables) && Array.isArray(db.bookings)))) return db;
  return seedDb(demoHash(DEMO_PASSWORD));
}

// Gleiche Schnittstelle wie im Server (siehe core.handleApi); Sitzungen liegen im Store
const auth = {
  hashPassword: demoHash,
  verifyPassword: (pw, stored) => demoHash(pw) === stored,
  platformLogin: (pw) => pw === PLATFORM_PASSWORD,
};

/** Wie ein Server-Aufruf: gleicher Code (core.js) auf einem Store über localStorage. */
export async function mockRequest(method, path, body, token, tenant) {
  const url = new URL(path, 'http://demo.local');
  const root = loadDb(); // bei jeder Anfrage neu lesen – andere Tabs können geändert haben
  const save = () => localStorage.setItem(DB_KEY, JSON.stringify(root));
  const store = createMemoryStore(root, { onChange: save, hashPassword: demoHash, defaultPassword: DEMO_PASSWORD });
  if (!localStorage.getItem(DB_KEY)) save();
  const result = await handleApi(store, { method, path: url.pathname, query: url.searchParams, body: body || {}, token: token || null, tenant: tenant || null }, auth);
  return JSON.parse(JSON.stringify(result)); // Kopie, wie bei einer echten Netzwerkantwort
}

export function resetDemo() {
  localStorage.removeItem(DB_KEY);
  localStorage.removeItem('tableturn-demo-sessions'); // älteres Format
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
