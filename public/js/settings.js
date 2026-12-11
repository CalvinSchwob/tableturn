// Generelle Restaurant-Einstellungen (Öffnungszeiten, Schließtage, Reservierungsregeln, Kontakt, Vorbestellung).
// Gemeinsam genutzt von Server, Demo-Modus, Buchungsseite und Admin-Panel.

export const WEEKDAY_NAMES = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag']; // Index = Date.getDay()
export const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0]; // Anzeige Mo–So
export const SLOT_CHOICES = [15, 30, 60];
export const DURATION_CHOICES = [30, 45, 60, 90, 120, 150, 180, 210, 240, 300];
export const LEAD_CHOICES = [0, 30, 60, 120, 180, 360, 720, 1440, 2880];
export const SETTINGS_LIMITS = { ranges: 3, closures: 100, note: 80, guestNote: 400, contact: 120, address: 200, maxDaysAhead: 730, maxGuests: 100, prepMinutes: 240 };

export const DEFAULT_SETTINGS = {
  contact: { phone: '', email: '', website: '', address: '' },
  // pro Wochentag ein oder mehrere Zeitfenster, z. B. 11:30–14:30 und 17:30–23:00 (Mittagspause)
  hours: Array.from({ length: 7 }, () => ({ closed: false, ranges: [{ open: '11:00', close: '23:00' }] })),
  closures: [], // [{ from, to, note }] – Betriebsferien, Feiertage
  booking: { online: true, slotMinutes: 15, durations: [60, 90, 120, 150, 180], defaultDuration: 120, maxDaysAhead: 180, leadMinutes: 0, maxGuests: 0, guestNote: '' },
  preorder: { enabled: true, prepMinutes: 20 },
};

const toMin = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(`${s}T00:00:00`).getTime());
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const fail = (msg) => {
  throw new Error(msg);
};
const int = (v, min, max, label) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) fail(`${label}: bitte eine ganze Zahl zwischen ${min} und ${max}.`);
  return n;
};

/** Prüft und vervollständigt Einstellungen; wirft Error mit verständlicher Meldung. */
export function normalizeSettings(input = {}) {
  const d = DEFAULT_SETTINGS;
  const L = SETTINGS_LIMITS;
  const c = input.contact || {};
  const email = str(c.email, L.contact);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) fail('Kontakt: ungültige E-Mail-Adresse.');
  const website = str(c.website, L.contact);
  if (website && !/^https?:\/\/\S+$/i.test(website)) fail('Kontakt: Die Website muss mit http:// oder https:// beginnen.');
  const contact = { phone: str(c.phone, 40), email, website, address: str(c.address, L.address) };

  const hours = d.hours.map((def, i) => {
    const h = input.hours?.[i] || def;
    const day = WEEKDAY_NAMES[i];
    // älteres Format { open, close } = ein Zeitfenster
    const raw = Array.isArray(h.ranges) ? h.ranges : h.open || h.close ? [{ open: h.open, close: h.close }] : def.ranges;
    if (!raw.length) fail(`${day}: Bitte mindestens ein Zeitfenster angeben oder den Tag als geschlossen markieren.`);
    if (raw.length > L.ranges) fail(`${day}: höchstens ${L.ranges} Zeitfenster.`);
    const ranges = raw
      .map((r) => {
        if (!isTime(r?.open) || !isTime(r?.close)) fail(`${day}: ungültige Uhrzeit.`);
        // shortcut: keine Öffnungszeiten über Mitternacht – bei Bedarf als zwei Tage modellieren
        if (toMin(r.close) - toMin(r.open) < 30) fail(`${day}: „bis“ muss mindestens 30 Minuten nach „von“ liegen (${r.open}–${r.close}; über Mitternacht wird nicht unterstützt).`);
        return { open: r.open, close: r.close };
      })
      .sort((a, b) => a.open.localeCompare(b.open));
    for (let k = 1; k < ranges.length; k++) {
      if (ranges[k].open < ranges[k - 1].close) fail(`${day}: Die Zeitfenster ${ranges[k - 1].open}–${ranges[k - 1].close} und ${ranges[k].open}–${ranges[k].close} überschneiden sich.`);
    }
    return { closed: h.closed === true, ranges };
  });
  if (hours.every((h) => h.closed)) fail('Mindestens ein Wochentag muss geöffnet sein.');

  const rawClosures = Array.isArray(input.closures) ? input.closures : [];
  if (rawClosures.length > L.closures) fail(`Maximal ${L.closures} Schließzeiten.`);
  const closures = rawClosures
    .map((x) => {
      const from = x?.from;
      const to = x?.to || from;
      if (!isDate(from) || !isDate(to)) fail('Schließtage: Bitte für jeden Eintrag ein gültiges Datum angeben.');
      if (to < from) fail(`Schließtage: „bis“ liegt vor „von“ (${from}).`);
      return { from, to, note: str(x.note, L.note) };
    })
    .sort((a, b) => a.from.localeCompare(b.from));

  const b = { ...d.booking, ...(input.booking || {}) };
  const slotMinutes = Number(b.slotMinutes);
  if (!SLOT_CHOICES.includes(slotMinutes)) fail('Ungültiges Zeitraster.');
  const durations = [...new Set((Array.isArray(b.durations) ? b.durations : []).map(Number))].filter((x) => DURATION_CHOICES.includes(x)).sort((x, y) => x - y);
  if (!durations.length) fail('Bitte mindestens eine Aufenthaltsdauer erlauben.');
  const defaultDuration = durations.includes(Number(b.defaultDuration)) ? Number(b.defaultDuration) : durations.includes(120) ? 120 : durations[0];
  const leadMinutes = Number(b.leadMinutes);
  if (!LEAD_CHOICES.includes(leadMinutes)) fail('Ungültige Vorlaufzeit.');
  const booking = {
    online: b.online !== false,
    slotMinutes,
    durations,
    defaultDuration,
    maxDaysAhead: int(b.maxDaysAhead, 1, L.maxDaysAhead, 'Reservierungen im Voraus (Tage)'),
    leadMinutes,
    maxGuests: int(b.maxGuests, 0, L.maxGuests, 'Maximale Personenzahl online'),
    guestNote: str(b.guestNote, L.guestNote),
  };

  const p = { ...d.preorder, ...(input.preorder || {}) };
  const preorder = { enabled: p.enabled !== false, prepMinutes: int(p.prepMinutes, 0, L.prepMinutes, 'Vorbereitungszeit (Minuten)') };

  return { contact, hours, closures, booking, preorder };
}

/** Fällt bei ungültigen Altdaten auf Standardwerte zurück (nie werfen beim Lesen). */
export function safeSettings(input) {
  try {
    return normalizeSettings(input || {});
  } catch {
    return normalizeSettings({});
  }
}

/**
 * Öffnungszeiten eines Tages. Auch an geschlossenen Tagen werden die üblichen Zeiten des Wochentags geliefert
 * (Achse im Belegungsplan; Admins dürfen dort trotzdem buchen).
 */
export function dayHours(settings, ds) {
  const h = settings.hours[new Date(`${ds}T00:00:00`).getDay()];
  const closure = settings.closures.find((c) => c.from <= ds && ds <= c.to);
  const reason = closure ? closure.note || 'Betriebsferien' : h.closed ? 'Ruhetag' : '';
  // open/close = erstes Öffnen bis letztes Schließen (Zeitachse), ranges = die einzelnen Zeitfenster
  return { open: h.ranges[0].open, close: h.ranges.at(-1).close, ranges: h.ranges, closed: !!reason, reason };
}

/** Zeitfenster, in dem [start, end] (Minuten) vollständig liegt – sonst undefined. */
export const rangeFor = (hours, start, end) => hours.ranges.find((r) => toMin(r.open) <= start && end <= toMin(r.close));

/** Ist um t (Minuten) geöffnet? */
export const isOpenAt = (hours, t) => !hours.closed && hours.ranges.some((r) => toMin(r.open) <= t && t < toMin(r.close));

/** "11:30–14:30 und 17:30–23:00 Uhr" */
export const rangesLabel = (ranges) => `${ranges.map((r) => `${r.open}–${r.close}`).join(', ').replace(/, ([^,]*)$/, ' und $1')} Uhr`;

export const leadLabel = (m) => (m === 0 ? 'kein Vorlauf' : m < 60 ? `${m} Minuten` : m % 1440 === 0 ? `${m / 1440} ${m === 1440 ? 'Tag' : 'Tage'}` : `${m / 60} ${m === 60 ? 'Stunde' : 'Stunden'}`);
