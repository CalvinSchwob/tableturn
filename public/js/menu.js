import { esc } from './util.js';
// Digitale Speisekarte: Stammdaten, Angebotszeiten, Kennzeichnung (Allergene, Zusatzstoffe,
// Ernährungsformen) und Prüfung von Vorbestellungen. Reine Funktionen – genutzt von Server,
// Demo-Modus, Buchungsdialog und Admin-Tool.

// Die 14 Hauptallergene (EU-Lebensmittelinformationsverordnung) mit den üblichen Kennbuchstaben
export const ALLERGENS = {
  A: 'Glutenhaltiges Getreide',
  B: 'Krebstiere',
  C: 'Eier',
  D: 'Fisch',
  E: 'Erdnüsse',
  F: 'Soja',
  G: 'Milch / Laktose',
  H: 'Schalenfrüchte (Nüsse)',
  L: 'Sellerie',
  M: 'Senf',
  N: 'Sesam',
  O: 'Sulfite',
  P: 'Lupinen',
  R: 'Weichtiere',
};

// Kennzeichnungspflichtige Zusatzstoffe
export const ADDITIVES = {
  1: 'mit Farbstoff',
  2: 'mit Konservierungsstoff',
  3: 'mit Antioxidationsmittel',
  4: 'mit Geschmacksverstärker',
  5: 'geschwefelt',
  6: 'geschwärzt',
  7: 'gewachst',
  8: 'mit Phosphat',
  9: 'mit Süßungsmittel',
  10: 'enthält eine Phenylalaninquelle',
  11: 'koffeinhaltig',
  12: 'chininhaltig',
};

// Ernährungsformen als Stufen: vegan ⊂ vegetarisch ⊂ pescetarisch ⊂ alles
export const DIETS = {
  meat: { name: 'Mit Fleisch', short: 'Fleisch', icon: '🍖', level: 0 },
  pescetarian: { name: 'Pescetarisch', short: 'Pescetarisch', icon: '🐟', level: 1 },
  vegetarian: { name: 'Vegetarisch', short: 'Vegetarisch', icon: '🥕', level: 2 },
  vegan: { name: 'Vegan', short: 'Vegan', icon: '🌱', level: 3 },
};

export const TAGS = {
  recommended: '⭐ Empfehlung',
  new: '✨ Neu',
  spicy: '🌶 Scharf',
  homemade: '🏠 Hausgemacht',
  alcohol: '🍷 Alkoholhaltig',
};

const own = (obj, k) => Object.hasOwn(obj, k);

/** Anzeige einer Kennzeichnung: feste (TAGS) oder eigene des Restaurants (Freitext). */
export const tagLabel = (t) => (own(TAGS, t) ? TAGS[t] : `🏷 ${t}`);

/** Alle wählbaren Kennzeichnungen: feste + jede eigene, die mindestens ein Gericht trägt. */
export const allTags = (items) => [...new Set([...Object.keys(TAGS), ...items.flatMap((i) => i.tags || [])])];

export const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']; // Index = Date.getDay()
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]; // Anzeige ab Montag

export const MENU_LIMITS = { categories: 30, items: 400, name: 80, description: 300, maxPrice: 100_000, lines: 40, tag: 30, tags: 12, qty: 50, totalQty: 200, note: 300 };

// ---------------------------------------------------------------- Helfer

const toMin = (s) => {
  const [h, m] = s.split(':').map(Number);
  return h * 60 + m;
};
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const ID_RE = /^[\w-]{1,32}$/;
const rid = (p) => `${p}${Math.random().toString(36).slice(2, 10)}`;
const dShort = (ds) => `${Number(ds.slice(8, 10))}.${Number(ds.slice(5, 7))}.`;

const euro = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
export const formatPrice = (cents) => euro.format((cents || 0) / 100);

/** Wochentage kompakt: [1,2,3,4,5] -> "Mo–Fr", [0,6] -> "Sa, So" */
export function daysLabel(days) {
  if (!days?.length || days.length === 7) return '';
  const idx = WEEK_ORDER.map((d) => days.includes(d));
  const runs = [];
  for (let i = 0; i < 7; i++) {
    if (!idx[i]) continue;
    let j = i;
    while (j + 1 < 7 && idx[j + 1]) j++;
    runs.push(j - i >= 2 ? `${WEEKDAYS[WEEK_ORDER[i]]}–${WEEKDAYS[WEEK_ORDER[j]]}` : WEEK_ORDER.slice(i, j + 1).map((d) => WEEKDAYS[d]).join(', '));
    i = j;
  }
  return runs.join(', ');
}

/** Lesbare Beschreibung des Angebotszeitraums, z. B. "Sa, So · 11:00–14:00 Uhr". Leer = immer. */
export function offerLabel(item) {
  const o = item.offer || {};
  const parts = [];
  if (o.dateFrom && o.dateFrom === o.dateTo) parts.push(`nur am ${dShort(o.dateFrom)}`);
  else {
    if (o.dateFrom) parts.push(`ab ${dShort(o.dateFrom)}`);
    if (o.dateTo) parts.push(`bis ${dShort(o.dateTo)}`);
  }
  const d = daysLabel(o.days);
  if (d) parts.push(d);
  if (o.from || o.to) parts.push(`${o.from || '00:00'}–${o.to || '24:00'} Uhr`);
  return parts.join(' · ');
}

/**
 * Wird das Gericht zum Termin (Datum + Ankunftszeit der Buchung) angeboten?
 * @returns {{ok:boolean, reason:string}}
 */
export function offerStatus(item, date, start) {
  if (item.soldOut) return { ok: false, reason: 'Derzeit nicht verfügbar' };
  const o = item.offer || {};
  let ok = true;
  if (date) {
    if (o.dateFrom && date < o.dateFrom) ok = false;
    if (o.dateTo && date > o.dateTo) ok = false;
    if (o.days?.length && !o.days.includes(new Date(`${date}T00:00:00`).getDay())) ok = false;
  }
  if (start && (o.from || o.to)) {
    const t = toMin(start);
    const f = o.from ? toMin(o.from) : 0;
    const e = o.to ? toMin(o.to) : 1440;
    if (!(f <= e ? t >= f && t < e : t >= f || t < e)) ok = false; // auch über Mitternacht
  }
  const label = offerLabel(item);
  return ok ? { ok, reason: '' } : { ok, reason: label.startsWith('nur ') ? `N${label.slice(1)}` : `Nur ${label}` };
}

/** Filter der Gästeansicht: diet = Mindest-Ernährungsform, exclude = Allergene, die nicht enthalten sein dürfen. */
export function matchesFilter(item, category, { diet = '', exclude = [], q = '' } = {}) {
  // Ernährungsform gilt nur für Speisen – Getränke bleiben sichtbar
  if (diet && category?.kind !== 'drink' && (DIETS[item.diet]?.level ?? -1) < DIETS[diet].level) return false;
  if (exclude.some((a) => item.allergens.includes(a))) return false;
  if (q) {
    const hay = `${item.name} ${item.description}`.toLowerCase();
    if (!q.toLowerCase().split(/\s+/).every((w) => hay.includes(w))) return false;
  }
  return true;
}

// ---------------------------------------------------------------- Prüfung

/** Prüft und bereinigt die komplette Karte. Wirft Error mit verständlicher Meldung. */
export function validateMenu(input) {
  const fail = (m) => {
    throw new Error(m);
  };
  if (!input || !Array.isArray(input.categories) || !Array.isArray(input.items)) fail('Ungültige Speisekarte.');
  const L = MENU_LIMITS;
  if (input.categories.length > L.categories) fail(`Maximal ${L.categories} Kategorien.`);
  if (input.items.length > L.items) fail(`Maximal ${L.items} Gerichte.`);

  const ids = new Set();
  const uid = (id, p) => {
    let v = typeof id === 'string' && ID_RE.test(id) ? id : '';
    while (!v || ids.has(v)) v = rid(p);
    ids.add(v);
    return v;
  };
  const catMap = new Map();
  const categories = input.categories.map((c) => {
    const name = str(c?.name, 60);
    if (!name) fail('Bitte jeder Kategorie einen Namen geben.');
    const cat = { id: uid(c.id, 'c-'), name, kind: c.kind === 'drink' ? 'drink' : 'food', description: str(c.description, 200) };
    catMap.set(c.id, cat.id);
    return cat;
  });
  const names = new Set();
  for (const c of categories) {
    if (names.has(c.name.toLowerCase())) fail(`Die Kategorie „${c.name}“ gibt es doppelt.`);
    names.add(c.name.toLowerCase());
  }

  const items = input.items.map((it) => {
    const name = str(it?.name, L.name);
    if (!name) fail('Bitte jedem Gericht einen Namen geben.');
    const categoryId = catMap.get(it.categoryId);
    if (!categoryId) fail(`${name}: Kategorie fehlt.`);
    const price = Math.round(Number(it.price));
    if (!Number.isFinite(price) || price < 0 || price > L.maxPrice) fail(`${name}: ungültiger Preis.`);
    const o = it.offer || {};
    const offer = {
      days: Array.isArray(o.days) ? [...new Set(o.days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : [],
      from: o.from ? (isTime(o.from) ? o.from : fail(`${name}: ungültige Uhrzeit „von“.`)) : '',
      to: o.to ? (isTime(o.to) ? o.to : fail(`${name}: ungültige Uhrzeit „bis“.`)) : '',
      dateFrom: o.dateFrom ? (isDate(o.dateFrom) ? o.dateFrom : fail(`${name}: ungültiges Datum „ab“.`)) : '',
      dateTo: o.dateTo ? (isDate(o.dateTo) ? o.dateTo : fail(`${name}: ungültiges Datum „bis“.`)) : '',
    };
    if (offer.days.length === 7) offer.days = [];
    if (offer.from && offer.to && offer.from === offer.to) fail(`${name}: Angebotszeit „von“ und „bis“ sind gleich.`);
    if (offer.dateFrom && offer.dateTo && offer.dateTo < offer.dateFrom) fail(`${name}: Das Enddatum liegt vor dem Startdatum.`);
    const kcal = it.kcal === '' || it.kcal === null || it.kcal === undefined ? null : Math.round(Number(it.kcal));
    if (kcal !== null && (!Number.isFinite(kcal) || kcal < 0 || kcal > 5000)) fail(`${name}: ungültige Kalorienangabe.`);
    return {
      id: uid(it.id, 'm-'),
      categoryId,
      name,
      description: str(it.description, L.description),
      price,
      diet: DIETS[it.diet] ? it.diet : '',
      allergens: [...new Set((it.allergens || []).filter((a) => own(ALLERGENS, a)))].sort(),
      additives: [...new Set((it.additives || []).map(String).filter((a) => own(ADDITIVES, a)))].sort((a, b) => a - b),
      // feste Schlüssel oder eigene Kennzeichnungen als Freitext
      tags: [...new Set((Array.isArray(it.tags) ? it.tags : []).filter((t) => typeof t === 'string').map((t) => str(t, L.tag)).filter(Boolean))].slice(0, L.tags),
      kcal,
      soldOut: it.soldOut === true,
      offer,
    };
  });
  return { categories, items };
}

/**
 * Vorbestellung prüfen und als Momentaufnahme (Name/Preis zum Bestellzeitpunkt) aufbauen.
 * checkOffer=false für Admins (dürfen auch außerhalb der Angebotszeit eintragen).
 * @returns {object|null} null = keine Bestellung
 */
export function buildOrder(menu, input, date, start, { checkOffer = true } = {}) {
  if (!input) return null;
  const L = MENU_LIMITS;
  const lines = Array.isArray(input.items) ? input.items : [];
  if (lines.length > L.lines) throw new Error(`Maximal ${L.lines} verschiedene Positionen pro Bestellung.`);
  const merged = new Map();
  for (const l of lines) {
    const qty = Number(l?.qty);
    if (!Number.isInteger(qty) || qty < 0 || qty > L.qty) throw new Error('Ungültige Menge in der Bestellung.');
    if (!qty) continue;
    const item = menu.items.find((i) => i.id === l.itemId);
    if (!item) throw new Error('Ein bestelltes Gericht gibt es nicht mehr auf der Karte – bitte Bestellung prüfen.');
    if (checkOffer) {
      const st = offerStatus(item, date, start);
      if (!st.ok) throw new Error(`„${item.name}“ ist zu Ihrem Termin nicht bestellbar (${st.reason}).`);
    }
    merged.set(item.id, (merged.get(item.id) || 0) + qty);
  }
  const items = [...merged].map(([itemId, qty]) => {
    const item = menu.items.find((i) => i.id === itemId);
    const cat = menu.categories.find((c) => c.id === item.categoryId);
    return { itemId, name: item.name, price: item.price, qty, kind: cat?.kind || 'food', category: cat?.name || '' };
  });
  if (items.reduce((s, i) => s + i.qty, 0) > L.totalQty) throw new Error('Die Bestellung ist zu groß.');
  const note = str(input.note, L.note);
  if (!items.length && !note) return null;
  if (!items.length) throw new Error('Bitte mindestens ein Gericht wählen oder die Anmerkung zur Bestellung leeren.');
  return { items, note, total: items.reduce((s, i) => s + i.price * i.qty, 0) };
}

export const orderCount = (order) => (order?.items || []).reduce((s, i) => s + i.qty, 0);
export const orderSummary = (order) => (order?.items || []).map((i) => `${i.qty}× ${i.name}`).join(', ');

// ---------------------------------------------------------------- Demo-Karte

export function seedMenu(today, tomorrow) {
  const C = (id, name, kind, description = '') => ({ id, name, kind, description });
  const I = (id, categoryId, name, price, diet, allergens = [], extra = {}) => ({
    id,
    categoryId,
    name,
    price,
    diet,
    allergens,
    description: '',
    additives: [],
    tags: [],
    kcal: null,
    soldOut: false,
    offer: { days: [], from: '', to: '', dateFrom: '', dateTo: '' },
    ...extra,
    offer: { days: [], from: '', to: '', dateFrom: '', dateTo: '', ...extra.offer },
  });
  const brunch = { days: [0, 6], from: '11:00', to: '14:00' };
  const lunch = { days: [1, 2, 3, 4, 5], from: '11:00', to: '14:30' };
  return {
    categories: [
      C('c-brunch', 'Wochenend-Brunch', 'food', 'Samstag und Sonntag von 11 bis 14 Uhr'),
      C('c-lunch', 'Mittagstisch & Tagesgericht', 'food', 'Montag bis Freitag mittags, Tagesgericht täglich wechselnd'),
      C('c-starter', 'Vorspeisen', 'food'),
      C('c-main', 'Hauptgerichte', 'food'),
      C('c-dessert', 'Desserts', 'food'),
      C('c-soft', 'Alkoholfreie Getränke', 'drink'),
      C('c-alc', 'Bier, Wein & Cocktails', 'drink'),
    ],
    items: [
      I('m-brunchplate', 'c-brunch', 'Brunch-Platte für eine Person', 1890, 'vegetarian', ['A', 'C', 'G'], { description: 'Rührei, Käse, Joghurt mit Früchten, Brotkorb, Marmelade', offer: brunch, tags: ['recommended'] }),
      I('m-pancakes', 'c-brunch', 'Pancakes mit Ahornsirup & Beeren', 950, 'vegetarian', ['A', 'C', 'G'], { offer: brunch, tags: ['homemade'] }),
      I('m-avotoast', 'c-brunch', 'Avocado-Toast mit Sesam', 1150, 'vegan', ['A', 'N'], { offer: brunch }),
      I('m-lunchcurry', 'c-lunch', 'Mittagsmenü: Gemüsecurry mit Jasminreis', 1150, 'vegan', ['F', 'L'], { description: 'inkl. kleinem Salat', offer: lunch, tags: ['spicy'] }),
      I('m-special1', 'c-lunch', 'Tagesgericht: Kalbsrahmgulasch mit Spätzle', 1490, 'meat', ['A', 'C', 'G', 'L'], { description: 'Nur heute – solange der Vorrat reicht', offer: { dateFrom: today, dateTo: today }, tags: ['recommended'] }),
      I('m-special2', 'c-lunch', 'Tagesgericht: Zanderfilet auf Rahmlinsen', 1690, 'pescetarian', ['D', 'G', 'L'], { description: 'Nur morgen', offer: { dateFrom: tomorrow, dateTo: tomorrow } }),
      I('m-bruschetta', 'c-starter', 'Bruschetta mit Tomaten & Basilikum', 790, 'vegan', ['A'], { kcal: 320 }),
      I('m-burrata', 'c-starter', 'Burrata mit Ochsenherztomaten', 1290, 'vegetarian', ['G'], { tags: ['new'] }),
      I('m-carpaccio', 'c-starter', 'Rinder-Carpaccio mit Rucola & Parmesan', 1450, 'meat', ['G', 'M']),
      I('m-soup', 'c-starter', 'Kürbis-Ingwer-Suppe', 690, 'vegan', ['L'], { tags: ['homemade'], kcal: 240 }),
      I('m-schnitzel', 'c-main', 'Wiener Schnitzel vom Kalb mit Kartoffelsalat', 2390, 'meat', ['A', 'C', 'G', 'M'], { tags: ['recommended'], kcal: 980 }),
      I('m-salmon', 'c-main', 'Lachsfilet auf Ofengemüse', 2290, 'pescetarian', ['D', 'G'], { kcal: 640 }),
      I('m-prawns', 'c-main', 'Linguine mit Garnelen & Knoblauch', 2190, 'pescetarian', ['A', 'B', 'C'], { tags: ['spicy'] }),
      I('m-arrabbiata', 'c-main', "Penne all'Arrabbiata", 1390, 'vegan', ['A'], { tags: ['spicy'], kcal: 710 }),
      I('m-risotto', 'c-main', 'Steinpilz-Risotto mit Parmesan', 1790, 'vegetarian', ['G', 'L', 'O']),
      I('m-steak', 'c-main', 'Rib-Eye-Steak 300 g mit Pommes', 3490, 'meat', ['G'], { description: 'Garstufe bitte in der Anmerkung angeben' }),
      I('m-truffle', 'c-main', 'Trüffel-Tagliatelle', 2590, 'vegetarian', ['A', 'C', 'G'], { soldOut: true, description: 'Saisonal – derzeit leider aus' }),
      I('m-tiramisu', 'c-dessert', 'Tiramisu', 790, 'vegetarian', ['A', 'C', 'G'], { additives: ['11'], tags: ['homemade'] }),
      I('m-mousse', 'c-dessert', 'Mousse au Chocolat', 750, 'vegetarian', ['C', 'G']),
      I('m-sorbet', 'c-dessert', 'Sorbet-Trio', 650, 'vegan', []),
      I('m-water', 'c-soft', 'Mineralwasser 0,75 l', 690, 'vegan'),
      I('m-lemonade', 'c-soft', 'Hausgemachte Limonade 0,4 l', 490, 'vegan', [], { tags: ['homemade'] }),
      I('m-cola', 'c-soft', 'Cola 0,33 l', 390, 'vegan', [], { additives: ['1', '11'] }),
      I('m-espresso', 'c-soft', 'Espresso', 290, 'vegan', [], { additives: ['11'] }),
      I('m-cappuccino', 'c-soft', 'Cappuccino', 390, 'vegetarian', ['G'], { additives: ['11'] }),
      I('m-beer', 'c-alc', 'Helles vom Fass 0,5 l', 490, 'vegan', ['A'], { tags: ['alcohol'] }),
      I('m-white', 'c-alc', 'Grauburgunder 0,2 l', 690, 'vegan', ['O'], { tags: ['alcohol'] }),
      I('m-red', 'c-alc', 'Primitivo 0,2 l', 750, 'vegan', ['O'], { tags: ['alcohol'] }),
      I('m-spritz', 'c-alc', 'Aperol Spritz', 850, 'vegan', ['O'], { additives: ['1'], tags: ['alcohol'] }),
      I('m-happy', 'c-alc', 'Cocktail der Woche (Happy Hour)', 690, 'vegan', [], { offer: { days: [1, 2, 3, 4, 5], from: '17:00', to: '19:00' }, tags: ['alcohol', 'new'] }),
    ],
  };
}

export const emptyItem = (categoryId) => ({
  id: `m-new-${Math.random().toString(36).slice(2, 8)}`,
  categoryId,
  name: '',
  description: '',
  price: 0,
  diet: '',
  allergens: [],
  additives: [],
  tags: [],
  kcal: null,
  soldOut: false,
  offer: { days: [], from: '', to: '', dateFrom: '', dateTo: '' },
});

// ---------------------------------------------------------------- Bestellübersicht (Buchungsdialog, Bestätigung, Admin)

/**
 * Bestellpositionen nach Speisen/Getränke gruppiert, mit Menge, Einzel- und Zeilenpreis.
 * lines: [{ id, name, price, qty, kind, warn? }]; qtyHtml(line) ersetzt optional die Mengenanzeige (z. B. +/−).
 */
export function orderListHtml(lines, qtyHtml = (l) => `<b>${l.qty}×</b>`) {
  return [['food', 'Speisen'], ['drink', 'Getränke']]
    .map(([kind, label]) => {
      const group = lines.filter((l) => (l.kind === 'drink' ? 'drink' : 'food') === kind);
      if (!group.length) return '';
      const sum = group.reduce((s, l) => s + l.price * l.qty, 0);
      return `<section class="ol-group">
        <div class="ol-head"><span>${label}</span><span>${formatPrice(sum)}</span></div>
        <ul>${group
          .map(
            (l) => `<li class="ol-line${l.warn ? ' warn' : ''}">
              <span class="ol-qty">${qtyHtml(l)}</span>
              <span class="ol-name">${esc(l.name)}<small>${l.qty > 1 ? `${l.qty} × ${formatPrice(l.price)}` : ''}${l.warn ? `<em>⚠ ${esc(l.warn)}</em>` : ''}</small></span>
              <span class="ol-sum">${formatPrice(l.price * l.qty)}</span></li>`
          )
          .join('')}</ul></section>`;
    })
    .join('');
}

/** "3 Speisen · 2 Getränke" */
export function orderBreakdown(order) {
  const n = (kind) => (order?.items || []).filter((i) => (i.kind === 'drink') === (kind === 'drink')).reduce((s, i) => s + i.qty, 0);
  const food = n('food');
  const drink = n('drink');
  return [food && `${food} ${food === 1 ? 'Speise' : 'Speisen'}`, drink && `${drink} ${drink === 1 ? 'Getränk' : 'Getränke'}`].filter(Boolean).join(' · ');
}
