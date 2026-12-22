import { createContext, html, useContext, useEffect, useRef, useState } from '../lib/preact-htm.js';
import { norm } from './util.js';

export { html, useEffect, useRef, useState, useContext };
export const App = createContext(null);          // { db, sync, session, period helpers, toast }
export const useApp = () => useContext(App);
export const go = hash => { location.hash = hash; };

const PATHS = {
  home: 'M3 11l9-8 9 8M5 9.5V20h5v-6h4v6h5V9.5',
  list: 'M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2',
  bag: 'M5 8h14l1 13H4L5 8zM9 8V6a3 3 0 016 0v2',
  trend: 'M3 17l6-6 4 4 8-9M15 6h6v6',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5',
  plus: 'M12 5v14M5 12h14', up: 'M12 19V5M6 11l6-6 6 6', back: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', close: 'M6 6l12 12M18 6L6 18',
  file: 'M12 15V4M8 8l4-4 4 4M5 14v6h14v-6',
};
export const Icon = ({ name }) => html`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d=${PATHS[name]} /></svg>`;

export const Back = ({ to, children }) => html`<div class="viewhead"><a class="iconbtn" href=${to} aria-label="Volver"><${Icon} name="back" /></a>${children}</div>`;

export const Empty = ({ children }) => html`<p class="empty">${children}</p>`;

export function Sheet({ title, onClose, children }) {
  const ref = useRef();
  useEffect(() => { ref.current.showModal(); }, []);
  return html`<dialog class="sheet" ref=${ref} aria-label=${title} onCancel=${e => { e.preventDefault(); onClose(); }}
      onClick=${e => { if (e.target === ref.current) onClose(); }}>
    <div class="sheetbody">
      <div class="sheethead"><h2>${title}</h2><button class="iconbtn" aria-label="Cerrar" onClick=${onClose}><${Icon} name="close" /></button></div>
      ${children}
    </div>
  </dialog>`;
}

export const Field = ({ label, hint, children }) => html`<label class="field"><span>${label}</span>${children}${hint && html`<small>${hint}</small>`}</label>`;

export const Num = ({ value, onInput, ...rest }) => html`<input type="text" inputmode="decimal" autocomplete="off" value=${value}
  onInput=${e => onInput(e.target.value)} onFocus=${e => e.target.select()} ...${rest} />`;

export const Units = ({ value, onChange }) => html`<select value=${value} onChange=${e => onChange(e.target.value)} aria-label="Unidad">
  <option value="kg">kg</option><option value="pza">pza</option></select>`;

// Search the catalog, or create from what was typed. With "marked", it stays open to add several.
export function IngredientPicker({ title, initial = '', options = null, marked = null, none = null, onPick, onClose }) {
  const { db } = useApp();
  const [q, setQ] = useState(initial);
  const all = db.all('ingredients').sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const key = norm(q);
  const found = all.filter(i => norm(i.name).includes(key));
  const suggested = options ? all.filter(i => options.includes(i.id)) : [];
  const exists = all.some(i => norm(i.name) === key);
  const pick = c => { onPick(c); if (marked) setQ(''); else onClose(); };
  const Row = i => html`<button class="pickrow" key=${i.id} disabled=${marked?.has(i.id)} onClick=${() => pick({ ingredientId: i.id })}>
    <span>${i.name}</span>${marked?.has(i.id) && html`<small>en la lista</small>`}</button>`;
  return html`<${Sheet} title=${title} onClose=${onClose}>
    <input type="text" class="search" placeholder="Buscar o escribir uno nuevo" aria-label="Buscar ingrediente" value=${q} onInput=${e => setQ(e.target.value)} />
    ${key && !exists && html`<button class="pickrow create" onClick=${() => pick({ newName: q.trim() })}><${Icon} name="plus" /><span>Crear «${q.trim()}»</span></button>`}
    ${suggested.length > 0 && html`<h3>Posibles</h3>${suggested.map(Row)}<h3>Todo el catálogo</h3>`}
    <div class="picklist">${(suggested.length && found.length === 0 ? all : found).map(Row)}</div>
    ${!all.length && !key && html`<${Empty}>Tu catálogo está vacío. Escribe el primer ingrediente.<//>`}
    ${none && html`<button class="btn quiet wide" onClick=${() => pick({ none: true })}>${none}</button>`}
  <//>`;
}
