// Writes sw.js with the list of files to keep on the device and a version taken from their
// content. Run it after changing any file of the app:  node build-sw.mjs
// "node build-sw.mjs --check" only verifies that sw.js is up to date (the tests do this).
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = import.meta.dirname;
const walk = dir => readdirSync(join(root, dir), { withFileTypes: true })
  .flatMap(e => e.isDirectory() ? walk(`${dir}/${e.name}`) : `${dir}/${e.name}`).sort();
const version = files => {
  const h = createHash('sha256');
  for (const f of files) h.update(f).update(readFileSync(join(root, f)));
  return h.digest('hex').slice(0, 10);
};

const app = ['index.html', 'app.css', 'config.js', 'manifest.webmanifest', ...walk('icons'), ...walk('js')];
const lib = walk('lib').filter(f => !f.endsWith('LICENSE'));
const out = readFileSync(join(root, 'sw.template.js'), 'utf8')
  .replace('/*APP*/', JSON.stringify({ name: `mandado-app-${version(app)}`, files: app }))
  .replace('/*LIB*/', JSON.stringify({ name: `mandado-lib-${version(lib)}`, files: lib }));

if (process.argv.includes('--check')) {
  if (readFileSync(join(root, 'sw.js'), 'utf8') !== out) { console.error('sw.js is out of date: run node build-sw.mjs'); process.exit(1); }
} else writeFileSync(join(root, 'sw.js'), out);
