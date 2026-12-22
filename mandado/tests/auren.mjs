// Auren and Mandado share the site, and so the browser's cache storage: opening one must not break
// the other without signal.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startServer } from './server.mjs';

const srv = await startServer(), browser = await createRequire(import.meta.url)('playwright').chromium.launch();
const failures = [], check = (name, ok) => { console.log(ok ? '✓' : '✗', name); if (!ok) failures.push(name); };
const auren = srv.url.replace('mandado/', '');
const ready = p => p.evaluate(() => navigator.serviceWorker.ready.then(r => r.active.state === 'activated' || new Promise(ok => { r.active.onstatechange = () => ok(true); })));
try {
  // Auren first, then Mandado. Known limit (see README): that first visit goes through Auren's service
  // worker, which stores it as its own page until Auren is opened again with a connection.
  let ctx = await browser.newContext(), page = await ctx.newPage();
  await page.goto(auren); await ready(page); await page.reload();
  await page.goto(srv.url); await page.waitForTimeout(500);
  await ctx.setOffline(true); await page.goto(auren);
  console.log('· límite conocido: tras la primera visita a Mandado, Auren sin señal muestra', await page.title());
  await ctx.setOffline(false); await page.goto(auren); await page.waitForTimeout(500);
  await ctx.setOffline(true); await page.goto(auren);
  check('Auren se recupera al abrirla una vez con conexión', await page.title() === 'Auren');
  await ctx.close();
  // Mandado installed; then Auren installs or updates, and empties the shared cache.
  ctx = await browser.newContext(); page = await ctx.newPage();
  await page.goto(srv.url); await page.evaluate(async () => { await navigator.serviceWorker.register('sw.js'); }); await ready(page);
  await page.goto(auren); await ready(page); await page.waitForTimeout(500);
  await page.goto(srv.url); await page.goto(auren); await page.waitForTimeout(300);
  await ctx.setOffline(true); await page.goto(srv.url).catch(() => {});
  await page.getByLabel('Correo').waitFor({ timeout: 5000 }).catch(() => {});
  check('después de actualizarse Auren, Mandado abre sin señal', await page.getByLabel('Correo').count() === 1);
  await page.goto(auren);
  check('con Mandado instalada, abrirla ya no altera a Auren sin señal', await page.title() === 'Auren');
  assert.deepEqual(failures, []);
} finally { await browser.close(); await srv.stop(); }
process.exit(0);
