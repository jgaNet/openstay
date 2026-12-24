// The switch from the site to the React client (ADR 231), in a real browser (Chromium, through Playwright): the publication is
// built as pages.yml builds it (the client at /, the site at /v1/, /v2/ sent to /), and a phone that knew the site, its service
// worker installed, comes back after the switch: it is served the client, its worker is the client's, it is still signed in, and
// offline it shows the client's copy; an address of /v2/ goes to the same page at /, with its query and its fragment; /v1/ is
// still the site. `yarn test:site`.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { promisify } from 'node:util';
import { chromium } from 'playwright';

const run = promisify(execFile);
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain' }; // prettier-ignore
// Against the React client alone (SITE_ROOT set), there is no switch to play: it is played once, from the site.
const SKIP = Boolean(process.env.SITE_ROOT);

let server;
let origin;
let browser;
let work;
let served; // the directory the server answers from: the site before the switch, the publication after it
let down = false;

before(async () => {
  if (SKIP) return;
  work = await mkdtemp(join(tmpdir(), 'akoste-switch-'));
  const site = join(work, 'site');
  const pages = join(work, 'pages');
  await cp(join(process.cwd(), 'site'), site, { recursive: true });
  // As pages.yml does: the client indexed at the root, the site at /v1/ unindexed, /v2/ retired.
  const env = { ...process.env, WEB_INDEXED: '1', WEB_DIST: pages };
  await run(process.execPath, ['web/build.mjs'], { env, maxBuffer: 1 << 24 });
  await cp(site, join(pages, 'v1'), { recursive: true });
  await run(process.execPath, ['web/build.mjs', '--unindex', join(pages, 'v1')]);
  await run(process.execPath, ['web/build.mjs', '--retire', pages, 'v2']);
  served = { site, pages, now: site };
  server = createServer(async (req, res) => {
    if (down) return req.socket.destroy();
    let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    if (path.endsWith('/')) path += 'index.html';
    try {
      const body = await readFile(join(served.now, path));
      res.writeHead(200, {
        'content-type': TYPES[extname(path)] || 'application/octet-stream',
        'cache-control': 'no-cache',
      });
      res.end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/html' });
      res.end(await readFile(join(served.now, '404.html')));
    }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  if (server) await new Promise(r => server.close(r));
  if (work) await rm(work, { recursive: true, force: true });
});

const BOOKING = {
  id: 'b1',
  listingId: 'l1',
  checkIn: '2027-01-10',
  checkOut: '2027-01-13',
  guests: 2,
  total: 36000,
  currency: 'EUR',
  status: 'confirmed',
  payment: { status: 'paid' },
  lines: [{ label: '3 nuits', amount: 36000, for: 'host' }],
  cancellationPolicy: 'flexible',
};
const API = {
  '/v1/bookings/mine': [BOOKING],
  '/v1/bookings/b1': BOOKING,
  '/v1/listings/l1': { id: 'l1', title: 'Studio du port', city: 'Marseille' },
  '/v1/receipts/mine': [],
  '/v1/conversations/unread': { total: 0 },
  '/v1/accounts/me/notifications': { notifications: [], unread: 0 },
};

async function phone() {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true });
  let offline = false;
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
    const url = new URL(route.request().url());
    if (offline) return route.abort('internetdisconnected');
    if (/fonts\.(googleapis|gstatic)\.com/.test(url.host)) return route.fulfill({ status: 200, contentType: 'text/css', body: '' }); // prettier-ignore
    const body = API[url.pathname];
    return route.fulfill({
      status: body ? 200 : 404,
      contentType: 'application/json',
      body: JSON.stringify(body ?? {}),
    });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const goOffline = async value => {
    offline = value;
    down = value;
    await context.setOffline(value);
  };
  return { context, page, errors, goOffline };
}

const worker = page =>
  page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return { script: registration.active?.scriptURL, caches: await caches.keys() };
  });

test(
  'a phone that knew the site comes back to the client: its worker, its sign-in, its offline copy',
  { skip: SKIP },
  async () => {
    served.now = served.site;
    const { context, page, errors, goOffline } = await phone();
    await page.goto(origin + '/bookings/');
    await page.evaluate(() => localStorage.setItem('akoste.token', 'token-1'));
    await page.goto(origin + '/bookings/');
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    assert.deepEqual((await worker(page)).caches, ['akoste-site-v1']);
    assert.equal(await page.$('[data-app]'), null, 'before the switch, the site');

    served.now = served.pages;
    await page.evaluate(() => navigator.serviceWorker.ready.then(r => r.update()));
    // The client's worker installed (its scripts kept) and active: a registration with nothing left installing or waiting.
    await page.waitForFunction(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      const kept = (await caches.keys()).some(k => k.startsWith('akoste-web-'));
      return kept && !registration.installing && !registration.waiting && registration.active?.state === 'activated';
    });
    await page.goto(origin + '/bookings/');
    await page.waitForSelector('main[data-app="bookings"] .booking-row');
    const after = await worker(page);
    assert.equal(after.script, origin + '/sw.js');
    assert.ok(
      after.caches.some(k => k.startsWith('akoste-web-')),
      'the client keeps a cache of its own',
    );
    assert.ok(after.caches.includes('akoste-site-v1'), "the site's cache is never deleted by the client");
    assert.equal(await page.evaluate(() => localStorage.getItem('akoste.token')), 'token-1', 'still signed in');

    await goOffline(true);
    try {
      await page.reload();
      // Offline, the client's copy of my bookings: its document and scripts from the worker, its answer from the device.
      await page.waitForSelector('main[data-app="bookings"] .booking-row');
      assert.match(await page.textContent('main[data-app="bookings"]'), /Studio du port/);
    } finally {
      await goOffline(false);
    }
    assert.deepEqual(errors, []);
    await context.close();
  },
);

test(
  'an address of /v2/ goes to the same page at the root, with its query and its fragment',
  { skip: SKIP },
  async () => {
    served.now = served.pages;
    const { context, page } = await phone();
    await page.goto(origin + '/v2/en/search/?city=Lyon#results');
    await page.waitForURL(origin + '/en/search/?city=Lyon#results');
    await page.waitForSelector('main[data-app="search"]');
    await page.goto(origin + '/v2/');
    await page.waitForURL(origin + '/');
    assert.match(await readFile(join(served.pages, 'v2', 'sw.js'), 'utf8'), /registration\.unregister\(\)/);
    await context.close();
  },
);

test('the site is still served at /v1/, unindexed, and the client at the root is indexed', { skip: SKIP }, async () => {
  served.now = served.pages;
  const { context, page, errors } = await phone();
  await page.goto(origin + '/v1/notifications/');
  assert.equal(await page.$('[data-app]'), null);
  assert.equal(await page.getAttribute('meta[name="robots"]', 'content'), 'noindex, nofollow');
  await page.goto(origin + '/search/');
  assert.notEqual(await page.getAttribute('meta[name="robots"]', 'content').catch(() => null), 'noindex, nofollow');
  assert.ok(await page.$('main[data-app="search"]'));
  assert.deepEqual(errors, []);
  await context.close();
});
