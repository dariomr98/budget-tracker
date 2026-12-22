// node build.mjs            writes the app, ready to publish, to dist/
// node build.mjs --dev      serves the source files at http://localhost:5173 (no service worker)
// node build.mjs --preview  builds and serves dist/ at the same address (works offline too)
//
// Both read SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY from .env.local. Real environment variables
// win over the file, for a build server.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { dirname, extname, join } from 'node:path';
import { parseEnv } from 'node:util';

const root = import.meta.dirname;
const NAMES = ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY'];

export function readEnv(file = join(root, '.env.local'), env = process.env) {
  const local = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
  return checkEnv(Object.fromEntries(NAMES.map(n => [n, (env[n] || local[n] || '').trim()])));
}

// Everything here ends up in the browser, so a secret key must stop the build.
export function checkEnv(env) {
  for (const n of NAMES) if (!env[n]) throw new Error(`Falta ${n}. Escríbela en mandado/.env.local`);
  const url = URL.parse(env.SUPABASE_URL);
  if (!url || (url.protocol !== 'https:' && url.hostname !== 'localhost') || url.pathname !== '/') throw new Error('SUPABASE_URL debe ser como https://xxxx.supabase.co');
  if (!env.SUPABASE_PUBLISHABLE_KEY.startsWith('sb_publishable_')) throw new Error('SUPABASE_PUBLISHABLE_KEY debe empezar con sb_publishable_. Nunca uses aquí una llave secreta o service_role.');
  return env;
}

export const configFile = env => `${NAMES.map(n => `export const ${n} = ${JSON.stringify(env[n])};`).join('\n')}\n`;

const walk = dir => readdirSync(join(root, dir), { withFileTypes: true })
  .flatMap(e => e.isDirectory() ? walk(`${dir}/${e.name}`) : `${dir}/${e.name}`).sort();

// The published app: path -> content. The service worker's version comes from the content, so any
// change reaches the phones without having to bump a number.
export function bundle(env) {
  const out = new Map(), app = ['index.html', 'app.css', 'config.js', 'manifest.webmanifest', ...walk('icons'), ...walk('js')], lib = walk('lib');
  for (const f of [...app, ...lib]) out.set(f, f === 'config.js' ? Buffer.from(configFile(env)) : readFileSync(join(root, f)));
  const group = (name, files) => {
    const h = createHash('sha256');
    for (const f of files) h.update(f).update(out.get(f));
    return JSON.stringify({ name: `mandado-${name}-${h.digest('hex').slice(0, 10)}`, files });
  };
  out.set('sw.js', Buffer.from(readFileSync(join(root, 'sw.template.js'), 'utf8')
    .replace('/*APP*/', group('app', app)).replace('/*LIB*/', group('lib', lib.filter(f => !f.endsWith('LICENSE'))))));
  return out;
}

export const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.gz': 'application/gzip' };

export function serve(read, port) {
  const server = http.createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname).slice(1) || 'index.html';
    const body = read(path);
    res.writeHead(body ? 200 : 404, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  });
  // This computer only: the site is not offered to the rest of the network.
  return new Promise((ok, no) => server.on('error', no).listen(port, 'localhost', () => ok(server)));
}

// Only files that belong to the app: never .env.local or the tests.
const source = env => path => path === 'config.js' ? configFile(env)
  : /^(index\.html|app\.css|manifest\.webmanifest|(js|lib|icons)\/[\w./-]+)$/.test(path) && !path.includes('..') && existsSync(join(root, path)) ? readFileSync(join(root, path)) : null;

export const devServer = (env, port) => serve(source(env), port);

if (process.argv[1] === import.meta.filename) {
  try {
    const env = readEnv(), port = Number(process.env.PORT ?? 5173);
    if (process.argv.includes('--dev')) {
      await devServer(env, port);
      console.log(`Desarrollo: http://localhost:${port} → ${env.SUPABASE_URL}`);
    } else {
      const files = bundle(env), dist = join(root, 'dist');
      rmSync(dist, { recursive: true, force: true });
      for (const [f, data] of files) { mkdirSync(dirname(join(dist, f)), { recursive: true }); writeFileSync(join(dist, f), data); }
      console.log(`dist/ listo: ${files.size} archivos → ${env.SUPABASE_URL}`);
      if (process.argv.includes('--preview')) { await serve(p => files.get(p), port); console.log(`Vista previa: http://localhost:${port}`); }
    }
  } catch (e) { console.error(e.message); process.exit(1); }
}
