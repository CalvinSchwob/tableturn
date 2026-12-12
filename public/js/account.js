// Gastkonto auf der Buchungsseite: Anmelden/Registrieren, „Mein Konto“ (Profil, Passwort, Buchungen).
// Konten gelten je Restaurant (Firma); Daten liegen in customers + customer_accounts (siehe docs/architektur.md).
// Die Anmeldung (Token) liegt im localStorage – je Firma ein eigener Schlüssel.

import { api, tenantSlug, esc, formatDateLong, dateStr } from './util.js';
import { formatPrice } from './menu.js';

const $ = (s) => document.querySelector(s);
const KEY = `tt-account:${tenantSlug() || '_'}`;

let token = localStorage.getItem(KEY);
let account = null; // { email, firstName, lastName, createdAt }
let bookings = [];
const listeners = [];

/** Angemeldetes Konto oder null. */
export const currentAccount = () => account;
/** Token für API-Aufrufe (Buchung im Konto anlegen). */
export const accountToken = () => (account ? token : null);
/** fn() wird nach An-/Abmeldung und Profiländerung aufgerufen. */
export const onAccountChange = (fn) => listeners.push(fn);

function setSession(newToken, acc) {
  token = newToken;
  account = acc;
  if (token) localStorage.setItem(KEY, token);
  else localStorage.removeItem(KEY);
  renderButton();
  for (const fn of listeners) fn(account);
}

function renderButton() {
  const btn = $('#account-btn');
  btn.textContent = account ? `👤 ${account.firstName}` : 'Anmelden';
  btn.setAttribute('aria-label', account ? `Mein Konto (${account.firstName} ${account.lastName})` : 'Anmelden oder Konto erstellen');
}

/** Beim Laden der Seite: gespeicherte Anmeldung prüfen. */
export async function initAccount() {
  $('#account-btn').addEventListener('click', () => openAccount(account ? 'overview' : 'login'));
  $('#a-close').addEventListener('click', closeAccount);
  $('#account-modal').addEventListener('click', (e) => {
    if (e.target.id === 'account-modal') closeAccount();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#account-modal').hidden) closeAccount();
  });
  if (token) {
    try {
      ({ account, bookings } = await api('/api/account', { token }));
    } catch {
      token = null; // abgelaufen oder ungültig
      localStorage.removeItem(KEY);
    }
  }
  renderButton();
}

/** Konto-Dialog öffnen: view = 'login' | 'register' | 'overview'. */
export async function openAccount(view) {
  $('#account-modal').hidden = false;
  document.body.classList.add('no-scroll');
  if (view === 'overview') {
    try {
      ({ account, bookings } = await api('/api/account', { token }));
    } catch (err) {
      if (err.status === 401) {
        setSession(null, null);
        return openAccount('login');
      }
    }
  }
  render(view);
}

function closeAccount() {
  $('#account-modal').hidden = true;
  // Buchungsdialog offen? Dann bleibt das Scrollen gesperrt
  if ($('#modal')?.hidden !== false) document.body.classList.remove('no-scroll');
}

function render(view, error = '') {
  const body = $('#a-body');
  $('#a-title').textContent = { login: 'Anmelden', register: 'Konto erstellen', overview: 'Mein Konto' }[view];
  const err = error ? `<div class="form-error">${esc(error)}</div>` : '';
  if (view === 'login') {
    body.innerHTML = `
      <form class="m-form" id="a-form" novalidate>
        <label>E-Mail<input type="email" name="email" required autocomplete="email" maxlength="200"></label>
        <label>Passwort<input type="password" name="password" required autocomplete="current-password"></label>
        ${err}
        <button class="btn primary block" type="submit">Anmelden</button>
        <p class="muted small">Noch kein Konto? <button type="button" class="link-btn" data-view="register">Konto erstellen</button></p>
      </form>`;
  } else if (view === 'register') {
    body.innerHTML = `
      <form class="m-form" id="a-form" novalidate>
        <div class="row2">
          <label>Vorname<input name="firstName" required maxlength="80" autocomplete="given-name"></label>
          <label>Nachname<input name="lastName" required maxlength="80" autocomplete="family-name"></label>
        </div>
        <label>E-Mail<input type="email" name="email" required maxlength="200" autocomplete="email"></label>
        <label>Passwort <small class="muted">(mind. 8 Zeichen)</small><input type="password" name="password" required minlength="8" autocomplete="new-password"></label>
        ${err}
        <button class="btn primary block" type="submit">Konto erstellen</button>
        <p class="muted small">Mit Konto werden Ihre Daten bei der Reservierung automatisch eingetragen und Sie sehen alle Ihre Buchungen.
          Schon registriert? <button type="button" class="link-btn" data-view="login">Anmelden</button></p>
      </form>`;
  } else {
    body.innerHTML = `
      <section class="acc-section">
        <h3>Meine Buchungen</h3>
        ${bookingsHtml()}
      </section>
      <form class="m-form acc-section" id="a-form" novalidate>
        <h3>Meine Daten</h3>
        <div class="row2">
          <label>Vorname<input name="firstName" required maxlength="80" autocomplete="given-name" value="${esc(account.firstName)}"></label>
          <label>Nachname<input name="lastName" required maxlength="80" autocomplete="family-name" value="${esc(account.lastName)}"></label>
        </div>
        <label>E-Mail<input type="email" value="${esc(account.email)}" disabled></label>
        <details>
          <summary>Passwort ändern</summary>
          <div class="m-form acc-pw">
            <label>Aktuelles Passwort<input type="password" name="current" autocomplete="current-password"></label>
            <label>Neues Passwort <small class="muted">(mind. 8 Zeichen)</small><input type="password" name="next" minlength="8" autocomplete="new-password"></label>
          </div>
        </details>
        ${err}
        <p class="acc-saved muted small" id="a-saved" hidden>✓ Gespeichert</p>
        <div class="acc-actions">
          <button class="btn primary" type="submit">Speichern</button>
          <button class="btn ghost" type="button" id="a-logout">Abmelden</button>
        </div>
        <p class="muted small">Kunde seit ${esc(new Date(account.createdAt).toLocaleDateString('de-DE'))}.</p>
      </form>`;
    $('#a-logout').addEventListener('click', logout);
  }
  for (const b of body.querySelectorAll('[data-view]')) b.addEventListener('click', () => render(b.dataset.view));
  const form = $('#a-form');
  form.addEventListener('submit', (e) => submit(e, view, form));
  form.querySelector('input:not([disabled])')?.focus({ preventScroll: true });
}

function bookingsHtml() {
  if (!bookings.length) return '<p class="muted">Noch keine Buchungen mit diesem Konto. Wählen Sie einen Tisch im Sitzplan, um zu reservieren.</p>';
  const today = dateStr();
  const upcoming = bookings.filter((b) => b.date >= today);
  const past = bookings.filter((b) => b.date < today).reverse();
  const item = (b) => `
    <li class="acc-booking">
      <div><b>${esc(formatDateLong(b.date))}</b><span>${esc(b.start)}–${esc(b.end)} Uhr</span></div>
      <div><span>Tisch ${esc(b.tableName)} · ${b.guests} ${b.guests === 1 ? 'Person' : 'Personen'}</span>
        ${b.order ? `<span>🍽 Vorbestellung ${esc(formatPrice(b.order.total))}</span>` : ''}</div>
      <code>${esc(b.code)}</code>
    </li>`;
  return `
    ${upcoming.length ? `<h4>Kommend</h4><ul class="acc-bookings">${upcoming.map(item).join('')}</ul>` : '<p class="muted">Keine kommenden Buchungen.</p>'}
    ${past.length ? `<details><summary>Vergangene Buchungen (${past.length})</summary><ul class="acc-bookings past">${past.map(item).join('')}</ul></details>` : ''}`;
}

async function submit(e, view, form) {
  e.preventDefault();
  const fd = Object.fromEntries(new FormData(form));
  const btn = form.querySelector('button[type=submit]');
  btn.disabled = true;
  try {
    if (view === 'login' || view === 'register') {
      const res = await api(`/api/account/${view}`, { method: 'POST', body: fd });
      setSession(res.token, res.account);
      ({ bookings } = await api('/api/account', { token }));
      // Aus dem Buchungsdialog heraus angemeldet → dorthin zurück, Daten sind eingetragen
      if ($('#modal')?.hidden === false) return closeAccount();
      return render('overview');
    }
    const body = { firstName: fd.firstName, lastName: fd.lastName };
    if (fd.next) Object.assign(body, { current: fd.current, next: fd.next });
    const res = await api('/api/account', { method: 'PUT', body, token });
    setSession(res.token || token, res.account);
    render('overview');
    $('#a-saved').hidden = false;
  } catch (err) {
    if (err.status === 401 && view === 'overview') {
      setSession(null, null);
      return render('login', 'Sitzung abgelaufen – bitte erneut anmelden.');
    }
    render(view, err.message);
    // Eingaben behalten
    for (const [k, v] of Object.entries(fd)) if ($('#a-form')[k] && !k.match(/password|current|next/)) $('#a-form')[k].value = v;
  } finally {
    btn.disabled = false;
  }
}

async function logout() {
  await api('/api/account/logout', { method: 'POST', token }).catch(() => {});
  setSession(null, null);
  bookings = [];
  closeAccount();
}
