// Local database (IndexedDB), one per account, plus an in-memory copy that the screens read.
// Every edit writes the row and its place in the outbox in the same transaction: if the app is
// closed right after, both are on disk or neither is.
import { TABLES } from './util.js';

const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const done = tx => new Promise((ok, no) => { tx.oncomplete = () => ok(); tx.onabort = tx.onerror = () => no(tx.error ?? new Error('IndexedDB')); });

export const dbName = userId => `mandado-${userId}`;

export class LocalDB {
  data = Object.fromEntries(TABLES.map(t => [t, new Map()]));
  pending = 0;
  #db; #listeners = new Set(); #channel; #name;

  static async open(name) {
    const self = new LocalDB();
    self.#name = name;
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => {
      for (const t of TABLES) r.result.createObjectStore(t, { keyPath: 'id' });
      r.result.createObjectStore('outbox', { keyPath: 'key' });
      r.result.createObjectStore('meta');
    };
    self.#db = await req(r);
    self.#db.onversionchange = () => self.#db.close();
    await self.reload();
    // Another tab of the app changed something.
    self.#channel = new BroadcastChannel(name);
    self.#channel.onmessage = () => self.reload();
    return self;
  }

  close() { this.#channel?.close(); this.#db.close(); this.#listeners.clear(); }
  static destroy(name) { return req(indexedDB.deleteDatabase(name)); }

  onChange(fn) { this.#listeners.add(fn); return () => this.#listeners.delete(fn); }
  #emit() { for (const fn of this.#listeners) fn(); }

  async reload() {
    const tx = this.#db.transaction([...TABLES, 'outbox']);
    const all = await Promise.all([...TABLES.map(t => req(tx.objectStore(t).getAll())), req(tx.objectStore('outbox').count())]);
    TABLES.forEach((t, i) => { this.data[t] = new Map(all[i].map(r => [r.id, r])); });
    this.pending = all.at(-1);
    this.#emit();
  }

  all(table) { return [...this.data[table].values()].filter(r => !r.deleted); }
  get(table, id) { const r = this.data[table].get(id); return r && !r.deleted ? r : null; }

  // changes: [[table, row], ...]; rows are merged over what is stored.
  async save(changes) {
    const now = Date.now();
    const rows = changes.map(([table, row]) => {
      const prev = this.data[table].get(row.id);
      // Always later than the version being edited, even if this phone's clock is behind.
      return [table, { ...prev, deleted: false, ...row, edited_at: Math.max(now, (prev?.edited_at ?? 0) + 1) }];
    });
    const tx = this.#db.transaction([...TABLES, 'outbox'], 'readwrite', { durability: 'strict' });
    for (const [table, row] of rows) {
      tx.objectStore(table).put(row);
      tx.objectStore('outbox').put({ key: `${table}:${row.id}`, table, id: row.id, edited_at: row.edited_at });
    }
    const count = req(tx.objectStore('outbox').count());
    await done(tx);
    for (const [table, row] of rows) this.data[table].set(row.id, row);
    this.pending = await count;
    this.#channel.postMessage('changed');
    this.#emit();
    this.onLocalEdit?.();
  }
  remove(refs) { return this.save(refs.map(([table, id]) => [table, { id, deleted: true }])); }

  // ---------- Used by the sync ----------
  // Pending edits, parents before children.
  async outbox() {
    const tx = this.#db.transaction([...TABLES, 'outbox']);
    const entries = await req(tx.objectStore('outbox').getAll());
    entries.sort((a, b) => TABLES.indexOf(a.table) - TABLES.indexOf(b.table));
    return Promise.all(entries.map(async e => ({ ...e, row: await req(tx.objectStore(e.table).get(e.id)) })));
  }

  // Takes sent edits out of the queue, unless they were edited again in the meantime.
  async sent(entries) {
    const tx = this.#db.transaction('outbox', 'readwrite');
    const box = tx.objectStore('outbox');
    for (const e of entries) req(box.get(e.key)).then(now => { if (now && now.edited_at === e.row.edited_at) box.delete(e.key); });
    await done(tx);
    await this.#recount();
  }

  // Rows from the server. A local edit still in the queue stays if it is the later one.
  async receive(rows, cursor) {
    const tx = this.#db.transaction([...TABLES, 'outbox', 'meta'], 'readwrite');
    const box = tx.objectStore('outbox');
    const applied = [];
    for (const { table, row } of rows) {
      if (!TABLES.includes(table)) continue; // from a newer version of the app
      req(box.get(`${table}:${row.id}`)).then(mine => {
        if (mine && mine.edited_at > row.edited_at) return;
        if (mine) box.delete(mine.key);
        tx.objectStore(table).put(row);
        applied.push([table, row]);
      });
    }
    tx.objectStore('meta').put(cursor, 'cursor');
    await done(tx);
    for (const [table, row] of applied) this.data[table].set(row.id, row);
    await this.#recount();
    if (applied.length) { this.#channel.postMessage('changed'); this.#emit(); }
  }

  async #recount() {
    const n = await req(this.#db.transaction('outbox').objectStore('outbox').count());
    if (n !== this.pending) { this.pending = n; this.#emit(); }
  }

  getMeta(key) { return req(this.#db.transaction('meta').objectStore('meta').get(key)); }
  async setMeta(key, value) {
    const tx = this.#db.transaction('meta', 'readwrite', { durability: 'strict' });
    if (value === undefined || value === null) tx.objectStore('meta').delete(key); else tx.objectStore('meta').put(value, key);
    await done(tx);
  }
}
