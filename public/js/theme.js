// Design / Firmenidentität des Buchungs-Plugins.
// Reine Daten + Validierung (für Server und Demo-Modus) sowie applyTheme() für den Browser.

export const FONTS = {
  system: { name: 'System (modern)', css: 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif' },
  humanist: { name: 'Humanistisch', css: '"Gill Sans", "Gill Sans MT", Seravek, "Trebuchet MS", Calibri, sans-serif' },
  rounded: { name: 'Abgerundet', css: 'ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", Quicksand, "Arial Rounded MT Bold", Calibri, sans-serif' },
  serif: { name: 'Klassisch (Serif)', css: 'Georgia, Cambria, "Times New Roman", Times, serif' },
  elegant: { name: 'Elegant (Didone)', css: 'Didot, "Bodoni MT", "Book Antiqua", Palatino, "Palatino Linotype", Georgia, serif' },
  slab: { name: 'Bistro (Slab)', css: 'Rockwell, "Roboto Slab", "Courier Bold", Georgia, serif' },
  mono: { name: 'Technisch (Mono)', css: 'ui-monospace, "Cascadia Code", Menlo, Consolas, monospace' },
};

// Tischzustände, für die eigene Farben festgelegt werden können
export const TABLE_STATES = {
  free: { name: 'Frei', hint: 'Tisch ist zur gewählten Zeit frei.' },
  soon: { name: 'Bald reserviert', hint: 'Jetzt noch frei, aber eine Reservierung beginnt in Kürze.' },
  busy: { name: 'Reserviert', hint: 'Tisch ist zur gewählten Zeit belegt.' },
};

export const THEME_DEFAULTS = {
  brand: {
    name: 'Restaurant „Zur Demo“',
    tagline: '',
    logo: '', // Daten-URL (PNG/JPEG/WebP) – leer = Symbol + Name
    showPoweredBy: true,
  },
  colors: {
    primary: '#1e6bff', // Buttons, Auswahl, Links
    primaryText: '#ffffff',
    header: '#0b1f3a',
    header2: '#13315c', // Verlauf (gleich wie header = einfarbig)
    headerText: '#ffffff',
    background: '#f2f4f8',
    card: '#ffffff',
    text: '#1b2433',
    muted: '#6b7486',
    line: '#e1e5ec',
  },
  tables: {
    free: { fill: '#22a55a', stroke: '#17834a', chair: '#c4ecd3', text: '#ffffff' },
    soon: { fill: '#f0a020', stroke: '#c27c0e', chair: '#fbe3b5', text: '#ffffff', enabled: false, minutes: 60 },
    busy: { fill: '#e0453a', stroke: '#ad2c23', chair: '#f6c7c3', text: '#ffffff' },
    selected: { stroke: '#1e6bff', width: 6 },
    dim: { opacity: 30, grayscale: false }, // zu wenig Plätze
    chairs: true,
    radius: 8, // Ecken eckiger Tische
  },
  plan: {
    floor: '#faf7f1',
    wall: '#2b3445',
    terrace: '#eef6ea',
    terraceLine: '#8bb07a',
    service: '#e6e9ee',
    bar: '#8a5a3b',
    window: '#72bdf5',
    label: '#8a93a5',
  },
  font: 'system',
  radius: 14, // Karten
  buttonRadius: 9,
  texts: {
    planTitle: 'Sitzplan',
    free: 'Frei',
    soon: 'Bald reserviert',
    busy: 'Reserviert',
    selected: 'Ausgewählt',
    dim: 'Zu wenig Plätze',
    planHint: 'Klicken Sie auf einen Tisch, um seine Belegung zu sehen und ihn zu reservieren – auch für spätere Tage.',
    bookButton: 'Verbindlich reservieren',
    confirmTitle: 'Reservierungsbestätigung',
  },
};

// Fertige Designs als Ausgangspunkt (Marke/Logo bleiben erhalten)
export const THEME_PRESETS = {
  standard: { name: 'Standard', theme: {} },
  bistro: {
    name: 'Bistro (warm)',
    theme: {
      colors: { primary: '#b5532a', header: '#3b2418', header2: '#5a3624', background: '#f6efe6', card: '#fffaf3', text: '#2e211a', muted: '#7d6a5c', line: '#eadccb' },
      tables: {
        free: { fill: '#6b8f3c', stroke: '#4f6d2a', chair: '#d6e3c1', text: '#ffffff' },
        busy: { fill: '#a33b2c', stroke: '#7a2a1f', chair: '#eac3bb', text: '#ffffff' },
        selected: { stroke: '#e0902b', width: 6 },
        radius: 4,
      },
      plan: { floor: '#fbf4ea', wall: '#4a3226', terrace: '#eef1e1', terraceLine: '#9aa86f', service: '#eadfd2', bar: '#5a3624', label: '#9b8676' },
      font: 'slab',
      radius: 8,
      buttonRadius: 6,
    },
  },
  elegant: {
    name: 'Elegant (dunkel)',
    theme: {
      colors: { primary: '#c9a45c', primaryText: '#1a1a1a', header: '#111111', header2: '#111111', headerText: '#f2e6c9', background: '#1c1c1e', card: '#26262a', text: '#f1ede4', muted: '#a8a296', line: '#3a3a40' },
      tables: {
        free: { fill: '#c9a45c', stroke: '#a3813f', chair: '#5b5240', text: '#1a1a1a' },
        soon: { fill: '#8c7a5b', stroke: '#6b5c43', chair: '#4a4237', text: '#ffffff' },
        busy: { fill: '#4a4a50', stroke: '#2e2e33', chair: '#3a3a40', text: '#9a9aa2' },
        selected: { stroke: '#ffffff', width: 5 },
        radius: 2,
      },
      plan: { floor: '#2c2c31', wall: '#c9a45c', terrace: '#25302a', terraceLine: '#6f8b6f', service: '#35353b', bar: '#5a4630', window: '#5f7f99', label: '#8a8577' },
      font: 'elegant',
      radius: 4,
      buttonRadius: 2,
    },
  },
  fresh: {
    name: 'Frisch (minimal)',
    theme: {
      colors: { primary: '#0f9d8a', header: '#ffffff', header2: '#ffffff', headerText: '#12302c', background: '#ffffff', card: '#f7faf9', text: '#12302c', muted: '#5f7470', line: '#dde8e5' },
      tables: {
        free: { fill: '#0f9d8a', stroke: '#0b7a6b', chair: '#bfe7e0', text: '#ffffff' },
        busy: { fill: '#d9dfde', stroke: '#b7c1bf', chair: '#eceff0', text: '#5f7470' },
        selected: { stroke: '#12302c', width: 5 },
        radius: 12,
      },
      plan: { floor: '#ffffff', wall: '#12302c', service: '#eef3f2', bar: '#12302c', label: '#7f9490' },
      font: 'rounded',
      radius: 20,
      buttonRadius: 99,
    },
  },
  accessible: {
    name: 'Farbenblind-freundlich',
    theme: {
      tables: {
        free: { fill: '#1f6fd1', stroke: '#14509c', chair: '#c3dafa', text: '#ffffff' },
        soon: { fill: '#9a7a00', stroke: '#6f5800', chair: '#efe0a6', text: '#ffffff' },
        busy: { fill: '#d55e00', stroke: '#9e4500', chair: '#f6cfb0', text: '#ffffff' },
        selected: { stroke: '#111111', width: 7 },
        dim: { opacity: 35, grayscale: true },
      },
    },
  },
};

// ---------------------------------------------------------------- Hilfen

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
export const clone = (o) => JSON.parse(JSON.stringify(o));

/** Tiefe Zusammenführung: Werte aus src überschreiben base (nur bekannte Struktur). */
export function deepMerge(base, src) {
  const out = clone(base);
  if (!isObj(src)) return out;
  for (const [k, v] of Object.entries(src)) {
    if (!(k in out)) continue;
    out[k] = isObj(out[k]) ? deepMerge(out[k], v) : v;
  }
  return out;
}

// Marke, Texte und das Verhalten von „Bald reserviert“ (an/aus, Minuten) bleiben beim Wechsel erhalten
export const presetTheme = (key, current = THEME_DEFAULTS) =>
  deepMerge(deepMerge(THEME_DEFAULTS, THEME_PRESETS[key]?.theme || {}), {
    brand: current.brand,
    texts: current.texts,
    tables: { soon: { enabled: current.tables.soon.enabled, minutes: current.tables.soon.minutes } },
  });

const HEX_RE = /^#[0-9a-f]{6}$/i;
const LOGO_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
export const LOGO_MAX = 200_000;

/**
 * Prüft und bereinigt ein Design. Unbekannte Felder werden verworfen, fehlende mit Standardwerten ergänzt.
 * Wirft Error mit verständlicher Meldung bei ungültigen Werten.
 */
export function normalizeTheme(input) {
  const t = deepMerge(THEME_DEFAULTS, input);
  const fail = (msg) => {
    throw new Error(msg);
  };
  const walkColors = (obj, path) => {
    for (const [k, v] of Object.entries(obj)) {
      const d = path.reduce((o, p) => o[p], THEME_DEFAULTS)[k];
      if (typeof d === 'string' && d.startsWith('#')) {
        if (typeof v !== 'string' || !HEX_RE.test(v)) fail(`Ungültige Farbe bei „${[...path, k].join('.')}“ (erwartet z. B. #1e6bff).`);
        obj[k] = v.toLowerCase();
      } else if (isObj(v)) walkColors(v, [...path, k]);
    }
  };
  walkColors(t, []);

  const int = (v, min, max, label) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < min || n > max) fail(`Ungültiger Wert für „${label}“ (${min}–${max}).`);
    return Math.round(n);
  };
  const bool = (v) => v === true;
  const text = (v, max) => String(v ?? '').trim().slice(0, max);

  t.brand.name = text(t.brand.name, 60) || THEME_DEFAULTS.brand.name;
  t.brand.tagline = text(t.brand.tagline, 80);
  t.brand.showPoweredBy = bool(t.brand.showPoweredBy);
  if (t.brand.logo) {
    if (typeof t.brand.logo !== 'string' || !LOGO_RE.test(t.brand.logo)) fail('Das Logo muss ein PNG-, JPEG- oder WebP-Bild sein.');
    if (t.brand.logo.length > LOGO_MAX) fail('Das Logo ist zu groß (max. ca. 150 KB).');
  } else t.brand.logo = '';

  t.tables.soon.enabled = bool(t.tables.soon.enabled);
  t.tables.soon.minutes = int(t.tables.soon.minutes, 15, 240, 'Bald reserviert – Minuten');
  t.tables.selected.width = int(t.tables.selected.width, 2, 10, 'Rahmenbreite Auswahl');
  t.tables.dim.opacity = int(t.tables.dim.opacity, 10, 100, 'Deckkraft „Zu wenig Plätze“');
  t.tables.dim.grayscale = bool(t.tables.dim.grayscale);
  t.tables.chairs = t.tables.chairs !== false;
  t.tables.radius = int(t.tables.radius, 0, 30, 'Ecken der Tische');
  if (!FONTS[t.font]) fail('Unbekannte Schriftart.');
  t.radius = int(t.radius, 0, 28, 'Ecken der Karten');
  t.buttonRadius = int(t.buttonRadius, 0, 99, 'Ecken der Buttons');
  for (const k of Object.keys(THEME_DEFAULTS.texts)) {
    t.texts[k] = text(t.texts[k], k === 'planHint' ? 200 : 40) || THEME_DEFAULTS.texts[k];
  }
  return t;
}

// ---------------------------------------------------------------- Kontrast (WCAG)

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** Mischt zwei Hex-Farben (p = Anteil von b, 0..1). */
export function mix(a, b, p) {
  const ch = (h, i) => parseInt(h.slice(i, i + 2), 16);
  return (
    '#' +
    [1, 3, 5]
      .map((i) => Math.round(ch(a, i) * (1 - p) + ch(b, i) * p).toString(16).padStart(2, '0'))
      .join('')
  );
}

// ---------------------------------------------------------------- Anwenden (Browser)

/** CSS-Variablen für ein Design. */
export function themeVars(t) {
  const c = t.colors;
  const T = t.tables;
  const v = {
    '--accent': c.primary,
    '--accent-text': c.primaryText,
    '--accent-hover': mix(c.primary, '#000000', 0.15),
    '--accent-soft': mix(c.primary, c.card, 0.86),
    '--navy': c.header,
    '--navy-2': c.header2,
    '--header-text': c.headerText,
    '--heading': c.text,
    '--bg': c.background,
    '--card': c.card,
    '--field': mix(c.card, c.text, 0.02),
    '--field-line': mix(c.line, c.text, 0.12),
    '--text': c.text,
    '--muted': c.muted,
    '--line': c.line,
    '--radius': `${t.radius}px`,
    '--btn-radius': `${t.buttonRadius}px`,
    '--font': FONTS[t.font].css,
    '--sel': T.selected.stroke,
    '--sel-width': T.selected.width,
    '--dim-opacity': T.dim.opacity / 100,
    '--dim-filter': T.dim.grayscale ? 'grayscale(1)' : 'none',
    '--chair-display': T.chairs ? 'inline' : 'none',
    '--table-radius': `${T.radius}px`,
    '--plan-floor': t.plan.floor,
    '--plan-wall': t.plan.wall,
    '--plan-terrace': t.plan.terrace,
    '--plan-terrace-line': t.plan.terraceLine,
    '--plan-service': t.plan.service,
    '--plan-bar': t.plan.bar,
    '--plan-window': t.plan.window,
    '--plan-label': t.plan.label,
  };
  for (const s of Object.keys(TABLE_STATES)) {
    const x = T[s];
    v[`--${s}`] = x.fill;
    v[`--${s}-dark`] = x.stroke;
    v[`--${s}-soft`] = x.chair;
    v[`--${s}-text`] = x.text;
    v[`--${s}-chair-line`] = mix(x.chair, x.stroke, 0.35);
  }
  return v;
}

/** Design auf ein Element anwenden (Standard: ganze Seite). */
export function applyTheme(theme, el = document.documentElement) {
  for (const [k, val] of Object.entries(themeVars(theme))) el.style.setProperty(k, String(val));
  el.classList.add('themed');
}
