// Whole flow in a real browser, including airplane mode: the network is cut in the browser AND the
// server is switched off, and the browser is closed and opened again before syncing.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { DB_URL, startServer } from './server.mjs';
import { CARNEMART, SORIANA_1, SORIANA_2, scanPdf, textPdf } from './tickets.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const tmp = mkdtempSync(join(tmpdir(), 'mandado-'));
const srv = await startServer();
const checks = new pg.Client(DB_URL); // its own connection: the server's may be in the middle of a call
await checks.connect();
const sql = async q => (await checks.query(q)).rows;
let last = Date.now();
const step = s => { console.log('✓', s, `(${((Date.now() - last) / 1000).toFixed(1)} s)`); last = Date.now(); };
const T = 30000;
// Fixed "today", so the tickets always fall in the same fortnights.
const NOW = new Date('2026-12-20T12:00:00');

async function device(name) {
  const dir = join(tmp, name);
  const d = { errors: [] };
  d.open = async (offline = false) => {
    d.ctx = await chromium.launchPersistentContext(dir, { viewport: { width: 390, height: 844 }, locale: 'es-MX', timezoneId: 'America/Cancun' });
    await d.ctx.setOffline(offline);
    d.page = d.ctx.pages()[0] ?? await d.ctx.newPage();
    await d.page.clock.setFixedTime(NOW);
    d.page.setDefaultTimeout(T);
    d.page.on('pageerror', e => d.errors.push(e.message));
    d.page.on('dialog', x => x.accept());
    await d.page.goto(srv.url);
    return d.page;
  };
  d.close = () => d.ctx.close();
  return d;
}
const login = async (p, mail) => {
  await p.getByLabel('Correo').fill(mail); await p.getByRole('button', { name: 'Enviar código' }).click();
  await p.getByLabel('Código').fill('123456'); await p.getByRole('button', { name: 'Entrar' }).click();
};
const tab = (p, name) => p.locator('nav').getByRole('link', { name }).click();
const status = (p, re) => p.waitForFunction(s => new RegExp(s).test(document.querySelector('[data-t=status]')?.textContent), re.source, { timeout: T });
const text = (p, t) => p.locator(`[data-t=${t}]`).textContent();
const importFile = (p, name, buffer, mimeType) => p.locator('input[type=file]').setInputFiles({ name, mimeType, buffer });
const saveTicket = async p => { await p.getByRole('button', { name: /^Guardar compra/ }).click(); await p.getByText('Compra guardada').waitFor(); };

try {
  const a = await device('ana');
  let p = await a.open();
  await login(p, 'ana@example.com');
  await p.getByRole('button', { name: 'Definir presupuesto' }).click();
  await p.getByLabel('Monto en pesos').fill('3000'); await p.getByRole('button', { name: 'Guardar' }).click();
  await p.locator('[data-t=available]').waitFor();
  assert.equal(await text(p, 'available'), '$3,000.00');
  step('entrar con código y definir presupuesto');

  await importFile(p, 't1.pdf', textPdf(SORIANA_1), 'application/pdf');
  await p.locator('[data-t=balanced]').waitFor();
  await p.getByRole('button', { name: /Aceptar las 3 sugerencias/ }).click();
  await saveTicket(p);
  await status(p, /En línea/);
  assert.equal((await sql('select count(*)::int n from price_records'))[0].n, 3);
  await tab(p, 'Ajustes');
  await p.getByText('abre sin señal').waitFor();
  step('importar un PDF con conexión; la app queda guardada para usarse sin señal');
  await a.close();

  // ---------- Airplane mode ----------
  await srv.down();
  p = await a.open(true);
  await status(p, /Sin conexión/);
  assert.equal(await text(p, 'available'), '$3,000.00');
  step('modo avión: la app abre desde cero y muestra el presupuesto');

  await tab(p, 'Listas');
  await p.getByRole('button', { name: 'Nueva lista' }).click();
  await p.getByRole('button', { name: 'Agregar productos' }).click();
  await p.locator('.pickrow', { hasText: 'Aguacate' }).click();
  await p.locator('.pickrow', { hasText: 'Jitomate' }).click();
  await p.getByLabel('Buscar ingrediente').fill('Pan dulce'); await p.getByRole('button', { name: 'Crear «Pan dulce»' }).click();
  await p.locator('.pickrow', { hasText: 'Pan dulce' }).waitFor();
  await p.getByRole('button', { name: 'Cerrar' }).click();
  assert.equal(await text(p, 'estimate'), '$100.00'); // 1 kg x 40 + 2 kg x 30 (regular price, not the promotion)
  assert.match(await text(p, 'rest'), /Te sobrarían\$2,900\.00/);
  step('modo avión: armar una lista con el total estimado contra lo disponible');

  await tab(p, 'Compras');
  await importFile(p, 't2.pdf', textPdf(SORIANA_2), 'application/pdf');
  await p.locator('[data-t=balanced]').waitFor();
  assert.equal(await p.locator('.match .chip:not(.ok)', { hasText: 'Aguacate' }).count(), 1); // remembered
  await p.waitForTimeout(300); // the draft reaches the disk
  await a.close();
  p = await a.open(true);
  await p.getByText('Tienes una compra sin guardar').click();
  await p.locator('[data-t=balanced]').waitFor();
  step('modo avión: importar un PDF; la vista previa sobrevive a cerrar la app');
  await p.getByRole('button', { name: /Aceptar las \d sugerencias/ }).click();
  await saveTicket(p);
  assert.equal(await text(p, 'available'), '$1,480.00'); assert.equal(await text(p, 'pct'), '51%');
  await p.getByText('Subieron de precio').waitFor(); // tomato 30 -> 79.90

  // Paper ticket: a picture of it, and the same picture inside a PDF.
  const shot = await a.ctx.newPage();
  await shot.setViewportSize({ width: 1240, height: 1100 });
  await shot.setContent(`<pre style="font:600 26px monospace;margin:40px;color:#222">${CARNEMART.replace(/>/g, '&gt;')}</pre>`);
  const jpeg = await shot.screenshot({ type: 'jpeg', quality: 90 });
  await shot.close();
  await importFile(p, 'foto.jpg', jpeg, 'image/jpeg');
  await p.locator('[data-t=balanced]').waitFor();
  assert.equal(await p.getByLabel('Fecha').inputValue(), '2026-12-19');
  await p.getByRole('button', { name: 'Descartar' }).click();
  await tab(p, 'Compras');
  await importFile(p, 'escaneo.pdf', scanPdf(jpeg, 1240, 1100), 'application/pdf');
  await p.locator('[data-t=balanced]').waitFor();
  await p.getByRole('button', { name: /Aceptar las 3 sugerencias/ }).click();
  await saveTicket(p);
  assert.equal(await text(p, 'available'), '$886.85');
  step('modo avión: Carne Mart en foto y en PDF escaneado; el presupuesto suma las dos tiendas');

  await status(p, /Sin conexión · \d+ por enviar/);
  const waiting = await text(p, 'status');
  await a.close();
  p = await a.open(true);
  await status(p, /por enviar/);
  assert.equal(await text(p, 'status'), waiting);
  assert.equal((await sql('select count(*)::int n from purchases'))[0].n, 1);
  step(`cerrar la app antes de sincronizar no pierde nada (${waiting})`);

  // ---------- Signal is back; the first answer gets lost on the way ----------
  srv.failNextReply = true;
  await srv.up();
  await a.ctx.setOffline(false);
  await status(p, /En línea/);
  const count = (await sql(`select (select count(*)::int from purchases where not deleted) p, (select count(*)::int from price_records where not deleted) r, (select count(*)::int from list_items) i, (select sum(total)::float from purchases) t`))[0];
  assert.deepEqual(count, { p: 3, r: 3 + 7 + 3, i: 3, t: 144 + 1520 + 593.15 });
  assert.equal((await sql('select count(*)::int n from list_items where purchase_id is not null'))[0].n, 2);
  step('al volver la señal se sincroniza todo, sin duplicados aunque se pierda una respuesta');

  // ---------- Same ticket again ----------
  await importFile(p, 't2.pdf', textPdf(SORIANA_2), 'application/pdf');
  await p.getByText('Este ticket ya está guardado').waitFor();
  assert.ok(await p.getByRole('button', { name: /^Guardar compra/ }).isDisabled());
  await p.getByRole('button', { name: 'Descartar' }).click();
  step('el mismo ticket no se guarda dos veces');

  // ---------- Second account ----------
  await tab(p, 'Ajustes');
  await p.getByLabel('Agregar otra cuenta').fill('beto@example.com'); await p.getByRole('button', { name: 'Agregar', exact: true }).click();
  await p.getByText('puede entrar con su correo').waitFor();
  const b = await device('beto');
  const q = await b.open();
  await login(q, 'beto@example.com');
  await q.getByText('$886.85').waitFor();
  step('la segunda cuenta entra al mismo hogar y ve los mismos datos');

  // Conflict: Ana edits first without signal, Beto edits later online. Ana reconnects at the end.
  const setBudget = async (pg, v) => { await tab(pg, 'Inicio'); await pg.getByRole('button', { name: /Cambiar/ }).click(); await pg.getByLabel('Monto en pesos').fill(v); await pg.getByRole('button', { name: 'Guardar' }).click(); await pg.getByText('Presupuesto guardado').waitFor(); };
  await a.ctx.setOffline(true);
  await setBudget(p, '4000');
  await q.clock.setFixedTime(new Date(NOW.getTime() + 60000));
  await setBudget(q, '5000'); await status(q, /En línea/);
  await a.ctx.setOffline(false); await status(p, /En línea/);
  await p.getByText('de $5,000.00').waitFor();
  assert.equal((await sql('select amount::float a from budgets'))[0].a, 5000);
  step('conflicto: gana la última edición, no la última en llegar');

  // ---------- Session revoked ----------
  srv.tokens.clear(); srv.refresh.clear();
  await setBudget(p, '5500');
  await status(p, /Entrar para sincronizar/);
  assert.match(await text(p, 'available'), /3,386\.85/);
  await p.locator('[data-t=status]').click();
  await p.getByRole('button', { name: 'Enviar código' }).click(); await p.getByLabel('Código').fill('123456'); await p.getByRole('button', { name: 'Entrar' }).click();
  await status(p, /En línea/);
  step('si la sesión se revoca, los datos siguen ahí y se sincronizan al volver a entrar');

  // ---------- Living next to Auren on the same site ----------
  const auren = await b.ctx.newPage();
  await auren.goto(srv.url.replace('mandado/', '')); await auren.evaluate(() => navigator.serviceWorker.ready); await auren.waitForTimeout(1000);
  const caches1 = await auren.evaluate(() => caches.keys());
  assert.ok(caches1.some(k => k.startsWith('mandado-app-')) && caches1.some(k => k.startsWith('budget-tracker-')));
  await auren.close();
  await b.ctx.setOffline(true); await q.reload(); await q.locator('[data-t=available]').waitFor();
  step('Auren y Mandado no se borran los archivos guardados');

  // ---------- Edit and delete a purchase ----------
  await tab(p, 'Compras'); await p.locator('main .row', { hasText: 'Carne Mart' }).click();
  await p.getByRole('button', { name: 'Borrar' }).click();
  await p.getByRole('heading', { name: 'Compras' }).waitFor();
  assert.equal(await p.locator('main .row', { hasText: 'Carne Mart' }).count(), 0);
  await status(p, /En línea/);
  assert.equal((await sql(`select count(*)::int n from price_records where store_id = 'carnemart' and not deleted`))[0].n, 0);
  step('borrar una compra quita sus precios del historial');

  assert.deepEqual([...a.errors, ...b.errors], []);
  await a.close(); await b.close();
  console.log('PASS');
} finally { await checks.end(); await srv.stop(); rmSync(tmp, { recursive: true, force: true }); }
process.exit(0);
