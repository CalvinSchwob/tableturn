// Admin: Speisekarte pflegen (Kategorien, Gerichte, Preise, Kennzeichnung, Angebotszeiten).
// Bearbeitet einen Entwurf; erst „Speichern“ überträgt die komplette Karte (PUT /api/admin/menu).

import { esc, dateStr, addDays } from './util.js';
import {
  ALLERGENS, ADDITIVES, DIETS, TAGS, WEEKDAYS, tagLabel, allTags, MENU_LIMITS, formatPrice, offerLabel, validateMenu, emptyItem,
} from './menu.js';

const $ = (s) => document.querySelector(s);
const clone = (o) => JSON.parse(JSON.stringify(o));
const WEEK = [1, 2, 3, 4, 5, 6, 0];

// Schnellauswahl für typische Angebotszeiten
const OFFER_PRESETS = {
  always: { name: 'Immer', offer: () => ({ days: [], from: '', to: '', dateFrom: '', dateTo: '' }) },
  breakfast: { name: 'Frühstück (08–11 Uhr)', offer: () => ({ days: [], from: '08:00', to: '11:00', dateFrom: '', dateTo: '' }) },
  lunch: { name: 'Mittagstisch (Mo–Fr 11–14:30)', offer: () => ({ days: [1, 2, 3, 4, 5], from: '11:00', to: '14:30', dateFrom: '', dateTo: '' }) },
  weekend: { name: 'Wochenende', offer: () => ({ days: [0, 6], from: '', to: '', dateFrom: '', dateTo: '' }) },
  evening: { name: 'Abends (ab 17 Uhr)', offer: () => ({ days: [], from: '17:00', to: '', dateFrom: '', dateTo: '' }) },
  today: { name: 'Tagesgericht heute', offer: () => ({ days: [], from: '', to: '', dateFrom: dateStr(), dateTo: dateStr() }) },
  tomorrow: { name: 'Tagesgericht morgen', offer: () => ({ days: [], from: '', to: '', dateFrom: dateStr(addDays(new Date(), 1)), dateTo: dateStr(addDays(new Date(), 1)) }) },
};

const parsePrice = (s) => {
  const v = Number(String(s).replace(/\s|€/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
  return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) : null;
};
const priceInput = (cents) => (cents / 100).toFixed(2).replace('.', ',');

/** @param {{api:Function, call:Function, toast:Function, onSaved:(menu:object)=>void}} ctx */
export function createMenuEditor(ctx) {
  const list = $('#mn-list');
  const panel = $('#mn-panel');
  const M = { work: null, saved: null, savedJson: '', sel: null, q: '' }; // sel: { kind: 'item'|'cat', id }

  const isDirty = () => !!M.work && JSON.stringify(M.work) !== M.savedJson;
  const cat = (id) => M.work.categories.find((c) => c.id === id);
  const item = (id) => M.work.items.find((i) => i.id === id);
  const selected = () => (M.sel?.kind === 'item' ? item(M.sel.id) : M.sel?.kind === 'cat' ? cat(M.sel.id) : null);

  function setSaved(menu) {
    M.saved = menu;
    M.work = clone(menu);
    M.savedJson = JSON.stringify(M.work);
    if (M.sel && !selected()) M.sel = null;
  }

  function updateStatus() {
    const dirty = isDirty();
    const st = $('#mn-status');
    st.textContent = dirty ? '● Nicht gespeichert' : '✓ Gespeichert';
    st.classList.toggle('dirty', dirty);
    $('#mn-save').disabled = !dirty;
    $('#mn-discard').disabled = !dirty;
    $('#tab-menu-dirty').hidden = !dirty;
  }

  // ------------------------------------------------------------ Liste

  function itemRow(it, idx, count) {
    const diet = DIETS[it.diet];
    const offer = offerLabel(it);
    const active = M.sel?.kind === 'item' && M.sel.id === it.id;
    return `<div class="mn-item ${active ? 'active' : ''} ${it.soldOut ? 'sold-out' : ''}" data-pick="item:${esc(it.id)}">
      <div class="mn-item-main">
        <b>${esc(it.name || '(ohne Namen)')}</b> ${diet ? `<span class="diet diet-${it.diet}" title="${esc(diet.name)}">${diet.icon}</span>` : ''}
        ${it.soldOut ? '<span class="pill pill-off">ausverkauft</span>' : ''}
        ${offer ? `<span class="pill" title="Angebotszeit">⏰ ${esc(offer)}</span>` : ''}
        ${it.allergens.length ? `<small class="muted">Allergene ${it.allergens.join(', ')}</small>` : ''}
      </div>
      <span class="mn-price">${formatPrice(it.price)}</span>
      <span class="mn-move">
        <button type="button" class="icon-btn" data-move-item="${esc(it.id)}:-1" ${idx === 0 ? 'disabled' : ''} aria-label="Nach oben">↑</button>
        <button type="button" class="icon-btn" data-move-item="${esc(it.id)}:1" ${idx === count - 1 ? 'disabled' : ''} aria-label="Nach unten">↓</button>
      </span>
    </div>`;
  }

  function renderList() {
    const q = M.q.toLowerCase();
    const cats = M.work.categories;
    list.innerHTML = cats.length
      ? cats
          .map((c, ci) => {
            const all = M.work.items.filter((i) => i.categoryId === c.id);
            const items = q ? all.filter((i) => `${i.name} ${i.description}`.toLowerCase().includes(q)) : all;
            if (q && !items.length) return '';
            const active = M.sel?.kind === 'cat' && M.sel.id === c.id;
            return `<section class="mn-cat">
              <header class="mn-cat-head ${active ? 'active' : ''}" data-pick="cat:${esc(c.id)}">
                <span class="mn-kind" title="${c.kind === 'drink' ? 'Getränke' : 'Speisen'}">${c.kind === 'drink' ? '🥤' : '🍽'}</span>
                <b>${esc(c.name)}</b><small class="muted">${all.length}</small>
                <span class="grow"></span>
                <button type="button" class="icon-btn" data-move-cat="${esc(c.id)}:-1" ${ci === 0 ? 'disabled' : ''} aria-label="Kategorie nach oben">↑</button>
                <button type="button" class="icon-btn" data-move-cat="${esc(c.id)}:1" ${ci === cats.length - 1 ? 'disabled' : ''} aria-label="Kategorie nach unten">↓</button>
                <button type="button" class="btn ghost small" data-add-item="${esc(c.id)}">+ ${c.kind === 'drink' ? 'Getränk' : 'Gericht'}</button>
              </header>
              ${items.map((it, i) => itemRow(it, all.indexOf(it), all.length)).join('') || '<p class="muted small mn-empty">Noch keine Einträge.</p>'}
            </section>`;
          })
          .join('') || '<p class="muted">Keine Treffer.</p>'
      : '<p class="muted">Noch keine Kategorien – mit „+ Kategorie“ beginnen, z. B. „Vorspeisen“ oder „Getränke“.</p>';
  }

  // ------------------------------------------------------------ Seitenleiste

  const checks = (name, entries, values, fmt = (k, v) => `<b>${k}</b> ${esc(v)}`) =>
    `<div class="check-grid ${name}">${entries
      .map(([k, v]) => `<label class="check"><input type="checkbox" data-list="${name}" value="${esc(k)}" ${values.includes(k) ? 'checked' : ''}><span>${fmt(k, v)}</span></label>`)
      .join('')}</div>`;

  function renderPanel() {
    const it = selected();
    if (!it) return renderOverview();
    if (M.sel.kind === 'cat') return renderCatPanel(it);
    return renderItemPanel(it);
  }

  function renderOverview() {
    const items = M.work.items;
    const timed = items.filter((i) => offerLabel(i)).length;
    const sold = items.filter((i) => i.soldOut).length;
    panel.innerHTML = `
      <h3>Digitale Speisekarte</h3>
      <p class="muted small">Gäste sehen die Karte direkt im Buchungsdialog und können Speisen &amp; Getränke vorbestellen – die Küche sieht alles im Reiter „Küche“.</p>
      <div class="stats">
        <div><b>${M.work.categories.length}</b><small>Kategorien</small></div>
        <div><b>${items.length}</b><small>Einträge</small></div>
        <div><b>${timed}</b><small>mit Zeitfenster</small></div>
      </div>
      ${sold ? `<p class="note">${sold} Eintrag/Einträge derzeit als „ausverkauft“ markiert.</p>` : ''}
      <h4>Tipps</h4>
      <ul class="muted small tips">
        <li><b>Angebotszeiten</b> für Frühstück, Mittagstisch oder Tagesgerichte festlegen – außerhalb davon sind die Gerichte im Buchungsdialog ausgegraut.</li>
        <li><b>Allergene, Zusatzstoffe und Ernährungsform</b> pflegen – Gäste können danach filtern (z. B. vegan, ohne Gluten).</li>
        <li>„Ausverkauft“ blendet ein Gericht kurzfristig aus der Bestellung aus.</li>
      </ul>`;
  }

  function renderCatPanel(c) {
    const n = M.work.items.filter((i) => i.categoryId === c.id).length;
    panel.innerHTML = `
      <div class="panel-head"><h3>Kategorie</h3><button type="button" class="icon-btn" data-act="close" aria-label="Schließen">✕</button></div>
      <div class="m-form">
        <label>Name<input data-f="name" value="${esc(c.name)}" maxlength="60"></label>
        <label>Art<select data-f="kind">
          <option value="food" ${c.kind === 'food' ? 'selected' : ''}>🍽 Speisen</option>
          <option value="drink" ${c.kind === 'drink' ? 'selected' : ''}>🥤 Getränke</option>
        </select></label>
        <label>Beschreibung (optional)<input data-f="description" value="${esc(c.description)}" maxlength="200" placeholder="z. B. Samstag und Sonntag von 11 bis 14 Uhr"></label>
        <p class="muted small">Bei Getränken greift der Filter nach Ernährungsform nicht – sie bleiben für alle Gäste sichtbar.</p>
        <div class="form-actions">
          <button type="button" class="btn danger small" data-act="delete-cat">Löschen${n ? ` (mit ${n} Einträgen)` : ''}</button>
          <span class="grow"></span>
          <button type="button" class="btn ghost small" data-add-item="${esc(c.id)}">+ Eintrag</button>
        </div>
      </div>`;
  }

  function renderItemPanel(it) {
    const o = it.offer;
    const label = offerLabel(it);
    panel.innerHTML = `
      <div class="panel-head"><h3>${esc(it.name || 'Neuer Eintrag')}</h3><button type="button" class="icon-btn" data-act="close" aria-label="Schließen">✕</button></div>
      <div class="m-form">
        <label>Name<input data-f="name" value="${esc(it.name)}" maxlength="80" placeholder="z. B. Wiener Schnitzel"></label>
        <div class="row2">
          <label>Preis (€)<input data-f="price" value="${priceInput(it.price)}" inputmode="decimal"></label>
          <label>Kategorie<select data-f="categoryId">${M.work.categories.map((c) => `<option value="${esc(c.id)}" ${c.id === it.categoryId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
        </div>
        <label>Beschreibung<textarea data-f="description" rows="2" maxlength="300">${esc(it.description)}</textarea></label>
        <label class="check"><input type="checkbox" data-f="soldOut" ${it.soldOut ? 'checked' : ''}> Ausverkauft / derzeit nicht bestellbar</label>

        <h4>Angebotszeitraum</h4>
        <div class="offer-presets">${Object.entries(OFFER_PRESETS).map(([k, p]) => `<button type="button" class="chip" data-offer-preset="${k}">${esc(p.name)}</button>`).join('')}</div>
        <div class="field"><span>Wochentage <small class="muted">(keiner gewählt = täglich)</small></span>
          <div class="weekdays">${WEEK.map((d) => `<label class="${o.days.includes(d) ? 'on' : ''}"><input type="checkbox" data-day="${d}" ${o.days.includes(d) ? 'checked' : ''}>${WEEKDAYS[d]}</label>`).join('')}</div>
        </div>
        <div class="row2">
          <label>Uhrzeit von<input type="time" data-offer="from" value="${o.from}"></label>
          <label>Uhrzeit bis<input type="time" data-offer="to" value="${o.to}"></label>
        </div>
        <div class="row2">
          <label>Datum ab<input type="date" data-offer="dateFrom" value="${o.dateFrom}"></label>
          <label>Datum bis<input type="date" data-offer="dateTo" value="${o.dateTo}"></label>
        </div>
        <p class="note" id="mn-offer-label">${label ? `Bestellbar: ${esc(label)}. Maßgeblich ist die Ankunftszeit der Reservierung – außerhalb davon ist der Eintrag ausgegraut.` : 'Immer bestellbar.'}</p>

        <h4>Ernährungsform</h4>
        <div class="segmented small diet-pick">
          <button type="button" data-diet-pick="" class="${it.diet ? '' : 'active'}">keine Angabe</button>
          ${Object.entries(DIETS).map(([k, d]) => `<button type="button" data-diet-pick="${k}" class="${it.diet === k ? 'active' : ''}">${d.icon} ${esc(d.short)}</button>`).join('')}
        </div>
        <h4>Allergene</h4>
        ${checks('allergens', Object.entries(ALLERGENS), it.allergens)}
        <h4>Zusatzstoffe</h4>
        ${checks('additives', Object.entries(ADDITIVES), it.additives)}
        <h4>Kennzeichnung</h4>
        ${checks('tags', allTags(M.work.items).map((t) => [t, tagLabel(t)]), it.tags, (k, v) => esc(v))}
        <div class="ed-toolbar">
          <input id="mn-tag-new" class="grow" maxlength="${MENU_LIMITS.tag}" placeholder="z. B. Regional, Bio" aria-label="Eigene Kennzeichnung">
          <button type="button" class="btn ghost small" data-act="add-tag">Hinzufügen</button>
        </div>
        <p class="muted small">Eigene Kennzeichnungen stehen danach bei allen Gerichten zur Auswahl.</p>
        <label>Brennwert (kcal, optional)<input type="number" data-f="kcal" value="${it.kcal ?? ''}" min="0" max="5000"></label>
        <div class="form-actions">
          <button type="button" class="btn danger small" data-act="delete-item">Löschen</button>
          <span class="grow"></span>
          <button type="button" class="btn ghost small" data-act="duplicate-item">Duplizieren</button>
        </div>
      </div>`;
  }

  function refreshOfferLabel(it) {
    const el = $('#mn-offer-label');
    const label = offerLabel(it);
    if (el) el.innerHTML = label ? `Bestellbar: ${esc(label)}. Maßgeblich ist die Ankunftszeit der Reservierung – außerhalb davon ist der Eintrag ausgegraut.` : 'Immer bestellbar.';
  }

  function changed({ panel: rerenderPanel = false } = {}) {
    renderList();
    if (rerenderPanel) renderPanel();
    updateStatus();
  }

  // ------------------------------------------------------------ Aktionen

  function select(kind, id) {
    M.sel = kind ? { kind, id } : null;
    renderList();
    renderPanel();
  }

  function addCategory() {
    const c = { id: `c-new-${Math.random().toString(36).slice(2, 8)}`, name: uniqueName('Neue Kategorie'), kind: 'food', description: '' };
    M.work.categories.push(c);
    select('cat', c.id);
    updateStatus();
    panel.querySelector('[data-f=name]')?.select();
  }

  function uniqueName(base) {
    const names = new Set(M.work.categories.map((c) => c.name.toLowerCase()));
    if (!names.has(base.toLowerCase())) return base;
    for (let i = 2; ; i++) if (!names.has(`${base} ${i}`.toLowerCase())) return `${base} ${i}`;
  }

  function addItem(categoryId) {
    const it = emptyItem(categoryId);
    // Nach dem letzten Eintrag der Kategorie einfügen
    const lastIdx = M.work.items.map((i) => i.categoryId).lastIndexOf(categoryId);
    M.work.items.splice(lastIdx + 1, 0, it);
    M.q = '';
    $('#mn-q').value = '';
    select('item', it.id);
    updateStatus();
    panel.querySelector('[data-f=name]')?.focus();
  }

  function moveItem(id, dir) {
    const it = item(id);
    const same = M.work.items.filter((i) => i.categoryId === it.categoryId);
    const other = same[same.indexOf(it) + dir];
    if (!other) return;
    const a = M.work.items.indexOf(it);
    const b = M.work.items.indexOf(other);
    [M.work.items[a], M.work.items[b]] = [M.work.items[b], M.work.items[a]];
    changed();
  }

  function moveCat(id, dir) {
    const cs = M.work.categories;
    const i = cs.findIndex((c) => c.id === id);
    const j = i + dir;
    if (j < 0 || j >= cs.length) return;
    [cs[i], cs[j]] = [cs[j], cs[i]];
    changed();
  }

  async function save() {
    if (!isDirty()) return;
    try {
      validateMenu(M.work); // gleiche Prüfung wie auf dem Server, für schnelle Rückmeldung
    } catch (err) {
      ctx.toast(err.message, 'error', 7000);
      return;
    }
    const btn = $('#mn-save');
    btn.disabled = true;
    btn.textContent = 'Speichert …';
    try {
      const { menu } = await ctx.call('/api/admin/menu', { method: 'PUT', body: { menu: M.work } });
      setSaved(menu);
      ctx.onSaved(menu);
      ctx.toast('Speisekarte gespeichert – Gäste sehen sie jetzt im Buchungsdialog.');
    } catch (err) {
      ctx.toast(err.message, 'error', 8000);
    } finally {
      btn.textContent = 'Speichern';
      changed({ panel: true });
    }
  }

  // ------------------------------------------------------------ Events

  list.addEventListener('click', (e) => {
    const mi = e.target.closest('[data-move-item]');
    if (mi) {
      const [id, d] = mi.dataset.moveItem.split(':');
      return moveItem(id, Number(d));
    }
    const mc = e.target.closest('[data-move-cat]');
    if (mc) {
      const [id, d] = mc.dataset.moveCat.split(':');
      return moveCat(id, Number(d));
    }
    const add = e.target.closest('[data-add-item]');
    if (add) return addItem(add.dataset.addItem);
    const pick = e.target.closest('[data-pick]');
    if (pick) {
      const [kind, ...rest] = pick.dataset.pick.split(':');
      select(kind, rest.join(':'));
    }
  });

  panel.addEventListener('input', (e) => {
    const it = selected();
    const el = e.target;
    if (!it) return;
    if (el.dataset.f) {
      const f = el.dataset.f;
      if (f === 'price') {
        const p = parsePrice(el.value);
        if (p === null) return;
        it.price = p;
      } else if (f === 'kcal') it.kcal = el.value === '' ? null : Math.max(0, Math.round(Number(el.value)) || 0);
      else if (f === 'soldOut') it.soldOut = el.checked;
      else it[f] = el.value;
      if (f === 'name') panel.querySelector('.panel-head h3').textContent = el.value || (M.sel.kind === 'item' ? 'Neuer Eintrag' : 'Kategorie');
    } else if (el.dataset.offer) {
      it.offer[el.dataset.offer] = el.value;
      refreshOfferLabel(it);
    } else if (el.dataset.day) {
      const d = Number(el.dataset.day);
      it.offer.days = el.checked ? [...it.offer.days, d].sort() : it.offer.days.filter((x) => x !== d);
      el.closest('label').classList.toggle('on', el.checked);
      refreshOfferLabel(it);
    } else if (el.dataset.list) {
      const key = el.dataset.list;
      it[key] = [...panel.querySelectorAll(`[data-list="${key}"]:checked`)].map((x) => x.value);
    } else return;
    changed();
  });
  panel.addEventListener('change', (e) => {
    if (e.target.dataset.f === 'price') e.target.value = priceInput(selected()?.price || 0);
    if (e.target.dataset.f === 'categoryId' || e.target.dataset.f === 'kind') renderPanel();
  });
  // Eigene Kennzeichnung: gleiche Schreibweise (auch feste Kennzeichnungen) wiederverwenden statt Dubletten anlegen
  function addTag(it) {
    const input = panel.querySelector('#mn-tag-new');
    const name = input.value.trim().replace(/\s+/g, ' ');
    if (!name) return input.focus();
    const norm = (t) => tagLabel(t).replace(/^\S+\s/, '').toLowerCase();
    const tag = allTags(M.work.items).find((t) => norm(t) === name.toLowerCase() || t.toLowerCase() === name.toLowerCase()) || name;
    if (!it.tags.includes(tag)) {
      if (it.tags.length >= MENU_LIMITS.tags) return ctx.toast(`Höchstens ${MENU_LIMITS.tags} Kennzeichnungen pro Gericht.`, 'error');
      it.tags.push(tag);
      changed();
    }
    renderPanel();
    panel.querySelector('#mn-tag-new')?.focus();
  }
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.id === 'mn-tag-new') {
      e.preventDefault();
      addTag(selected());
    }
  });
  panel.addEventListener('click', (e) => {
    const it = selected();
    const diet = e.target.closest('[data-diet-pick]');
    if (diet && it) {
      it.diet = diet.dataset.dietPick;
      return changed({ panel: true });
    }
    const pre = e.target.closest('[data-offer-preset]');
    if (pre && it) {
      it.offer = OFFER_PRESETS[pre.dataset.offerPreset].offer();
      return changed({ panel: true });
    }
    const add = e.target.closest('[data-add-item]');
    if (add) return addItem(add.dataset.addItem);
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') select(null);
    else if (act === 'add-tag' && it) addTag(it);
    else if (act === 'delete-item' && it) {
      if (it.name && !confirm(`„${it.name}“ von der Karte löschen? (Bestehende Vorbestellungen bleiben erhalten.)`)) return;
      M.work.items = M.work.items.filter((x) => x.id !== it.id);
      select(null);
      updateStatus();
    } else if (act === 'duplicate-item' && it) {
      const c = clone(it);
      c.id = `m-new-${Math.random().toString(36).slice(2, 8)}`;
      c.name = `${it.name} (Kopie)`.slice(0, 80);
      M.work.items.splice(M.work.items.indexOf(it) + 1, 0, c);
      select('item', c.id);
      updateStatus();
    } else if (act === 'delete-cat' && it) {
      const n = M.work.items.filter((i) => i.categoryId === it.id).length;
      if (!confirm(`Kategorie „${it.name}“${n ? ` mit ${n} Einträgen` : ''} löschen?`)) return;
      M.work.categories = M.work.categories.filter((c) => c.id !== it.id);
      M.work.items = M.work.items.filter((i) => i.categoryId !== it.id);
      select(null);
      updateStatus();
    }
  });

  $('#mn-add-cat').addEventListener('click', addCategory);
  $('#mn-save').addEventListener('click', save);
  $('#mn-discard').addEventListener('click', () => {
    if (!isDirty() || !confirm('Alle ungespeicherten Änderungen an der Speisekarte verwerfen?')) return;
    setSaved(M.saved);
    changed({ panel: true });
  });
  $('#mn-q').addEventListener('input', (e) => {
    M.q = e.target.value.trim();
    renderList();
  });
  document.addEventListener('keydown', (e) => {
    if ($('#tab-menu').hidden) return;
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
      if (!M.work || !isDirty()) setSaved((await ctx.api('/api/menu')).menu);
      changed({ panel: true });
    },
    discardSilently() {
      if (M.saved) setSaved(M.saved);
    },
  };
}
