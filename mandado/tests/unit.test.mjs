import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTicket } from '../js/parsers/index.js';
import { budgetFor, nextPeriod, periodFor, prevPeriod, summary } from '../js/periods.js';
import { matchLine, productId, suggestName } from '../js/match.js';
import { estimate, listTotals, priceIndex, productStats } from '../js/prices.js';
import { idFrom, parseNum, validDate } from '../js/util.js';
import { draftFromTicket, draftProblem } from '../js/actions.js';
import { CARNEMART, SORIANA_2 } from './tickets.mjs';

test('Soriana: cantidades, promociones, cargos y total', () => {
  const t = parseTicket(SORIANA_2);
  assert.equal(t.store_id, 'soriana'); assert.equal(t.date, '2026-12-15');
  assert.equal(t.total, 1520); assert.equal(t.sum, 1520); assert.deepEqual(t.unread, []);
  const pick = n => { const { sku, quantity, unit, regular_price, promo_price, total } = t.lines.find(l => l.name.startsWith(n)); return [sku, quantity, unit, regular_price, promo_price, total]; };
  assert.deepEqual(pick('AGUACATE'), ['340', 1.545, 'kg', 49.5, 37.8, 58.4]);
  assert.deepEqual(pick('ATUN'), ['693', 4, 'pza', 19.7, null, 78.8]);
  assert.deepEqual(pick('ARTICULO CARO'), ['981', 1, 'pza', 1250, null, 1250]);
  assert.equal(t.lines.find(l => l.sku === '002').name, 'PAPAS RUSSET 1.36 K');
  assert.deepEqual(pick('LATA GRANDE 1.50'), ['777', 1, 'pza', 29.9, null, 29.9]); // a size is not a price
  assert.equal(t.lines.at(-1).kind, 'charge');
  assert.ok(t.lines.every(l => !l.doubt));
});

test('Soriana: una línea ilegible se reporta, no se pierde en silencio', () => {
  const t = parseTicket(SORIANA_2.replace('    4 693 ATUN MARINA AZUL EN      19.70             78.80', '    4 693 ATUN MARINA'));
  assert.deepEqual(t.unread, ['4 693 ATUN MARINA']);
  assert.notEqual(t.sum, t.total);
});

test('Carne Mart: categorías, kilos y total', () => {
  const t = parseTicket(CARNEMART);
  assert.equal(t.store_id, 'carnemart'); assert.equal(t.date, '2026-12-19'); assert.equal(t.total, 593.15); assert.equal(t.sum, 593.15);
  assert.deepEqual(t.lines.map(l => [l.category, l.quantity, l.name, l.regular_price, l.total]), [
    ['Res', 0.868, 'MOLIDA DE SIRLOIN', 149.9, 130.11], ['Aves', 2.866, 'PECHUGA PREMIUM S', 83.9, 240.46], ['Quesos', 1.392, 'QUESO ASADERO CON', 159.9, 222.58]]);
  assert.ok(t.fingerprint);
});

test('Carne Mart con errores de OCR: corrige un dígito y marca lo demás', () => {
  const t = parseTicket(CARNEMART.replace('2.866 PECHUGA PREMIUM S ', '2,066 PECHUGA PREMIUM $ ').replace('222.58', '222,58').replace('0.868 MOLIDA', '0.111 MOLIDA'));
  assert.equal(t.lines[1].quantity, 2.866); assert.ok(t.lines[1].fixed);
  assert.equal(t.lines[2].total, 222.58);
  assert.ok(t.lines[0].doubt); assert.equal(t.lines[0].quantity, 0.111);
});

test('Sin fecha legible no se puede guardar hasta escribirla', () => {
  const d = draftFromTicket(parseTicket(CARNEMART.replace('19/12/26', '1?/12/26')), 'foto');
  assert.equal(d.date, ''); assert.equal(draftProblem(d), 'Falta la fecha.');
  assert.equal(draftProblem({ ...d, date: '2026-12-19' }), null);
});

test('Otros textos no se confunden con un ticket', () => assert.equal(parseTicket('Factura de luz 100.00'), null));

test('Quincenas: día de pago, fin de mes corto y cambio de año', () => {
  assert.deepEqual(periodFor('2026-12-15'), { start: '2026-12-15', end: '2026-12-30' });
  assert.deepEqual(periodFor('2026-12-19'), { start: '2026-12-15', end: '2026-12-30' });
  assert.deepEqual(periodFor('2026-12-31'), { start: '2026-12-31', end: '2027-01-14' });
  assert.deepEqual(periodFor('2027-02-28'), { start: '2027-02-28', end: '2027-03-14' });
  assert.deepEqual(periodFor('2028-02-28'), { start: '2028-02-15', end: '2028-02-28' });
  const cal = { first_day: 1, second_day: 16 };
  assert.deepEqual(periodFor('2026-12-31', cal), { start: '2026-12-16', end: '2026-12-31' });
  // every day of three years belongs to exactly one period, whatever the start days
  for (const days of [undefined, cal, { first_day: 10, second_day: 30 }]) {
    let p = periodFor('2026-01-20', days);
    for (let i = 0; i < 72; i++) { const n = nextPeriod(p, days); assert.deepEqual(prevPeriod(n, days), p); assert.deepEqual(periodFor(p.end, days), p); p = n; }
  }
});

test('Presupuesto: se hereda, no aplica hacia atrás y cuenta las dos tiendas', () => {
  const budgets = [{ start_date: '2026-11-30', amount: 2500 }, { start_date: '2026-12-15', amount: 3000 }];
  assert.equal(budgetFor(budgets, periodFor('2026-11-20')), null);
  assert.equal(budgetFor(budgets, periodFor('2026-12-01')).amount, 2500);
  assert.equal(budgetFor(budgets, periodFor('2027-03-20')).amount, 3000);
  const s = summary({ budgets, period: periodFor('2026-12-20'), purchases: [{ date: '2026-12-15', total: 1602 }, { date: '2026-12-19', total: 593.15 }, { date: '2026-12-14', total: 999 }] });
  assert.equal(s.spent, 2195.15); assert.equal(s.available, 804.85); assert.equal(Math.round(s.pct), 73);
});

test('Asociación: conocido, sugerido, nuevo y ambiguo', () => {
  const ing = (id, name) => ({ id, name });
  const line = (name, sku = '1') => ({ kind: 'product', name, sku });
  const m = (l, products, ings) => matchLine(l, 'soriana', products, ings);
  assert.equal(m(line('AGUACATE XT. KG'), [], []).newName, 'Aguacate');
  assert.equal(m(line('AGUACATE XT. KG'), [], []).status, 'new');
  assert.equal(m(line('AGUACATE XT. KG'), [], [ing('a', 'aguacate')]).status, 'suggested');
  const known = [{ id: productId('soriana', '1', 'AGUACATE XT. KG'), store_id: 'soriana', sku: '1', name: 'AGUACATE XT. KG', ingredient_id: 'a' }];
  assert.deepEqual([m(line('AGUACATE XT. KG'), known, [ing('a', 'Aguacate')]).status, m(line('AGUACATE XT. KG'), known, [ing('a', 'Aguacate')]).ingredientId], ['known', 'a']);
  assert.equal(m(line('CEBOLLA MORADA KG'), [], [ing('c', 'Cebolla')]).status, 'ambiguous');
  assert.equal(suggestName('CREMA DENTAL OB FRE'), 'Pasta dental');
  assert.equal(suggestName('PAPAS CHIPS LIMON V'), 'Papas fritas');
  // the 3-digit SKU repeats between products
  assert.notEqual(productId('soriana', '002', 'MIEL DE ABEJA VALLE'), productId('soriana', '002', 'PAPAS RUSSET 1.36 K'));
});

test('Carne Mart: un nombre mal leído propone el producto de siempre, con confirmación', () => {
  const p = { id: productId('carnemart', null, 'MOLIDA DE SIRLOIN'), store_id: 'carnemart', sku: null, name: 'MOLIDA DE SIRLOIN', ingredient_id: 'r' };
  const r = matchLine({ kind: 'product', name: 'MOLIDA DE SIRLOTN', sku: null }, 'carnemart', [p], [{ id: 'r', name: 'Carne molida' }]);
  assert.deepEqual([r.status, r.productId, r.ingredientId], ['suggested', p.id, 'r']);
});

test('Precios: típico, alza fuerte con precio normal y sin mezclar unidades', () => {
  const rec = (date, regular_price, extra) => ({ date, regular_price, promo_price: null, unit: 'kg', position: 0, quantity: 1, product_id: 'p', ...extra });
  const s = productStats([rec('2026-12-15', 79.9, { promo_price: 59.9 }), rec('2026-09-23', 34.9), rec('2026-10-23', 36.9)]);
  assert.equal(s.typical, 36.9); assert.equal(s.usualBefore, 35.9); assert.ok(s.strongRise);
  assert.equal(productStats([rec('2026-09-23', 34.9)]).change, null);
  assert.equal(productStats([rec('2026-09-23', 5, { unit: 'pza' }), rec('2026-10-23', 36.9)]).change, null);
  assert.equal(productStats([rec('2026-09-23', 49.5), rec('2026-10-23', 49.5, { promo_price: 20 })]).change, 0);
  const idx = priceIndex({ ingredients: [{ id: 'i', name: 'Jitomate' }], products: [{ id: 'p', store_id: 'soriana', ingredient_id: 'i' }], records: [rec('2026-09-23', 34.9), rec('2026-12-15', 79.9)] });
  assert.equal(estimate(idx.rows[0], { unit: 'kg' }).price, 79.9);
  assert.equal(estimate(idx.rows[0], { storeId: 'carnemart' }), null);
});

test('Lista: lo ya comprado no se cuenta dos veces', () => {
  const t = listTotals([{ price: null, quantity: 1.5 }, { price: 10, quantity: 2, checked: true }, { price: 99, quantity: 1, purchase_id: 'x' }, { price: null, quantity: 1, none: true }], it => it.none ? null : 40);
  assert.deepEqual(t, { pending: 80, unpriced: 1, bought: 1, cart: 20 });
});

test('Números y fechas escritos a mano', () => {
  assert.deepEqual(['1,234.50', '1,5', '12', '', 'x', '$20', '1,234'].map(parseNum), [1234.5, 1.5, 12, null, null, 20, 1234]);
  assert.ok(validDate('2026-02-28')); assert.ok(!validDate('2026-02-30'));
  assert.match(idFrom('x'), /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
});
