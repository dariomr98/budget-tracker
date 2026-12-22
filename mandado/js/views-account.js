import { Field, html, useApp, useEffect, useState } from './ui.js';
import { SETTINGS_ID } from './actions.js';
import { Offline, Rejected, joinHousehold, rpc, sendCode, verifyCode } from './backend.js';

const explain = e => e instanceof Offline ? 'Sin conexión. Para entrar se necesita internet.'
  : e.code === 'otp_expired' ? 'El código no es correcto o ya venció.'
  : e.status === 429 ? 'Se pidieron demasiados códigos. Espera un rato e intenta de nuevo.'
  : `No se pudo: ${e.message}`;

export function Login({ email: known = '', onDone }) {
  const [email, setEmail] = useState(known), [code, setCode] = useState(''), [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(null);
  const run = fn => async e => { e?.preventDefault(); setBusy(true); setError(null); try { await fn(); } catch (x) { console.error(x); setError(explain(x)); } finally { setBusy(false); } };
  const mail = email.trim().toLowerCase();
  const send = run(async () => { await sendCode(mail); setSent(true); });
  const verify = run(async () => { await verifyCode(mail, code.trim()); await onDone(); });
  return html`<div class="gate"><img src="icons/icon-192.png" alt="" width="72" height="72" /><h1>Mandado</h1>
    ${sent ? html`<form onSubmit=${verify}><p>Te enviamos un código a <b>${mail}</b>.</p>
        <${Field} label="Código"><input type="text" class="big" inputmode="numeric" autocomplete="one-time-code" value=${code} onInput=${e => setCode(e.target.value.replace(/\D/g, ''))} /><//>
        <button class="btn wide" disabled=${busy || code.length < 6}>Entrar</button>
        <button type="button" class="btn quiet wide" disabled=${busy} onClick=${() => { setSent(false); setCode(''); setError(null); }}>Usar otro correo o reenviar</button></form>`
      : html`<form onSubmit=${send}><p>Escribe tu correo y te enviamos un código para entrar.</p>
        <${Field} label="Correo"><input type="email" required autocomplete="email" value=${email} onInput=${e => setEmail(e.target.value)} /><//>
        <button class="btn wide" disabled=${busy || !/^\S+@\S+\.\S+$/.test(mail)}>Enviar código</button></form>`}
    ${error && html`<p class="badtext" role="alert">${error}</p>`}</div>`;
}

// Signed in, household still unknown: the connection dropped in between, or there is no invitation.
export function Joining({ session, onDone, onSignOut }) {
  const [state, setState] = useState('busy');
  const join = async () => { setState('busy'); try { if (await joinHousehold()) return onDone(); setState('none'); } catch (e) { setState(explain(e)); } };
  useEffect(() => { join(); }, []);
  return html`<div class="gate"><h1>Mandado</h1>${state === 'busy' ? html`<p>Conectando…</p>` : html`
    <p>${state === 'none' ? html`<b>${session.user.email}</b> todavía no tiene acceso. Pide que te agreguen desde Ajustes → Hogar.` : state}</p>
    <button class="btn wide" onClick=${join}>Intentar de nuevo</button><button class="btn quiet wide" onClick=${onSignOut}>Usar otra cuenta</button>`}</div>`;
}

export function Settings({ onSignOut }) {
  const { db, sync, session, days, toast, offlineReady, refreshSession } = useApp();
  const [mail, setMail] = useState(''), [error, setError] = useState(null);
  const home = session.household;
  const setDays = patch => db.save([['settings', { id: SETTINGS_ID, first_day: days.first_day, second_day: days.second_day, ...patch }]]);
  const change = async (fn, args) => {
    setError(null);
    try { await rpc(fn, args); await joinHousehold(); refreshSession(); setMail(''); } catch (e) {
      setError(e instanceof Offline ? 'Para esto se necesita conexión.' : e instanceof Rejected ? 'Revisa el correo.' : 'Vuelve a entrar para hacer este cambio.');
    }
  };
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  return html`<h1>Ajustes</h1>
    <section class="card"><h2>Quincena</h2><p class="muted">Días en que empieza cada quincena. De inicio son los días de pago: 15 y último del mes.</p>
      <div class="two"><${Field} label="Primera"><select value=${days.first_day} onChange=${e => setDays({ first_day: Number(e.target.value) })}>${range(1, 15).map(d => html`<option value=${d}>Día ${d}</option>`)}</select><//>
        <${Field} label="Segunda"><select value=${days.second_day} onChange=${e => setDays({ second_day: Number(e.target.value) })}>${range(16, 31).map(d => html`<option value=${d}>${d === 31 ? 'Último día' : `Día ${d}`}</option>`)}</select><//></div></section>
    <section class="card"><h2>Hogar</h2><p class="muted">Todas las cuentas ven y editan lo mismo.</p>
      <ul class="plain">${(home?.members ?? []).map(m => html`<li>${m}${m === session.user.email ? ' (tú)' : ''}</li>`)}
        ${(home?.invites ?? []).map(m => html`<li class="between"><span>${m} <small class="muted">puede entrar con su correo</small></span><button class="link" onClick=${() => change('cancel_invite', { p_email: m })}>Quitar</button></li>`)}</ul>
      <form onSubmit=${e => { e.preventDefault(); change('invite_member', { p_email: mail }); }}><${Field} label="Agregar otra cuenta"><input type="email" required placeholder="correo@ejemplo.com" value=${mail} onInput=${e => setMail(e.target.value)} /><//>
        <button class="btn quiet wide" disabled=${!mail}>Agregar</button></form>${error && html`<p class="badtext" role="alert">${error}</p>`}</section>
    <section class="card"><h2>Sin conexión</h2>
      <p>${offlineReady ? '✓ La app ya está guardada en este teléfono y abre sin señal.' : 'Descargando la app para usarla sin señal. Déjala abierta con conexión un momento.'}</p>
      <p data-t="pending">${db.pending ? `${db.pending} ${db.pending === 1 ? 'cambio guardado aquí espera' : 'cambios guardados aquí esperan'} a sincronizarse.` : 'Todo está sincronizado.'}</p>
      ${sync.error && html`<p class="badtext">El servidor rechazó un cambio: ${sync.error}. Sigue guardado en este teléfono.</p>`}
      <button class="btn quiet wide" onClick=${() => sync.now()}>Sincronizar ahora</button></section>
    <section class="card"><h2>Cuenta</h2><p>${session.user.email}</p>
      <button class="btn quiet danger wide" onClick=${onSignOut}>Cerrar sesión</button></section>`;
}
