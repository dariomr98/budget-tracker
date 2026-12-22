// The Supabase values reach the app in development and in the build. The browser runs both with the
// real .env.local when it exists, and every request to Supabase is intercepted: nothing gets there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { bundle, checkEnv, devServer, readEnv, serve } from '../build.mjs';

const real = existsSync(join(import.meta.dirname, '../.env.local'));
const env = real ? readEnv() : { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example' };

test('el build se detiene sin valores o con una llave que no sea publishable', () => {
  const ok = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' };
  assert.equal(checkEnv(ok), ok);
  assert.throws(() => readEnv('/no/existe', {}), /Falta SUPABASE_URL/);
  assert.throws(() => checkEnv({ ...ok, SUPABASE_PUBLISHABLE_KEY: ['sb', 'secret', 'x'].join('_') }), /Nunca uses/);
  assert.throws(() => checkEnv({ ...ok, SUPABASE_PUBLISHABLE_KEY: 'eyJhbGciOi' }), /Nunca uses/);
  assert.throws(() => checkEnv({ ...ok, SUPABASE_URL: 'http://x.supabase.co' }), /SUPABASE_URL/);
});

for (const [name, start] of [['desarrollo', () => devServer(env, 0)], ['build', () => { const f = bundle(env); return serve(p => f.get(p), 0); }]]) {
  test(`${name}: el navegador llama al proyecto de ${real ? '.env.local' : 'ejemplo'} con su llave`, async () => {
    const server = await start(), base = `http://localhost:${server.address().port}`;
    const browser = await createRequire(import.meta.url)('playwright').chromium.launch();
    try {
      assert.equal((await fetch(`${base}/.env.local`)).status, 404);
      const page = await browser.newPage();
      let sent;
      await page.route(u => u.origin === new URL(env.SUPABASE_URL).origin, r => { sent = r.request(); return r.fulfill({ json: {} }); });
      await page.goto(base);
      await page.getByLabel('Correo').fill('prueba@example.com');
      await page.getByRole('button', { name: 'Enviar código' }).click();
      await page.getByLabel('Código').waitFor();
      assert.equal(sent.url(), `${env.SUPABASE_URL}/auth/v1/otp`);
      assert.equal((await sent.allHeaders()).apikey, env.SUPABASE_PUBLISHABLE_KEY);
    } finally { await browser.close(); server.close(); }
  });
}
