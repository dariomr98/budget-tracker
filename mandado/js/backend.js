// Supabase over plain HTTP: email codes, session and the functions of supabase/schema.sql.
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '../config.js';

const SESSION = 'mandado.session';
const BASE = SUPABASE_URL.replace(/\/+$/, '');
export const configured = !!(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);

export class Offline extends Error {}          // no signal or server unreachable: try later
export class SignedOut extends Error {}        // the session was revoked: ask for a code again
export class Rejected extends Error {          // the server answered no
  constructor(status, body) { super(body?.message ?? body?.msg ?? body?.error_description ?? `HTTP ${status}`); this.status = status; this.code = body?.error_code ?? body?.code; }
}

async function call(path, body, token) {
  let res;
  try {
    res = await fetch(BASE + path, {
      method: 'POST', body: JSON.stringify(body ?? {}), signal: AbortSignal.timeout(30000),
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    });
    const text = await res.text();
    let data = null;
    // A captive portal or a proxy page is not our server.
    try { data = text ? JSON.parse(text) : null; } catch { throw new Offline(); }
    if (res.ok) return data;
    if (res.status >= 500) throw new Offline();
    throw new Rejected(res.status, data);
  } catch (e) {
    if (e instanceof Rejected || e instanceof Offline) throw e;
    throw new Offline();
  }
}

// ---------- Session: stays on the device until the person signs out ----------
export const getSession = () => { try { return JSON.parse(localStorage.getItem(SESSION)); } catch { return null; } };
const setSession = s => localStorage.setItem(SESSION, JSON.stringify(s));
const toSession = (d, old) => ({
  access: d.access_token, refresh: d.refresh_token, expires: Date.now() + d.expires_in * 1000,
  user: { id: d.user.id, email: d.user.email }, household: old?.household ?? null,
});

export const sendCode = email => call('/auth/v1/otp', { email, create_user: true });
export async function verifyCode(email, token) {
  const s = toSession(await call('/auth/v1/verify', { type: 'email', email, token }));
  setSession(s);
  return s;
}
export async function signOut() {
  const s = getSession();
  localStorage.removeItem(SESSION);
  if (s) await call('/auth/v1/logout?scope=local', {}, s.access).catch(() => {});
}

// Only one tab renews at a time: each renewal code works once.
const freshToken = (force = null) => navigator.locks.request('mandado-session', async () => {
  const s = getSession();
  if (!s || s.revoked) throw new SignedOut();
  if (s.access !== force && s.expires - Date.now() > 60000) return s.access;
  try {
    const next = toSession(await call('/auth/v1/token?grant_type=refresh_token', { refresh_token: s.refresh }), s);
    if (getSession()) setSession(next); // unless the person signed out meanwhile
    return next.access;
  } catch (e) {
    if (!(e instanceof Rejected) || e.status === 429) throw e instanceof Rejected ? new Offline() : e;
    // Keep who the person is, so the local data stays available without a session.
    if (getSession()) setSession({ ...s, revoked: true });
    throw new SignedOut();
  }
});

export async function rpc(name, args) {
  const token = await freshToken();
  try {
    return await call(`/rest/v1/rpc/${name}`, args, token);
  } catch (e) {
    if (e instanceof Rejected && e.status === 429) throw new Offline(); // too many requests: try later
    if (!(e instanceof Rejected) || e.status !== 401) throw e;
    return call(`/rest/v1/rpc/${name}`, args, await freshToken(token));
  }
}

export async function joinHousehold() {
  const h = await rpc('join_household');
  setSession({ ...getSession(), household: h?.household_id ? h : null });
  return h?.household_id ? h : null;
}
