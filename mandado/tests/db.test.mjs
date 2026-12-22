import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { resetDb, rpc } from './server.mjs';

let db;
const user = async (email, confirmed = true) => (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, $2) returning id', [email, confirmed ? new Date() : null])).rows[0].id;
const push = (u, ...changes) => rpc(db, u, 'sync_push', { p_changes: changes.map(([table, row]) => ({ table, row })) });
const pull = (u, since = 0) => rpc(db, u, 'sync_pull', { p_since: since });
const budget = (o = {}) => ({ id: randomUUID(), start_date: '2026-12-15', amount: 3000, edited_at: 1000, ...o });
let ana, beto, extra;
before(async () => { db = await resetDb(); ana = await user('ana@x.mx'); beto = await user('Beto@x.mx'); extra = await user('extra@x.mx'); });
after(() => db.end());

test('la primera cuenta crea el hogar; las demás necesitan invitación', async () => {
  const h = await rpc(db, ana, 'join_household');
  assert.ok(h.household_id);
  assert.equal((await rpc(db, beto, 'join_household')).household_id, null);
  await assert.rejects(pull(beto), /no household/);
  await assert.rejects(rpc(db, beto, 'invite_member', { p_email: 'beto@x.mx' }), /no household/);
  await rpc(db, ana, 'invite_member', { p_email: ' BETO@x.mx ' });
  const b = await rpc(db, beto, 'join_household');
  assert.equal(b.household_id, h.household_id); assert.equal(b.members.length, 2);
  assert.equal((await rpc(db, extra, 'join_household')).household_id, null);
  await rpc(db, ana, 'invite_member', { p_email: 'nadie@x.mx' });
  await assert.rejects(rpc(db, await user('nadie@x.mx', false), 'join_household'), /not signed in/); // unconfirmed email
});

test('gana la última edición, sin importar el orden de llegada', async () => {
  const b = budget();
  await push(ana, ['budgets', { ...b, amount: 200, edited_at: 5000 }]);
  await push(beto, ['budgets', { ...b, amount: 100, edited_at: 4000 }]); // edited before, arrives later
  let { rows, cursor } = await pull(ana);
  assert.equal(rows.find(r => r.row.id === b.id).row.amount, 200);
  await push(beto, ['budgets', { ...b, amount: 300, edited_at: 6000 }]);
  ({ rows } = await pull(ana, cursor));
  assert.equal(rows[0].row.amount, 300);
  await push(ana, ['budgets', { ...b, amount: 300, edited_at: 7000, deleted: true }]);
  assert.equal((await pull(beto)).rows.find(r => r.row.id === b.id).row.deleted, true);
});

test('un reloj adelantado no gana para siempre', async () => {
  const b = budget({ edited_at: Date.now() + 864e5 });
  await push(ana, ['budgets', b]);
  assert.ok((await pull(ana)).rows.find(r => r.row.id === b.id).row.edited_at <= Date.now() + 1000);
});

test('el servidor pone el hogar; no se puede escribir en otro ni en otras tablas', async () => {
  const other = (await db.query('insert into households default values returning id')).rows[0].id;
  await db.query('insert into household_members values ($1, $2, $3)', [extra, other, 'extra@x.mx']);
  const b = budget({ household_id: other });
  await push(ana, ['budgets', b]);
  assert.equal((await pull(extra)).rows.length, 0);
  await push(extra, ['budgets', { ...b, amount: 1, edited_at: 9000 }]); // same id, its own household
  assert.equal((await pull(ana)).rows.find(r => r.row.id === b.id).row.amount, 3000);
  await assert.rejects(push(ana, ['household_members', { user_id: extra }]), /unknown table/);
  await assert.rejects(push(ana, ['products', { id: randomUUID(), store_id: 'soriana', name: 'X', unit: 'kg', ingredient_id: randomUUID(), edited_at: 1 }]), /foreign key/);
});

test('las tablas están cerradas: solo se entra por las funciones', async () => {
  const tables = (await db.query(`select tablename from pg_tables where schemaname = 'public'`)).rows.map(r => r.tablename);
  assert.equal(tables.length, 12);
  for (const role of ['anon', 'authenticated']) for (const t of tables) {
    await db.query('begin'); await db.query(`set local role ${role}`);
    await assert.rejects(db.query(`select * from public.${t}`), /permission denied/); await db.query('rollback');
  }
  for (const fn of ['join_household', 'sync_pull']) await assert.rejects(rpc(db, ana, fn, fn === 'sync_pull' ? { p_since: 0 } : {}, 'anon'), /permission denied/);
  await assert.rejects(rpc(db, ana, 'my_household'), /permission denied/);
});

test('la descarga por partes no se salta ni repite nada', async () => {
  const ids = Array.from({ length: 25 }, () => randomUUID());
  const start = (await pull(ana)).cursor;
  await push(ana, ...ids.map((id, i) => ['ingredients', { id, name: `I${i}`, unit: 'kg', edited_at: 1 }]));
  const got = []; let since = start, more = true;
  while (more) { const r = await rpc(db, ana, 'sync_pull', { p_since: since, p_limit: 10 }); got.push(...r.rows.map(x => x.row.id)); since = r.cursor; more = r.more; }
  assert.deepEqual(got, ids);
});
