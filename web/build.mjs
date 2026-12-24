// Builds the React client beside the site it replaces (ADR 231), in web/dist: the site as it is, then every page the client has
// taken over written again from the site's own document — the same head, header, footer, words (window.AKOSTE_UI) and api.js —
// with its <main> left to the React page (`data-app`) and the page's old script replaced by the client's: each page of
// web/src/pages/<name>/ says, in its page.json, the route it takes over and the site's scripts it replaces.
// A page not taken over yet is the site's, unchanged. Every document says noindex: the site is the one indexed while both are
// served. `node web/build.mjs`; `yarn web:build`.
import { cp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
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

/** The document of a page taken over: its old scripts out, its <main> the React page's, the client's script in. */
export function takeOver(html, { app, replaces }, depth) {
  let page = html;
  for (const name of replaces) {
    const script = new RegExp(
      `\\s*<script src="(?:\\.\\./)*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"></script>`,
      'g',
    );
    if (!script.test(page)) throw new Error(`${app}: the document loads no ${name}`);
    page = page.replace(script, '');
  }
  const main = /<main([^>]*)>[\s\S]*?<\/main>/;
  if (!main.test(page)) throw new Error(`${app}: the document has no <main>`);
  page = page.replace(main, (_, attributes) => `<main${attributes} data-app="${app}"></main>`);
  return page.replace(
    '</body>',
    `    <script type="module" src="${'../'.repeat(depth)}app/main.js"></script>\n  </body>`,
  );
}

async function main() {
  await rm(DIST, { recursive: true, force: true });
  await cp(SITE, DIST, { recursive: true });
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
  for await (const file of documents(DIST)) await writeFile(file, unindexed(await readFile(file, 'utf8')));
  process.stdout.write(
    `web: ${pages.length} page(s) in React, ${pages.length * LANGUAGES.length} documents, in ${relative(process.cwd(), DIST)}\n`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
