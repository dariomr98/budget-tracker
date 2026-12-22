import { Back, Empty, Field, IngredientPicker, Num, Sheet, Units, html, useApp, useState } from './ui.js';
import { groupBy, money, norm, parseNum, qty, shortDate, storeName } from './util.js';
import { newIngredient } from './actions.js';
import { priceIndex } from './prices.js';
import { Rise } from './views-home.js';

// Recalculated only when the data changes.
let cache = {};
export function usePrices() {
  const { db, version } = useApp();
  if (cache.db !== db || cache.version !== version) {
    const index = priceIndex({ ingredients: db.all('ingredients'), products: db.all('products'), records: db.all('price_records') });
    cache = { db, version, index: { ...index, byId: new Map(index.rows.map(r => [r.ingredient.id, r])) } };
  }
  return cache.index;
}

const Change = ({ s }) => s.strongRise ? html`<${Rise} change=${s.change} />`
  : s.change === null || Math.abs(s.change) < 0.005 ? null : html`<span class="muted">${s.change > 0 ? '▲' : '▼'} ${Math.abs(Math.round(s.change * 100))}%</span>`;

export function Prices() {
  const { db, toast } = useApp(), prices = usePrices();
  const [q, setQ] = useState(''), [onlyRises, setOnly] = useState(false), [matching, setMatching] = useState(null);
  const rises = prices.rows.filter(r => r.rise);
  const rows = (onlyRises ? rises : prices.rows).filter(r => r.latest && norm(r.ingredient.name).includes(norm(q)));
  const unpriced = onlyRises ? [] : prices.rows.filter(r => !r.latest && norm(r.ingredient.name).includes(norm(q)));
  return html`<h1>Precios</h1>
    ${prices.unmatched.length > 0 && html`<section><h2>Por asociar (${prices.unmatched.length})</h2><div class="rows">${prices.unmatched.map(s => html`<button class="row" key=${s.product.id} onClick=${() => setMatching(s.product)}>
      <span><b>${s.product.name}</b><small>${storeName(s.product.store_id)} · ${money(s.last.regular_price)}/${s.unit}</small></span><span class="chip ok">Elegir</span></button>`)}</div></section>`}
    ${prices.rows.length > 0 && html`<input type="text" class="search" placeholder="Buscar producto" aria-label="Buscar producto" value=${q} onInput=${e => setQ(e.target.value)} />
      <div class="chips"><button class="chip ${onlyRises ? '' : 'on'}" aria-pressed=${!onlyRises} onClick=${() => setOnly(false)}>Todos</button><button class="chip ${onlyRises ? 'on' : ''}" aria-pressed=${onlyRises} onClick=${() => setOnly(true)}>▲ Alzas fuertes (${rises.length})</button></div>`}
    <div class="rows">${rows.map(r => { const s = r.rise ?? r.latest; return html`<a class="row" key=${r.ingredient.id} href=${`#/precio/${r.ingredient.id}`}>
      <span><b>${r.ingredient.name}</b><small>${storeName(s.product.store_id)} · ${shortDate(s.last.date)}</small></span>
      <span class="num"><span>${money(s.last.regular_price)}<small>/${s.unit}</small></span><${Change} s=${s} /></span></a>`; })}
      ${unpriced.map(r => html`<a class="row" key=${r.ingredient.id} href=${`#/precio/${r.ingredient.id}`}><span><b>${r.ingredient.name}</b></span><span class="num muted">Sin precio</span></a>`)}</div>
    ${!prices.rows.length && !prices.unmatched.length && html`<${Empty}>Importa un ticket y aquí verás cómo cambian los precios.<//>`}
    ${prices.rows.length > 0 && !rows.length && !unpriced.length && html`<${Empty}>${onlyRises ? 'Ningún producto subió 20% o más.' : 'Sin resultados.'}<//>`}
    ${matching && html`<${Rematch} product=${matching} onClose=${() => setMatching(null)} />`}`;
}

function Rematch({ product, onClose }) {
  const { db, toast } = useApp();
  const pick = async c => {
    const changes = [];
    let id = c.ingredientId ?? null;
    if (c.newName) { const ing = newIngredient(db, c.newName, product.unit); changes.push(['ingredients', ing]); id = ing.id; }
    changes.push(['products', { id: product.id, ingredient_id: id }]);
    await db.save(changes);
    toast('Asociación guardada');
  };
  return html`<${IngredientPicker} title=${product.name} onPick=${pick} onClose=${onClose} none=${product.ingredient_id ? 'Dejar sin asociar' : null} />`;
}

export function PriceDetail({ id }) {
  const { db } = useApp(), prices = usePrices();
  const [editing, setEditing] = useState(false), [product, setProduct] = useState(null), [matching, setMatching] = useState(null);
  const row = prices.byId.get(id);
  if (!row) return html`<${Back} to="#/precios"><h1>Precio</h1><//><${Empty}>Este ingrediente ya no existe.<//>`;
  return html`<${Back} to="#/precios"><h1>${row.ingredient.name}</h1><button class="link" onClick=${() => setEditing(true)}>Editar</button><//>
    ${row.products.map(s => html`<section class="card" key=${s.product.id}>
      <div class="between"><div><b>${s.product.name}</b><br /><small class="muted">${storeName(s.product.store_id)}${s.product.content_qty ? ` · contiene ${qty(s.product.content_qty, s.product.content_unit)}` : ''}</small></div><button class="link" onClick=${() => setProduct(s.product)}>Editar</button></div>
      <div class="stats"><div><small>Último</small><b>${money(s.last.regular_price)}/${s.unit}</b></div><div><small>Típico</small><b>${money(s.typical)}/${s.unit}</b></div>
        <div><small>Cambio</small>${s.change === null ? '—' : html`<${Change} s=${s} />`}${s.change !== null && Math.abs(s.change) < 0.005 && 'Igual'}</div></div>
      ${s.strongRise && html`<p class="badtext">Alza fuerte: antes costaba normalmente ${money(s.usualBefore)}.</p>`}
      <${Chart} records=${s.records} unit=${s.unit} />
      <table><thead><tr><th>Fecha</th><th>Cantidad</th><th>Normal</th><th>Promo</th><th>Total</th></tr></thead><tbody>${[...s.records].reverse().map(r => html`<tr key=${r.id}>
        <td><a href=${`#/compra/${r.purchase_id}`}>${shortDate(r.date, true)}</a></td><td>${qty(r.quantity, r.unit)}</td><td>${money(r.regular_price)}</td><td>${r.promo_price === null ? '—' : money(r.promo_price)}</td><td>${money(r.total)}</td></tr>`)}</tbody></table></section>`)}
    ${!row.products.length && html`<${Empty}>Todavía no hay compras de este ingrediente.<//>`}
    ${editing && html`<${IngredientSheet} ingredient=${row.ingredient} onClose=${() => setEditing(false)} />`}
    ${product && html`<${ProductSheet} product=${product} onRematch=${() => { setMatching(product); setProduct(null); }} onClose=${() => setProduct(null)} />`}
    ${matching && html`<${Rematch} product=${matching} onClose=${() => setMatching(null)} />`}`;
}

function IngredientSheet({ ingredient, onClose }) {
  const { db } = useApp();
  const [name, setName] = useState(ingredient.name), [unit, setUnit] = useState(ingredient.unit);
  const taken = db.all('ingredients').some(i => i.id !== ingredient.id && norm(i.name) === norm(name));
  const save = async e => { e.preventDefault(); if (!norm(name) || taken) return; await db.save([['ingredients', { id: ingredient.id, name: name.trim(), unit }]]); onClose(); };
  return html`<${Sheet} title="Editar ingrediente" onClose=${onClose}><form onSubmit=${save}>
    <${Field} label="Nombre" hint=${taken ? 'Ya hay un ingrediente con ese nombre.' : null}><input type="text" value=${name} onInput=${e => setName(e.target.value)} /><//>
    <${Field} label="Se compra por"><${Units} value=${unit} onChange=${setUnit} /><//>
    <button class="btn wide" disabled=${!norm(name) || taken}>Guardar</button></form><//>`;
}

function ProductSheet({ product, onRematch, onClose }) {
  const { db } = useApp();
  const [n, setN] = useState(product.content_qty ? String(product.content_qty) : ''), [u, setU] = useState(product.content_unit ?? 'g');
  const ok = n === '' || parseNum(n) > 0;
  const save = async e => { e.preventDefault(); if (!ok) return; await db.save([['products', { id: product.id, content_qty: n === '' ? null : parseNum(n), content_unit: n === '' ? null : u }]]); onClose(); };
  return html`<${Sheet} title=${product.name} onClose=${onClose}><form onSubmit=${save}>
    ${product.unit === 'pza' && html`<div class="two"><${Field} label="Contenido por pieza (opcional)" hint="Servirá para las recetas."><${Num} value=${n} onInput=${setN} placeholder="400" /><//>
      <${Field} label="Unidad"><select value=${u} onChange=${e => setU(e.target.value)}>${['g', 'kg', 'ml', 'l', 'pza'].map(x => html`<option>${x}</option>`)}</select><//></div>
    <button class="btn wide" disabled=${!ok}>Guardar</button>`}
    <button type="button" class="btn quiet wide" onClick=${onRematch}>Cambiar de ingrediente</button></form><//>`;
}

// Regular price over time; promotions as separate marks. The table below holds the same values.
const W = 340, H = 150, L = 46, R = 14, T = 12, B = 22;
function niceTicks(lo, hi) {
  const raw = (hi - lo || hi || 1) / 3, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(x => x >= raw);
  const out = [];
  for (let v = Math.floor(lo / step) * step; ; v += step) { out.push(Math.round(v * 100) / 100); if (v >= hi) break; }
  return out;
}
function Chart({ records, unit }) {
  const [at, setAt] = useState(null);
  const points = [...groupBy(records, r => r.date).values()].map(g => g.at(-1));
  if (points.length < 2) return null;
  const values = points.flatMap(r => r.promo_price === null ? [r.regular_price] : [r.regular_price, r.promo_price]);
  const ticks = niceTicks(Math.min(...values), Math.max(...values));
  const t0 = Date.parse(points[0].date), t1 = Date.parse(points.at(-1).date);
  const x = r => L + (Date.parse(r.date) - t0) / (t1 - t0) * (W - L - R);
  const y = v => H - B - (v - ticks[0]) / ((ticks.at(-1) - ticks[0]) || 1) * (H - T - B);
  const promos = points.some(r => r.promo_price !== null);
  const move = e => {
    const box = e.currentTarget.getBoundingClientRect(), px = (e.clientX - box.left) / box.width * W;
    setAt(points.reduce((b, r) => Math.abs(x(r) - px) < Math.abs(x(b) - px) ? r : b));
  };
  return html`<figure class="chart">
    ${promos && html`<figcaption><span><i class="k1"></i>Precio normal</span><span><i class="k2"></i>Promoción</span></figcaption>`}
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolución del precio por ${unit}; los valores están en la tabla" onPointerMove=${move} onPointerDown=${move} onPointerLeave=${() => setAt(null)}>
      ${ticks.map(v => html`<line class="grid" x1=${L} x2=${W - R} y1=${y(v)} y2=${y(v)} /><text x=${L - 6} y=${y(v) + 3.5} text-anchor="end">$${v}</text>`)}
      <text x=${L} y=${H - 6}>${shortDate(points[0].date)}</text><text x=${W - R} y=${H - 6} text-anchor="end">${shortDate(points.at(-1).date)}</text>
      ${at && html`<line class="cross" x1=${x(at)} x2=${x(at)} y1=${T} y2=${H - B} />`}
      <path class="s1" d=${points.map((r, i) => `${i ? 'L' : 'M'}${x(r)} ${y(r.regular_price)}`).join('')} />
      ${points.map(r => html`<circle class="d1" cx=${x(r)} cy=${y(r.regular_price)} r="4.5" />${r.promo_price !== null && html`<rect class="d2" x=${x(r) - 4} y=${y(r.promo_price) - 4} width="8" height="8" />`}`)}
    </svg>
    ${at && html`<div class="tip" style=${`left:${Math.min(72, Math.max(28, x(at) / W * 100))}%`}><b>${money(at.regular_price)}/${unit}</b>${at.promo_price !== null && html`<span>${money(at.promo_price)} promoción</span>`}<small>${shortDate(at.date, true)}</small></div>`}
  </figure>`;
}
