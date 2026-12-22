import { App, Icon, html, useEffect, useState } from './ui.js';
import { render } from '../lib/preact-htm.js';
import { configured, getSession, joinHousehold, signOut } from './backend.js';
import { LocalDB, dbName } from './db.js';
import { Sync } from './sync.js';
import { DEFAULT_DAYS } from './periods.js';
import { SETTINGS_ID } from './actions.js';
import { Home } from './views-home.js';
import { ListView, Lists } from './views-lists.js';
import { DraftView, PurchaseView, Purchases } from './views-purchases.js';
import { PriceDetail, Prices } from './views-prices.js';
import { Joining, Login, Settings } from './views-account.js';

const TABS = [['#/', 'home', 'Inicio'], ['#/listas', 'list', 'Listas'], ['#/compras', 'bag', 'Compras'], ['#/precios', 'trend', 'Precios'], ['#/ajustes', 'gear', 'Ajustes']];
const TAB_OF = { lista: '#/listas', compra: '#/compras', borrador: '#/compras', precio: '#/precios' };

function Status({ db, sync, onClick }) {
  const n = db.pending;
  const [kind, text] = sync.state === 'signedout' ? ['bad', 'Entrar para sincronizar']
    : sync.state === 'error' ? ['bad', 'Error al sincronizar']
    : sync.state === 'offline' ? ['warn', n ? `Sin conexión · ${n} por enviar` : 'Sin conexión']
    : n ? ['busy', `${n} por sincronizar`] : ['ok', 'En línea'];
  return html`<button class="status ${kind}" data-t="status" onClick=${onClick}><i></i>${text}</button>`;
}

function Main({ session: first, onSignedOut }) {
  const [session, setSession] = useState(first);
  const [ctx, setCtx] = useState(null);           // { db, sync }
  const [version, bump] = useState(0);
  const [draft, setDraftState] = useState(null);  // purchase being captured; kept on the device
  const [message, setMessage] = useState(null);
  const [route, setRoute] = useState(location.hash || '#/');
  const [login, setLogin] = useState(false);
  const [offlineReady, setReady] = useState(false);
  const [waiting, setWaiting] = useState(null);
  const [failed, setFailed] = useState(null);

  useEffect(() => {
    let live = true, db, sync;
    const again = () => bump(v => v + 1);
    (async () => {
      db = await LocalDB.open(dbName(session.user.id));
      const saved = await db.getMeta('draft');
      if (!live) return db.close();
      db.onChange(again);
      sync = new Sync(db, again);
      setDraftState(saved ?? null);
      setCtx({ db, sync });
      joinHousehold().then(() => setSession(getSession())).catch(() => {}); // refresh who is in the household
    })().catch(setFailed);
    return () => { live = false; sync?.stop(); db?.close(); };
  }, [session.user.id]);

  useEffect(() => {
    const onHash = () => { setRoute(location.hash || '#/'); scrollTo(0, 0); };
    addEventListener('hashchange', onHash);
    navigator.storage?.persist?.();               // ask the browser not to clear the data
    watchUpdates(setReady, setWaiting);
    return () => removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => { if (!message) return; const t = setTimeout(() => setMessage(null), 2200); return () => clearTimeout(t); }, [message]);

  if (failed) return html`<div class="gate"><h1>Mandado</h1><p>No se pudo abrir la base de datos de este teléfono: ${String(failed.message ?? failed)}</p></div>`;
  if (!ctx) return null;
  const { db, sync } = ctx;
  const doSignOut = async () => {
    const n = db.pending;
    if (!confirm(n ? `Hay ${n} cambios sin sincronizar. Se quedan en este teléfono y se envían cuando vuelvas a entrar con esta cuenta. ¿Cerrar sesión?` : '¿Cerrar sesión? Para volver a entrar necesitarás conexión.')) return;
    sync.stop();
    await signOut();
    const name = dbName(session.user.id), clean = !db.pending && !draft;
    db.close();
    if (clean) await LocalDB.destroy(name);       // everything is on the server: leave nothing behind
    onSignedOut();
  };
  const [, page = '', id] = route.split('/');
  const view = page === '' ? html`<${Home} />` : page === 'listas' ? html`<${Lists} />` : page === 'lista' ? html`<${ListView} key=${id} id=${id} />`
    : page === 'compras' ? html`<${Purchases} />` : page === 'compra' ? html`<${PurchaseView} key=${id} id=${id} />` : page === 'borrador' ? html`<${DraftView} />`
    : page === 'precios' ? html`<${Prices} />` : page === 'precio' ? html`<${PriceDetail} key=${id} id=${id} />`
    : page === 'ajustes' ? html`<${Settings} onSignOut=${doSignOut} />` : html`<${Home} />`;
  const tab = TAB_OF[page] ?? `#/${page}`;
  const value = {
    db, sync, session, version, draft, offlineReady, toast: setMessage,
    days: db.get('settings', SETTINGS_ID) ?? DEFAULT_DAYS,
    setDraft: async d => { setDraftState(d); await db.setMeta('draft', d); },
    refreshSession: () => setSession(getSession()),
  };
  if (login) return html`<${Login} email=${session.user.email} onDone=${async () => { await joinHousehold(); setSession(getSession()); setLogin(false); sync.now(); }} />
    <div class="gate"><button class="btn quiet wide" onClick=${() => setLogin(false)}>Seguir sin sincronizar</button></div>`;
  return html`<${App.Provider} value=${value}>
    <header><b>Mandado</b><${Status} db=${db} sync=${sync} onClick=${() => { if (sync.state === 'signedout') setLogin(true); else if (sync.state === 'error') location.hash = '#/ajustes'; else sync.now(); }} /></header>
    ${waiting && html`<div class="notice"><span>Hay una versión nueva.</span><button class="link" onClick=${() => waiting.postMessage('activate')}>Actualizar</button></div>`}
    <main>${view}</main>
    <nav>${TABS.map(([href, icon, label]) => html`<a href=${href} aria-current=${tab === href ? 'page' : null}><${Icon} name=${icon} />${label}</a>`)}</nav>
    ${message && html`<div class="toast" role="status">${message}</div>`}<//>`;
}

function watchUpdates(setReady, setWaiting) {
  if (!('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  let had = !!sw.controller;
  sw.addEventListener('controllerchange', () => { if (had) location.reload(); had = true; });
  sw.register('sw.js').then(reg => {
    const check = () => { if (reg.waiting && reg.active) setWaiting(reg.waiting); };
    check();
    reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', check));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(console.error);
  sw.ready.then(() => setReady(true));
}

function Root() {
  const [session, setSession] = useState(getSession());
  const refresh = () => setSession(getSession());
  if (!configured) return html`<div class="gate"><img src="icons/icon-192.png" alt="" width="72" height="72" /><h1>Mandado</h1><p>Falta conectar la app con su base de datos. Los pasos están en <code>mandado/README.md</code>, sección «Puesta en marcha».</p></div>`;
  if (!session) return html`<${Login} onDone=${refresh} />`;
  if (!session.household) return html`<${Joining} session=${session} onDone=${refresh} onSignOut=${async () => { await signOut(); refresh(); }} />`;
  return html`<${Main} key=${session.user.id} session=${session} onSignedOut=${() => { location.hash = '#/'; refresh(); }} />`;
}

render(html`<${Root} />`, document.getElementById('app'));
