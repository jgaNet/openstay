// Where the migration from the site to the React client stands (ADR 231): every page of the site whose document runs a script
// of its own, and whether a page of web/src/pages/ has taken it over. `yarn web:status`; `--complete` fails while one is left,
// which the publication asks before the React client is published at the root (pages.yml, WEB_CLIENT=root).
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = dirname(fileURLToPath(import.meta.url));
const SITE = join(WEB, '..', 'site');
// What every page loads, and the helpers a React page keeps using: none of them is a page's own logic.
const SHARED = new Set([
  'nav.js',
  'api.js',
  'map.js',
  'examples.js',
  'lightbox.js',
  'ink-stamp.js',
  'places.js',
  'terms-text.js',
]);

async function* documents(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory() && entry.name !== 'en') yield* documents(path);
    else if (entry.name === 'index.html') yield path;
  }
}

const taken = new Map();
for (const name of await readdir(join(WEB, 'src', 'pages'))) {
  const declared = await readFile(join(WEB, 'src', 'pages', name, 'page.json'), 'utf8').catch(() => null);
  if (declared) taken.set(JSON.parse(declared).route, name);
}

const left = [];
const done = [];
for await (const file of documents(SITE)) {
  const route = relative(SITE, dirname(file)).split(/[\\/]/).join('/');
  const html = await readFile(file, 'utf8');
  const own = [...html.matchAll(/<script src="(?:\.\.\/)*([^"]+)"><\/script>/g)]
    .map(m => m[1])
    .filter(s => !SHARED.has(s));
  if (!own.length) continue;
  (taken.has(route) ? done : left).push(`${route || '(home)'}  ${own.join(', ')}`);
}

const say = (line = '') => process.stdout.write(line + '\n');
say(`web: ${done.length} of ${done.length + left.length} pages in React`);
for (const line of done.sort()) say(`  ✓ ${line}`);
for (const line of left.sort()) say(`  · ${line}`);
if (process.argv.includes('--complete') && left.length) {
  say(`\n${left.length} page(s) still run the site's scripts: the React client cannot replace the site yet.`);
  process.exit(1);
}
