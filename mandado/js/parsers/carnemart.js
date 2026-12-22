import { round2, round3 } from '../util.js';

// Ticket layout:
//   Res                                     <- category
//   PG   0.868 MOLIDA DE SIRLOIN   149.90   130.11
// Carne Mart gives a paper ticket, so the text usually comes from OCR. The pattern tolerates its
// usual slips (comma for dot, stray marks), and kilos x price = total is used to catch the rest.
const NUM = d => String.raw`(\d{1,3}(?:[.,]\d{3})*[.,]\d{${d}}|\d+[.,]\d{${d}})`;
const LINE = new RegExp(String.raw`(?:^|\s)(\d{1,3}[.,]\s?\d{3}|\d{1,3})\s+([A-ZÑÁÉÍÓÚ].*?)\W*\s${NUM(2)}\W+${NUM(2)}\W*$`, 'i');
const CATEGORY = /^\W*(?:[a-z]{1,2}\s)?\W*(res|aves|quesos?|cerdo|puerco|pescados?(?: y mariscos)?|mariscos?|embutidos?|carnes fr[ií]as|l[aá]cteos|abarrotes|congelados|verduras|borrego|cordero|marinados|preparados|varios|otros)\W*$/i;

// "1,234.50", "222,58" (OCR) -> number
const num = s => {
  const t = s.replace(/\s/g, '');
  const cut = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','));
  return cut < 0 ? Number(t) : Number(`${t.slice(0, cut).replace(/[.,]/g, '')}.${t.slice(cut + 1)}`);
};
const lastAmount = row => { const m = row.match(/(\d[\d.,]*[.,]\d{2})\D*$/); return m ? num(m[1]) : null; };

function findDate(text) {
  const iso = text.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  const mx = text.match(/\b(\d{2})\/(\d{2})\/(\d{2})\s+\d{2}:\d{2}/);
  const [y, m, d] = iso ? iso.slice(1) : mx ? [`20${mx[3]}`, mx[2], mx[1]] : [];
  return y && +m >= 1 && +m <= 12 && +d >= 1 && +d <= 31 ? `${y}-${m}-${d}` : null;
}

export const carnemart = {
  id: 'carnemart',

  detect: text => /c[ao]r?[nm]e\s?mart|onus\s+comercial|OCO-?030116|CMT\s+TUL|(pechuga|molida|res|aves)[\s\S]*subtotal de venta/i.test(text),

  parse(text) {
    const lines = [], unread = [];
    let category = null, total = null, subtotal = null, inItems = false;

    for (const row of text.split('\n')) {
      if (/P\W?UNIT/i.test(row)) { inItems = true; continue; }
      if (/SUBTOTAL|TAL\s+DE\s+VENTA|DE\s+VENTA/i.test(row)) { subtotal ??= lastAmount(row); inItems = false; continue; }
      if (/^\W*TOTAL\b/i.test(row)) { total ??= lastAmount(row); inItems = false; continue; }
      if (subtotal !== null || total !== null) continue;
      const cat = row.match(CATEGORY);
      if (cat) { category = cat[1][0].toUpperCase() + cat[1].slice(1).toLowerCase(); continue; }
      const m = row.match(LINE);
      if (!m) { if (inItems && /\d[.,]\d{2}\W*$/.test(row)) unread.push(row.trim()); continue; }

      const weighed = /[.,]/.test(m[1]);
      const line = {
        kind: 'product', sku: null, category,
        name: m[2].replace(/[^\p{L}\p{N}/. ]+/gu, ' ').replace(/\s+/g, ' ').trim().toUpperCase(),
        quantity: num(m[1]), unit: weighed ? 'kg' : 'pza',
        regular_price: num(m[3]), promo_price: null, total: num(m[4]), doubt: false,
      };
      const off = Math.abs(round2(line.quantity * line.regular_price) - line.total) > 0.02;
      if (off) {
        // Price and total say what the weight must be. If only one digit differs, it was misread.
        const should = round3(line.total / line.regular_price);
        const a = line.quantity.toFixed(3), b = should.toFixed(3);
        const oneDigit = weighed && a.length === b.length && [...a].filter((ch, i) => ch !== b[i]).length === 1;
        if (oneDigit) { line.quantity = should; line.fixed = true; } else line.doubt = true;
      }
      lines.push(line);
    }

    const folio = text.match(/Nota\W*#?\s*([A-Z]?\d{6,8})\b/i)?.[1] ?? null;
    const date = findDate(text);
    return { store_id: 'carnemart', date, total: total ?? subtotal, lines, unread,
      fingerprint: folio && date ? `carnemart|${folio.toUpperCase()}|${date}` : null };
  },
};
