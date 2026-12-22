// Edits that touch several tables at once. Each one is a single db.save, so it is all or nothing.
import { idFrom, norm, parseNum, round2, today, uuid, validDate } from './util.js';
import { matchLine, productId } from './match.js';

export const saveBudget = (db, period, amount) =>
  db.save([['budgets', { id: idFrom(`budget|${period.start}`), start_date: period.start, amount }]]);

export const SETTINGS_ID = idFrom('settings');

// Two phones creating "Aguacate" without signal get one ingredient. If that id is taken by an
// ingredient that was renamed since, use a new one.
export function newIngredient(db, name, unit) {
  const id = idFrom(`ingredient|${norm(name)}`);
  const taken = db.get('ingredients', id);
  return { id: taken && norm(taken.name) !== norm(name) ? uuid() : id, name: name.trim(), unit };
}

// ---------- Purchase drafts: what the editor works on, with numbers as typed ----------
const str = n => n === null || n === undefined ? '' : String(n);

export const emptyDraft = () => ({ id: null, source: 'manual', store_id: 'soriana', date: today(), total: '', totalTyped: false, fingerprint: null, lines: [], notes: [] });

export function draftFromTicket(ticket, source) {
  const notes = [];
  if (!ticket.date) notes.push('No se pudo leer la fecha: escríbela.');
  if (ticket.total === null) notes.push('No se pudo leer el total del ticket.');
  for (const u of ticket.unread) notes.push(`Línea sin leer: «${u}»`);
  return {
    id: null, source, store_id: ticket.store_id, date: ticket.date ?? '',
    total: str(ticket.total ?? ticket.sum), totalTyped: ticket.total !== null, fingerprint: ticket.fingerprint, notes,
    lines: ticket.lines.map(l => ({
      key: uuid(), kind: l.kind, sku: l.sku, name: l.name, quantity: str(l.quantity), unit: l.unit,
      price: str(l.regular_price), promo: str(l.promo_price), total: str(l.total),
      doubt: l.doubt, fixed: !!l.fixed, choice: null,
    })),
  };
}

export function draftFromPurchase(db, p) {
  return {
    id: p.id, source: p.source, store_id: p.store_id, date: p.date, total: str(p.total), totalTyped: true, fingerprint: p.fingerprint, notes: [],
    lines: db.all('price_records').filter(r => r.purchase_id === p.id).sort((a, b) => a.position - b.position).map(r => {
      const product = r.product_id && db.get('products', r.product_id);
      return {
        key: r.id, recordId: r.id, kind: r.product_id ? 'product' : 'charge', sku: product?.sku ?? null, name: r.name,
        quantity: str(r.quantity), unit: r.unit, price: str(r.regular_price), promo: str(r.promo_price), total: str(r.total),
        productId: r.product_id, choice: null,
      };
    }),
  };
}

export const lineTotal = l => {
  const q = parseNum(l.quantity), p = parseNum(l.promo) ?? parseNum(l.price);
  return q === null || p === null ? null : round2(q * p);
};
export const draftSum = d => round2(d.lines.reduce((s, l) => s + (parseNum(l.total) ?? 0), 0));

// choice: what the person confirmed: { ingredientId } | { newName } | { none: true } | null = not yet
export function lineMatch(db, draft, line) {
  if (line.kind === 'charge') return { status: 'charge' };
  const products = db.all('products'), ingredients = db.all('ingredients');
  const own = line.productId && products.find(p => p.id === line.productId && p.store_id === draft.store_id);
  if (own) {
    const ok = ingredients.some(i => i.id === own.ingredient_id);
    if (ok) return { status: 'known', productId: own.id, ingredientId: own.ingredient_id };
    return { ...matchLine(line, draft.store_id, products.filter(p => p.id !== own.id), ingredients), productId: own.id };
  }
  return matchLine(line, draft.store_id, products, ingredients);
}
export const suggestionOf = m => m.status === 'suggested' ? { ingredientId: m.ingredientId } : m.status === 'new' ? { newName: m.newName } : null;

export function draftProblem(d) {
  if (!validDate(d.date)) return 'Falta la fecha.';
  if (!d.lines.length && !(parseNum(d.total) > 0)) return 'Agrega productos o escribe el total.';
  if (parseNum(d.total) === null) return 'Revisa el total del ticket.';
  for (const l of d.lines) {
    if (!l.name.trim()) return 'Hay un producto sin nombre.';
    if (!(parseNum(l.quantity) > 0)) return `Revisa la cantidad de ${l.name}.`;
    if (parseNum(l.price) === null) return `Revisa el precio de ${l.name}.`;
    if (l.promo !== '' && parseNum(l.promo) === null) return `Revisa la promoción de ${l.name}.`;
    if (parseNum(l.total) === null) return `Revisa el total de ${l.name}.`;
  }
  return null;
}

export const purchaseIdOf = d => d.id ?? (d.fingerprint ? idFrom(`purchase|${d.fingerprint}`) : null);

// A saved purchase that looks like this ticket.
export function findDuplicate(db, d) {
  const id = purchaseIdOf(d);
  if (id && db.get('purchases', id)) return { purchase: db.get('purchases', id), exact: true };
  const total = parseNum(d.total);
  const p = db.all('purchases').find(x => x.store_id === d.store_id && x.date === d.date && Math.abs(x.total - total) < 0.005);
  return p ? { purchase: p, exact: false } : null;
}

export async function savePurchase(db, d, listId = null) {
  const pid = purchaseIdOf(d) ?? uuid();
  const changes = [['purchases', { id: pid, store_id: d.store_id, date: d.date, total: parseNum(d.total), source: d.source, fingerprint: d.fingerprint }]];
  const created = new Map(), bought = new Set(), keep = new Set(), products = new Map();

  d.lines.forEach((l, i) => {
    const m = lineMatch(db, d, l);
    let product_id = null;
    if (m.status !== 'charge') {
      product_id = m.productId ?? productId(d.store_id, l.sku, l.name);
      const prev = products.get(product_id) ?? db.get('products', product_id);
      let ingredient_id = m.status === 'known' ? m.ingredientId : prev?.ingredient_id ?? null;
      if (l.choice?.ingredientId) ingredient_id = l.choice.ingredientId;
      else if (l.choice?.none) ingredient_id = null;
      else if (l.choice?.newName) {
        const k = norm(l.choice.newName);
        const same = created.get(k) ?? db.all('ingredients').find(x => norm(x.name) === k);
        if (!same) {
          created.set(k, newIngredient(db, l.choice.newName, l.unit));
          changes.push(['ingredients', created.get(k)]);
        }
        ingredient_id = (same ?? created.get(k)).id;
      }
      if (ingredient_id) bought.add(ingredient_id);
      if (!prev || prev.ingredient_id !== ingredient_id || prev.unit !== l.unit) {
        const row = { id: product_id, store_id: d.store_id, sku: l.sku ?? null, name: prev?.name ?? l.name.trim(), ingredient_id, unit: l.unit,
          content_qty: prev?.content_qty ?? null, content_unit: prev?.content_unit ?? null };
        products.set(product_id, row);
        changes.push(['products', row]);
      }
    }
    const id = l.recordId ?? (d.fingerprint && !d.id ? idFrom(`record|${pid}|${i}`) : uuid());
    keep.add(id);
    changes.push(['price_records', {
      id, purchase_id: pid, product_id, store_id: d.store_id, date: d.date, name: l.name.trim(), quantity: parseNum(l.quantity), unit: l.unit,
      regular_price: parseNum(l.price), promo_price: l.promo === '' ? null : parseNum(l.promo), total: parseNum(l.total), position: i,
    }]);
  });

  for (const r of db.all('price_records')) if (r.purchase_id === pid && !keep.has(r.id)) changes.push(['price_records', { id: r.id, deleted: true }]);
  if (listId) for (const it of db.all('list_items')) {
    if (it.list_id === listId && !it.purchase_id && bought.has(it.ingredient_id)) changes.push(['list_items', { id: it.id, purchase_id: pid, checked: true }]);
  }
  await db.save(changes);
  return pid;
}

export function deletePurchase(db, id) {
  return db.save([
    ...db.all('price_records').filter(r => r.purchase_id === id).map(r => ['price_records', { id: r.id, deleted: true }]),
    ...db.all('list_items').filter(i => i.purchase_id === id).map(i => ['list_items', { id: i.id, purchase_id: null, checked: false }]),
    ['purchases', { id, deleted: true }],
  ]);
}

export const deleteList = (db, id) => db.save([
  ...db.all('list_items').filter(i => i.list_id === id).map(i => ['list_items', { id: i.id, deleted: true }]),
  ['lists', { id, deleted: true }],
]);
