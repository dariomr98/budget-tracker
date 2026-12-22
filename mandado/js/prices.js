// Price statistics. They always use the regular price; promotions are kept and shown apart.
import { groupBy, round2 } from './util.js';

export const RISE = 0.20;          // a rise of 20% or more over the usual price is "strong"
const WINDOW = 6;                  // how many recent prices define "usual"

export function median(values) {
  const v = [...values].sort((a, b) => a - b), m = v.length >> 1;
  return v.length % 2 ? v[m] : round2((v[m - 1] + v[m]) / 2);
}

// records: the price records of one product
export function productStats(records) {
  if (!records.length) return null;
  const all = [...records].sort((a, b) => a.date.localeCompare(b.date) || a.position - b.position);
  const last = all.at(-1);
  const same = all.filter(r => r.unit === last.unit); // a price per kilo never mixes with one per piece
  const before = same.filter(r => r.date < last.date).slice(-WINDOW);
  const usualBefore = before.length ? median(before.map(r => r.regular_price)) : null;
  const change = usualBefore ? last.regular_price / usualBefore - 1 : null;
  return {
    records: same, last, unit: last.unit, change, usualBefore,
    typical: median(same.slice(-WINDOW).map(r => r.regular_price)),
    strongRise: change !== null && change >= RISE,
  };
}

// Groups everything the screens need: ingredient -> its products -> their statistics.
export function priceIndex({ ingredients, products, records }) {
  const byProduct = groupBy(records.filter(r => r.product_id), r => r.product_id);
  const stats = products.map(p => ({ product: p, ...productStats(byProduct.get(p.id) ?? []) })).filter(s => s.last);
  const byIngredient = groupBy(stats, s => s.product.ingredient_id);
  return {
    unmatched: stats.filter(s => !ingredients.some(i => i.id === s.product.ingredient_id)),
    rows: ingredients.map(ingredient => {
      const list = (byIngredient.get(ingredient.id) ?? []).sort((a, b) => b.last.date.localeCompare(a.last.date));
      return { ingredient, products: list, latest: list[0] ?? null, rise: list.find(s => s.strongRise) ?? null };
    }).sort((a, b) => a.ingredient.name.localeCompare(b.ingredient.name, 'es')),
  };
}

// Expected price for a list item: the latest regular price in that store and unit.
export function estimate(row, { storeId = null, unit = null } = {}) {
  const s = row?.products.find(x => (!storeId || x.product.store_id === storeId) && (!unit || x.unit === unit));
  return s ? { price: s.last.regular_price, unit: s.unit, storeId: s.product.store_id, date: s.last.date, quantity: s.last.quantity } : null;
}

// Totals of a list. What is already on a saved ticket is part of the spending, so it is not counted again.
export function listTotals(items, priceOf) {
  const t = { pending: 0, unpriced: 0, bought: 0, cart: 0 };
  for (const it of items) {
    if (it.purchase_id) { t.bought++; continue; }
    const price = it.price ?? priceOf(it);
    if (price === null || price === undefined) { t.unpriced++; continue; }
    const cost = round2(price * it.quantity);
    t.pending = round2(t.pending + cost);
    if (it.checked) t.cart = round2(t.cart + cost);
  }
  return t;
}
