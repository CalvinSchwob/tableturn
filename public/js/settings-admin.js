// Admin-Reiter „Einstellungen“: Kontakt, Öffnungszeiten, Schließtage, Reservierungsregeln, Vorbestellung.
import { esc, durationLabel, formatDateShort, dateStr } from './util.js';
import { WEEKDAY_NAMES, WEEKDAY_ORDER, SLOT_CHOICES, DURATION_CHOICES, LEAD_CHOICES, SETTINGS_LIMITS, normalizeSettings, leadLabel } from './settings.js';

const $ = (s) => document.querySelector(s);
const clone = (o) => JSON.parse(JSON.stringify(o));

export function createSettingsEditor(ctx) {
  const form = $('#st-form');
  let saved = null;
  let work = null;

  const isDirty = () => !!work && JSON.stringify(work) !== JSON.stringify(saved);

  function setSaved(settings) {
    saved = clone(settings);
    work = clone(settings);
  }

  /** Prüfung im Browser (gleiche Logik wie auf dem Server) – Fehler vor dem Speichern sichtbar machen. */
  function validationError() {
    try {
      normalizeSettings(work);
      return '';
    } catch (err) {
      return err.message;
    }
  }

  function updateStatus() {
    const dirty = isDirty();
    const err = dirty ? validationError() : '';
    $('#tab-settings-dirty').hidden = !dirty;
    $('#st-save').disabled = !dirty;
    $('#st-discard').disabled = !dirty;
    const st = $('#st-status');
    st.textContent = err ? `⚠ ${err}` : dirty ? '● Nicht gespeichert' : '✓ Gespeichert';
    st.classList.toggle('dirty', dirty);
    st.classList.toggle('invalid', !!err);
  }

  const field = (label, html, hint = '') => `<label>${label}${html}${hint ? `<small class="muted">${hint}</small>` : ''}</label>`;
  const check = (key, checked, label, { invert = false } = {}) =>
    `<label class="check"><input type="checkbox" data-k="${key}" ${invert ? 'data-invert' : ''} data-rerender ${checked ? 'checked' : ''}> ${label}</label>`;
  const options = (values, current, fmt) => values.map((v) => `<option value="${v}" ${v === current ? 'selected' : ''}>${esc(fmt(v))}</option>`).join('');

  function render() {
    const w = work;
    const b = w.booking;
    const today = dateStr();
    form.innerHTML = `
      <section class="card">
        <h3>Kontakt</h3>
        <p class="muted small">Wird Gästen auf der Buchungsseite und in der Reservierungsbestätigung angezeigt. Name, Logo und Farben pflegen Sie im Reiter „Design“.</p>
        <div class="m-form">
          <div class="row2">
            ${field('Telefon', `<input data-k="contact.phone" value="${esc(w.contact.phone)}" maxlength="40" placeholder="z. B. 030 123456" autocomplete="off">`)}
            ${field('E-Mail', `<input type="email" data-k="contact.email" value="${esc(w.contact.email)}" maxlength="${SETTINGS_LIMITS.contact}" placeholder="info@restaurant.de">`)}
          </div>
          ${field('Website', `<input type="url" data-k="contact.website" value="${esc(w.contact.website)}" maxlength="${SETTINGS_LIMITS.contact}" placeholder="https://…">`)}
          ${field('Adresse', `<textarea data-k="contact.address" rows="2" maxlength="${SETTINGS_LIMITS.address}" placeholder="Straße, PLZ Ort">${esc(w.contact.address)}</textarea>`)}
        </div>
      </section>

      <section class="card">
        <h3>Öffnungszeiten</h3>
        <p class="muted small">Pro Tag bis zu ${SETTINGS_LIMITS.ranges} Zeitfenster, z. B. mit Mittagspause. Eine Reservierung muss innerhalb eines Zeitfensters beginnen und enden.</p>
        <table class="data st-hours">
          <tbody>${WEEKDAY_ORDER.map((i) => {
            const h = w.hours[i];
            return `<tr class="${h.closed ? 'is-closed' : ''}">
              <th>${WEEKDAY_NAMES[i]}</th>
              <td>${check(`hours.${i}.closed`, !h.closed, 'geöffnet', { invert: true })}</td>
              <td class="st-ranges">${h.ranges
                .map(
                  (r, k) => `<div class="st-range">
                    <input type="time" data-k="hours.${i}.ranges.${k}.open" value="${esc(r.open)}" aria-label="${WEEKDAY_NAMES[i]} Zeitfenster ${k + 1} von" ${h.closed ? 'disabled' : ''}>
                    <span class="muted">–</span>
                    <input type="time" data-k="hours.${i}.ranges.${k}.close" value="${esc(r.close)}" aria-label="${WEEKDAY_NAMES[i]} Zeitfenster ${k + 1} bis" ${h.closed ? 'disabled' : ''}>
                    ${h.ranges.length > 1 && !h.closed ? `<button type="button" class="icon-btn" data-act="del-range" data-day="${i}" data-r="${k}" aria-label="${WEEKDAY_NAMES[i]}: Zeitfenster ${r.open}–${r.close} entfernen">✕</button>` : ''}
                  </div>`
                )
                .join('')}
                ${!h.closed && h.ranges.length < SETTINGS_LIMITS.ranges ? `<button type="button" class="linkish-btn" data-act="add-range" data-day="${i}">+ Zeitfenster (z. B. nach Mittagspause)</button>` : ''}
              </td>
            </tr>`;
          }).join('')}</tbody>
        </table>
        <button type="button" class="btn ghost small" data-act="copy-hours">Zeiten von Montag auf alle geöffneten Tage übertragen</button>
      </section>

      <section class="card">
        <h3>Schließtage &amp; Betriebsferien</h3>
        <p class="muted small">An diesen Tagen ist online keine Reservierung möglich (Admins können trotzdem eintragen, z. B. für geschlossene Gesellschaften).</p>
        ${w.closures.length
          ? `<div class="st-closures">${w.closures
              .map(
                (c, i) => `<div class="st-closure ${c.to && c.to < today ? 'past' : ''}">
                  ${field('von', `<input type="date" data-k="closures.${i}.from" value="${esc(c.from)}">`)}
                  ${field('bis', `<input type="date" data-k="closures.${i}.to" value="${esc(c.to)}">`)}
                  ${field('Anlass', `<input data-k="closures.${i}.note" value="${esc(c.note)}" maxlength="${SETTINGS_LIMITS.note}" placeholder="z. B. Betriebsferien">`)}
                  <button type="button" class="icon-btn" data-act="del-closure" data-i="${i}" aria-label="Schließzeit ${esc(formatDateShort(c.from || today))} entfernen">✕</button>
                </div>`
              )
              .join('')}</div>`
          : '<p class="muted small">Keine Schließtage eingetragen.</p>'}
        <button type="button" class="btn ghost small" data-act="add-closure">+ Schließtag / Zeitraum</button>
      </section>

      <section class="card">
        <h3>Online-Reservierung</h3>
        <div class="m-form">
          ${check('booking.online', b.online, '<b>Online-Reservierungen annehmen</b>')}
          ${b.online ? '' : '<p class="hint">Gäste sehen den Sitzplan, können aber nicht reservieren – stattdessen erscheint ein Hinweis mit Ihrer Telefonnummer.</p>'}
          <div class="row2">
            ${field('Zeitraster', `<select data-k="booking.slotMinutes" data-num>${options(SLOT_CHOICES, b.slotMinutes, (v) => `alle ${v} Minuten`)}</select>`, 'Startzeiten ab Öffnung')}
            ${field('Mindestvorlauf', `<select data-k="booking.leadMinutes" data-num>${options(LEAD_CHOICES, b.leadMinutes, leadLabel)}</select>`, 'so lange vorher spätestens online buchen')}
          </div>
          <div class="field">
            Wählbare Aufenthaltsdauer
            <div class="weekdays">${DURATION_CHOICES.map((d) => `<label class="${b.durations.includes(d) ? 'on' : ''}"><input type="checkbox" data-dur="${d}" ${b.durations.includes(d) ? 'checked' : ''}>${esc(durationLabel(d))}</label>`).join('')}</div>
          </div>
          <div class="row2">
            ${field('Standarddauer', `<select data-k="booking.defaultDuration" data-num>${options(b.durations, b.defaultDuration, durationLabel)}</select>`)}
            ${field('Buchbar im Voraus (Tage)', `<input type="number" data-k="booking.maxDaysAhead" data-num value="${b.maxDaysAhead}" min="1" max="${SETTINGS_LIMITS.maxDaysAhead}">`)}
          </div>
          <div class="row2">
            ${field('Max. Personen pro Online-Buchung', `<input type="number" data-k="booking.maxGuests" data-num value="${b.maxGuests}" min="0" max="${SETTINGS_LIMITS.maxGuests}">`, '0 = nur durch die Tischgröße begrenzt')}
            <span></span>
          </div>
          ${field('Hinweis für Gäste im Buchungsdialog', `<textarea data-k="booking.guestNote" rows="2" maxlength="${SETTINGS_LIMITS.guestNote}" placeholder="z. B. Wir halten Ihren Tisch 15 Minuten. Hunde sind willkommen.">${esc(b.guestNote)}</textarea>`)}
        </div>
      </section>

      <section class="card">
        <h3>Vorbestellung von Speisen &amp; Getränken</h3>
        <div class="m-form">
          ${check('preorder.enabled', w.preorder.enabled, '<b>Gäste können bei der Reservierung vorbestellen</b>')}
          ${field('Vorbereitungszeit der Küche (Minuten)', `<input type="number" data-k="preorder.prepMinutes" data-num value="${w.preorder.prepMinutes}" min="0" max="${SETTINGS_LIMITS.prepMinutes}">`, 'Richtwert im Reiter „Küche“: so lange vor Ankunft mit der Zubereitung beginnen')}
        </div>
      </section>`;
    updateStatus();
  }

  function setPath(path, value) {
    const keys = path.split('.');
    let o = work;
    for (const k of keys.slice(0, -1)) o = o[k];
    o[keys.at(-1)] = value;
  }

  function onInput(e) {
    const el = e.target;
    if (el.dataset.dur) {
      const d = Number(el.dataset.dur);
      const b = work.booking;
      b.durations = el.checked ? [...b.durations, d].sort((x, y) => x - y) : b.durations.filter((x) => x !== d);
      if (!b.durations.includes(b.defaultDuration) && b.durations.length) b.defaultDuration = b.durations.includes(120) ? 120 : b.durations[0];
      render();
      return;
    }
    if (!el.dataset.k) return;
    let v = el.type === 'checkbox' ? el.checked : el.value;
    if (el.hasAttribute('data-invert')) v = !v;
    if (el.hasAttribute('data-num') && v !== '') v = Number(v);
    setPath(el.dataset.k, v);
    if (el.hasAttribute('data-rerender') || el.tagName === 'SELECT') render();
    else updateStatus();
  }

  async function save() {
    if (!isDirty()) return;
    const err = validationError();
    if (err) return ctx.toast(err, 'error', 7000);
    $('#st-save').disabled = true;
    try {
      const { settings } = await ctx.call('/api/admin/settings', { method: 'PUT', body: { settings: work } });
      setSaved(settings);
      ctx.onSaved(settings);
      render();
      ctx.toast('Einstellungen gespeichert – sie gelten sofort für neue Reservierungen.');
    } catch (e) {
      ctx.toast(e.message, 'error', 8000);
      updateStatus();
    }
  }

  // Auswahlfelder & Kästchen über „change“, Textfelder über „input“ (sonst doppelt verarbeitet)
  const viaChange = (el) => el.tagName === 'SELECT' || el.type === 'checkbox';
  form.addEventListener('input', (e) => !viaChange(e.target) && onInput(e));
  form.addEventListener('change', (e) => viaChange(e.target) && onInput(e));
  form.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    if (act === 'add-closure') {
      const d = dateStr();
      work.closures.push({ from: d, to: d, note: '' });
    } else if (act === 'del-closure') work.closures.splice(Number(e.target.closest('[data-i]').dataset.i), 1);
    else if (act === 'copy-hours') {
      const mon = work.hours[1];
      for (const h of work.hours) if (!h.closed) h.ranges = clone(mon.ranges);
    } else if (act === 'add-range') {
      // Vorschlag: ab 1 Std. nach dem letzten Fenster, 3 Std. lang (bis höchstens 23:59)
      const ranges = work.hours[Number(e.target.closest('[data-day]').dataset.day)].ranges;
      const toM = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
      const fmt = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      const open = Math.min(toM(ranges.at(-1).close) + 60, 22 * 60);
      ranges.push({ open: fmt(open), close: fmt(Math.min(open + 180, 23 * 60 + 59)) });
    } else if (act === 'del-range') {
      const btn = e.target.closest('[data-day]');
      work.hours[Number(btn.dataset.day)].ranges.splice(Number(btn.dataset.r), 1);
    }
    render();
  });
  $('#st-save').addEventListener('click', save);
  $('#st-discard').addEventListener('click', () => {
    if (!isDirty() || !confirm('Alle ungespeicherten Änderungen an den Einstellungen verwerfen?')) return;
    setSaved(saved);
    render();
  });
  document.addEventListener('keydown', (e) => {
    if ($('#tab-settings').hidden) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      save();
    }
  });
  window.addEventListener('beforeunload', (e) => {
    if (isDirty()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  return {
    isDirty,
    async load() {
      if (!work || !isDirty()) {
        const { settings } = await ctx.call('/api/config');
        setSaved(settings);
        ctx.onSaved(settings);
      }
      render();
    },
    discardSilently() {
      if (saved) setSaved(saved);
    },
  };
}
