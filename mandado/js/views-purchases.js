import { Back, Empty, Field, Icon, IngredientPicker, Num, Sheet, Units, go, html, useApp, useEffect, useRef, useState } from './ui.js';
import { STORES, money, norm, parseNum, qty, round2, shortDate, storeName, uuid } from './util.js';
import { deletePurchase, draftFromPurchase, draftFromTicket, draftProblem, draftSum, emptyDraft, findDuplicate, lineMatch, lineTotal, savePurchase, suggestionOf } from './actions.js';
import { readTicket } from './reader.js';
import { usePrices } from './views-prices.js';

export function ImportButton({ wide }) {
  const { draft, setDraft } = useApp();
  const input = useRef();
  const [step, setStep] = useState(null), [problem, setProblem] = useState(null);

  const read = async (file, storeId) => {
    setProblem(null);
    try {
      const { ticket, source } = await readTicket(file, { storeId, onStep: setStep });
      if (!ticket) setProblem({ file, text: 'No reconocí la tienda de este ticket. ¿De cuál es?' });
      else if (!ticket.lines.length) setProblem({ text: 'No encontré productos en este archivo. Si es una foto, intenta con más luz y el ticket estirado, o captura la compra a mano.' });
      else { await setDraft(draftFromTicket(ticket, source)); go('#/borrador'); }
    } catch (e) {
      console.error(e);
      setProblem({ text: 'No se pudo abrir el archivo. Revisa que sea un PDF o una foto.' });
    } finally { setStep(null); }
  };
  const chosen = e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file && (!draft || confirm('Tienes una compra sin guardar. ¿Reemplazarla con este ticket?'))) read(file);
  };
  return html`<label class="btn ${wide ? 'wide' : ''} ${step ? 'busy' : ''}"><${Icon} name="file" />${step ?? 'Importar ticket'}
      <input ref=${input} type="file" accept="application/pdf,image/*" hidden disabled=${!!step} onChange=${chosen} /></label>
    ${problem && html`<${Sheet} title="Importar ticket" onClose=${() => setProblem(null)}><p>${problem.text}</p>
      ${problem.file ? STORES.map(s => html`<button class="btn wide" onClick=${() => read(problem.file, s.id)}>${s.name}</button>`)
        : html`<button class="btn wide" onClick=${() => setProblem(null)}>Entendido</button>`}<//>`}`;
}

export function Purchases() {
  const { db, draft, setDraft } = useApp();
  const list = db.all('purchases').sort((a, b) => b.date.localeCompare(a.date) || b.edited_at - a.edited_at);
  const manual = async () => { if (!draft) await setDraft(emptyDraft()); go('#/borrador'); };
  return html`<h1>Compras</h1>
    <div class="two"><${ImportButton} wide /><button class="btn quiet wide" onClick=${manual}>${draft ? 'Continuar compra' : 'Capturar a mano'}</button></div>
    ${list.length ? html`<div class="rows">${list.map(p => html`<a class="row" href=${`#/compra/${p.id}`} key=${p.id}>
      <span><b>${storeName(p.store_id)}</b><small>${shortDate(p.date, true)}</small></span><span class="num">${money(p.total)}</span></a>`)}</div>`
      : html`<${Empty}>Importa el PDF de Soriana o una foto o PDF del ticket de Carne Mart.<//>`}`;
}

export function DraftView() {
  const { draft, setDraft } = useApp();
  if (!draft) return html`<${Back} to="#/compras"><h1>Compra</h1><//><${Empty}>No hay ninguna compra en captura.<//>`;
  return html`<${Editor} draft=${draft} change=${setDraft} isNew />`;
}

export function PurchaseView({ id }) {
  const { db } = useApp();
  const p = db.get('purchases', id);
  const [draft, setDraft] = useState(() => p && draftFromPurchase(db, p));
  if (!p || !draft) return html`<${Back} to="#/compras"><h1>Compra</h1><//><${Empty}>Esta compra ya no existe.<//>`;
  return html`<${Editor} draft=${draft} change=${setDraft} />`;
}

// The same editor reviews an imported ticket, captures a purchase by hand and edits a saved one.
function Editor({ draft: d, change, isNew }) {
  const { db, toast, setDraft } = useApp();
  const prices = usePrices();
  const [editing, setEditing] = useState(null), [matching, setMatching] = useState(null), [adding, setAdding] = useState(false);
  const openLists = db.all('lists').filter(l => db.all('list_items').some(i => i.list_id === l.id && !i.purchase_id)).sort((a, b) => b.for_date.localeCompare(a.for_date));
  const [listId, setListId] = useState(isNew ? openLists[0]?.id ?? '' : '');
  const busy = useRef(false);

  const set = patch => {
    const next = { ...d, ...patch };
    if (!next.totalTyped) next.total = next.lines.length ? String(draftSum(next)) : next.total;
    change(next);
  };
  const setLine = (key, patch) => set({ lines: d.lines.map(l => l.key === key ? { ...l, ...patch } : l) });

  const matches = new Map(d.lines.map(l => [l.key, lineMatch(db, d, l)]));
  const waiting = d.lines.filter(l => !l.choice && !['known', 'charge'].includes(matches.get(l.key).status));
  const easy = waiting.filter(l => suggestionOf(matches.get(l.key)));
  const acceptAll = () => set({ lines: d.lines.map(l => easy.includes(l) ? { ...l, choice: suggestionOf(matches.get(l.key)) } : l) });

  const sum = draftSum(d), total = parseNum(d.total), diff = total === null ? 0 : round2(total - sum);
  const problem = draftProblem(d);
  const dup = isNew ? findDuplicate(db, d) : null;

  const addLine = choice => {
    const ing = choice.ingredientId && db.get('ingredients', choice.ingredientId);
    const known = ing && prices.byId.get(ing.id)?.products.find(s => s.product.store_id === d.store_id);
    const name = ing?.name ?? choice.newName, key = uuid();
    set({ lines: [...d.lines, { key, kind: 'product', sku: known?.product.sku ?? null, name: known?.product.name ?? name, quantity: '1', unit: known?.unit ?? ing?.unit ?? 'pza',
      price: known ? String(known.last.regular_price) : '', promo: '', total: known ? String(known.last.regular_price) : '', productId: known?.product.id, choice }] });
    setEditing(key);
  };
  const save = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      await savePurchase(db, d, listId || null);
      if (isNew) await setDraft(null);
      toast('Compra guardada');
      go(isNew ? '#/' : '#/compras');
    } finally { busy.current = false; }
  };
  const discard = async () => {
    if (!confirm(isNew ? '¿Descartar esta compra?' : '¿Borrar esta compra? También se borran sus precios del historial.')) return;
    if (isNew) await setDraft(null); else await deletePurchase(db, d.id);
    go('#/compras');
  };
  const line = d.lines.find(l => l.key === editing), toMatch = d.lines.find(l => l.key === matching);

  return html`<${Back} to="#/compras"><h1>${isNew ? (d.source === 'manual' ? 'Nueva compra' : 'Revisar ticket') : 'Compra'}</h1><button class="link danger" onClick=${discard}>${isNew ? 'Descartar' : 'Borrar'}</button><//>
    ${dup && html`<div class="notice bad"><b>${dup.exact ? 'Este ticket ya está guardado.' : 'Ya hay una compra igual (misma tienda, fecha y total).'}</b><a href=${`#/compra/${dup.purchase.id}`}>Verla</a></div>`}
    ${d.notes.map(n => html`<div class="notice"><span>${n}</span></div>`)}
    <section class="card">
      <div class="two"><${Field} label="Tienda"><select value=${d.store_id} onChange=${e => set({ store_id: e.target.value })}>${STORES.map(s => html`<option value=${s.id}>${s.name}</option>`)}</select><//>
        <${Field} label="Fecha"><input type="date" required value=${d.date} onInput=${e => set({ date: e.target.value })} /><//></div>
      <${Field} label="Total del ticket"><${Num} class="big" value=${d.total} onInput=${v => change({ ...d, total: v, totalTyped: v !== '' })} /><//>
      ${d.lines.length > 0 && Math.abs(diff) >= 0.01 && html`<p class="warntext" data-t="diff">⚠ Los productos suman ${money(sum)}: ${diff > 0 ? 'faltan' : 'sobran'} ${money(Math.abs(diff))}. Revisa las líneas.</p>`}
      ${d.lines.length > 0 && Math.abs(diff) < 0.01 && d.source !== 'manual' && html`<p class="goodtext" data-t="balanced">✓ Los productos suman el total del ticket.</p>`}
    </section>

    ${waiting.length > 0 && html`<section class="card confirmbox"><b>${waiting.length === 1 ? '1 producto por confirmar' : `${waiting.length} productos por confirmar`}</b>
      <p class="muted">Confirma a qué ingrediente corresponde cada uno. Se recuerda para los siguientes tickets.</p>
      ${easy.length > 0 && html`<button class="btn quiet wide" onClick=${acceptAll}>Aceptar ${easy.length === 1 ? 'la sugerencia' : `las ${easy.length} sugerencias`}</button>`}</section>`}

    <div class="rows">${d.lines.map(l => {
      const m = matches.get(l.key), sug = suggestionOf(m), promo = parseNum(l.promo);
      const named = c => c.none ? 'Sin asociar' : c.newName ?? db.get('ingredients', c.ingredientId)?.name;
      return html`<div class="row line" key=${l.key}>
        <button class="grow" onClick=${() => setEditing(l.key)}>
          <span><b>${l.name}</b><small>${m.status === 'charge' ? 'Cargo que no es producto' : html`${qty(parseNum(l.quantity) ?? 0, l.unit)} × ${promo !== null ? html`<s>${money(parseNum(l.price))}</s> ${money(promo)} promo` : money(parseNum(l.price))}`}</small>
            ${l.doubt && html`<small class="warntext">⚠ Cantidad × precio no da el total: revísalo.</small>`}
            ${l.fixed && html`<small class="warntext">Cantidad corregida con el precio y el total.</small>`}</span>
          <span class="num">${money(parseNum(l.total) ?? 0)}</span></button>
        ${m.status !== 'charge' && html`<div class="match">${l.choice ? html`<button class="chip ok" onClick=${() => setMatching(l.key)}>✓ ${named(l.choice)}</button>`
          : m.status === 'known' ? html`<button class="chip" onClick=${() => setMatching(l.key)}>${db.get('ingredients', m.ingredientId).name}</button>`
          : sug ? html`<span>¿Es ${m.status === 'new' ? 'nuevo: ' : ''}<b>${named(sug)}</b>?</span><button class="chip ok" onClick=${() => setLine(l.key, { choice: sug })}>Sí</button><button class="chip" onClick=${() => setMatching(l.key)}>Otro</button>`
          : html`<span>Puede ser más de uno</span><button class="chip ok" onClick=${() => setMatching(l.key)}>Elegir</button>`}</div>`}</div>`; })}</div>
    <button class="btn quiet wide" onClick=${() => setAdding(true)}><${Icon} name="plus" />Agregar producto</button>

    ${isNew && openLists.length > 0 && html`<${Field} label="Marcar como comprado en la lista"><select value=${listId} onChange=${e => setListId(e.target.value)}><option value="">Ninguna</option>${openLists.map(l => html`<option value=${l.id}>${l.name}</option>`)}</select><//>`}
    ${problem && d.lines.length > 0 && html`<p class="warntext">${problem}</p>`}
    ${waiting.length > 0 && html`<p class="muted">Puedes guardar ya: lo que no confirmes queda «por asociar» en Precios.</p>`}
    <button class="btn wide" disabled=${!!problem || dup?.exact} onClick=${save}>Guardar compra${total ? ` · ${money(total)}` : ''}</button>

    ${line && html`<${LineSheet} key=${line.key} line=${line} onClose=${() => setEditing(null)} onSave=${p => { setLine(line.key, p); setEditing(null); }}
      onRemove=${() => { set({ lines: d.lines.filter(l => l.key !== line.key) }); setEditing(null); }} />`}
    ${toMatch && html`<${IngredientPicker} title=${toMatch.name} initial=${matches.get(toMatch.key).newName ?? ''} options=${matches.get(toMatch.key).options}
      none="Dejar sin asociar" onPick=${c => setLine(toMatch.key, { choice: c })} onClose=${() => setMatching(null)} />`}
    ${adding && html`<${IngredientPicker} title="Agregar producto" onPick=${addLine} onClose=${() => setAdding(false)} />`}`;
}

function LineSheet({ line, onSave, onRemove, onClose }) {
  const [l, setL] = useState(line);
  // Changing quantity or price recalculates the total; the total can still be typed as printed.
  const upd = patch => { const n = { ...l, ...patch }; const t = lineTotal(n); setL(t === null ? n : { ...n, total: String(t) }); };
  const ok = norm(l.name) && parseNum(l.quantity) > 0 && parseNum(l.price) !== null && parseNum(l.total) !== null && (l.promo === '' || parseNum(l.promo) !== null);
  const save = e => {
    e.preventDefault();
    if (!ok) return;
    onSave({ ...l, name: l.name.trim(), doubt: Math.abs((lineTotal(l) ?? 0) - parseNum(l.total)) > 0.02, fixed: false });
  };
  return html`<${Sheet} title=${line.name || 'Producto'} onClose=${onClose}><form onSubmit=${save}>
    <${Field} label="Nombre en el ticket"><input type="text" value=${l.name} onInput=${e => setL({ ...l, name: e.target.value })} /><//>
    ${l.kind === 'product' && html`<div class="two"><${Field} label="Cantidad"><${Num} value=${l.quantity} onInput=${v => upd({ quantity: v })} /><//><${Field} label="Unidad"><${Units} value=${l.unit} onChange=${unit => setL({ ...l, unit })} /><//></div>`}
    <div class="two"><${Field} label=${l.kind === 'product' ? `Precio normal por ${l.unit}` : 'Importe'}><${Num} value=${l.price} onInput=${v => upd({ price: v })} /><//>
      ${l.kind === 'product' && html`<${Field} label="Promoción (si hubo)"><${Num} value=${l.promo} onInput=${v => upd({ promo: v })} /><//>`}</div>
    <${Field} label="Total"><${Num} value=${l.total} onInput=${v => setL({ ...l, total: v })} /><//>
    <button class="btn wide" disabled=${!ok}>Listo</button><button type="button" class="btn quiet danger wide" onClick=${onRemove}>Quitar de la compra</button></form><//>`;
}
