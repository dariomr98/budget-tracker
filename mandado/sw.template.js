// Template: build.mjs fills in the file lists and writes the result to dist/sw.js.
// Keeps the whole app on the device, PDF reader and OCR included. It never touches the data:
// that lives in IndexedDB, and requests to the server go straight to the network.
const APP = /*APP*/;
const LIB = /*LIB*/; // large and rarely changes: kept across app versions

async function fill({ name, files }) {
  if (await caches.has(`${name}-ready`)) return;
  const cache = await caches.open(name);
  // "reload" skips the browser's own cache, so a new version never mixes with old files.
  await cache.addAll(files.map(f => new Request(f, { cache: 'reload' })));
  await caches.open(`${name}-ready`); // marks a complete download
}

self.addEventListener('install', e => e.waitUntil(Promise.all([fill(APP), fill(LIB)])));
self.addEventListener('message', e => { if (e.data === 'activate') self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil((async () => {
  const keep = [APP.name, `${APP.name}-ready`, LIB.name, `${LIB.name}-ready`];
  // Other apps share this origin: only this app's caches are cleaned.
  for (const k of await caches.keys()) if (k.startsWith('mandado-') && !keep.includes(k)) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.href.startsWith(registration.scope)) return;
  const path = url.href.slice(registration.scope.length).split(/[?#]/)[0];
  const file = e.request.mode === 'navigate' && (path === '' || path === 'index.html') ? 'index.html' : path;
  const from = APP.files.includes(file) ? APP : LIB.files.includes(file) ? LIB : null;
  if (!from) return;
  e.respondWith(caches.open(from.name).then(c => c.match(new URL(file, registration.scope).href)).then(hit => hit ?? fetch(e.request)));
});
