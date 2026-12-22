import { round2, parseNum } from '../util.js';

// Ticket layout (fixed width):  CANT SKU ARTICULO  PRECIO NORMAL  [PRECIO PROMOCION]  TOTAL
// The promotion column is blank when there is none, so two amounts = no promotion, three = promotion.
const AMOUNT = String.raw`(\d{1,3}(?:,\d{3})*\.\d{2}|\d+\.\d{2})`;
const LINE = new RegExp(String.raw`^\s*(\d+(?:\.\d+)?)\s+(\d{3,})\s+(.+?)\s+${AMOUNT}(?:\s+${AMOUNT})?\s+${AMOUNT}\s*$`);
const CHARGE = new RegExp(String.raw`^\s*(.*?[A-Za-z].*?)\s+${AMOUNT}\s*$`);

export const soriana = {
  id: 'soriana',

  detect: text => /soriana/i.test(text) && /CANT\s+SKU/i.test(text),

  parse(text) {
    const rows = text.split('\n');
    const lines = [];
    let total = null, inItems = false;

    for (const row of rows) {
      if (/CANT\s+SKU/i.test(row)) { inItems = true; continue; }
      if (total === null && /^\s*TOTAL\s/.test(row)) { total = parseNum(row.match(/([\d,]+\.\d{2})\s*$/)?.[1]); break; }
      if (!inItems || /^\s*IMPUESTO/i.test(row) || !row.trim()) continue;

      const m = row.match(LINE);
      if (m) {
        let [, cant, sku, name, a, b, c] = m;
        let regular = parseNum(a), promo = b ? parseNum(b) : null;
        // A size at the end of the name ("... 1.50 29.90 29.90") can pass for the regular price.
        // A promotion is never above it, so in that case the first amount belongs to the name.
        if (promo !== null && promo > regular) { name += ` ${a}`; regular = promo; promo = null; }
        if (promo === regular) promo = null;
        const quantity = Number(cant), lineTotal = parseNum(c);
        lines.push({
          // Weighed products print decimals even for whole kilos ("1.000"); pieces never do.
          kind: 'product', sku, name: name.replace(/\s+/g, ' ').trim(),
          quantity, unit: cant.includes('.') ? 'kg' : 'pza',
          regular_price: regular, promo_price: promo, total: lineTotal,
          doubt: Math.abs(round2(quantity * (promo ?? regular)) - lineTotal) > 0.02,
        });
        continue;
      }
      // Lines without quantity or SKU: rounding donations and the like. They count in the total only.
      const o = row.match(CHARGE);
      if (o) lines.push({ kind: 'charge', sku: null, name: o[1].replace(/\s+/g, ' ').trim(), quantity: 1, unit: 'pza',
        regular_price: parseNum(o[2]), promo_price: null, total: parseNum(o[2]), doubt: false });
      else lines.push({ kind: 'unread', name: row.trim() });
    }

    const when = text.match(/(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}:\d{2}:\d{2})\s+([\d ]+\d)/);
    return {
      store_id: 'soriana',
      date: when ? `${when[3]}-${when[2]}-${when[1]}` : null,
      total,
      fingerprint: when ? `soriana|${when[3]}-${when[2]}-${when[1]} ${when[4]}|${when[5].replace(/ +/g, '-')}` : null,
      lines: lines.filter(l => l.kind !== 'unread'),
      unread: lines.filter(l => l.kind === 'unread').map(l => l.name),
    };
  },
};
