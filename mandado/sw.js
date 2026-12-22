// Generated from sw.template.js by build-sw.mjs. Do not edit sw.js by hand.
// Keeps the whole app on the device, PDF reader and OCR included. It never touches the data:
// that lives in IndexedDB, and requests to the server go straight to the network.
const APP = {"name":"mandado-app-8baa3afd93","files":["index.html","app.css","config.js","manifest.webmanifest","icons/apple-touch-icon.png","icons/icon-192.png","icons/icon-512.png","icons/icon-maskable-512.png","js/actions.js","js/backend.js","js/db.js","js/main.js","js/match.js","js/parsers/carnemart.js","js/parsers/index.js","js/parsers/soriana.js","js/periods.js","js/prices.js","js/reader.js","js/sync.js","js/ui.js","js/util.js","js/views-account.js","js/views-home.js","js/views-lists.js","js/views-prices.js","js/views-purchases.js"]};
const LIB = {"name":"mandado-lib-cc2335f6fe","files":["lib/pdfjs/pdf.min.mjs","lib/pdfjs/pdf.worker.min.mjs","lib/preact-htm.js","lib/tesseract/spa.traineddata.gz","lib/tesseract/tesseract-core-simd-lstm.wasm.js","lib/tesseract/tesseract.esm.min.js","lib/tesseract/worker.min.js"]}; // large and rarely changes: kept across app versions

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
