export const pad = (n) => String(n).padStart(2, '0');

export const toMin = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

export const fromMin = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;

export const dateStr = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const addDays = (d, n) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};

export const nowMinutes = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
};

export const parseDate = (ds) => new Date(`${ds}T00:00:00`);

export const formatDateLong = (ds) =>
  parseDate(ds).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

export const formatDateShort = (ds) =>
  parseDate(ds).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });

export const monthLabel = (key) => {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
};

export const durationLabel = (m) => (m < 60 ? `${m} Min.` : `${(m / 60).toLocaleString('de-DE')} Std.`);

export const isBusyAt = (slots, t) => slots.some((s) => toMin(s.start) <= t && t < toMin(s.end));

export const overlaps = (slots, start, end) => slots.some((s) => toMin(s.start) < end && start < toMin(s.end));

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Läuft die App mit Node-Server ("server") oder ohne, z. B. auf GitHub Pages ("demo")?
let modePromise;
export function backendMode() {
  modePromise ||= (async () => {
    const forced = new URLSearchParams(location.search).has('demo');
    if (forced || location.protocol === 'file:' || location.hostname.endsWith('github.io')) return 'demo';
    try {
      const r = await fetch('/api/config', { cache: 'no-store' });
      if (r.ok && (r.headers.get('content-type') || '').includes('json')) return 'server';
    } catch {
      /* kein Server erreichbar */
    }
    return 'demo';
  })().then(async (mode) => {
    if (mode === 'demo') (await import('./mock.js')).showDemoBanner();
    return mode;
  });
  return modePromise;
}

// Firma (Mandant) der aktuellen Seite: Kürzel aus ?r=… (leer = erste Firma)
export const tenantSlug = () => new URLSearchParams(location.search).get('r') || '';

/** Hängt das Firmen-Kürzel der aktuellen Seite an einen Link an (Buchungsseite ↔ Admin-Panel). */
export function withTenant(url) {
  const slug = tenantSlug();
  if (!slug) return url;
  return `${url}${url.includes('?') ? '&' : '?'}r=${encodeURIComponent(slug)}`;
}

export async function api(path, { method = 'GET', body, token } = {}) {
  if ((await backendMode()) === 'demo') {
    const { mockRequest } = await import('./mock.js');
    const { status, data } = await mockRequest(method, path, body, token, tenantSlug());
    if (status >= 400) {
      const err = new Error(data.error || `Fehler ${status}`);
      err.status = status;
      throw err;
    }
    return data;
  }

  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (tenantSlug()) headers['X-Tenant'] = tenantSlug();
  const res = await fetch(path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Fehler ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}
