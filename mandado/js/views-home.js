import { Empty, Field, Icon, Num, Sheet, go, html, useApp, useState } from './ui.js';
import { daysLeft, nextPeriod, periodFor, prevPeriod, summary } from './periods.js';
import { money, parseNum, shortDate, storeName, today } from './util.js';
import { saveBudget } from './actions.js';
import { ImportButton } from './views-purchases.js';
import { usePrices } from './views-prices.js';
import { useListTotals } from './views-lists.js';

export const periodLabel = p => `${shortDate(p.start)} – ${shortDate(p.end)}`;

function BudgetSheet({ period, amount, onClose }) {
  const { db, toast } = useApp();
  const [v, setV] = useState(amount === null ? '' : String(amount));
  const n = parseNum(v);
  const save = async e => {
    e.preventDefault();
    if (n === null || n < 0) return;
    await saveBudget(db, period, n);
    toast('Presupuesto guardado');
    onClose();
  };
  return html`<${Sheet} title="Presupuesto de la quincena" onClose=${onClose}><form onSubmit=${save}>
    <p class="muted">${periodLabel(period)}. Cubre todo el mandado: Soriana y Carne Mart.</p>
    <${Field} label="Monto en pesos" hint="Las quincenas siguientes usan el mismo monto hasta que lo cambies."><${Num} class="big" value=${v} onInput=${setV} /><//>
    <button class="btn wide" disabled=${n === null || n < 0}>Guardar</button></form><//>`;
}

export function Home() {
  const { db, days, draft } = useApp();
  const current = periodFor(today(), days);
  const [period, setPeriod] = useState(current);
  const [editing, setEditing] = useState(false);
  const prices = usePrices();
  const totals = useListTotals();
  const s = summary({ budgets: db.all('budgets'), purchases: db.all('purchases'), period });
  const isCurrent = period.start === current.start;
  const level = s.pct === null ? '' : s.available < 0 ? 'bad' : s.pct >= 80 ? 'warn' : '';
  const purchases = db.all('purchases').filter(p => p.date >= period.start && p.date <= period.end).sort((a, b) => b.date.localeCompare(a.date));
  const lists = db.all('lists').filter(l => l.for_date >= period.start && l.for_date <= period.end);
  const rises = prices.rows.filter(r => r.rise).sort((a, b) => b.rise.change - a.rise.change).slice(0, 4);
  const left = daysLeft(period);

  return html`
    ${draft && html`<a class="notice" href="#/borrador"><b>Tienes una compra sin guardar</b><span>Continuar</span></a>`}
    <section class="card budget">
      <div class="periodnav">
        <button class="iconbtn" aria-label="Quincena anterior" onClick=${() => setPeriod(prevPeriod(period, days))}><${Icon} name="back" /></button>
        <div><b>${periodLabel(period)}</b><small>${isCurrent ? (left === 1 ? 'Último día' : `Quedan ${left} días`) : period.start > current.start ? 'Próxima' : 'Anterior'}</small></div>
        <button class="iconbtn" aria-label="Quincena siguiente" onClick=${() => setPeriod(nextPeriod(period, days))}><${Icon} name="next" /></button>
      </div>
      ${s.amount === null ? html`<div class="center"><p>Aún no hay presupuesto para esta quincena.</p>
          ${s.spent > 0 && html`<p class="muted">Llevas ${money(s.spent)} gastados.</p>`}
          <button class="btn" onClick=${() => setEditing(true)}>Definir presupuesto</button></div>` : html`
        <div class="hero ${level}"><small>${s.available < 0 ? 'Te pasaste por' : 'Disponible'}</small><strong data-t="available">${money(Math.abs(s.available))}</strong></div>
        <div class="bar ${level}" role="progressbar" aria-label="Presupuesto ejercido" aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.min(100, Math.round(s.pct ?? 0))}><i style=${`width:${Math.min(100, s.pct ?? 0)}%`}></i></div>
        <div class="between"><span><b data-t="pct">${s.pct === null ? '—' : `${Math.round(s.pct)}%`}</b> ejercido</span><span class="muted">${money(s.spent)} de ${money(s.amount)}</span></div>
        <div class="center"><button class="link" onClick=${() => setEditing(true)}>Cambiar presupuesto</button></div>`}
    </section>
    <${ImportButton} wide />

    <section><div class="between"><h2>Listas</h2><a class="link" href="#/listas">Ver todas</a></div>
      ${lists.length ? html`<div class="rows">${lists.map(l => { const t = totals(l.id); return html`<a class="row" href=${`#/lista/${l.id}`} key=${l.id}>
          <span><b>${l.name}</b><small>${t.count} productos</small></span><span class="num">${money(t.pending)}</span></a>`; })}</div>`
        : html`<${Empty}>Sin listas para esta quincena.<//>`}</section>

    ${rises.length > 0 && html`<section><div class="between"><h2>Subieron de precio</h2><a class="link" href="#/precios">Ver precios</a></div>
      <div class="rows">${rises.map(r => html`<a class="row" href=${`#/precio/${r.ingredient.id}`} key=${r.ingredient.id}>
        <span><b>${r.ingredient.name}</b><small>${storeName(r.rise.product.store_id)} · ${shortDate(r.rise.last.date)}</small></span>
        <span class="num"><${Rise} change=${r.rise.change} /><small>${money(r.rise.last.regular_price)}/${r.rise.unit}</small></span></a>`)}</div></section>`}

    <section><div class="between"><h2>Compras</h2><a class="link" href="#/compras">Ver todas</a></div>
      ${purchases.length ? html`<div class="rows">${purchases.map(p => html`<a class="row" href=${`#/compra/${p.id}`} key=${p.id}>
          <span><b>${storeName(p.store_id)}</b><small>${shortDate(p.date)}</small></span><span class="num">${money(p.total)}</span></a>`)}</div>`
        : html`<${Empty}>Sin compras en esta quincena.<//>`}</section>
    ${editing && html`<${BudgetSheet} period=${period} amount=${s.amount} onClose=${() => setEditing(false)} />`}`;
}

export const Rise = ({ change }) => html`<b class="rise">▲ ${Math.round(change * 100)}%</b>`;
