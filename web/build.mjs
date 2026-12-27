// Builds the web client (ADR 231, ADR 234), in web/dist: the client's documents and assets as web/static holds them, then every
// page of web/src/pages/<name>/ written again from its own document — the same head, header, footer, words (window.AKOSTE_UI) and
// api.js — with its <main> left to the React page (`data-app`) and the page's script, the client's: its page.json says the route
// it draws. A document no page draws (a guide, the legal notices) is served as it is. Every document says noindex unless
// WEB_INDEXED is set, as the publication sets it. `node web/build.mjs`; `yarn web:build`.
import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'vite';

const WEB = dirname(fileURLToPath(import.meta.url));
// The client's documents (each page's head, header, footer and words), its styles, fonts, pictures and shared scripts.
const STATIC = join(WEB, 'static');
// WEB_DIST builds elsewhere, for two builds at once (each test run its own).
const DIST = process.env.WEB_DIST ? resolve(process.env.WEB_DIST) : join(WEB, 'dist');
const LANGUAGES = ['', 'en/'];

/** A document of the build, unindexed: a build that is not the published one stays out of search engines. */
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
 * The client's service worker: web/static/sw.js, with a cache of its own (`akoste-web-<build>`), which keeps the client's scripts
 * for offline too, and which, once installed, deletes only the client's earlier caches.
 */
export function serviceWorker(source, scripts, release) {
  const replace = (text, from, to) => {
    if (!text.includes(from)) throw new Error(`sw.js: "${from}" is no longer in web/static/sw.js; read it again`);
    return text.replace(from, to);
  };
  let worker = replace(source, "const CACHE = 'akoste-site-v1';", `const CACHE = 'akoste-web-${release}';`);
  // The client's scripts are kept whole or the worker is not installed: a page offline with half its scripts draws nothing, and an
  // install that fails is tried again at the next visit, the worker before it serving meanwhile.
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
 * The addresses the client no longer answers at, each sending where it went: /v2/, where the client was tried beside the site, and
 * /v1/, where the site was kept once the client was at the root (ADR 231, ADR 234). Each page is a redirect to the same page at
 * the root, with its query and its fragment, and each prefix's worker one that unregisters itself.
 */
async function retire(out, prefixes) {
  const pages = [];
  for await (const file of documents(out)) {
    const route = relative(out, dirname(file));
    if (!prefixes.includes(route.split(/[\\/]/)[0]) && file.endsWith('index.html')) pages.push(route);
  }
  for (const prefix of prefixes) {
    const at = join(out, prefix);
    for (const route of pages) {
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
      `'use strict';\n// The client is at the root (ADR 231): this worker lets go of /${prefix}/.\n` +
        "self.addEventListener('install', () => self.skipWaiting());\n" +
        "self.addEventListener('activate', event => event.waitUntil(self.registration.unregister()));\n",
    );
  }
}

/**
 * The document of a page: its <main> the React page's, the client's script in. A page that draws only a part of its document
 * (`mount`: the id of an element of it) leaves the rest of its <main> as the document wrote it — what a page says without a
 * script — and the React page is drawn in that element in place of what it held. `inline: true` also removes the document's own
 * inline scripts (its words, `window.AKOSTE_…`, and data, `type="…"`, stay).
 */
export function takeOver(html, { app, mount, inline }, depth) {
  let page = html;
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

/**
 * A document's own scripts and styles named with the build (`?v=<release>`): the site's files keep their names from one build to
 * the next and a browser keeps them ten minutes, so without it a page could be drawn by the script of the build before — its new
 * document, its old script. Another site's files, and the worker (its address is the scope's), are left as they are.
 */
export function versioned(html, release) {
  return html.replace(
    /\b(href|src)="(?![a-z][a-z0-9+.-]*:|\/\/)([^"?#]+\.(?:css|js))"/g,
    (_, attribute, path) => `${attribute}="${path}?v=${release}"`,
  );
}

/** The build's release: what its files say, so that a script or a style changed is a release changed, even under the same name. */
async function releaseOf(directory) {
  const hash = createHash('sha256');
  const files = (await readdir(directory, { recursive: true }))
    .map(entry => entry.split(sep).join('/'))
    .filter(entry => /\.(?:css|js)$/.test(entry) && entry !== 'sw.js')
    .sort();
  for (const file of files) hash.update(`${file}\0`).update(await readFile(join(directory, file)));
  return hash.digest('hex').slice(0, 12);
}

async function main() {
  // The build writes only into its own directory: never into web/static, through a link or a path inside it.
  const source = await realpath(STATIC);
  const into = await realpath(DIST).catch(() => DIST);
  if (into === source || into.startsWith(source + sep) || source.startsWith(into + sep))
    throw new Error(`web: ${DIST} is web/static or holds it; the build writes elsewhere`);
  await rm(DIST, { recursive: true, force: true });
  await cp(STATIC, DIST, { recursive: true, dereference: true });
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
  const release = await releaseOf(DIST);
  for await (const file of documents(DIST)) await writeFile(file, versioned(await readFile(file, 'utf8'), release));
  const worker = await readFile(join(DIST, 'sw.js'), 'utf8');
  await writeFile(
    join(DIST, 'sw.js'),
    serviceWorker(
      worker,
      scripts.map(name => `app/${name}`),
      release,
    ),
  );
  // WEB_INDEXED=1 for the published build (pages.yml): its documents are the indexed ones.
  if (!process.env.WEB_INDEXED)
    for await (const file of documents(DIST)) await writeFile(file, unindexed(await readFile(file, 'utf8')));
  process.stdout.write(
    `web: ${pages.length} page(s) in React, ${pages.length * LANGUAGES.length} documents, in ${relative(process.cwd(), DIST)}\n`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , mode, directory, ...prefixes] = process.argv;
  // `node web/build.mjs --retire <dir> v1 v2`: the pages of /v1/ and /v2/ answer where they went (pages.yml).
  if (mode === '--retire') await retire(resolve(directory), prefixes);
  else await main();
}
