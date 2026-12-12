// Reiter „Team“ im Admin-Tool: Mitarbeiter-Konten anlegen, Rollen mit Rechten pflegen und zuweisen.
// Der Server prüft alles selbst (core.js → teamRoute); hier nur Anzeige und Formulare.
// Rechte, die das eigene Konto nicht hat, sind im Editor ausgegraut – vergeben kann man sie ohnehin nicht.

import { esc } from './util.js';
import { PERMISSION_GROUPS, ROLE_TEMPLATES, OWNER_USERNAME } from './permissions.js';

const $ = (s) => document.querySelector(s);
const LABEL = Object.fromEntries(PERMISSION_GROUPS.flatMap((g) => g.items.map(([k, label]) => [k, label])));

/**
 * @param {{ call:Function, toast:Function, me:()=>{permissions:string[], user:{id:string|null}} }} o
 */
export function createTeamEditor({ call, toast, me }) {
  const T = { roles: [], staff: [], staffId: null, roleId: null };
  const has = (k) => me().permissions.includes(k);
  const grantable = (perms) => perms.every(has);
  const roleName = (id) => T.roles.find((r) => r.id === id)?.name || '?';
  const permsOf = (roleIds) => T.roles.filter((r) => roleIds.includes(r.id)).flatMap((r) => r.permissions);
  const usedBy = (roleId) => T.staff.filter((a) => a.roleIds.includes(roleId)).length;
  const konten = (n) => `${n} Konto${n === 1 ? '' : 'en'}`;

  async function load() {
    ({ roles: T.roles, staff: T.staff } = await call('/api/admin/team'));
    render();
  }

  // ---------------------------------------------------------------- Übersicht

  function render() {
    const owner = `<tr><td><b>Hauptzugang</b><br><small class="muted">Inhaber · Restaurant-Passwort</small></td><td><code>${OWNER_USERNAME}</code></td>
      <td><span class="pill">alle Rechte</span></td><td>aktiv</td><td class="muted">–</td><td></td></tr>`;
    const rows = T.staff.map((a) => {
      const status = !a.active ? '<span class="pill pill-off">deaktiviert</span>' : a.mustChangePassword ? '<span class="pill" title="Hat sich noch nicht mit eigenem Passwort angemeldet">Startpasswort</span>' : 'aktiv';
      const roles = a.roleIds.length ? a.roleIds.map((id) => `<span class="pill">${esc(roleName(id))}</span>`).join(' ') : '<span class="muted">keine Rolle – kein Zugriff</span>';
      return `<tr class="${a.active ? '' : 'muted'}">
        <td><b>${esc(a.name)}</b>${a.id === me().user.id ? ' <small class="muted">(Sie)</small>' : ''}</td><td><code>${esc(a.username)}</code></td>
        <td>${roles}</td><td>${status}</td>
        <td>${a.lastLoginAt ? esc(new Date(a.lastLoginAt).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })) : '<span class="muted">noch nie</span>'}</td>
        <td class="actions"><button type="button" class="btn ghost small" data-staff="${esc(a.id)}">Bearbeiten</button></td></tr>`;
    });
    $('#team-staff').innerHTML = owner + rows.join('');

    // Rechte-Matrix: Zeilen = Rechte, Spalten = Rollen
    if (!T.roles.length) {
      $('#team-roles').innerHTML = '<p class="muted">Noch keine Rollen. Legen Sie zuerst Rollen an (z. B. Service, Küche, Schichtleitung) und weisen Sie sie dann den Mitarbeitern zu.</p>';
      return;
    }
    const head = T.roles
      .map((r) => `<th class="center"><button type="button" class="link-btn" data-role="${esc(r.id)}" title="Rolle bearbeiten">${esc(r.name)}</button><br><small class="muted">${konten(usedBy(r.id))}</small></th>`)
      .join('');
    const body = PERMISSION_GROUPS.map(
      (g) =>
        `<tr class="team-group"><th colspan="${T.roles.length + 1}">${esc(g.name)}</th></tr>` +
        g.items
          .map(([k, label]) => `<tr><td>${esc(label)}</td>${T.roles.map((r) => `<td class="center">${r.permissions.includes(k) ? '<span class="team-yes" aria-label="ja">✓</span>' : '<span class="muted" aria-label="nein">–</span>'}</td>`).join('')}</tr>`)
          .join('')
    ).join('');
    $('#team-roles').innerHTML = `<table class="data team-matrix"><thead><tr><th>Recht</th>${head}</tr></thead><tbody>${body}</tbody></table>`;
  }

  // ---------------------------------------------------------------- Mitarbeiter-Dialog

  const sf = () => $('#sf-form');
  function showError(id, msg) {
    $(id).textContent = msg;
    $(id).hidden = !msg;
  }

  function renderRoleChecks(selected) {
    $('#sf-roles').innerHTML = T.roles.length
      ? T.roles
          .map((r) => {
            const ok = grantable(r.permissions);
            const tip = ok ? r.permissions.map((k) => LABEL[k]).join(', ') || 'keine Rechte' : 'Enthält Rechte, die Ihr eigenes Konto nicht hat';
            return `<label class="check" title="${esc(tip)}"><input type="checkbox" name="role" value="${esc(r.id)}"${selected.includes(r.id) ? ' checked' : ''}${ok ? '' : ' disabled'}><span>${esc(r.name)} <small class="muted">(${r.permissions.length} Rechte)</small></span></label>`;
          })
          .join('')
      : '<p class="muted small">Noch keine Rollen angelegt – das Konto kann sich anmelden, sieht aber nichts.</p>';
  }

  function openStaff(a) {
    T.staffId = a?.id || null;
    const f = sf();
    f.reset();
    for (const i of f.querySelectorAll('input')) i.disabled = false; // gesperrtes Konto zuvor geöffnet
    f.name.value = a?.name || '';
    f.username.value = a?.username || '';
    f.username.readOnly = !!a;
    f.active.checked = a ? a.active : true;
    $('#sf-active-row').hidden = !a;
    $('#sf-title').textContent = a ? a.name : 'Mitarbeiter anlegen';
    $('#sf-sub').textContent = a ? `Benutzername ${a.username}` : 'Das Startpasswort wird nach dem Anlegen einmalig angezeigt.';
    // Konten mit Rechten, die man selbst nicht hat, lassen sich nicht ändern (Server lehnt ab)
    const locked = a && !grantable(permsOf(a.roleIds));
    const self = a && a.id === me().user.id;
    $('#sf-delete').hidden = !a || self || locked;
    $('#sf-reset').hidden = !a || locked;
    $('#sf-save').hidden = locked;
    f.active.disabled = self || locked;
    renderRoleChecks(a?.roleIds || []);
    if (locked) for (const i of f.querySelectorAll('input')) i.disabled = true;
    $('#sf-secret').hidden = true;
    showError('#sf-error', locked ? 'Dieses Konto hat Rechte, die Ihr eigenes Konto nicht hat – Sie können es nicht ändern.' : '');
    $('#staff-modal').hidden = false;
    f.name.focus();
  }

  function showSecret(a, password) {
    $('#sf-secret').innerHTML = `<b>Startpasswort für ${esc(a.username)}</b><span>Nur jetzt sichtbar – bitte an die Person weitergeben.</span>
      <span class="copy-row"><input readonly value="${esc(password)}" aria-label="Startpasswort"><button type="button" class="btn ghost small" data-copy>Kopieren</button></span>
      <small>Beim ersten Anmelden muss ein eigenes Passwort gesetzt werden.</small>`;
    $('#sf-secret').hidden = false;
  }

  async function saveStaff(e) {
    e.preventDefault();
    const f = sf();
    const roleIds = [...f.querySelectorAll('input[name=role]:checked')].map((i) => i.value);
    showError('#sf-error', '');
    try {
      if (!T.staffId) {
        const res = await call('/api/admin/team/staff', { method: 'POST', body: { name: f.name.value, username: f.username.value, roleIds } });
        await load();
        openStaff(T.staff.find((a) => a.id === res.staff.id));
        showSecret(res.staff, res.password);
        toast(`Konto ${res.staff.username} angelegt.`);
      } else {
        await call(`/api/admin/team/staff/${T.staffId}`, { method: 'PUT', body: { name: f.name.value, roleIds, active: f.active.checked } });
        await load();
        $('#staff-modal').hidden = true;
        toast('Konto gespeichert.');
      }
    } catch (err) {
      showError('#sf-error', err.message);
    }
  }

  // ---------------------------------------------------------------- Rollen-Dialog

  function renderPermChecks(selected) {
    $('#rf-perms').innerHTML = PERMISSION_GROUPS.map(
      (g) => `<fieldset class="team-fieldset"><legend>${esc(g.name)}</legend>${g.items
        .map(([k, label, desc]) => {
          const ok = has(k);
          return `<label class="check team-perm"${ok ? '' : ' title="Dieses Recht hat Ihr eigenes Konto nicht"'}><input type="checkbox" name="perm" value="${k}"${selected.includes(k) ? ' checked' : ''}${ok ? '' : ' disabled'}><span><b>${esc(label)}</b>${desc ? `<small class="muted">${esc(desc)}</small>` : ''}</span></label>`;
        })
        .join('')}</fieldset>`
    ).join('');
  }

  function openRole(r) {
    T.roleId = r?.id || null;
    const f = $('#rf-form');
    f.reset();
    f.name.disabled = false;
    f.name.value = r?.name || '';
    const locked = r && !grantable(r.permissions);
    $('#rf-title').textContent = r ? `Rolle „${r.name}“` : 'Rolle anlegen';
    $('#rf-sub').textContent = r ? `zugewiesen an ${konten(usedBy(r.id))}` : 'Rechte auswählen oder mit einer Vorlage beginnen.';
    $('#rf-template-row').hidden = !!r;
    $('#rf-template').innerHTML = `<option value="">ohne Vorlage</option>${ROLE_TEMPLATES.map((t, i) => `<option value="${i}">${esc(t.name)}</option>`).join('')}`;
    $('#rf-delete').hidden = !r || locked;
    $('#rf-form [type=submit]').hidden = locked;
    renderPermChecks(r?.permissions || []);
    if (locked) for (const i of f.querySelectorAll('input')) i.disabled = true;
    showError('#rf-error', locked ? 'Diese Rolle enthält Rechte, die Ihr eigenes Konto nicht hat – Sie können sie nicht ändern.' : '');
    $('#role-modal').hidden = false;
    f.name.focus();
  }

  async function saveRole(e) {
    e.preventDefault();
    const f = $('#rf-form');
    const permissions = [...f.querySelectorAll('input[name=perm]:checked')].map((i) => i.value);
    showError('#rf-error', '');
    try {
      const body = { name: f.name.value, permissions };
      if (T.roleId) await call(`/api/admin/team/roles/${T.roleId}`, { method: 'PUT', body });
      else await call('/api/admin/team/roles', { method: 'POST', body });
      await load();
      $('#role-modal').hidden = true;
      toast(T.roleId ? 'Rolle gespeichert – gilt sofort.' : 'Rolle angelegt.');
    } catch (err) {
      showError('#rf-error', err.message);
    }
  }

  // ---------------------------------------------------------------- Ereignisse

  function bind() {
    $('#team-new-staff').addEventListener('click', () => openStaff(null));
    $('#team-new-role').addEventListener('click', () => openRole(null));
    $('#tab-team').addEventListener('click', (e) => {
      const s = e.target.closest('[data-staff]');
      if (s) return openStaff(T.staff.find((a) => a.id === s.dataset.staff));
      const r = e.target.closest('[data-role]');
      if (r) openRole(T.roles.find((x) => x.id === r.dataset.role));
    });
    sf().addEventListener('submit', saveStaff);
    $('#rf-form').addEventListener('submit', saveRole);
    $('#rf-template').addEventListener('change', (e) => {
      const t = ROLE_TEMPLATES[e.target.value];
      if (!t) return;
      if (!$('#rf-form').name.value) $('#rf-form').name.value = t.name;
      renderPermChecks(t.permissions.filter(has));
    });
    for (const id of ['#staff-modal', '#role-modal']) {
      $(id).addEventListener('click', (e) => {
        if (e.target.id === id.slice(1) || e.target.closest('[data-close]')) $(id).hidden = true;
        if (e.target.matches('[data-copy]')) {
          const input = e.target.previousElementSibling;
          input.select();
          navigator.clipboard?.writeText(input.value).then(() => toast('Kopiert.'), () => {});
        }
      });
    }
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      $('#staff-modal').hidden = true;
      $('#role-modal').hidden = true;
    });
    $('#sf-reset').addEventListener('click', async () => {
      const a = T.staff.find((x) => x.id === T.staffId);
      if (!confirm(`Passwort von ${a.name} zurücksetzen? Das Konto wird auf allen Geräten abgemeldet und erhält ein neues Startpasswort.`)) return;
      try {
        const res = await call(`/api/admin/team/staff/${a.id}/reset-password`, { method: 'POST' });
        await load();
        showSecret(res.staff, res.password);
      } catch (err) {
        showError('#sf-error', err.message);
      }
    });
    $('#sf-delete').addEventListener('click', async () => {
      const a = T.staff.find((x) => x.id === T.staffId);
      if (!confirm(`Konto von ${a.name} (${a.username}) endgültig löschen? Die Person wird sofort abgemeldet.`)) return;
      try {
        await call(`/api/admin/team/staff/${a.id}`, { method: 'DELETE' });
        $('#staff-modal').hidden = true;
        await load();
        toast('Konto gelöscht.');
      } catch (err) {
        showError('#sf-error', err.message);
      }
    });
    $('#rf-delete').addEventListener('click', async () => {
      const r = T.roles.find((x) => x.id === T.roleId);
      const n = usedBy(r.id);
      if (!confirm(`Rolle „${r.name}“ löschen?${n ? `\n\n${konten(n)} verlieren damit sofort deren Rechte.` : ''}`)) return;
      try {
        await call(`/api/admin/team/roles/${r.id}`, { method: 'DELETE' });
        $('#role-modal').hidden = true;
        await load();
        toast('Rolle gelöscht.');
      } catch (err) {
        showError('#rf-error', err.message);
      }
    });
  }

  bind();
  return { load };
}
