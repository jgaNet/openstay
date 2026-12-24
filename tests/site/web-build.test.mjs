// The React client's build (web/build.mjs, ADR 231): how a page of the site is taken over, how its documents stay out of the
// index, and how the client's service worker keeps clear of the site's while both are served. `yarn test:site`.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serviceWorker, takeOver, unindexed } from '../../web/build.mjs';

const page = `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
  </head>
  <body>
    <main class="wrap auth"><h1>Notifications</h1><ol id="list-body"></ol></main>
    <script src="../api.js"></script>
    <script src="../map.js"></script>
    <script src="../notifications.js"></script>
  </body>
</html>`;

test("a page taken over: its <main> is the React page's, its own script is replaced, its helpers stay", () => {
  const html = takeOver(page, { app: 'notifications', replaces: ['notifications.js'] }, 1);
  assert.match(html, /<main class="wrap auth" data-app="notifications"><\/main>/);
  assert.doesNotMatch(html, /<script src="\.\.\/notifications\.js">/);
  assert.match(html, /<script src="\.\.\/api\.js"><\/script>/);
  assert.match(html, /<script src="\.\.\/map\.js"><\/script>/);
  assert.match(html, /<script type="module" src="\.\.\/app\/notifications\.js"><\/script>\n {2}<\/body>/);
});

test('a page that no longer loads the script it says it replaces is refused, not published half-done', () => {
  assert.throws(() => takeOver(page, { app: 'notifications', replaces: ['bookings.js'] }, 1), /loads no bookings\.js/);
});

test("a part taken over: the rest of <main> stays as the site wrote it, the page's inline script goes, its words stay", () => {
  const home = page
    .replace('<ol id="list-body"></ol>', '<form id="ask"><p>Je cherche</p></form><p>Le reste</p>')
    .replace(
      '</body>',
      '<script>window.AKOSTE_UI = {};</script>\n<script>\n  document.getElementById("ask");\n</script>\n</body>',
    );
  const html = takeOver(home, { app: 'home', replaces: ['notifications.js'], mount: 'ask', inline: true }, 0);
  assert.match(html, /<form id="ask" data-app="home"><p>Je cherche<\/p><\/form><p>Le reste<\/p>/);
  assert.match(html, /<script>window\.AKOSTE_UI = \{\};<\/script>/);
  assert.doesNotMatch(html, /getElementById\("ask"\)/);
  assert.throws(() => takeOver(home, { app: 'home', replaces: [], mount: 'nowhere' }, 0), /no element #nowhere/);
});

test('every document of the build is unindexed, once', () => {
  const once = unindexed(page);
  assert.match(once, /<meta name="robots" content="noindex, nofollow" \/>/);
  assert.equal(unindexed(once), once);
  assert.match(unindexed(once.replace('noindex, nofollow', 'index')), /content="noindex, nofollow"/);
});

test("the client's worker: a cache of its own, its scripts kept, the site's cache never deleted", async () => {
  const site = await readFile(join(process.cwd(), 'site', 'sw.js'), 'utf8');
  const worker = serviceWorker(site, ['app/main.js', 'app/notifications-abc.js'], 'r1');
  assert.match(worker, /const CACHE = 'akoste-web-r1';/);
  assert.match(worker, /const SCRIPTS = \["app\/main\.js","app\/notifications-abc\.js"\];/);
  assert.match(worker, /cache\.addAll\(SCRIPTS\.map/, 'the scripts kept whole, or the worker not installed');
  assert.match(worker, /\.filter\(k => k\.startsWith\('akoste-web-'\) && k !== CACHE\)/);
  assert.doesNotMatch(worker, /startsWith\('akoste-site-'\)/);
});

test("a site's worker the build no longer recognises stops the build", () => {
  assert.throws(() => serviceWorker("const CACHE = 'other';", [], 'r1'), /no longer in the site's worker/);
});
