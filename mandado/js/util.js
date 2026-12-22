export const TABLES = ['settings', 'budgets', 'ingredients', 'products', 'purchases', 'price_records', 'lists', 'list_items'];

export const STORES = [
  { id: 'soriana', name: 'Soriana' },
  { id: 'carnemart', name: 'Carne Mart' },
];
export const storeName = id => STORES.find(s => s.id === id)?.name ?? id ?? '';

export const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
export const round3 = n => Math.round((n + Number.EPSILON) * 1000) / 1000;

const mxn = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
export const money = n => mxn.format(n ?? 0);
export const qty = (n, unit) => `${new Intl.NumberFormat('es-MX', { maximumFractionDigits: 3 }).format(n)} ${unit}`;

export function groupBy(list, keyOf) {
  const m = new Map();
  for (const x of list) { const k = keyOf(x); if (m.has(k)) m.get(k).push(x); else m.set(k, [x]); }
  return m;
}

// "1,234.50" or "1234.5" -> number; anything else -> null. Some phone keypads type the decimal
// point as a comma: a single comma not followed by exactly three digits is one.
export function parseNum(s) {
  let t = String(s ?? '').replace(/[$\s]/g, '');
  t = /^\d*,(\d{1,2}|\d{4,})$/.test(t) ? t.replace(',', '.') : t.replace(/,/g, '');
  return /^-?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : null;
}

// Upper case, no accents, no punctuation: the form used to compare names.
export const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

export const uuid = () => crypto.randomUUID();

// Same text -> same id on every device (cyrb128). It lets two phones without signal create "the
// same" row (this ticket, this product) and end up with one after syncing.
export function idFrom(text) {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < text.length; i++) {
    const k = text.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4; h2 ^= h1; h3 ^= h1; h4 ^= h1;
  const x = [h1, h2, h3, h4].map(h => (h >>> 0).toString(16).padStart(8, '0')).join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-8${x.slice(13, 16)}-a${x.slice(17, 20)}-${x.slice(20)}`;
}

// ---------- Dates: always 'YYYY-MM-DD' in the phone's own time zone ----------
const pad = n => String(n).padStart(2, '0');
export const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
export const today = (d = new Date()) => ymd(d.getFullYear(), d.getMonth() + 1, d.getDate());
export function addDays(s, n) {
  const d = new Date(`${s}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const validDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s ?? '') && !Number.isNaN(Date.parse(s)) && addDays(s, 0) === s;
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export function shortDate(s, withYear = false) {
  const [y, m, d] = s.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}${withYear ? ` ${y}` : ''}`;
}
