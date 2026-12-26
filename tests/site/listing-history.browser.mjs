// A listing's history page (ADR 167), in a real browser (Chromium, through Playwright): the entries by day, newest first, in both
// languages, on a phone and on a desktop, in the light and the dark scheme; who the reader reads it as; the filters by subject;
// Akoste's decisions told without their author; a refusal said in words; words from people shown as text, never as markup;
// and axe's WCAG 2.2 AA rules. The site is served from site/ by a static server in this process and the API is a fake answered
// here: nothing outside is reached, nobody signs in. `yarn test:web`; SCREENSHOTS=<dir> also writes a screenshot of each page.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
// The web client as `yarn web:build` writes it (web/dist); SITE_ROOT, another build of it.
const SITE = join(process.cwd(), process.env.SITE_ROOT || 'web/dist');
const AXE = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
const SHOTS = process.env.SCREENSHOTS || '';
const API = 'https://api.akoste.exostic.com/v1';

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.xml': 'application/xml', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' }; // prettier-ignore

let server;
let origin;
let browser;

before(async () => {
  server = createServer(async (req, res) => {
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

const PHONE = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true };
const DESKTOP = { viewport: { width: 1280, height: 900 } };

const HISTORY = {
  listingId: 'L1',
  title: 'Un appartement sur le port',
  readAs: 'host',
  entries: [
    {
      at: '2026-07-02T09:30:00.000Z',
      about: 'review',
      fact: 'StayReviewed',
      by: { role: 'traveller', id: 'ana', name: 'Ana L.' },
      bookingId: 'B1',
      details: { rating: 4.7, removed: false },
    },
    {
      at: '2026-06-04T10:00:00.000Z',
      about: 'listing',
      fact: 'ListingReinstated',
      by: { role: 'akoste', id: null, name: null },
      bookingId: null,
      details: {},
    },
    {
      at: '2026-06-03T10:00:00.000Z',
      about: 'listing',
      fact: 'ListingSuspendedByModeration',
      by: { role: 'akoste', id: null, name: null },
      bookingId: null,
      details: {},
    },
    {
      at: '2026-06-02T10:00:00.000Z',
      about: 'booking',
      fact: 'BookingRequested',
      by: { role: 'traveller', id: 'ana', name: 'Ana L.' },
      bookingId: 'B1',
      details: { checkIn: '2026-06-20', checkOut: '2026-06-23' },
    },
    {
      at: '2026-05-01T10:00:00.000Z',
      about: 'listing',
      fact: 'BookingModeSet',
      by: { role: 'host', id: 'host-1', name: 'Hugo B.' },
      bookingId: null,
      details: { mode: 'request' },
    },
    {
      at: '2026-05-01T09:00:00.000Z',
      about: 'listing',
      fact: 'ListingVerificationRefused',
      by: { role: 'akoste', id: null, name: null },
      bookingId: null,
      details: { reason: '<img src=x onerror="window.__xss=1">La facture est illisible' },
    },
    {
      at: null,
      about: 'listing',
      fact: 'ListingDrafted',
      by: { role: 'host', id: 'host-1', name: 'Hugo B.' },
      bookingId: null,
      details: {},
    },
  ],
};

function answer(w, method, url) {
  const path = url.slice(API.length).split('?')[0];
  const json = (status, data) => ({ status, data });
  if (method === 'GET' && path === '/accounts/me')
    return json(200, { id: 'me', email: 'me@example.com', roles: ['traveller', 'host'], emailVerified: true });
  if (method === 'GET' && path === '/conversations/unread') return json(200, { total: 0 });
  if (method === 'GET' && path === '/accounts/me/notifications') return json(200, { unread: 0, notifications: [] });
  if (method === 'GET' && path === '/listings/L1/history') return w.history;
  if (method === 'GET' && path === '/bookings/mine') return json(200, []);
  return json(404, { message: 'Not found' });
}

async function open(
  path,
  { device = DESKTOP, colorScheme = 'light', history = { status: 200, data: HISTORY }, wait } = {},
) {
  const w = { history };
  const context = await browser.newContext({ ...device, colorScheme });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const request = route.request();
    const url = request.url();
    if (url.startsWith(API)) {
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204 });
      const { status, data } = answer(w, request.method(), url);
      return route.fulfill({
        status,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: data === undefined || data === null ? '' : JSON.stringify(data),
      });
    }
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<title>mocked</title>' });
  });
  await context.addInitScript(() => localStorage.setItem('akoste.token', 'a-token'));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const response = await page.goto(`${origin}${path}`);
  if (wait) await page.waitForSelector(wait);
  return { page, context, response, errors };
}

async function axe(page) {
  await page.addScriptTag({ content: AXE });
  return page.evaluate(async () => {
    const result = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
    });
    return result.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`);
  });
}

for (const { path, lang, reinstated, readAs, undated } of [
  {
    path: '/listing-history/#L1',
    lang: 'fr',
    reinstated: 'Annonce rétablie',
    readAs: 'en tant qu’hôte',
    undated: 'Date inconnue',
  },
  {
    path: '/en/listing-history/#L1',
    lang: 'en',
    reinstated: 'Listing reinstated',
    readAs: 'as the host',
    undated: 'Unknown date',
  },
]) {
  for (const [deviceName, device] of [
    ['phone', PHONE],
    ['desktop', DESKTOP],
  ]) {
    for (const colorScheme of ['light', 'dark']) {
      test(`${path} on a ${deviceName}, ${colorScheme}: the days, the entries, fits, and passes axe`, async () => {
        const { page, context, response, errors } = await open(path, { device, colorScheme, wait: '.history-item' });
        try {
          assert.equal(response.status(), 200);
          assert.equal(await page.getAttribute('html', 'lang'), lang);
          assert.equal((await page.textContent('h1')).trim(), HISTORY.title);
          assert.match(await page.textContent('#read-as'), new RegExp(readAs));
          assert.equal(await page.locator('.history-item').count(), HISTORY.entries.length);
          assert.equal(await page.locator('.history-day').count(), 6);
          assert.match(await page.locator('.history-day h2').last().textContent(), new RegExp(undated));
          const decision = page.locator('.history-item').nth(1);
          assert.match(await decision.textContent(), new RegExp(reinstated));
          assert.match(await decision.textContent(), /Akoste/);
          assert.match(await page.locator('.history-item').first().textContent(), /Ana L\./);
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
          assert.ok(overflow <= 0, `the page is ${overflow}px wider than the screen`);
          assert.deepEqual(await axe(page), []);
          assert.deepEqual(errors, []);
          if (SHOTS) {
            await mkdir(SHOTS, { recursive: true });
            await page.screenshot({
              path: join(SHOTS, `listing-history-${lang}-${deviceName}-${colorScheme}.png`),
              fullPage: true,
            });
          }
        } finally {
          await context.close();
        }
      });
    }
  }
}

test('the filters narrow the history to what it is about, and All shows it whole', async () => {
  const { page, context, errors } = await open('/listing-history/#L1', { wait: '.history-item' });
  try {
    await page.click('#filters button[data-about="booking"]');
    assert.equal(await page.locator('.history-item').count(), 1);
    assert.equal(await page.getAttribute('#filters button[data-about="booking"]', 'aria-pressed'), 'true');
    assert.match(await page.locator('.history-item').textContent(), /séjour du/);
    await page.click('#filters button[data-about="all"]');
    assert.equal(await page.locator('.history-item').count(), HISTORY.entries.length);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('words a person wrote are shown as text, never run as markup', async () => {
  const { page, context, errors } = await open('/listing-history/#L1', { wait: '.history-quote' });
  try {
    assert.match(await page.locator('.history-quote').textContent(), /<img src=x/);
    assert.equal(await page.locator('.history-quote img').count(), 0);
    assert.equal(await page.evaluate(() => window.__xss), undefined);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

for (const [status, words] of [
  [403, /lu par l’hôte de l’annonce, ses voyageurs et les administrateurs/],
  [404, /Cette annonce n’existe pas/],
]) {
  test(`a ${status} is said in words, with no entry`, async () => {
    const { page, context, errors } = await open('/listing-history/#L1', {
      history: { status, data: { error: 'ListingHistoryNotYours', message: 'refused' } },
      wait: '#alert:not([hidden])',
    });
    try {
      assert.match(await page.textContent('#alert'), words);
      assert.equal(await page.locator('.history-item').count(), 0);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}
