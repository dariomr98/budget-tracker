// Stand-in for GitHub Pages + Supabase, for the tests. The database part is real: it loads
// supabase/schema.sql in PostgreSQL and calls the functions as the "authenticated" role.
// Only the HTTP layer (codes, sessions, /rest/v1/rpc) is imitated.
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, normalize } from 'node:path';
import pg from 'pg';

const REPO = join(import.meta.dirname, '../..');
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', webmanifest: 'application/manifest+json', png: 'image/png', gz: 'application/gzip' };
export const DB_URL = process.env.DATABASE_URL ?? 'postgres://postgres@localhost:5432/mandado_test';

// Empties the test database and loads the schema on top of a minimal imitation of Supabase's.
export async function resetDb() {
  if (!/test/.test(new URL(DB_URL).pathname)) throw new Error('DATABASE_URL must point to a database with "test" in its name: it is erased.');
  const db = new pg.Client(DB_URL);
  await db.connect();
  await db.query(`drop schema if exists public cascade; drop schema if exists auth cascade; create schema public; create schema auth;
    do $$ begin create role anon; exception when duplicate_object then null; end $$;
    do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
    grant usage on schema public, auth to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $f$ select (nullif(current_setting('request.jwt.claims', true), '')::json->>'sub')::uuid $f$;`);
  const schema = readFileSync(join(REPO, 'mandado/supabase/schema.sql'), 'utf8');
  await db.query(schema);
  await db.query(schema); // must be safe to run twice
  return db;
}

export async function rpc(db, userId, fn, args = {}, role = 'authenticated') {
  await db.query('begin');
  try {
    await db.query(`set local role ${role}`);
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [userId ? JSON.stringify({ sub: userId }) : '']);
    const names = Object.keys(args);
    const r = await db.query(`select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as v`, names.map(n => typeof args[n] === 'object' ? JSON.stringify(args[n]) : args[n]));
    await db.query('commit');
    return r.rows[0].v;
  } catch (e) { await db.query('rollback'); throw e; }
}

export async function startServer(port = 0) {
  const db = await resetDb();
  const codes = new Map(), tokens = new Map(), refresh = new Map();
  const ctl = { codes, tokens, refresh, db, requests: [], failNextReply: false };
  let queue = Promise.resolve();
  const serial = fn => (queue = queue.then(fn, fn)); // one connection: one call at a time

  const session = async user => {
    const access_token = randomUUID(), refresh_token = randomUUID();
    tokens.set(access_token, user.id); refresh.set(refresh_token, user);
    return { access_token, refresh_token, expires_in: 3600, user };
  };
  const api = async (path, body, token) => {
    if (path === '/auth/v1/otp') { codes.set(body.email, '123456'); return [200, {}]; }
    if (path === '/auth/v1/verify') {
      if (codes.get(body.email) !== body.token) return [403, { error_code: 'otp_expired', msg: 'Token has expired or is invalid' }];
      codes.delete(body.email);
      const r = await db.query(`insert into auth.users (email, email_confirmed_at) values ($1, now()) on conflict (email) do update set email_confirmed_at = now() returning id, email`, [body.email]);
      return [200, await session(r.rows[0])];
    }
    if (path.startsWith('/auth/v1/token')) {
      const u = refresh.get(body.refresh_token);
      refresh.delete(body.refresh_token);
      return u ? [200, await session(u)] : [400, { error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }];
    }
    if (path.startsWith('/auth/v1/logout')) return [204, null];
    if (path.startsWith('/rest/v1/rpc/')) {
      if (!tokens.has(token)) return [401, { code: 'PGRST301', message: 'JWT expired' }];
      try { return [200, await rpc(db, tokens.get(token), path.split('/').pop(), body)]; } catch (e) { return [e.code === '42501' ? 403 : 400, { code: e.code, message: e.message }]; }
    }
    return [404, {}];
  };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'POST') {
      let raw = ''; for await (const c of req) raw += c;
      ctl.requests.push(url.pathname);
      const [status, data] = await serial(() => api(url.pathname + url.search, JSON.parse(raw || '{}'), req.headers.authorization?.slice(7)));
      if (ctl.failNextReply && url.pathname.endsWith('sync_push')) { ctl.failNextReply = false; return req.socket.destroy(); }
      res.writeHead(status, { 'content-type': 'application/json' }); return res.end(data === null || data === undefined ? '' : JSON.stringify(data));
    }
    // Same paths as GitHub Pages: /budget-tracker/ is Auren, /budget-tracker/mandado/ is this app.
    let file = normalize(url.pathname.replace(/^\/budget-tracker\//, '/')).replace(/\/$/, '/index.html');
    if (file === '/mandado/config.js') { res.writeHead(200, { 'content-type': TYPES.js }); return res.end(`export const SUPABASE_URL = 'http://localhost:${server.address().port}'; export const SUPABASE_KEY = 'test';`); }
    try { const data = readFileSync(join(REPO, file)); res.writeHead(200, { 'content-type': TYPES[file.split('.').pop()] ?? 'application/octet-stream' }); res.end(data); } catch { res.writeHead(404); res.end(); }
  });
  const listen = p => new Promise(ok => server.listen(p, ok));
  await listen(port);
  ctl.port = server.address().port;
  ctl.url = `http://localhost:${ctl.port}/budget-tracker/mandado/`;
  ctl.down = () => new Promise(ok => { server.close(ok); server.closeAllConnections(); });
  ctl.up = () => listen(ctl.port);
  ctl.stop = async () => { if (server.listening) await ctl.down(); await db.end(); };
  return ctl;
}
if (process.argv[1] === import.meta.filename) console.log((await startServer(Number(process.argv[2] ?? 8080))).url, '— código: 123456');
