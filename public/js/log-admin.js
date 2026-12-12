// Reiter „Protokoll“: wer hat wann was geändert – aus der Tabelle events (GET /api/admin/log), neueste zuerst.
// Filter nach Zeitraum, Benutzer, Rolle und Bereich; „Ältere laden“ blättert mit before=<kleinste id>.
import { esc, formatDateShort } from './util.js';
import { formatPrice } from './menu.js';

const $ = (s) => document.querySelector(s);

// Thema → Text in der Spalte „Aktion“ (unbekannte Themen erscheinen roh)
const TOPICS = {
  'bookings/create': 'Buchung angelegt',
  'bookings/update': 'Buchung geändert',
  'bookings/delete': 'Buchung storniert',
  'auth/login': 'Anmeldung',
  'tenant/password_changed': 'Passwort geändert',
  'tenant/password_reset': 'Passwort zurückgesetzt (Plattform)',
  'tenant/create': 'Restaurant angelegt',
  'tenant/update': 'Stammdaten geändert (Plattform)',
  'tenant/support_access': 'Support-Zugriff gestartet',
  'tenant/database_update': 'Datenbank-Server geändert',
  'team/role_create': 'Rolle angelegt',
  'team/role_update': 'Rolle geändert',
  'team/role_delete': 'Rolle gelöscht',
  'team/staff_create': 'Mitarbeiter angelegt',
  'team/staff_update': 'Mitarbeiter geändert',
  'team/staff_delete': 'Mitarbeiter gelöscht',
  'team/staff_password_reset': 'Startpasswort neu vergeben',
  'menu/update': 'Speisekarte gespeichert',
  'settings/update': 'Einstellungen gespeichert',
  'theme/update': 'Design gespeichert',
  'floorplan/update': 'Grundriss gespeichert',
  'tables/create': 'Tisch angelegt',
  'tables/update': 'Tisch geändert',
  'tables/delete': 'Tisch gelöscht',
  'accounts/create': 'Gastkonto angelegt',
  'accounts/update': 'Gastkonto geändert',
  'metafields/update': 'Zusatzfeld gesetzt (Plugin)',
};

const BOOKING_FIELDS = { name: 'Name', date: 'Datum', start: 'Beginn', end: 'Ende', table: 'Tisch', guests: 'Personen', orderTotal: 'Vorbestellung' };
const fieldValue = (k, v) => (k === 'date' ? formatDateShort(v) : k === 'orderTotal' ? formatPrice(v) : v);

function details(e) {
  const p = e.payload || {};
  if (e.topic.startsWith('bookings/') && p.date) {
    let s = `<code>${esc(p.code)}</code> ${esc(p.name || '')} · ${esc(formatDateShort(p.date))} ${esc(p.start)}–${esc(p.end)} · Tisch ${esc(p.table || p.tableId)} · ${esc(p.guests)} Pers.`;
    if (p.orderTotal) s += ` · Vorbestellung ${esc(formatPrice(p.orderTotal))}`;
    const before = Object.keys(BOOKING_FIELDS).filter((k) => k in (p.before || {})).map((k) => [k, p.before[k]]); // feste Reihenfolge (MySQL sortiert JSON-Schlüssel um)
    if (before.length) s += `<br><small class="muted">vorher: ${before.map(([k, v]) => `${BOOKING_FIELDS[k]} ${esc(fieldValue(k, v))}`).join(', ')}</small>`;
    return s;
  }
  if (e.topic.startsWith('bookings/')) return `<code>${esc(p.code || e.subjectId)}</code>`; // ältere Einträge ohne Details
  const parts = [p.name && `„${p.name}“`, p.username && `Benutzer ${p.username}`, p.fields && `Felder: ${p.fields.join(', ')}`, p.host !== undefined && (p.own ? `eigener Server ${p.host}` : 'Standard-Datenbank')];
  if (p.permissions) parts.push(`${p.permissions.length} Rechte`);
  return esc(parts.filter(Boolean).join(' · '));
}

function who(e) {
  if (e.who) return `<b>${esc(e.who.name)}</b><br><small class="muted"><code>${esc(e.who.user)}</code></small>`;
  return { guest: 'Gast (online)', platform: 'tableturn-Plattform', support: 'tableturn-Support', system: 'System' }[e.actor] || esc(e.actor);
}

export function createLog({ call, toast }) {
  const L = { events: [] };

  // Benutzer-Filter: Konten per Benutzername, Gäste und Plattform über die Art des Handelnden (actor)
  function fillFilters(users, roles) {
    const user = $('#lg-user');
    const role = $('#lg-role');
    const keep = [user.value, role.value];
    user.innerHTML =
      '<option value="">Alle</option><option value="admin">Hauptzugang (admin)</option>' +
      users.map((u) => `<option value="${esc(u.username)}">${esc(u.name)} (${esc(u.username)})</option>`).join('') +
      '<option value="@guest">Gäste (Online-Buchung)</option><option value="support">tableturn-Support</option><option value="@platform">tableturn-Plattform</option>';
    role.innerHTML = '<option value="">Alle</option><option>Hauptzugang</option>' + roles.map((r) => `<option>${esc(r)}</option>`).join('');
    [user.value, role.value] = keep;
    if (user.value !== keep[0]) user.value = '';
    if (role.value !== keep[1]) role.value = '';
  }

  function query(before) {
    const q = new URLSearchParams({ limit: '50' });
    const from = $('#lg-from').value;
    const to = $('#lg-to').value;
    // Tage in Ortszeit des Browsers → Zeitpunkte (die Datenbank speichert UTC)
    if (from) q.set('from', new Date(`${from}T00:00`).toISOString());
    if (to) q.set('to', new Date(new Date(`${to}T00:00`).getTime() + 86_400_000).toISOString());
    const user = $('#lg-user').value;
    if (user.startsWith('@')) q.set('actor', user.slice(1));
    else if (user) q.set('user', user);
    if ($('#lg-role').value) q.set('role', $('#lg-role').value);
    if ($('#lg-topic').value) q.set('topic', $('#lg-topic').value);
    if (before) q.set('before', String(before));
    return `/api/admin/log?${q}`;
  }

  function render(hasMore) {
    $('#lg-body').innerHTML =
      L.events
        .map(
          (e) => `<tr${e.topic === 'bookings/delete' ? ' class="lg-cancel"' : ''}>
        <td class="nowrap">${esc(new Date(e.createdAt).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'medium' }))}</td>
        <td>${who(e)}</td>
        <td>${e.who?.roles.length ? e.who.roles.map((r) => `<span class="pill">${esc(r)}</span>`).join(' ') : '<span class="muted">–</span>'}</td>
        <td>${esc(TOPICS[e.topic] || e.topic)}</td>
        <td>${details(e)}</td></tr>`
        )
        .join('') || '<tr><td colspan="5" class="muted">Keine Einträge für diese Filter.</td></tr>';
    $('#lg-count').textContent = L.events.length ? `${L.events.length} Einträge${hasMore ? ' – ältere über „Ältere laden“' : ''}` : '';
    $('#lg-more').hidden = !hasMore;
  }

  async function load(more = false) {
    const before = more ? L.events.at(-1)?.id : undefined;
    const res = await call(query(before));
    L.events = more ? L.events.concat(res.events) : res.events;
    fillFilters(res.users, res.roles);
    render(res.events.length === 50);
  }

  for (const id of ['#lg-from', '#lg-to', '#lg-user', '#lg-role', '#lg-topic']) $(id).addEventListener('change', () => load().catch((err) => toast(err.message, 'error')));
  $('#lg-more').addEventListener('click', () => load(true).catch((err) => toast(err.message, 'error')));
  return { load: () => load() };
}
