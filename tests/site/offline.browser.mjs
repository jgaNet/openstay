// The site offline (ADR 131), in a real browser (Chromium, through Playwright): the service worker keeps the pages read online;
// without a network, my bookings show the copy last read, with the arrival instructions and what acts hidden; a page never
// opened on this device answers the offline page in its language, and a reload tries it again; signing out
// takes the copy away; and axe's WCAG 2.2 AA rules on the offline page. The site is served from site/ by a static server in
// this process, and the API is answered here. `yarn test:web`; SCREENSHOTS=<dir> also writes a screenshot of each offline page.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
// The web client as `yarn web:build` writes it (web/dist); SITE_ROOT, another build of it.
const SITE = join(process.cwd(), process.env.SITE_ROOT || 'web/dist');
const AXE = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
const SHOTS = process.env.SCREENSHOTS || '';
const shot = (page, name) => SHOTS && page.screenshot({ path: join(SHOTS, `offline-${name}.png`), fullPage: true });
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain' }; // prettier-ignore

let server;
let origin;
let browser;
// The site's server not answering, as when the network is gone: every request it is sent is cut.
let siteDown = false;

before(async () => {
  server = createServer(async (req, res) => {
    if (siteDown) return req.socket.destroy();
    let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    if (path.endsWith('/')) path += 'index.html';
    try {
      const body = await readFile(join(SITE, path));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/html' });
      res.end(await readFile(join(SITE, '404.html')));
    }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  await new Promise(r => server?.close(r));
});

const today = new Date().toISOString().slice(0, 10);
const inDays = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const BOOKING = {
  id: 'b1',
  listingId: 'l1',
  checkIn: today,
  checkOut: inDays(3),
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
  '/v1/bookings/b1/arrival-instructions': {
    arrivesAt: `${today}T14:00:00Z`,
    timeZone: 'Europe/Paris',
    instructions: 'Boîte à clés à gauche de la porte : 4821',
    confirmable: true,
    arrival: null,
  },
  '/v1/listings/l1': { id: 'l1', title: 'Studio du port', city: 'Marseille' },
  '/v1/receipts/mine': [],
  '/v1/conversations/unread': { total: 0 },
};

/**
 * A phone with the site's API answered here, until `offline(true)` takes the network away: the site's server and the API stop
 * answering, and the browser is told it is offline (`navigator.onLine`). `offline(true, { told: false })` leaves the browser
 * untold: Chromium's emulation of offline sends a page reached after the offline page back to it, which a network that is
 * really gone does not.
 */
async function phone({ colorScheme = 'light' } = {}) {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, colorScheme });
  let down = false;
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
    const url = new URL(route.request().url());
    if (down) return route.abort('internetdisconnected');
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
  const offline = async (value, { told = true } = {}) => {
    down = value;
    siteDown = value;
    await context.setOffline(value && told);
  };
  return { context, page, errors, offline };
}

/** The page controlled by the service worker: registered on the first visit, it takes the pages over once active. */
async function controlled(page, path) {
  await page.goto(origin + path);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
}

const signIn = page => page.evaluate(() => localStorage.setItem('akoste.token', 'token-1'));

test('my bookings read online are shown offline, with the arrival instructions, and what acts is hidden', async () => {
  const { context, page, errors, offline } = await phone();
  await controlled(page, '/bookings/');
  await signIn(page);
  await page.goto(origin + '/bookings/');
  await page.waitForSelector('.booking-row');
  await page.goto(origin + '/bookings/#b1');
  await page.waitForSelector('#arrival:not([hidden]) .instructions');
  assert.equal(await page.isVisible('#confirm-arrival'), true);
  // The booking links to its listing's page and its history (ADR 167), beside the conversation with the host.
  assert.deepEqual(await page.$$eval('#one .actions a', as => as.map(a => [a.textContent, a.getAttribute('href')])), [
    ["Voir l'annonce", '../listing/#l1'],
    ["Historique de l'annonce", '../listing-history/#l1'],
    ["Écrire à l'hôte", '../messages/?listing=l1&booking=b1'],
  ]);

  await offline(true);
  await page.goto(origin + '/bookings/');
  await page.waitForSelector('.booking-row');
  assert.match(await page.textContent('.booking-row'), /Studio du port, Marseille/);
  assert.match(
    await page.textContent('#alert'),
    /^Hors ligne\u00A0: voici vos réservations telles qu'elles étaient le /,
  );
  await shot(page, 'bookings');

  await page.click('.booking-row');
  await page.waitForSelector('#arrival:not([hidden]) .instructions');
  assert.equal(await page.textContent('.instructions'), 'Boîte à clés à gauche de la porte : 4821');
  assert.equal(await page.isVisible('#confirm-arrival'), false);
  assert.equal(await page.isVisible('.confirm-hint'), false);
  assert.equal(await page.isVisible('#one .actions'), false);
  assert.match(await page.textContent('#alert'), /^Hors ligne/);
  await shot(page, 'booking');

  // The network is back: the page is read again from the API, and is no longer a copy.
  await offline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForSelector('#confirm-arrival', { state: 'visible' });
  assert.equal(await page.isHidden('#alert'), true);
  assert.deepEqual(errors, []);
  await offline(false);
  await context.close();
});

test('a page never opened on this device answers the offline page in its language, and a reload tries it again', async () => {
  const { context, page, errors, offline } = await phone();
  await controlled(page, '/');
  await offline(true, { told: false });
  await page.goto(origin + '/listing/?x=1');
  assert.equal(await page.textContent('h1'), 'Hors ligne');
  assert.equal(page.url(), origin + '/listing/?x=1');
  assert.deepEqual(await axeOn(page), []);
  await shot(page, 'page');

  await page.goto(origin + '/en/messages/');
  assert.equal(await page.textContent('h1'), 'Offline');
  // Its links are read from where the offline page lives, whatever the address it stands at.
  assert.equal(await page.$eval('.switch a', a => a.href), origin + '/en/bookings/');
  assert.equal(await page.$eval('a.brand', a => a.href), origin + '/');

  await offline(false);
  await page.click('#retry');
  // The messages page itself, read from the network (and, signed out, sent to sign in).
  await page.waitForFunction(() => document.body && document.body.dataset.page !== 'offline');
  assert.match(page.url(), /\/en\/(messages|login)\//);
  assert.deepEqual(errors, []);
  await offline(false);
  await context.close();
});

test('the offline page passes axe in the dark scheme too', async () => {
  const { context, page, offline } = await phone({ colorScheme: 'dark' });
  await controlled(page, '/');
  await offline(true);
  await page.goto(origin + '/support/');
  assert.equal(await page.textContent('h1'), 'Hors ligne');
  assert.deepEqual(await axeOn(page), []);
  await offline(false);
  await context.close();
});

test('signing out, or another account signing in, takes the copy away', async () => {
  const { context, page, offline } = await phone();
  await controlled(page, '/bookings/');
  await signIn(page);
  await page.goto(origin + '/bookings/');
  await page.waitForSelector('.booking-row');
  const kept = () => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('akoste.offline.')));
  assert.ok((await kept()).includes('akoste.offline./bookings/mine'));

  await page.evaluate(() => window.Akoste.token.set('token-of-another-account'));
  assert.deepEqual(await kept(), []);

  await page.goto(origin + '/bookings/');
  await page.waitForSelector('.booking-row');
  await page.click('.menu-btn');
  await page.click('#nav-panel [data-signout]');
  await page.waitForURL(url => url.pathname === '/');
  assert.deepEqual(await kept(), []);

  // Offline and signed in again, nothing was kept: the page says it cannot be read.
  await signIn(page);
  await offline(true);
  await page.goto(origin + '/bookings/');
  await page.waitForSelector('#list-body .alert.error');
  assert.match(await page.textContent('#list-body'), /Hors ligne, et cette page n'a pas encore été ouverte/);
  await offline(false);
  await context.close();
});

/** axe on the offline page's card and bar. */
async function axeOn(page) {
  await page.addScriptTag({ content: AXE });
  return page.evaluate(async () => {
    const result = await window.axe.run(
      { include: [['header.bar'], ['main']] },
      { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } },
    );
    return result.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`);
  });
}
