// The web client's build (web/build.mjs, ADR 231, ADR 234): how a page is written from its document, how a build's documents
// stay out of the index, and how the client's service worker keeps its own cache. `yarn test:site`.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serviceWorker, takeOver, unindexed, versioned } from '../../web/build.mjs';

const page = `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
  </head>
  <body>
    <main class="wrap auth"><h1>Notifications</h1><ol id="list-body"></ol></main>
    <script src="../api.js"></script>
    <script src="../map.js"></script>
  </body>
</html>`;

test("a page: its <main> is the React page's, its script is the client's, its helpers stay", () => {
  const html = takeOver(page, { app: 'notifications' }, 1);
  assert.match(html, /<main class="wrap auth" data-app="notifications"><\/main>/);
  assert.match(html, /<script src="\.\.\/api\.js"><\/script>/);
  assert.match(html, /<script src="\.\.\/map\.js"><\/script>/);
  assert.match(html, /<script type="module" src="\.\.\/app\/notifications\.js"><\/script>\n {2}<\/body>/);
});

test('a page whose document has no <main> is refused, not published half-done', () => {
  assert.throws(() => takeOver(page.replace(/<\/?main[^>]*>/g, ''), { app: 'notifications' }, 1), /has no <main>/);
});

test("a part drawn: the rest of <main> stays as the document wrote it, the page's inline script goes, its words stay", () => {
  const home = page
    .replace('<ol id="list-body"></ol>', '<form id="ask"><p>Je cherche</p></form><p>Le reste</p>')
    .replace(
      '</body>',
      '<script>window.AKOSTE_UI = {};</script>\n<script>\n  document.getElementById("ask");\n</script>\n</body>',
    );
  const html = takeOver(home, { app: 'home', mount: 'ask', inline: true }, 0);
  assert.match(html, /<form id="ask" data-app="home"><p>Je cherche<\/p><\/form><p>Le reste<\/p>/);
  assert.match(html, /<script>window\.AKOSTE_UI = \{\};<\/script>/);
  assert.doesNotMatch(html, /getElementById\("ask"\)/);
  assert.throws(() => takeOver(home, { app: 'home', mount: 'nowhere' }, 0), /no element #nowhere/);
});

test('every document of the build is unindexed, once', () => {
  const once = unindexed(page);
  assert.match(once, /<meta name="robots" content="noindex, nofollow" \/>/);
  assert.equal(unindexed(once), once);
  assert.match(unindexed(once.replace('noindex, nofollow', 'index')), /content="noindex, nofollow"/);
});

test("the client's worker: a cache of its own, its scripts kept, the site's cache never deleted", async () => {
  const site = await readFile(join(process.cwd(), 'web', 'static', 'sw.js'), 'utf8');
  const worker = serviceWorker(site, ['app/main.js', 'app/notifications-abc.js'], 'r1');
  assert.match(worker, /const CACHE = 'akoste-web-r1';/);
  assert.match(worker, /const SCRIPTS = \["app\/main\.js","app\/notifications-abc\.js"\];/);
  assert.match(worker, /cache\.addAll\(SCRIPTS\.map/, 'the scripts kept whole, or the worker not installed');
  assert.match(worker, /\.filter\(k => k\.startsWith\('akoste-web-'\) && k !== CACHE\)/);
  assert.doesNotMatch(worker, /startsWith\('akoste-site-'\)/);
});

test('a worker the build no longer recognises stops the build', () => {
  assert.throws(() => serviceWorker("const CACHE = 'other';", [], 'r1'), /no longer in web\/static\/sw\.js/);
});

test("a document's own scripts and styles carry the build, another site's and the inline ones do not", () => {
  const html = [
    '<link rel="stylesheet" href="../account.css" />',
    '<script src="../api.js"></script>',
    '<script type="module" src="../app/today.js"></script>',
    '<link rel="stylesheet" href="https://unpkg.com/leaflet.css" />',
    '<script src="//cdn.example/x.js"></script>',
    '<a href="../trips/">Mes voyages</a>',
    '<script>window.AKOSTE_UI = {};</script>',
  ].join('\n');
  const out = versioned(html, 'abc123');
  assert.match(out, /href="\.\.\/account\.css\?v=abc123"/);
  assert.match(out, /src="\.\.\/api\.js\?v=abc123"/);
  assert.match(out, /src="\.\.\/app\/today\.js\?v=abc123"/);
  assert.match(out, /href="https:\/\/unpkg\.com\/leaflet\.css"/);
  assert.match(out, /src="\/\/cdn\.example\/x\.js"/);
  assert.match(out, /href="\.\.\/trips\/"/);
  assert.equal(versioned(out, 'abc123'), out, 'a file already named with the build is left as it is');
});
