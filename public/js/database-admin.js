// Datenbank-Server ändern – gemeinsamer Baustein für
//   Restaurant-Admin, Reiter „Einstellungen“      (scope 'tenant', /api/admin/database)
//   Plattform, Firma verwalten                     (scope 'tenant', /api/platform/tenants/:id/database)
//   Plattform, Standard-Server                     (scope 'main',   /api/platform/database)
// Der Server kopiert beim Umstellen alle Daten und schaltet erst um, wenn die Kopie vollständig ist (db/tenant-db.js).
// Das Passwort wird nur gesendet, nie angezeigt.

import { esc } from './util.js';

/**
 * @param {HTMLElement} el
 * @param {{ call:Function, path:string|(()=>string), scope:'tenant'|'main', toast:Function, onMoved?:(result:object)=>void, who?:string }} o
 *        who = Anrede im Text („Ihre“ für das Restaurant, „Die“ für die Plattform)
 */
export function createDatabasePanel(el, { call, path, scope, toast, onMoved = () => {}, who = 'Ihre' }) {
  let info = null;
  let busy = false;
  const url = () => (typeof path === 'function' ? path() : path);
  const server = (s) => `<code>${esc(s.host)}:${s.port}/${esc(s.database)}</code> · Benutzer <code>${esc(s.user)}</code>`;

  function statusHtml() {
    if (scope === 'main') {
      return `<p>Firmenliste, Anmeldungen und alle Restaurants ohne eigenen Server liegen auf ${server(info.server)}.</p>
        <p class="muted small">${info.tenants} Firmen, davon ${info.ownDatabases} mit eigenem Datenbank-Server.</p>`;
    }
    if (!info.own) return `<p>${who} Daten liegen auf dem <b>Standard-Server von tableturn</b>.</p>`;
    return `<p>${who} Daten liegen auf einem <b>eigenen Server</b>: ${info.server ? server(info.server) : '(Verbindung nicht lesbar)'}
      ${info.reachable ? '<span class="pill">✓ erreichbar</span>' : '<span class="pill pill-off">⚠ nicht erreichbar</span>'}</p>`;
  }

  function render(error = '') {
    const head = `<h3>${scope === 'main' ? 'Standard-Datenbank-Server' : 'Datenbank-Server'}</h3>`;
    if (!info) {
      el.innerHTML = `${head}<p class="muted">Nur im Server-Betrieb mit MySQL verfügbar (nicht im Demo-Modus und nicht mit der JSON-Datei).</p>`;
      return;
    }
    if (scope === 'tenant' && !info.available) {
      el.innerHTML = `${head}${statusHtml()}<p class="muted">Eigene Datenbank-Server sind auf dieser Installation nicht eingerichtet (der Betreiber muss <code>DB_SECRET_KEY</code> setzen).</p>`;
      return;
    }
    const moveLabel = scope === 'main' ? 'Daten kopieren und Standard-Server wechseln' : info.own ? 'Daten kopieren und auf diesen Server umziehen' : 'Daten kopieren und eigenen Server verwenden';
    el.innerHTML = `${head}
      <div class="db-status">${statusHtml()}</div>
      <form class="m-form db-form" novalidate>
        <div class="db-grid">
          <label>Host<input name="host" required maxlength="253" placeholder="db.example.com" autocomplete="off"></label>
          <label>Port<input name="port" type="number" min="1" max="65535" value="3306"></label>
          <label>Datenbank<input name="database" required maxlength="64" placeholder="tableturn" autocomplete="off"></label>
          <label>Benutzer<input name="user" required maxlength="80" autocomplete="off"></label>
          <label>Passwort<input name="password" type="password" maxlength="200" autocomplete="new-password"></label>
        </div>
        <details class="db-help">
          <summary>Voraussetzungen</summary>
          <ul class="small">
            <li>MySQL ab 8.0.19 (getestet mit 8.4), erreichbar vom tableturn-Server, mit TLS (bei MySQL 8 Standard).</li>
            <li>${scope === 'main' ? 'Eine <b>leere</b> Datenbank' : 'Eine leere Datenbank (oder eine, in der dieses Restaurant noch nicht liegt)'}. Tabellen legt tableturn selbst an.</li>
            <li>Rechte des Benutzers: SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, DROP, REFERENCES.</li>
            ${scope === 'tenant' ? '<li>Interne Adressen (127.0.0.1, 10.x, 192.168.x …) sind aus Sicherheitsgründen gesperrt.</li>' : ''}
            <li>Ablauf: Verbindung testen → Tabellen anlegen → alle Daten kopieren → prüfen → umschalten. Der bisherige Server behält seine Daten als Sicherung.</li>
          </ul>
        </details>
        ${error ? `<div class="form-error">${esc(error)}</div>` : ''}
        <div class="form-actions wrap">
          <button type="submit" class="btn primary">${moveLabel}</button>
          ${scope === 'tenant' && info.own ? '<button type="button" class="btn ghost" data-db="standard">Zurück auf Standard-Server</button>' : ''}
          <span class="db-busy muted small" hidden>Daten werden kopiert … bitte warten.</span>
        </div>
      </form>`;
    el.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(e.target));
      const target = `${fd.host}:${fd.port || 3306}/${fd.database}`;
      const text =
        scope === 'main'
          ? `Standard-Server auf ${target} wechseln?\n\nAlle Daten werden kopiert. Danach werden alle (auch Sie) abgemeldet und müssen sich neu anmelden. Die neue Adresse wird in der Server-Konfiguration (.env) gespeichert.`
          : `Alle Daten auf ${target} kopieren und umstellen?\n\nWährend des Kopierens sind Änderungen kurz gesperrt.`;
      if (confirm(text)) move('PUT', fd);
    });
    el.querySelector('[data-db=standard]')?.addEventListener('click', () => {
      if (confirm('Alle Daten zurück auf den Standard-Server von tableturn kopieren und umstellen?\n\nDer eigene Server behält seine Daten als Sicherung.')) move('DELETE');
    });
  }

  async function move(method, body) {
    if (busy) return;
    busy = true;
    const form = el.querySelector('form');
    const keep = body ? { ...body, password: '' } : null;
    for (const x of form.querySelectorAll('input, button')) x.disabled = true;
    el.querySelector('.db-busy').hidden = false;
    try {
      const res = await call(url(), { method, body });
      info = res.database;
      render();
      toast(scope === 'main' ? 'Standard-Server gewechselt.' : info.own ? 'Daten kopiert – eigener Server ist aktiv.' : 'Daten kopiert – Standard-Server ist aktiv.');
      onMoved(res);
    } catch (err) {
      render(err.message);
      // Eingaben (ohne Passwort) behalten
      if (keep) for (const [k, v] of Object.entries(keep)) if (el.querySelector('form')[k]) el.querySelector('form')[k].value = v;
    } finally {
      busy = false;
    }
  }

  return {
    async load() {
      el.innerHTML = '<p class="muted">Lade …</p>';
      try {
        info = (await call(url())).database;
        render();
        return info;
      } catch (err) {
        el.innerHTML = `<div class="form-error">${esc(err.message)}</div>`;
      }
    },
  };
}
