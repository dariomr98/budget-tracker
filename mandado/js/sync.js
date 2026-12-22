// Sends the queue, then fetches what is new. The last edit wins (see README, "Conflictos").
import { Offline, Rejected, SignedOut, rpc } from './backend.js';

const BATCH = 200;

export class Sync {
  state = 'idle';   // idle | syncing | offline | signedout | error
  error = null;
  #db; #timer; #running = null; #again = false; #abort = new AbortController(); #onState;

  constructor(db, onState) {
    this.#db = db; this.#onState = onState;
    const signal = this.#abort.signal;
    db.onLocalEdit = () => this.soon(400);
    addEventListener('online', () => this.now(), { signal });
    addEventListener('offline', () => this.#set('offline'), { signal });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.now(); }, { signal });
    this.now();
  }
  stop() { this.#abort.abort(); clearTimeout(this.#timer); this.#db.onLocalEdit = null; }

  soon(ms) { if (this.#abort.signal.aborted) return; clearTimeout(this.#timer); this.#timer = setTimeout(() => this.now(), ms); }

  now() {
    if (this.#running) { this.#again = true; return this.#running; }
    return this.#running = this.#run().finally(() => {
      this.#running = null;
      const again = this.#again; this.#again = false;
      // Keep trying while open: the browser does not always announce that the signal is back.
      this.soon(again ? 0 : this.state === 'idle' ? 60000 : 15000);
    });
  }

  #set(state, error = null) { this.state = state; this.error = error; this.#onState(); }

  async #run() {
    if (this.#abort.signal.aborted || (document.hidden && !this.#db.pending)) return;
    if (!navigator.onLine) return this.#set('offline');
    if (this.state !== 'offline') this.#set('syncing');
    try {
      const rejected = await navigator.locks.request('mandado-sync', async () => {
        const r = await this.#push();
        await this.#pull();
        return r;
      });
      if (rejected) this.#set('error', rejected); else this.#set('idle');
    } catch (e) {
      if (e instanceof Offline) this.#set('offline');
      else if (e instanceof SignedOut) this.#set('signedout');
      else { console.error(e); this.#set('error', e.message); }
    }
  }

  // Nothing leaves the queue until the server confirms it. Returns the reason if it refused a row.
  async #push() {
    const send = list => rpc('sync_push', { p_changes: list.map(e => ({ table: e.table, row: e.row })) }).then(() => this.#db.sent(list));
    const box = await this.#db.outbox();
    let reason = null;
    for (let i = 0; i < box.length; i += BATCH) {
      const part = box.slice(i, i + BATCH);
      try { await send(part); } catch (e) {
        if (!(e instanceof Rejected)) throw e;
        // One refused row must not hold back the rest: send them one by one. It stays in the queue.
        for (const entry of part) {
          try { await send([entry]); } catch (e2) { if (!(e2 instanceof Rejected)) throw e2; reason = e2.message; }
        }
      }
    }
    return reason;
  }

  async #pull() {
    let cursor = await this.#db.getMeta('cursor') ?? 0, more = true;
    while (more) {
      const r = await rpc('sync_pull', { p_since: cursor });
      if (r.rows.length) await this.#db.receive(r.rows, r.cursor);
      ({ cursor, more } = r);
    }
  }
}
