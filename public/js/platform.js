// Plattform-Verwaltung (platform.html): tableturn als Anbieter verwaltet alle Firmen.
// Spricht nur /api/platform/* an; Buchungen, Speisekarte, Einstellungen usw. einer Firma werden
// per Support-Zugriff direkt in deren Admin-Panel bearbeitet (gleiche Oberfläche wie beim Restaurant).
import { api, esc } from './util.js';
import { createDatabasePanel } from './database-admin.js';

const $ = (s) => document.querySelector(s);
const TOKEN_KEY = 'tt-platform-token';

const P = {
  token: sessionStorage.getItem(TOKEN_KEY),
  tenants: [],
  current: null, // Firma im Detail-Dialog (null = neue Firma anlegen)
};

let toastTimer;
function toast(msg, type = 'ok', ms = 3500) {
  const el = $('#toast');
  el.textContent = msg;
  el.className = `toast ${type}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), ms);
}

/** API-Aufruf mit Plattform-Token; abgelaufene Sitzung führt zurück zur Anmeldung. */
async function call(path, opts = {}) {
  try {
    return await api(path, { ...opts, token: P.token });
  } catch (err) {
    if (err.status === 401) showLogin('Sitzung abgelaufen – bitte neu anmelden.');
    throw err;
  }
}

const day = (iso) => (iso ? new Date(iso).toLocaleDateString('de-DE') : '–');
// Links zu Buchungsseite/Admin-Panel einer Firma; ein erzwungener Demo-Modus (?demo) wird mitgenommen
const demo = new URLSearchParams(location.search).has('demo') ? '&demo' : '';
const tenantUrl = (page, slug) => `${page}?r=${encodeURIComponent(slug)}${demo}`;

// ------------------------------------------------------------ Anmeldung

function showLogin(msg = '') {
  P.token = null;
  sessionStorage.removeItem(TOKEN_KEY);
  for (const m of document.querySelectorAll('.modal-backdrop')) m.hidden = true;
  $('#app-view').hidden = true;
  $('#logout').hidden = true;
  $('#db-conn').hidden = true;
  $('#login-view').hidden = false;
  $('#login-error').textContent = msg;
  $('#login-error').hidden = !msg;
  $('#login-form').password.focus();
}

// Datenbank-Server: Standard-Server der Plattform und je Firma
/** Aktuelle Verbindung des Standard-Servers dauerhaft in der Kopfzeile zeigen. */
function showDbConn(info) {
  const s = info?.server;
  $('#db-conn').hidden = !s;
  if (s) {
    $('#db-conn').textContent = `DB: ${s.host}:${s.port}/${s.database}`;
    $('#db-conn').title = `Verbunden mit ${s.host}:${s.port}, Datenbank ${s.database}, Benutzer ${s.user}`;
  }
}
const mainDb = createDatabasePanel($('#main-db'), {
  call,
  toast,
  path: '/api/platform/database',
  scope: 'main',
  onMoved: () => showLogin('Standard-Datenbank gewechselt – bitte neu anmelden.'),
});
const tenantDb = createDatabasePanel($('#t-db'), { call, toast, path: () => `/api/platform/tenants/${P.current.id}/database`, scope: 'tenant', who: 'Die', onMoved: () => Promise.all([load(), mainDb.load().then(showDbConn)]) });

async function enterApp() {
  await load();
  mainDb.load().then(showDbConn);
  $('#login-view').hidden = true;
  $('#app-view').hidden = false;
  $('#logout').hidden = false;
}

// ------------------------------------------------------------ Firmenliste

async function load() {
  P.tenants = (await call('/api/platform/tenants')).tenants;
  render();
}

function render() {
  const q = $('#search').value.trim().toLowerCase();
  const list = P.tenants.filter((t) => !q || [t.name, t.slug, t.contact.email, t.contact.phone].join(' ').toLowerCase().includes(q));
  const active = P.tenants.filter((t) => t.status === 'active').length;
  $('#summary').innerHTML = `<b>${P.tenants.length}</b> Firmen · ${active} aktiv · ${P.tenants.length - active} gesperrt`;
  $('#tenant-rows').innerHTML = list.length
    ? list.map((t) => `
      <tr data-id="${esc(t.id)}">
        <td><b>${esc(t.name)}</b><br><small class="muted">${esc(t.slug)}</small>
          ${t.ownDatabase ? `<br><small class="pill" title="${esc(t.database ? `${t.database.host}:${t.database.port}/${t.database.database}` : '')}">eigener DB-Server</small>` : ''}
          ${t.databaseError ? '<br><small class="pill pill-off">⚠ Datenbank nicht erreichbar</small>' : ''}</td>
        <td>${t.status === 'active' ? '<span class="pill">aktiv</span>' : '<span class="pill pill-off">gesperrt</span>'}
          ${t.mustChangePassword ? '<br><small class="muted">Startpasswort</small>' : ''}</td>
        <td>${esc(t.contact.email || '–')}<br><small class="muted">${esc(t.contact.phone || '')}</small></td>
        <td>${t.tables} / ${t.seats}</td>
        <td>${t.upcoming} / ${t.bookings}</td>
        <td>${day(t.lastBookingAt)}</td>
        <td>${day(t.createdAt)}</td>
        <td class="actions"><button type="button" class="btn ghost small">Verwalten</button></td>
      </tr>`).join('')
    : `<tr><td colspan="8" class="muted">${q ? 'Keine Treffer.' : 'Noch keine Firmen angelegt.'}</td></tr>`;
}

// ------------------------------------------------------------ Dialog Firma

function openTenant(t) {
  P.current = t;
  const f = $('#t-form');
  f.reset();
  $('#t-error').hidden = true;
  $('#t-title').textContent = t ? t.name : 'Neue Firma anlegen';
  $('#t-sub').textContent = t ? `Kürzel ${t.slug} · angelegt am ${day(t.createdAt)}` : 'Legt ein Restaurant mit Beispiel-Grundriss und Startpasswort an.';
  $('#t-slug-field').hidden = !!t;
  $('#t-actions').hidden = !t;
  $('#t-stats').hidden = !t;
  $('#t-save').textContent = t ? 'Stammdaten speichern' : 'Firma anlegen';
  if (t) {
    f.name.value = t.name;
    f.email.value = t.contact.email || '';
    f.phone.value = t.contact.phone || '';
    $('#t-stats').innerHTML = `
      <div><b>${t.upcoming}</b><small>kommende Buchungen</small></div>
      <div><b>${t.bookings}</b><small>Buchungen gesamt</small></div>
      <div><b>${t.tables}</b><small>Tische (${t.seats} Plätze)</small></div>`;
    $('#t-booking').href = tenantUrl('index.html', t.slug);
    $('#t-status').textContent = t.status === 'active' ? 'Sperren' : 'Wieder freischalten';
    tenantDb.load();
  }
  $('#t-modal').hidden = false;
  f.name.focus();
}

/** Zeigt ein neues Passwort einmalig, zusammen mit den Links für das Restaurant. */
function showSecret(t, password, title) {
  const origin = new URL('.', location.href).href;
  const row = (label, value) => `
    <label>${label}<span class="copy-row"><input readonly value="${esc(value)}"><button type="button" class="btn ghost small" data-copy>Kopieren</button></span></label>`;
  $('#s-title').textContent = title;
  $('#s-body').innerHTML = row('Admin-Panel', origin + tenantUrl('admin.html', t.slug)) + row('Buchungsseite', origin + tenantUrl('index.html', t.slug)) + row('Benutzername (Hauptzugang)', 'admin') + row('Startpasswort', password);
  $('#s-modal').hidden = false;
}

function replace(t) {
  P.tenants = P.tenants.map((x) => (x.id === t.id ? t : x));
  render();
}

// ------------------------------------------------------------ Start

function wire() {
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const { token } = await api('/api/platform/login', { method: 'POST', body: { password: e.target.password.value } });
      P.token = token;
      sessionStorage.setItem(TOKEN_KEY, token);
      e.target.reset();
      await enterApp();
    } catch (err) {
      $('#login-error').textContent = err.message;
      $('#login-error').hidden = false;
    }
  });
  $('#logout').addEventListener('click', async () => {
    await call('/api/platform/logout', { method: 'POST' }).catch(() => {});
    showLogin();
  });

  $('#search').addEventListener('input', render);
  $('#new-tenant').addEventListener('click', () => openTenant(null));
  $('#tenant-rows').addEventListener('click', (e) => {
    const id = e.target.closest('tr[data-id]')?.dataset.id;
    if (id) openTenant(P.tenants.find((t) => t.id === id));
  });

  for (const m of document.querySelectorAll('.modal-backdrop')) {
    m.addEventListener('click', (e) => {
      if (e.target === m || e.target.closest('[data-close]')) m.hidden = true;
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') for (const m of document.querySelectorAll('.modal-backdrop')) m.hidden = true;
  });

  $('#s-body').addEventListener('click', async (e) => {
    if (!e.target.matches('[data-copy]')) return;
    const input = e.target.previousElementSibling;
    input.select();
    await navigator.clipboard?.writeText(input.value).catch(() => {});
    toast('Kopiert.');
  });

  // Anlegen bzw. Stammdaten speichern
  $('#t-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const err = $('#t-error');
    err.hidden = true;
    try {
      const t = P.current;
      const contact = { email: f.email.value.trim(), phone: f.phone.value.trim() };
      if (t) {
        const res = await call(`/api/platform/tenants/${t.id}`, { method: 'PUT', body: { name: f.name.value, contact } });
        replace(res.tenant);
        $('#t-modal').hidden = true;
        toast('Stammdaten gespeichert.');
      } else {
        const res = await call('/api/platform/tenants', { method: 'POST', body: { name: f.name.value, slug: f.slug.value.trim(), ...contact } });
        P.tenants.push(res.tenant);
        render();
        $('#t-modal').hidden = true;
        showSecret(res.tenant, res.password, `${res.tenant.name} angelegt`);
      }
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
    }
  });

  // Support-Zugriff: Fenster sofort öffnen (sonst Popup-Blocker), Adresse nach der Token-Antwort setzen.
  // Das Token steht im #Fragment und geht so nie in Server-Logs oder Referer.
  $('#t-support').addEventListener('click', async () => {
    const t = P.current;
    const w = window.open('about:blank', '_blank');
    try {
      const { token } = await call(`/api/platform/tenants/${t.id}/impersonate`, { method: 'POST' });
      const url = `${tenantUrl('admin.html', t.slug)}#support=${encodeURIComponent(token)}`;
      if (w) w.location.href = url;
      else location.href = url;
    } catch (ex) {
      w?.close();
      toast(ex.message, 'error');
    }
  });

  $('#t-reset').addEventListener('click', async () => {
    const t = P.current;
    if (!confirm(`Passwort von „${t.name}“ zurücksetzen? Alle angemeldeten Geräte des Restaurants werden abgemeldet.`)) return;
    try {
      const res = await call(`/api/platform/tenants/${t.id}/reset-password`, { method: 'POST' });
      replace(res.tenant);
      $('#t-modal').hidden = true;
      showSecret(res.tenant, res.password, `Neues Passwort für ${res.tenant.name}`);
    } catch (ex) {
      toast(ex.message, 'error');
    }
  });

  $('#t-status').addEventListener('click', async () => {
    const t = P.current;
    const status = t.status === 'active' ? 'suspended' : 'active';
    if (status === 'suspended' && !confirm(`„${t.name}“ sperren? Buchungsseite und Admin-Panel sind dann für das Restaurant und seine Gäste nicht mehr erreichbar.`)) return;
    try {
      const res = await call(`/api/platform/tenants/${t.id}`, { method: 'PUT', body: { status } });
      replace(res.tenant);
      openTenant(res.tenant);
      toast(status === 'active' ? 'Firma freigeschaltet.' : 'Firma gesperrt.');
    } catch (ex) {
      toast(ex.message, 'error');
    }
  });

  $('#t-delete').addEventListener('click', async () => {
    const t = P.current;
    const confirmSlug = prompt(`„${t.name}“ mit allen Buchungen, Speisekarte und Einstellungen endgültig löschen?\nZur Bestätigung das Kürzel „${t.slug}“ eingeben:`);
    if (confirmSlug === null) return;
    try {
      await call(`/api/platform/tenants/${t.id}/delete`, { method: 'POST', body: { confirm: confirmSlug } });
      P.tenants = P.tenants.filter((x) => x.id !== t.id);
      render();
      $('#t-modal').hidden = true;
      toast('Firma gelöscht.');
    } catch (ex) {
      toast(ex.message, 'error');
    }
  });
}

wire();
if (P.token) enterApp().catch(() => showLogin());
else showLogin();
