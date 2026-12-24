// Builds the React client beside the site it replaces (ADR 231), in web/dist: the site as it is, then every page the client has
// taken over written again from the site's own document — the same head, header, footer, words (window.AKOSTE_UI) and api.js —
// with its <main> left to the React page (`data-app`) and the page's old script replaced by the client's: each page of
// web/src/pages/<name>/ says, in its page.json, the route it takes over and the site's scripts it replaces.
// A page not taken over yet is the site's, unchanged. Every document says noindex: the site is the one indexed while both are
// served. `node web/build.mjs`; `yarn web:build`.
import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'vite';

const WEB = dirname(fileURLToPath(import.meta.url));
const SITE = join(WEB, '..', 'site');
// WEB_DIST builds elsewhere, for two builds at once (each test run its own).
const DIST = process.env.WEB_DIST ? resolve(process.env.WEB_DIST) : join(WEB, 'dist');
const LANGUAGES = ['', 'en/'];

/** A document of the build, unindexed: the site is the one indexed while both are served. */
export function unindexed(html) {
  if (/<meta name="robots"/.test(html))
    return html.replace(
      /<meta name="robots" content="[^"]*" \/>/,
      '<meta name="robots" content="noindex, nofollow" />',
    );
  return html.replace(
    '<meta charset="utf-8" />',
    '<meta charset="utf-8" />\n    <meta name="robots" content="noindex, nofollow" />',
  );
}

async function* documents(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* documents(path);
    else if (entry.name.endsWith('.html')) yield path;
  }
}

/**
 * The client's service worker: the site's, with a cache of its own (`akoste-web-<build>`), which keeps the client's scripts for
 * offline too, and which, once installed, deletes only the client's earlier caches — never the site's, which the site's worker
 * still reads while both are served, and whose scope (/) holds the client's (/v2/).
 */
export function serviceWorker(source, scripts, release) {
  const replace = (text, from, to) => {
    if (!text.includes(from)) throw new Error(`sw.js: "${from}" is no longer in the site's worker; read it again`);
    return text.replace(from, to);
  };
  let worker = replace(source, "const CACHE = 'akoste-site-v1';", `const CACHE = 'akoste-web-${release}';`);
  // The client's scripts are kept whole or the worker is not installed: a page offline with half its scripts draws nothing, and an
  // install that fails is tried again at the next visit, the worker before it serving meanwhile (the site's shell, by contrast,
  // keeps what it can).
  worker = replace(
    worker,
    'const PATIENCE_MS',
    `const SCRIPTS = ${JSON.stringify(scripts)};\nself.addEventListener('install', event =>\n  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SCRIPTS.map(path => new URL(path, self.registration.scope).href)))),\n);\nconst PATIENCE_MS`,
  );
  worker = replace(
    worker,
    ".filter(k => (k.startsWith('akoste-site-') && k !== CACHE) || k.startsWith('openstay-site-'))",
    ".filter(k => k.startsWith('akoste-web-') && k !== CACHE)",
  );
  return worker;
}

/**
 * Once the client is at the root, what was at /v2/ answers where it went: each page a redirect to the same page at the root,
 * with its query and its fragment, and the worker of /v2/ one that unregisters itself.
 */
async function retire(out, prefix) {
  const at = join(out, prefix);
  for await (const file of documents(out)) {
    const route = relative(out, dirname(file));
    if (['v1', prefix].includes(route.split(/[\\/]/)[0]) || !file.endsWith('index.html')) continue;
    const target =
      '../'.repeat(route.split(/[\\/]/).filter(Boolean).length + 1) +
      (route ? route.split(/[\\/]/).join('/') + '/' : '');
    await mkdir(join(at, route), { recursive: true });
    await writeFile(
      join(at, route, 'index.html'),
      `<!doctype html>\n<html>\n  <head>\n    <meta charset="utf-8" />\n    <meta name="robots" content="noindex, nofollow" />\n` +
        `    <meta http-equiv="refresh" content="0; url=${target}" />\n` +
        `    <script>location.replace(new URL(${JSON.stringify(target)}, location.href).href + location.search + location.hash);</script>\n` +
        `  </head>\n  <body><a href="${target}">Akoste</a></body>\n</html>\n`,
    );
  }
  await writeFile(
    join(at, 'sw.js'),
    "'use strict';\n// The client moved to the root (ADR 231): this worker lets go of /v2/.\n" +
      "self.addEventListener('install', () => self.skipWaiting());\n" +
      "self.addEventListener('activate', event => event.waitUntil(self.registration.unregister()));\n",
  );
}

/**
 * The document of a page taken over: its old scripts out, its <main> the React page's, the client's script in. A page that takes
 * over only a part of its document (`mount`: the id of an element of it) leaves the rest of its <main> as the site wrote it — what
 * a page says without a script — and the React page is drawn in that element in place of what it held. `inline: true` also
 * removes the page's own inline scripts (its words, `window.AKOSTE_…`, and data, `type="…"`, stay).
 */
export function takeOver(html, { app, replaces, mount, inline }, depth) {
  let page = html;
  for (const name of replaces) {
    const script = new RegExp(
      `\\s*<script src="(?:\\.\\./)*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"></script>`,
      'g',
    );
    if (!script.test(page)) throw new Error(`${app}: the document loads no ${name}`);
    page = page.replace(script, '');
  }
  if (inline) page = page.replace(/\s*<script>(?!\s*window\.AKOSTE_)[\s\S]*?<\/script>/g, '');
  if (mount) {
    const part = new RegExp(`(<[a-z][a-z0-9-]*\\b[^>]*\\bid="${mount}")`);
    if (!part.test(page)) throw new Error(`${app}: the document has no element #${mount}`);
    page = page.replace(part, `$1 data-app="${app}"`);
  } else {
    const main = /<main([^>]*)>[\s\S]*?<\/main>/;
    if (!main.test(page)) throw new Error(`${app}: the document has no <main>`);
    page = page.replace(main, (_, attributes) => `<main${attributes} data-app="${app}"></main>`);
  }
  return page.replace(
    '</body>',
    `    <script type="module" src="${'../'.repeat(depth)}app/${app}.js"></script>\n  </body>`,
  );
}

async function main() {
  // The build writes only into its own directory: never into the site, through a link or a path inside it.
  const site = await realpath(SITE);
  const into = await realpath(DIST).catch(() => DIST);
  if (into === site || into.startsWith(site + sep) || site.startsWith(into + sep))
    throw new Error(`web: ${DIST} is the site or holds it; the build writes elsewhere`);
  await rm(DIST, { recursive: true, force: true });
  await cp(SITE, DIST, { recursive: true, dereference: true });
  await build({ configFile: join(WEB, 'vite.config.ts'), logLevel: 'warn', build: { outDir: join(DIST, 'app') } });
  const pages = [];
  for (const name of (await readdir(join(WEB, 'src', 'pages'))).sort()) {
    const declared = await readFile(join(WEB, 'src', 'pages', name, 'page.json'), 'utf8').catch(() => null);
    if (declared) pages.push({ app: name, ...JSON.parse(declared) });
  }
  for (const page of pages)
    for (const language of LANGUAGES) {
      const file = join(DIST, language, page.route, 'index.html');
      const depth = relative(DIST, dirname(file)).split(/[\\/]/).filter(Boolean).length;
      await writeFile(file, takeOver(await readFile(file, 'utf8'), page, depth));
    }
  const scripts = [];
  for (const entry of await readdir(join(DIST, 'app'), { recursive: true }))
    if (entry.endsWith('.js')) scripts.push(entry.split(sep).join('/'));
  scripts.sort();
  const release = createHash('sha256').update(scripts.join('|')).digest('hex').slice(0, 12);
  const worker = await readFile(join(DIST, 'sw.js'), 'utf8');
  await writeFile(
    join(DIST, 'sw.js'),
    serviceWorker(
      worker,
      scripts.map(name => `app/${name}`),
      release,
    ),
  );
  // WEB_INDEXED=1 once the client replaces the site at the root (pages.yml): its documents are then the indexed ones.
  if (!process.env.WEB_INDEXED)
    for await (const file of documents(DIST)) await writeFile(file, unindexed(await readFile(file, 'utf8')));
  process.stdout.write(
    `web: ${pages.length} page(s) in React, ${pages.length * LANGUAGES.length} documents, in ${relative(process.cwd(), DIST)}\n`,
  );
}

// `node web/build.mjs --unindex <dir>`: every document of a directory unindexed (the site kept at /v1/ once the client is at /).
async function unindexAll(directory) {
  for await (const file of documents(resolve(directory)))
    await writeFile(file, unindexed(await readFile(file, 'utf8')));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , mode, directory, prefix] = process.argv;
  if (mode === '--unindex') await unindexAll(directory);
  // `node web/build.mjs --retire <dir> v2`: the pages of /v2/ answer where they went (pages.yml).
  else if (mode === '--retire') await retire(resolve(directory), prefix);
  else await main();
}
