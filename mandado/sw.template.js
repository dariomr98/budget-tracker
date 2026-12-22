// Template: build.mjs fills in the file lists and writes the result to dist/sw.js.
// Keeps the whole app on the device, PDF reader and OCR included. It never touches the data, and
// requests to the server go straight to the network.
//
// The files live in IndexedDB, not in Cache Storage: Cache Storage is shared by every app on the
// same site, and another app (Auren) empties all of it when it updates.
const APP = /*APP*/;
const LIB = /*LIB*/; // large and rarely changes: kept across app versions

const wait = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
let opened;
const files = () => opened ??= new Promise((ok, no) => {
  const r = indexedDB.open('mandado-files', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('files');
  r.onsuccess = () => { r.result.onclose = () => { opened = null; }; ok(r.result); };
  r.onerror = () => { opened = null; no(r.error); };
});
const read = async key => wait((await files()).transaction('files').objectStore('files').get(key));

async function fill({ name, files: list }) {
  if (await read(`${name}/ready`)) return;
  // "reload" skips the browser's own cache, so a new version never mixes with old files.
  const got = await Promise.all(list.map(async f => {
    const res = await fetch(new Request(f, { cache: 'reload' }));
    if (!res.ok) throw new Error(`${f}: ${res.status}`);
    return [`${name}/${f}`, { type: res.headers.get('content-type'), body: await res.arrayBuffer() }];
  }));
  // One transaction: a version is stored complete or not at all.
  const tx = (await files()).transaction('files', 'readwrite');
  for (const [key, file] of got) tx.objectStore('files').put(file, key);
  tx.objectStore('files').put(true, `${name}/ready`);
  await new Promise((ok, no) => { tx.oncomplete = ok; tx.onabort = () => no(tx.error); });
}

self.addEventListener('install', e => e.waitUntil(Promise.all([fill(APP), fill(LIB)])));
self.addEventListener('message', e => { if (e.data === 'activate') self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil((async () => {
  const store = (await files()).transaction('files', 'readwrite').objectStore('files');
  for (const key of await wait(store.getAllKeys())) if (![APP.name, LIB.name].includes(key.split('/')[0])) store.delete(key);
  // Test versions of this app did use Cache Storage. Only their own entries are removed.
  for (const k of await caches.keys()) if (/^mandado-(app|lib)-/.test(k)) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.href.startsWith(registration.scope)) return;
  const path = url.href.slice(registration.scope.length).split(/[?#]/)[0];
  const file = path === '' ? 'index.html' : path;
  const from = [APP, LIB].find(g => g.files.includes(file));
  if (!from) return;
  e.respondWith(read(`${from.name}/${file}`).catch(() => null)
    .then(hit => hit ? new Response(hit.body, { headers: { 'content-type': hit.type } }) : fetch(e.request)));
});
