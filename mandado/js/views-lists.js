import { Back, Empty, Field, Icon, IngredientPicker, Num, Sheet, Units, go, html, useApp, useState } from './ui.js';
import { nextPeriod, periodFor, summary } from './periods.js';
import { STORES, groupBy, money, norm, parseNum, qty, round2, shortDate, storeName, today, uuid } from './util.js';
import { deleteList, newIngredient } from './actions.js';
import { estimate, listTotals } from './prices.js';
import { usePrices } from './views-prices.js';
import { periodLabel } from './views-home.js';

const itemPrice = (prices, it) => it.price ?? estimate(prices.byId.get(it.ingredient_id), { storeId: it.store_id, unit: it.unit })?.price ?? null;

export function useListTotals() {
  const { db } = useApp(), prices = usePrices();
  const items = groupBy(db.all('list_items'), i => i.list_id);
  return id => { const mine = items.get(id) ?? []; return { count: mine.length, ...listTotals(mine, it => itemPrice(prices, it)) }; };
}

export function Lists() {
  const { db, days } = useApp();
  const totals = useListTotals();
  const lists = db.all('lists').sort((a, b) => b.for_date.localeCompare(a.for_date) || b.edited_at - a.edited_at);
  const create = async () => {
    const id = uuid(), date = today();
    await db.save([['lists', { id, name: `Mandado ${shortDate(date)}`, for_date: date }]]);
    go(`#/lista/${id}`);
  };
  return html`<div class="between"><h1>Listas</h1><button class="btn" onClick=${create}><${Icon} name="plus" />Nueva lista</button></div>
    ${lists.length ? html`<div class="rows">${lists.map(l => { const t = totals(l.id); return html`<a class="row" href=${`#/lista/${l.id}`} key=${l.id}>
      <span><b>${l.name}</b><small>${periodLabel(periodFor(l.for_date, days))} · ${t.count} productos${t.bought ? `, ${t.bought} comprados` : ''}</small></span>
      <span class="num">${money(t.pending)}</span></a>`; })}</div>` : html`<${Empty}>Crea una lista para ver cuánto costaría el mandado antes de salir.<//>`}`;
}

export function ListView({ id }) {
  const { db, days, toast } = useApp();
  const prices = usePrices();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [options, setOptions] = useState(false);
  const list = db.get('lists', id);
  if (!list) return html`<${Back} to="#/listas"><h1>Lista</h1><//><${Empty}>Esta lista ya no existe.<//>`;

  const items = db.all('list_items').filter(i => i.list_id === id).sort((a, b) => a.position - b.position);
  const t = listTotals(items, it => itemPrice(prices, it));
  const period = periodFor(list.for_date, days);
  const s = summary({ budgets: db.all('budgets'), purchases: db.all('purchases'), period });
  const rest = s.available === null ? null : round2(s.available - t.pending);

  const add = async choice => {
    const changes = [];
    let ing = choice.ingredientId && db.get('ingredients', choice.ingredientId);
    if (!ing) { ing = newIngredient(db, choice.newName, 'pza'); changes.push(['ingredients', ing]); }
    const e = estimate(prices.byId.get(ing.id));
    // Start from what was bought last time: usually the same amount is needed again.
    changes.push(['list_items', { id: uuid(), list_id: id, ingredient_id: ing.id, store_id: e?.storeId ?? null, quantity: e?.quantity ?? 1, unit: e?.unit ?? ing.unit,
      price: null, checked: false, purchase_id: null, position: Date.now() }]);
    await db.save(changes);
    toast(`${ing.name} agregado`);
  };
  const toggle = it => db.save([['list_items', { id: it.id, checked: !it.checked }]]);
  const groups = [...STORES.map(x => x.id), null].map(st => [st, items.filter(i => (i.store_id ?? null) === st)]).filter(g => g[1].length);

  return html`<${Back} to="#/listas"><h1>${list.name}</h1><button class="link" onClick=${() => setOptions(true)}>Opciones</button><//>
    <section class="card sticky">
      <div class="between"><span>Total estimado</span><strong class="big" data-t="estimate">${money(t.pending)}</strong></div>
      ${rest === null ? html`<p class="muted">Sin presupuesto para ${periodLabel(period)}. <a href="#/">Definirlo</a></p>`
        : html`<div class="between ${rest < 0 ? 'badtext' : ''}" data-t="rest"><span>${rest < 0 ? '⚠ Te faltarían' : 'Te sobrarían'}</span><b>${money(Math.abs(rest))} <small class="muted">de ${money(s.available)} disponibles</small></b></div>`}
      ${t.cart > 0 && html`<div class="between muted"><span>En el carrito</span><span>${money(t.cart)}</span></div>`}
      ${t.unpriced > 0 && html`<p class="muted">${t.unpriced === 1 ? '1 producto sin precio: no está' : `${t.unpriced} productos sin precio: no están`} en el total.</p>`}
    </section>
    <button class="btn wide" onClick=${() => setAdding(true)}><${Icon} name="plus" />Agregar productos</button>
    ${groups.map(([st, list]) => html`<section key=${st}><h2>${st ? storeName(st) : 'Cualquier tienda'}</h2><div class="rows">${list.map(it => {
      const ing = db.get('ingredients', it.ingredient_id), price = itemPrice(prices, it), rise = prices.byId.get(it.ingredient_id)?.rise;
      return html`<div class="row item ${it.checked || it.purchase_id ? 'done' : ''}" key=${it.id}>
        <input type="checkbox" checked=${it.checked || !!it.purchase_id} disabled=${!!it.purchase_id} onChange=${() => toggle(it)} aria-label=${ing?.name} />
        <button class="grow" onClick=${() => setEditing(it.id)}><span><b>${ing?.name ?? '—'}</b><small>${qty(it.quantity, it.unit)}${price !== null ? ` × ${money(price)}${it.price === null ? '' : ' (tu precio)'}` : ''}${it.purchase_id ? ' · comprado' : ''}${rise && !it.purchase_id ? ` · ▲ subió ${Math.round(rise.change * 100)}%` : ''}</small></span>
          <span class="num">${price === null ? 'Sin precio' : money(round2(price * it.quantity))}</span></button></div>`; })}</div></section>`)}
    ${!items.length && html`<${Empty}>Agrega productos: el precio sale de tus tickets.<//>`}
    ${adding && html`<${IngredientPicker} title="Agregar a la lista" marked=${new Set(items.map(i => i.ingredient_id))} onPick=${add} onClose=${() => setAdding(false)} />`}
    ${editing && db.get('list_items', editing) && html`<${ItemSheet} item=${db.get('list_items', editing)} onClose=${() => setEditing(null)} />`}
    ${options && html`<${ListOptions} list=${list} onClose=${() => setOptions(false)} />`}`;
}

function ItemSheet({ item, onClose }) {
  const { db } = useApp(), prices = usePrices();
  const [q, setQ] = useState(String(item.quantity)), [unit, setUnit] = useState(item.unit);
  const [store, setStore] = useState(item.store_id ?? ''), [price, setPrice] = useState(item.price === null ? '' : String(item.price));
  const e = estimate(prices.byId.get(item.ingredient_id), { storeId: store || null, unit });
  const ok = parseNum(q) > 0 && (price === '' || parseNum(price) >= 0 && parseNum(price) !== null);
  const save = async ev => {
    ev.preventDefault();
    if (!ok) return;
    await db.save([['list_items', { id: item.id, quantity: parseNum(q), unit, store_id: store || null, price: price === '' ? null : parseNum(price) }]]);
    onClose();
  };
  return html`<${Sheet} title=${db.get('ingredients', item.ingredient_id)?.name ?? 'Producto'} onClose=${onClose}><form onSubmit=${save}>
    <div class="two"><${Field} label="Cantidad"><${Num} value=${q} onInput=${setQ} /><//><${Field} label="Unidad"><${Units} value=${unit} onChange=${setUnit} /><//></div>
    <${Field} label="Tienda"><select value=${store} onChange=${ev => setStore(ev.target.value)}><option value="">Cualquiera</option>${STORES.map(s => html`<option value=${s.id}>${s.name}</option>`)}</select><//>
    <${Field} label=${`Precio por ${unit} (opcional)`} hint=${e ? `Si lo dejas vacío usa el último precio normal: ${money(e.price)} del ${shortDate(e.date)}.` : 'Sin historial para esta tienda y unidad.'}>
      <${Num} value=${price} onInput=${setPrice} placeholder=${e ? String(e.price) : ''} /><//>
    <button class="btn wide" disabled=${!ok}>Guardar</button>
    <button type="button" class="btn quiet danger wide" onClick=${async () => { onClose(); await db.remove([['list_items', item.id]]); }}>Quitar de la lista</button></form><//>`;
}

function ListOptions({ list, onClose }) {
  const { db, days } = useApp();
  const [name, setName] = useState(list.name), [date, setDate] = useState(list.for_date);
  const cur = periodFor(today(), days), nxt = nextPeriod(cur, days), own = periodFor(list.for_date, days);
  const choices = [cur, nxt, own].filter((p, i, a) => a.findIndex(x => x.start === p.start) === i);
  const save = async e => { e.preventDefault(); if (!norm(name)) return; await db.save([['lists', { id: list.id, name: name.trim(), for_date: date }]]); onClose(); };
  return html`<${Sheet} title="Opciones de la lista" onClose=${onClose}><form onSubmit=${save}>
    <${Field} label="Nombre"><input type="text" value=${name} onInput=${e => setName(e.target.value)} /><//>
    <${Field} label="Quincena que la paga"><select value=${periodFor(date, days).start} onChange=${e => setDate(e.target.value)}>
      ${choices.map(p => html`<option value=${p.start}>${periodLabel(p)}</option>`)}</select><//>
    <button class="btn wide" disabled=${!norm(name)}>Guardar</button>
    <button type="button" class="btn quiet danger wide" onClick=${async () => { if (!confirm(`¿Borrar la lista «${list.name}»?`)) return; go('#/listas'); await deleteList(db, list.id); }}>Borrar lista</button></form><//>`;
}
