// Design-Editor im Admin-Tool: Firmenidentität des Buchungs-Plugins anpassen
// (Logo, Farben, Tischfarben je Zustand, Grundriss, Schrift, Formen, Texte) mit Live-Vorschau.

import { esc, backendMode, withTenant } from './util.js';
import { svgEl, drawTable } from './floorplan.js';
import {
  THEME_DEFAULTS, THEME_PRESETS, TABLE_STATES, FONTS, LOGO_MAX,
  normalizeTheme, presetTheme, applyTheme, contrast, clone,
} from './theme.js';

const $ = (s) => document.querySelector(s);
const get = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);
function set(obj, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((o, k) => o[k], obj)[last] = value;
}

const DEVICES = { desktop: { w: 1280, h: 900, name: 'Desktop' }, tablet: { w: 820, h: 1000, name: 'Tablet' }, mobile: { w: 390, h: 780, name: 'Smartphone' } };

// Formularaufbau: [Pfad, Beschriftung, Typ, Optionen]
const PAGE_COLORS = [
  ['colors.primary', 'Hauptfarbe (Buttons, Auswahl)'],
  ['colors.primaryText', 'Schrift auf Hauptfarbe'],
  ['colors.header', 'Kopfzeile'],
  ['colors.header2', 'Kopfzeile Verlauf (gleich = einfarbig)'],
  ['colors.headerText', 'Schrift in der Kopfzeile'],
  ['colors.background', 'Seitenhintergrund'],
  ['colors.card', 'Karten & Dialoge'],
  ['colors.text', 'Text'],
  ['colors.muted', 'Nebentext'],
  ['colors.line', 'Linien & Rahmen'],
];
const PLAN_COLORS = [
  ['plan.floor', 'Boden (Innenräume)'],
  ['plan.wall', 'Wände'],
  ['plan.terrace', 'Außenbereich'],
  ['plan.terraceLine', 'Außenbereich Begrenzung'],
  ['plan.service', 'Küche / Service'],
  ['plan.bar', 'Theke'],
  ['plan.window', 'Fenster'],
  ['plan.label', 'Raumbeschriftung'],
];
const TABLE_COLOR_FIELDS = [
  ['fill', 'Tischplatte'],
  ['stroke', 'Rand'],
  ['chair', 'Stühle'],
  ['text', 'Schrift'],
];
const TEXT_FIELDS = [
  ['texts.planTitle', 'Überschrift Sitzplan'],
  ['texts.free', 'Legende „Frei“'],
  ['texts.soon', 'Legende „Bald reserviert“'],
  ['texts.busy', 'Legende „Reserviert“'],
  ['texts.selected', 'Legende „Ausgewählt“'],
  ['texts.dim', 'Legende „Zu wenig Plätze“'],
  ['texts.bookButton', 'Button „Reservieren“'],
  ['texts.confirmTitle', 'Titel der Bestätigung'],
  ['texts.planHint', 'Hinweis unter dem Sitzplan', 'textarea'],
];
// Farbpaare, deren Kontrast geprüft wird: [Vordergrund, Hintergrund, Beschreibung]
const CONTRAST_CHECKS = [
  ['colors.primaryText', 'colors.primary', 'Schrift auf Hauptfarbe'],
  ['colors.headerText', 'colors.header', 'Schrift in der Kopfzeile'],
  ['colors.text', 'colors.card', 'Text auf Karten'],
  ['colors.text', 'colors.background', 'Text auf Seitenhintergrund'],
  ['tables.free.text', 'tables.free.fill', 'Schrift auf freien Tischen'],
  ['tables.soon.text', 'tables.soon.fill', 'Schrift auf „bald reservierten“ Tischen'],
  ['tables.busy.text', 'tables.busy.fill', 'Schrift auf reservierten Tischen'],
];

/**
 * @param {{api:Function, call:Function, toast:(msg:string,type?:string,ms?:number)=>void, onSaved:(theme:object)=>void}} ctx
 */
export function createDesignEditor(ctx) {
  const form = $('#ds-form');
  const frame = $('#ds-frame');
  const D = {
    saved: null,
    work: null,
    savedJson: '',
    device: 'desktop',
    view: 'plan',
    sampleShape: 'round',
    frameReady: false,
    pending: false,
  };

  const isDirty = () => !!D.work && JSON.stringify(D.work) !== D.savedJson;

  // ------------------------------------------------------------ Formular

  function colorField(path, label) {
    const v = get(D.work, path);
    return `<label class="color-field"><span>${esc(label)}</span>
      <span class="color-input"><input type="color" data-k="${path}" value="${v}" aria-label="${esc(label)}">
      <input type="text" data-k="${path}" value="${v}" maxlength="7" spellcheck="false" aria-label="${esc(label)} (Hex)"></span></label>`;
  }
  const range = (path, label, min, max, unit = '') =>
    `<label class="range-field"><span>${esc(label)} <output>${get(D.work, path)}${unit}</output></span>
      <input type="range" data-k="${path}" min="${min}" max="${max}" value="${get(D.work, path)}" data-unit="${unit}"></label>`;
  const check = (path, label) => `<label class="check"><input type="checkbox" data-k="${path}" ${get(D.work, path) ? 'checked' : ''}> ${esc(label)}</label>`;

  function presetCards() {
    return Object.entries(THEME_PRESETS)
      .map(([key, p]) => {
        const t = presetTheme(key, D.work);
        const sw = [t.colors.header, t.colors.primary, t.tables.free.fill, t.tables.busy.fill, t.colors.background]
          .map((c) => `<i style="background:${c}"></i>`)
          .join('');
        return `<button type="button" class="preset" data-preset="${key}" style="font-family:${esc(FONTS[t.font].css)}">
          <span class="preset-sw">${sw}</span><span>${esc(p.name)}</span></button>`;
      })
      .join('');
  }

  function tableStateGroup(state) {
    const meta = TABLE_STATES[state];
    const soon = state === 'soon';
    const off = soon && !D.work.tables.soon.enabled;
    return `<fieldset class="state-group ${off ? 'off' : ''}">
      <legend><i class="sw" data-sw="${state}"></i>${esc(meta.name)}</legend>
      <p class="muted small">${esc(meta.hint)}</p>
      ${soon ? `${check('tables.soon.enabled', 'Zustand „Bald reserviert“ verwenden')}
        ${range('tables.soon.minutes', 'Zeitraum vor Reservierungsbeginn', 15, 240, ' Min.')}` : ''}
      <div class="color-grid">${TABLE_COLOR_FIELDS.map(([k, l]) => colorField(`tables.${state}.${k}`, l)).join('')}</div>
    </fieldset>`;
  }

  function renderForm() {
    const w = D.work;
    form.innerHTML = `
      <details open><summary>Vorlagen</summary>
        <p class="muted small">Ein fertiges Design als Ausgangspunkt – Name, Logo und Texte bleiben erhalten.</p>
        <div class="presets">${presetCards()}</div>
      </details>

      <details open><summary>Marke</summary>
        <div class="m-form">
          <label>Name des Restaurants<input data-k="brand.name" value="${esc(w.brand.name)}" maxlength="60"></label>
          <label>Zusatz / Slogan (optional)<input data-k="brand.tagline" value="${esc(w.brand.tagline)}" maxlength="80" placeholder="z. B. Bistro · Weinbar · Seit 1998"></label>
          <div class="field">
            <span>Logo</span>
            <div class="logo-row">
              <div class="logo-preview" style="background:linear-gradient(90deg, ${w.colors.header}, ${w.colors.header2})">
                ${w.brand.logo ? `<img src="${esc(w.brand.logo)}" alt="Logo">` : `<span style="color:${w.colors.headerText}">◎ ${esc(w.brand.name)}</span>`}
              </div>
              <label class="btn ghost small file-btn">Bild wählen …<input type="file" id="ds-logo" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden></label>
              ${w.brand.logo ? '<button type="button" class="btn ghost small" data-act="logo-remove">Entfernen</button>' : ''}
            </div>
            <small class="muted">PNG, JPEG, WebP oder SVG. Wird automatisch verkleinert; ohne Logo erscheint der Name.</small>
          </div>
          ${check('brand.showPoweredBy', 'Hinweis „Reservierung über tableturn“ anzeigen')}
        </div>
      </details>

      <details open><summary>Tische &amp; Zustände</summary>
        <p class="muted small">Farben je Zustand – z. B. statt Grün/Rot die Hausfarben oder eine farbenblind-freundliche Kombination. Die Tisch-Vorschau rechts zeigt alle Zustände.</p>
        ${tableStateGroup('free')}
        ${tableStateGroup('soon')}
        ${tableStateGroup('busy')}
        <fieldset class="state-group">
          <legend><i class="sw" data-sw="selected"></i>Ausgewählt</legend>
          <div class="color-grid">${colorField('tables.selected.stroke', 'Rahmenfarbe')}</div>
          ${range('tables.selected.width', 'Rahmenbreite', 2, 10, ' px')}
        </fieldset>
        <fieldset class="state-group">
          <legend><i class="sw" data-sw="dim"></i>Zu wenig Plätze</legend>
          <p class="muted small">Tische, an denen nicht genug Plätze für die gewählte Personenzahl sind.</p>
          ${range('tables.dim.opacity', 'Deckkraft', 10, 100, ' %')}
          ${check('tables.dim.grayscale', 'Zusätzlich ausgrauen (Schwarz-Weiß)')}
        </fieldset>
        <fieldset class="state-group">
          <legend>Allgemein</legend>
          ${check('tables.chairs', 'Stühle anzeigen')}
          ${range('tables.radius', 'Ecken eckiger Tische', 0, 30, ' px')}
        </fieldset>
      </details>

      <details><summary>Farben der Seite</summary>
        <div class="color-grid">${PAGE_COLORS.map(([k, l]) => colorField(k, l)).join('')}</div>
      </details>

      <details><summary>Grundriss</summary>
        <div class="color-grid">${PLAN_COLORS.map(([k, l]) => colorField(k, l)).join('')}</div>
      </details>

      <details><summary>Schrift &amp; Formen</summary>
        <div class="m-form">
          <label>Schriftart<select data-k="font">
            ${Object.entries(FONTS).map(([k, f]) => `<option value="${k}" ${k === w.font ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}
          </select></label>
          <p class="font-sample" style="font-family:${esc(FONTS[w.font].css)}">${esc(w.brand.name)} – Tisch reservieren 0123456789</p>
          ${range('radius', 'Ecken von Karten & Dialogen', 0, 28, ' px')}
          ${range('buttonRadius', 'Ecken von Buttons & Feldern', 0, 99, ' px')}
        </div>
      </details>

      <details><summary>Texte</summary>
        <div class="m-form">
          ${TEXT_FIELDS.map(([k, l, type]) =>
            type === 'textarea'
              ? `<label>${esc(l)}<textarea data-k="${k}" rows="2" maxlength="200">${esc(get(w, k))}</textarea></label>`
              : `<label>${esc(l)}<input data-k="${k}" value="${esc(get(w, k))}" maxlength="40"></label>`
          ).join('')}
        </div>
      </details>`;
  }

  // ------------------------------------------------------------ Vorschau

  /** Alle Tischzustände nebeneinander – zeigt sofort, wie ein Tisch im Plugin aussieht. */
  function renderTablePreview() {
    const box = $('#ds-tables');
    const svg = box.querySelector('svg');
    applyTheme(D.work, box);
    svg.innerHTML = '';
    svg.setAttribute('viewBox', '0 0 800 200');
    const decor = svgEl('g', { class: 'decor' }, svg);
    svgEl('rect', { x: 3, y: 3, width: 794, height: 194, rx: 6, class: 'wall' }, decor);
    const shape = D.sampleShape;
    const base =
      shape === 'round'
        ? { shape: 'round', w: 70, h: 70, seats: 4 }
        : shape === 'rect'
          ? { shape: 'rect', w: 100, h: 60, seats: 6 }
          : { shape: 'L', w: 100, h: 92, arm: 42, rot: 0, seats: 5 }; // passt samt Stühlen in die 160er-Spalten
    const T = D.work.texts;
    const items = [
      ['free', { status: 'free' }, T.free],
      ['soon', { status: 'soon' }, D.work.tables.soon.enabled ? T.soon : `${T.soon} (aus)`],
      ['busy', { status: 'busy' }, T.busy],
      ['selected', { status: 'free', selected: true }, T.selected],
      ['dim', { status: 'free', dim: true }, T.dim],
    ];
    items.forEach(([key, st, caption], i) => {
      const cx = 80 + i * 160;
      const g = drawTable(svg, { ...base, id: `p-${key}`, name: `T${i + 1}`, x: cx, y: 88 }, st);
      g.removeAttribute('tabindex');
      g.removeAttribute('role');
      if (key === 'soon' && !D.work.tables.soon.enabled) g.style.opacity = 0.35;
      const tx = svgEl('text', { x: cx, y: 182, class: 'label' }, decor);
      tx.textContent = caption;
    });
    // Farbpunkte in den Überschriften der Zustände
    const tb = D.work.tables;
    for (const sw of form.querySelectorAll('[data-sw]')) {
      const k = sw.dataset.sw;
      sw.style.cssText =
        k === 'selected'
          ? `background:${D.work.colors.card};border:3px solid ${tb.selected.stroke}`
          : k === 'dim'
            ? `background:${tb.free.fill};opacity:${tb.dim.opacity / 100};${tb.dim.grayscale ? 'filter:grayscale(1)' : ''}`
            : `background:${tb[k].fill}`;
    }
    renderWarnings();
  }

  function renderWarnings() {
    const w = D.work;
    const out = [];
    for (const [fg, bg, label] of CONTRAST_CHECKS) {
      if (fg.startsWith('tables.soon') && !w.tables.soon.enabled) continue;
      const c = contrast(get(w, fg), get(w, bg));
      if (c < 3) out.push(`${label}: Kontrast nur ${c.toFixed(1)} : 1 – schwer lesbar (empfohlen ≥ 4,5 : 1).`);
    }
    const fb = contrast(w.tables.free.fill, w.tables.busy.fill);
    if (fb < 1.4 && w.tables.free.fill !== w.tables.busy.fill) {
      out.push('„Frei“ und „Reserviert“ sind sich in der Helligkeit sehr ähnlich – für farbenblinde Gäste kaum unterscheidbar. Tipp: Vorlage „Farbenblind-freundlich“.');
    } else if (w.tables.free.fill === w.tables.busy.fill) out.push('„Frei“ und „Reserviert“ haben dieselbe Farbe.');
    const box = $('#ds-warnings');
    box.hidden = !out.length;
    box.innerHTML = out.map((m) => `<li>⚠ ${esc(m)}</li>`).join('');
  }

  function postTheme() {
    if (!D.frameReady || !frame.contentWindow) return;
    frame.contentWindow.postMessage({ type: 'tableturn-theme', theme: D.work }, location.origin);
  }

  // Vorschau höchstens einmal pro Frame aktualisieren (Farbwähler feuert sehr oft)
  function schedulePreview() {
    if (D.pending) return;
    D.pending = true;
    requestAnimationFrame(() => {
      D.pending = false;
      renderTablePreview();
      postTheme();
    });
  }

  async function loadFrame() {
    D.frameReady = false;
    const demo = (await backendMode()) === 'demo';
    frame.src = withTenant(`index.html?preview${demo ? '&demo' : ''}`);
  }

  function fitFrame() {
    const wrap = $('#ds-frame-wrap');
    const dev = DEVICES[D.device];
    const scale = Math.min(1, wrap.clientWidth / dev.w);
    frame.style.width = `${dev.w}px`;
    frame.style.height = `${dev.h}px`;
    frame.style.transform = `scale(${scale})`;
    frame.style.left = `${Math.max(0, (wrap.clientWidth - dev.w * scale) / 2)}px`; // schmale Geräte mittig
    wrap.style.height = `${dev.h * scale}px`;
    $('#ds-scale').textContent = `${dev.name} · ${dev.w} px · ${Math.round(scale * 100)} %`;
  }

  function updateStatus() {
    const dirty = isDirty();
    const st = $('#ds-status');
    st.textContent = dirty ? '● Nicht gespeichert' : '✓ Gespeichert';
    st.classList.toggle('dirty', dirty);
    $('#ds-save').disabled = !dirty;
    $('#ds-discard').disabled = !dirty;
    $('#tab-design-dirty').hidden = !dirty;
  }

  function changed({ rerender = false } = {}) {
    if (rerender) renderForm();
    schedulePreview();
    updateStatus();
  }

  // ------------------------------------------------------------ Eingaben

  function onInput(el) {
    const path = el.dataset.k;
    let v;
    if (el.type === 'checkbox') v = el.checked;
    else if (el.type === 'range') {
      v = Number(el.value);
      const out = el.closest('label').querySelector('output');
      if (out) out.textContent = `${v}${el.dataset.unit || ''}`;
    } else v = el.value;

    if (el.type === 'color' || (el.type === 'text' && el.closest('.color-input'))) {
      if (!/^#[0-9a-f]{6}$/i.test(v)) return; // unvollständige Hex-Eingabe abwarten
      v = v.toLowerCase();
      // Farbwähler und Hex-Feld synchron halten
      for (const other of form.querySelectorAll(`[data-k="${path}"]`)) if (other !== el) other.value = v;
    }
    set(D.work, path, v);
    changed();
  }

  form.addEventListener('input', (e) => {
    if (e.target.matches('[data-k]')) onInput(e.target);
  });
  form.addEventListener('change', (e) => {
    const el = e.target;
    if (el.id === 'ds-logo') return uploadLogo(el.files[0]);
    if (!el.matches('[data-k]')) return;
    // Ungültige Hex-Eingabe zurücksetzen
    if (el.type === 'text' && el.closest('.color-input')) el.value = get(D.work, el.dataset.k);
    // Abhängige Teile neu aufbauen (Schriftprobe, Logo-Vorschau, ausgegraute Gruppe)
    if (['font', 'brand.name', 'tables.soon.enabled'].includes(el.dataset.k) || el.dataset.k.startsWith('colors.header')) {
      const open = [...form.querySelectorAll('details')].map((d) => d.open);
      renderForm();
      form.querySelectorAll('details').forEach((d, i) => (d.open = open[i]));
    }
  });
  form.addEventListener('click', (e) => {
    const p = e.target.closest('[data-preset]');
    if (p) {
      D.work = presetTheme(p.dataset.preset, D.work);
      changed({ rerender: true });
      ctx.toast(`Vorlage „${THEME_PRESETS[p.dataset.preset].name}“ übernommen – noch nicht gespeichert.`);
      return;
    }
    if (e.target.closest('[data-act="logo-remove"]')) {
      D.work.brand.logo = '';
      changed({ rerender: true });
    }
  });

  /** Logo verkleinern (max. 480 × 160 px) und als Daten-URL speichern. */
  async function uploadLogo(file) {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)) {
      ctx.toast('Bitte ein PNG-, JPEG-, WebP- oder SVG-Bild wählen.', 'error');
      return;
    }
    try {
      const url = URL.createObjectURL(file);
      const img = new Image();
      await new Promise((ok, fail) => {
        img.onload = ok;
        img.onerror = () => fail(new Error('Bild konnte nicht gelesen werden.'));
        img.src = url;
      });
      URL.revokeObjectURL(url);
      const w0 = img.naturalWidth || 480;
      const h0 = img.naturalHeight || 160;
      const k = Math.min(1, 480 / w0, 160 / h0);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w0 * k));
      canvas.height = Math.max(1, Math.round(h0 * k));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      let data = canvas.toDataURL('image/png');
      if (data.length > LOGO_MAX) data = canvas.toDataURL('image/webp', 0.85);
      if (!data.startsWith('data:image/webp') && data.length > LOGO_MAX) data = canvas.toDataURL('image/jpeg', 0.85);
      if (data.length > LOGO_MAX) throw new Error('Das Logo ist auch verkleinert zu groß.');
      D.work.brand.logo = data;
      changed({ rerender: true });
    } catch (err) {
      ctx.toast(err.message, 'error');
    }
  }

  // ------------------------------------------------------------ Speichern & Co.

  async function save() {
    if (!isDirty()) return;
    let theme;
    try {
      theme = normalizeTheme(D.work);
    } catch (err) {
      ctx.toast(err.message, 'error', 7000);
      return;
    }
    const btn = $('#ds-save');
    btn.disabled = true;
    btn.textContent = 'Speichert …';
    try {
      const res = await ctx.call('/api/admin/theme', { method: 'PUT', body: { theme } });
      setSaved(res.theme);
      ctx.onSaved(res.theme);
      ctx.toast('Design gespeichert – das Buchungs-Plugin zeigt jetzt das neue Erscheinungsbild.');
    } catch (err) {
      ctx.toast(err.message, 'error', 8000);
    } finally {
      btn.textContent = 'Speichern';
      updateStatus();
    }
  }

  function setSaved(theme) {
    D.saved = theme;
    D.work = clone(theme);
    D.savedJson = JSON.stringify(D.work);
    renderForm();
    schedulePreview();
    updateStatus();
  }

  function exportTheme() {
    const blob = new Blob([JSON.stringify(D.work, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'tableturn-design.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function importTheme(file) {
    if (!file) return;
    try {
      D.work = normalizeTheme(JSON.parse(await file.text()));
      changed({ rerender: true });
      ctx.toast('Design importiert – zum Übernehmen „Speichern“ klicken.');
    } catch (err) {
      ctx.toast(`Import fehlgeschlagen: ${err.message}`, 'error', 7000);
    }
  }

  $('#ds-save').addEventListener('click', save);
  $('#ds-discard').addEventListener('click', () => {
    if (isDirty() && confirm('Alle ungespeicherten Änderungen am Design verwerfen?')) setSaved(D.saved);
  });
  $('#ds-reset').addEventListener('click', () => {
    if (!confirm('Alle Farben, Formen und Texte auf den Standard zurücksetzen? (Name und Logo bleiben erhalten)')) return;
    D.work = presetTheme('standard', { ...D.work, texts: THEME_DEFAULTS.texts });
    changed({ rerender: true });
  });
  $('#ds-export').addEventListener('click', exportTheme);
  $('#ds-import').addEventListener('change', (e) => {
    importTheme(e.target.files[0]);
    e.target.value = '';
  });

  $('#ds-views').addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (!b) return;
    D.view = b.dataset.view;
    for (const x of document.querySelectorAll('#ds-views [data-view]')) x.classList.toggle('active', x === b);
    frame.contentWindow?.postMessage({ type: 'tableturn-view', view: D.view }, location.origin);
  });
  $('#ds-devices').addEventListener('click', (e) => {
    const b = e.target.closest('[data-device]');
    if (!b) return;
    D.device = b.dataset.device;
    for (const x of document.querySelectorAll('#ds-devices [data-device]')) x.classList.toggle('active', x === b);
    fitFrame();
  });
  $('#ds-shapes').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sample]');
    if (!b) return;
    D.sampleShape = b.dataset.sample;
    for (const x of document.querySelectorAll('#ds-shapes [data-sample]')) x.classList.toggle('active', x === b);
    renderTablePreview();
  });

  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.source !== frame.contentWindow) return;
    if (e.data?.type === 'tableturn-preview-ready') {
      D.frameReady = true;
      postTheme();
      if (D.view !== 'plan') frame.contentWindow.postMessage({ type: 'tableturn-view', view: D.view }, location.origin);
    }
  });
  window.addEventListener('resize', () => {
    if (!$('#tab-design').hidden) fitFrame();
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
      if (!D.work || !isDirty()) setSaved((await ctx.api('/api/theme')).theme);
      if (!frame.src) await loadFrame();
      fitFrame();
      renderTablePreview();
    },
    discardSilently() {
      if (D.saved) setSaved(D.saved);
    },
  };
}
