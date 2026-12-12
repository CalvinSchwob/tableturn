'use strict';

/*
 * Wallet-Pässe für Reservierungen – nur mit Server (nicht im Demo-Modus), ohne npm-Abhängigkeiten.
 *
 * Apple Wallet (.pkpass): ZIP aus pass.json, Icons, manifest.json (SHA-1 je Datei) und signature
 *   (PKCS#7, signiert mit dem Pass-Type-Zertifikat aus dem Apple-Developer-Konto; erzeugt mit dem
 *   openssl-Kommandozeilenprogramm, das auf dem Server installiert sein muss).
 *   Umgebungsvariablen: APPLE_PASS_TYPE_ID (z. B. pass.de.firma.tableturn), APPLE_TEAM_ID,
 *   APPLE_PASS_CERT (Pfad Zertifikat .pem), APPLE_PASS_KEY (Pfad privater Schlüssel .pem),
 *   APPLE_PASS_KEY_PASSWORD (optional), APPLE_WWDR_CERT (Pfad Apple-WWDR-Zwischenzertifikat .pem)
 *
 * Google Wallet („Generic Pass“): Der Server legt Klasse und Pass über die Wallet-API an bzw. aktualisiert sie
 *   (Dienstkonto, OAuth), der Link https://pay.google.com/gp/v/save/<JWT> nennt dann nur noch die Pass-ID.
 *   So kommen Fehler von Google lesbar zurück, und geänderte Buchungen aktualisieren den Pass.
 *   Umgebungsvariablen: GOOGLE_WALLET_ISSUER_ID (aus der Google Pay & Wallet Console) und entweder
 *   GOOGLE_WALLET_KEY (Inhalt der JSON-Schlüsseldatei des Dienstkontos, z. B. auf Render) oder
 *   GOOGLE_WALLET_KEY_FILE (Pfad zu dieser Datei)
 *
 * booking = Buchung mit tableName/order, info = { restaurant, contact, color, textColor }
 */

const fs = require('fs');
const crypto = require('crypto');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const env = process.env;

function appleConfig() {
  const keys = ['APPLE_PASS_TYPE_ID', 'APPLE_TEAM_ID', 'APPLE_PASS_CERT', 'APPLE_PASS_KEY', 'APPLE_WWDR_CERT'];
  return keys.every((k) => env[k]) ? env : null;
}

function googleConfig() {
  if (!env.GOOGLE_WALLET_ISSUER_ID || !(env.GOOGLE_WALLET_KEY || env.GOOGLE_WALLET_KEY_FILE)) return null;
  const key = JSON.parse(env.GOOGLE_WALLET_KEY || fs.readFileSync(env.GOOGLE_WALLET_KEY_FILE, 'utf8'));
  return { issuer: env.GOOGLE_WALLET_ISSUER_ID, email: key.client_email, privateKey: key.private_key };
}

/** Welche Wallets sind auf diesem Server eingerichtet? */
exports.status = () => ({ apple: !!appleConfig(), google: !!env.GOOGLE_WALLET_ISSUER_ID && !!(env.GOOGLE_WALLET_KEY || env.GOOGLE_WALLET_KEY_FILE) });

// ---------------------------------------------------------------- Hilfen

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** ZIP ohne Kompression (Methode „stored“) – reicht für die kleinen Pass-Dateien. */
function zip(files) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const [name, data] of Object.entries(files)) {
    const n = Buffer.from(name);
    const crc = crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4); // Version
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(n.length, 26);
    local.push(head, n, data);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(data.length, 20);
    cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(n.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, n);
    offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cd, end]);
}

/** Einfarbiges quadratisches PNG mit hellem Ring (Pass-Icon). */
function png(size, hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const raw = Buffer.alloc((size * 3 + 1) * size);
  const mid = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0; // Filter: keiner
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - mid, y - mid) / size;
      const ring = d > 0.22 && d < 0.32;
      raw.set(ring ? [255, 255, 255] : [r, g, b], y * (size * 3 + 1) + 1 + x * 3);
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 2, 0, 0, 0], 8); // 8 Bit, RGB
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const rgbCss = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
const at = (date, time) => new Date(`${date}T${time}:00`); // Ortszeit des Servers = Ortszeit des Restaurants
const dateLabel = (date) => at(date, '12:00').toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
const orderText = (o) => (o?.items || []).map((i) => `${i.qty}× ${i.name}`).join('\n');
const euro = (cents) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(cents / 100);

// ---------------------------------------------------------------- Apple Wallet

/** pass.json-Inhalt (ohne Signatur) – separat, damit es ohne Zertifikate testbar ist. */
function applePassJson(b, info, cfg) {
  const c = info.contact || {};
  return {
    formatVersion: 1,
    passTypeIdentifier: cfg.APPLE_PASS_TYPE_ID,
    teamIdentifier: cfg.APPLE_TEAM_ID,
    serialNumber: b.id,
    organizationName: info.restaurant,
    description: `Tischreservierung ${info.restaurant}`,
    logoText: info.restaurant,
    backgroundColor: rgbCss(info.color),
    foregroundColor: rgbCss(info.textColor),
    labelColor: rgbCss(info.textColor),
    relevantDate: at(b.date, b.start).toISOString(), // Pass erscheint rechtzeitig auf dem Sperrbildschirm
    expirationDate: at(b.date, b.end).toISOString(),
    barcodes: [{ format: 'PKBarcodeFormatCode128', message: b.code, messageEncoding: 'iso-8859-1', altText: b.code }],
    eventTicket: {
      primaryFields: [{ key: 'time', label: dateLabel(b.date), value: `${b.start} – ${b.end}` }],
      secondaryFields: [
        { key: 'guest', label: 'Gast', value: `${b.firstName} ${b.lastName}` },
        { key: 'table', label: 'Tisch', value: b.tableName, textAlignment: 'PKTextAlignmentRight' },
      ],
      auxiliaryFields: [
        { key: 'guests', label: 'Personen', value: b.guests },
        { key: 'code', label: 'Buchungscode', value: b.code, textAlignment: 'PKTextAlignmentRight' },
      ],
      backFields: [
        b.order && { key: 'order', label: `Vorbestellung (${euro(b.order.total)}, zahlbar vor Ort)`, value: orderText(b.order) },
        b.order?.note && { key: 'note', label: 'Anmerkung', value: b.order.note },
        c.address && { key: 'address', label: 'Adresse', value: c.address },
        c.phone && { key: 'phone', label: 'Telefon', value: c.phone },
        c.email && { key: 'email', label: 'E-Mail', value: c.email },
        c.website && { key: 'web', label: 'Website', value: c.website },
      ].filter(Boolean),
    },
  };
}

/** Signierte .pkpass-Datei als Buffer. */
exports.applePass = (b, info) => {
  const cfg = appleConfig();
  if (!cfg) throw new Error('Apple Wallet ist nicht eingerichtet.');
  const files = {
    'pass.json': Buffer.from(JSON.stringify(applePassJson(b, info, cfg))),
    'icon.png': png(29, info.color),
    'icon@2x.png': png(58, info.color),
    'icon@3x.png': png(87, info.color),
  };
  const manifest = Buffer.from(JSON.stringify(Object.fromEntries(Object.entries(files).map(([n, d]) => [n, crypto.createHash('sha1').update(d).digest('hex')]))));
  const args = ['smime', '-binary', '-sign', '-certfile', cfg.APPLE_WWDR_CERT, '-signer', cfg.APPLE_PASS_CERT, '-inkey', cfg.APPLE_PASS_KEY, '-outform', 'DER'];
  if (cfg.APPLE_PASS_KEY_PASSWORD) args.push('-passin', 'env:APPLE_PASS_KEY_PASSWORD'); // nicht in der Prozessliste sichtbar
  const signature = execFileSync('openssl', args, { input: manifest });
  return zip({ ...files, 'manifest.json': manifest, signature });
};

// ---------------------------------------------------------------- Google Wallet

const b64url = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
const de = (value) => ({ defaultValue: { language: 'de', value: String(value) } });
const jwt = (claims, key) => {
  const unsigned = `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url(claims)}`;
  return `${unsigned}.${crypto.createSign('RSA-SHA256').update(unsigned).sign(key, 'base64url')}`;
};
const API = 'https://walletobjects.googleapis.com/walletobjects/v1';
let token = null; // { value, exp } – Zugriffstoken des Dienstkontos, ca. 1 Stunde gültig
const classesReady = new Set();

/** OAuth-Zugriffstoken für die Wallet-API (JWT-Bearer mit dem Dienstkonto-Schlüssel). */
async function accessToken(cfg) {
  if (token && token.exp > Date.now() + 60_000) return token.value;
  const now = Math.floor(Date.now() / 1000);
  const assertion = jwt({ iss: cfg.email, scope: 'https://www.googleapis.com/auth/wallet_object.issuer', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }, cfg.privateKey);
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Google-Anmeldung des Dienstkontos fehlgeschlagen: ${data.error_description || data.error || r.status}`);
  token = { value: data.access_token, exp: Date.now() + data.expires_in * 1000 };
  return token.value;
}

/** Klasse/Pass anlegen; gibt es ihn schon (409), ersetzen (update = true) oder lassen. */
async function upsert(cfg, kind, body, update) {
  const headers = { Authorization: `Bearer ${await accessToken(cfg)}`, 'Content-Type': 'application/json' };
  let r = await fetch(`${API}/${kind}`, { method: 'POST', headers, body: JSON.stringify(body) });
  if (r.status === 409 && update) r = await fetch(`${API}/${kind}/${encodeURIComponent(body.id)}`, { method: 'PUT', headers, body: JSON.stringify(body) });
  if (!r.ok && r.status !== 409) {
    const data = await r.json().catch(() => ({}));
    throw new Error(`Google Wallet (${kind}, ${r.status}): ${data.error?.message || r.statusText}`);
  }
}

/** „In Google Wallet speichern“-Link: Pass über die API anlegen/aktualisieren, dann signierter JWT mit der Pass-ID. */
exports.googleSaveUrl = async (b, info) => {
  const cfg = googleConfig();
  if (!cfg) throw new Error('Google Wallet ist nicht eingerichtet.');
  const classId = `${cfg.issuer}.tableturn-reservierung`;
  const object = {
    id: `${cfg.issuer}.tt-${String(b.id).replace(/[^\w.-]/g, '')}`,
    classId,
    state: 'ACTIVE',
    cardTitle: de(info.restaurant),
    header: de(`${dateLabel(b.date)}, ${b.start} Uhr`),
    subheader: de('Tischreservierung'),
    hexBackgroundColor: info.color,
    barcode: { type: 'CODE_128', value: b.code, alternateText: b.code },
    textModulesData: [
      { id: 'table', header: 'Tisch', body: `${b.tableName} · ${b.guests} Pers.` },
      { id: 'guest', header: 'Gast', body: `${b.firstName} ${b.lastName}` },
      b.order && { id: 'order', header: `Vorbestellung (${euro(b.order.total)})`, body: orderText(b.order).slice(0, 500) },
      info.contact?.phone && { id: 'phone', header: 'Telefon', body: info.contact.phone },
    ].filter(Boolean),
    validTimeInterval: { start: { date: at(b.date, b.start).toISOString() }, end: { date: at(b.date, b.end).toISOString() } },
  };
  if (!classesReady.has(classId)) {
    await upsert(cfg, 'genericClass', { id: classId }, false);
    classesReady.add(classId);
  }
  await upsert(cfg, 'genericObject', object, true); // Buchung geändert → Pass aktualisiert
  const claims = { iss: cfg.email, aud: 'google', typ: 'savetowallet', iat: Math.floor(Date.now() / 1000), origins: [], payload: { genericObjects: [{ id: object.id, classId }] } };
  return `https://pay.google.com/gp/v/save/${jwt(claims, cfg.privateKey)}`;
};

exports._test = { zip, png, crc32, applePassJson };
