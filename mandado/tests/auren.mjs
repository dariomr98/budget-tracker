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
  // Auren first, then Mandado.
  let ctx = await browser.newContext(), page = await ctx.newPage();
  await page.goto(auren); await ready(page); await page.reload();
  await page.goto(srv.url); await page.waitForTimeout(500);
  await ctx.setOffline(true); await page.goto(auren);
  check('después de abrir Mandado, Auren abre sin señal', await page.title() === 'Auren');
  await ctx.close();
  // Mandado first, then Auren installs or updates.
  ctx = await browser.newContext(); page = await ctx.newPage();
  await page.goto(srv.url); await page.evaluate(async () => { await navigator.serviceWorker.register('sw.js'); }); await ready(page);
  await page.goto(auren); await ready(page); await page.waitForTimeout(500);
  await ctx.setOffline(true); await page.goto(srv.url).catch(() => {});
  check('después de actualizarse Auren, Mandado abre sin señal', await page.title() === 'Mandado');
  assert.deepEqual(failures, []);
} finally { await browser.close(); await srv.stop(); }
process.exit(0);
