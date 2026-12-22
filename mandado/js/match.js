// Ticket line -> product of that store -> catalog ingredient.
import { idFrom, norm } from './util.js';

// What common ticket names mean. First match wins, so specific entries go before general ones.
// These are only suggestions: the person confirms every new product.
const HINTS = [
  [/^CREMA DENTAL|^PASTA DENTAL/, 'Pasta dental'], [/^SHAMPOO/, 'Shampoo'], [/^SARTEN/, 'Sartén'],
  [/^PAPEL HIG/, 'Papel higiénico'], [/^SERVILLETA/, 'Servilletas'], [/^DETERGENTE/, 'Detergente'], [/^JABON/, 'Jabón'],
  [/^AGUACATE/, 'Aguacate'], [/^APIO/, 'Apio'], [/^ARROZ/, 'Arroz'], [/^ATUN/, 'Atún'], [/^AVENA/, 'Avena'],
  [/^AZUCAR/, 'Azúcar'], [/^ACEITE/, 'Aceite'], [/^AJO/, 'Ajo'], [/^BAGUETTE/, 'Baguette'],
  [/^BARRA YUCATECA/, 'Barra yucateca'], [/^BROCOLI/, 'Brócoli'], [/^CAFE/, 'Café'], [/^CALABAZA/, 'Calabaza'],
  [/^CEBOLLA BLANCA/, 'Cebolla blanca'], [/^CEBOLLA CAMBRAY/, 'Cebolla cambray'], [/^CEBOLLA MORADA/, 'Cebolla morada'],
  [/^CHAMPI/, 'Champiñón'], [/^CHILE POBLANO/, 'Chile poblano'], [/^CHILE JALAP/, 'Chile jalapeño'], [/^CHILE SERRANO/, 'Chile serrano'],
  [/^CILANTRO/, 'Cilantro'], [/^CONSOME/, 'Consomé'], [/^CREMA ACIDA/, 'Crema ácida'], [/^DONA /, 'Dona'],
  [/^ESPINACA/, 'Espinaca'], [/^FRESA/, 'Fresa'], [/FRIJOL/, 'Frijoles'], [/^GRANOLA/, 'Granola'], [/^HUEVO/, 'Huevo'],
  [/^JAMON/, 'Jamón'], [/^JENGIBRE/, 'Jengibre'], [/^JITOMATE/, 'Jitomate'], [/^LECHE /, 'Leche'], [/^LECHUGA/, 'Lechuga'],
  [/^LIMON/, 'Limón'], [/^MANTEQUILLA/, 'Mantequilla'], [/^MANZANA/, 'Manzana'], [/^MEDIA CREMA/, 'Media crema'],
  [/^MIEL/, 'Miel'], [/^MIX (DE )?(MORAS|FRUTOS)/, 'Moras congeladas'], [/^MOLIDA|^CARNE MOLIDA/, 'Carne molida'],
  [/^NARANJA/, 'Naranja'], [/^NATURE S HEART ALME/, 'Leche de almendra'], [/^NOPAL/, 'Nopal'], [/^PAN /, 'Pan'],
  [/^PAPAS CHIPS/, 'Papas fritas'], [/^PAPAS? (BLANCA|RUSSET|CAMBRAY)/, 'Papa'], [/^PAPAYA/, 'Papaya'], [/^PASTA/, 'Pasta'],
  [/^PECHUGA (DE )?PAVO/, 'Pechuga de pavo'], [/^PECHUGA/, 'Pechuga de pollo'], [/^MUSLO|^PIERNA.*POLLO/, 'Muslo de pollo'],
  [/^PEPINO/, 'Pepino'], [/^PIMIENTO/, 'Pimiento'], [/^PINA /, 'Piña'], [/^PLATANO/, 'Plátano'],
  [/^QUESO PHILA/, 'Queso crema'], [/^QUESO ASADERO/, 'Queso asadero'], [/^QUESO (\w+)/, m => `Queso ${m[1].toLowerCase()}`],
  [/^SAL /, 'Sal'], [/^TOCINO/, 'Tocino'], [/^TOMATE/, 'Tomate'], [/^TORTILLA MAIZ/, 'Tortilla de maíz'], [/^TORTILLA.*HARINA/, 'Tortilla de harina'],
  [/^YOGH?URT/, 'Yogurt'], [/^ZANAHORIA/, 'Zanahoria'],
];

export function suggestName(ticketName) {
  const n = norm(ticketName);
  for (const [re, name] of HINTS) {
    const m = `${n} `.match(re);
    if (m) return typeof name === 'function' ? name(m) : name;
  }
  const clean = n.replace(/\b(KG|GR?|ML|LT?|PZA?S?|\d+)\b/g, ' ').replace(/\s+/g, ' ').trim() || n;
  return clean[0] + clean.slice(1).toLowerCase();
}

const stem = w => w.replace(/(?<=[^AEIOU])ES$|S$/, '');
const words = s => norm(s).split(' ').filter(w => w.length > 2).map(stem);

// The product's identity within a store. Soriana's 3-digit SKU repeats between different products
// (002 is both a honey and a potato), so the name is part of it.
export const productId = (storeId, sku, name) => idFrom(`product|${storeId}|${sku ?? ''}|${norm(name)}`);

// Edit distance, for names that OCR read slightly differently ("SIRLOTN").
function distance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] !== b[j - 1]));
    prev = cur;
  }
  return prev[b.length];
}
function similarProduct(line, storeId, products) {
  const n = norm(line.name);
  let best = null;
  for (const p of products) {
    if (p.store_id !== storeId || p.sku || !p.ingredient_id) continue;
    const m = norm(p.name), d = distance(n, m) / Math.max(n.length, m.length);
    if (d <= 0.2 && (!best || d < best.d)) best = { p, d };
  }
  return best?.p ?? null;
}

/* How a line relates to the catalog:
   known      matched before: nothing to ask
   suggested  one likely ingredient already in the catalog: confirm
   new        nothing like it in the catalog: confirm the new name
   ambiguous  several possible ingredients: the person has to choose */
export function matchLine(line, storeId, products, ingredients) {
  if (line.kind === 'charge') return { status: 'charge' };
  const id = productId(storeId, line.sku, line.name);
  const known = products.find(p => p.id === id);
  if (known?.ingredient_id && ingredients.some(i => i.id === known.ingredient_id)) {
    return { status: 'known', productId: id, ingredientId: known.ingredient_id };
  }
  if (!line.sku) {
    const like = similarProduct(line, storeId, products);
    // Same product as before, with the name misread: keep a single price history.
    if (like && ingredients.some(i => i.id === like.ingredient_id)) {
      return { status: 'suggested', productId: like.id, ingredientId: like.ingredient_id };
    }
  }
  const name = suggestName(line.name);
  const exact = ingredients.find(i => norm(i.name) === norm(name));
  if (exact) return { status: 'suggested', productId: id, ingredientId: exact.id };

  const have = new Set([...words(line.name), ...words(name)]);
  const options = ingredients.filter(i => { const w = words(i.name); return w.length && w.every(x => have.has(x)); });
  if (options.length) return { status: 'ambiguous', productId: id, newName: name, options: options.map(i => i.id) };
  return { status: 'new', productId: id, newName: name };
}
