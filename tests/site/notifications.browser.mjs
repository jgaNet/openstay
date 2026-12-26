// The notifications page, the bell and the app's badge, in a real browser (Chromium, through Playwright): the list in both
// languages, on a phone and on a desktop, in the light and the dark scheme; the new ones marked and read on opening; the unread
// messages on one line that opens them; the count on the bell of every page and on the installed app's icon (the Badging API);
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
const minutesAgo = n => new Date(Date.now() - n * 60000).toISOString();

/** The fake API's state: two unread messages, three notifications of which two are new, and what the page sent. */
/** A 2×2 picture, as a listing's cover. */
const COVER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGNk2HiFgYGBiYGBgYGBAQAYRAJNfI8x5QAAAABJRU5ErkJggg==',
  'base64',
);

function world({ notifications, messages = 2 } = {}) {
  return {
    messages,
    readUpTo: null,
    sent: [],
    operations: {},
    notifications: notifications ?? [
      {
        id: 'n3',
        kind: 'booking-requested',
        title: 'Demande de réservation',
        body: 'Un voyageur demande à réserver votre logement. Répondez avant que la demande expire.',
        url: '/request/#B3',
        at: minutesAgo(5),
        bookingId: 'B3',
        listingId: 'L1',
        listing: { id: 'L1', title: 'Cabane du port', photo: 'https://photos.example/l1.png' },
        person: { name: 'Marie D.', role: 'traveller' },
      },
      {
        id: 'n2',
        kind: 'booking-confirmed',
        title: 'Réservation confirmée',
        body: "Un séjour vient d'être réservé dans votre logement.",
        url: '/host/',
        at: minutesAgo(180),
        bookingId: 'B2',
        listingId: 'L2',
        listing: { id: 'L2', title: 'studio <b>bleu</b>', photo: 'javascript:alert(1)' },
        person: null,
      },
      {
        id: 'n1',
        kind: 'welcome',
        title: 'Bienvenue sur Akoste',
        body: 'Votre passeport a reçu son premier tampon.',
        url: '/passport/',
        at: minutesAgo(60 * 24 * 3),
        bookingId: null,
        listingId: null,
        listing: null,
        person: null,
      },
    ],
    // n1 was read before: n2 and n3 are new.
    readPosition: 1,
  };
}

function answer(w, method, url, body) {
  const path = url.slice(API.length).split('?')[0];
  const json = (status, data) => ({ status, data });
  let m;
  if (method === 'GET' && path === '/accounts/me')
    return json(200, { id: 'me', email: 'me@example.com', roles: ['traveller', 'host'], emailVerified: true });
  if (method === 'GET' && path === '/conversations/unread') return json(200, { total: w.messages });
  if (method === 'GET' && path === '/accounts/me/notifications') {
    const n = w.notifications.length;
    const listed = w.notifications.map((each, i) => ({ ...each, unread: n - i > w.readPosition }));
    return json(200, { unread: listed.filter(each => each.unread).length, notifications: listed });
  }
  if (method === 'POST' && path === '/accounts/me/notifications/read') {
    w.sent.push(body);
    const i = w.notifications.findIndex(each => each.id === body.upTo);
    w.readPosition = Math.max(w.readPosition, w.notifications.length - i);
    const id = 'op-' + Object.keys(w.operations).length;
    w.operations[id] = { status: 'SUCCESS' };
    return json(202, { operationId: id });
  }
  if (method === 'GET' && (m = path.match(/^\/operations\/(.+)$/)))
    return json(200, w.operations[m[1]] || { status: 'PENDING' });
  if (method === 'GET' && path === '/bookings/mine') return json(200, []);
  return json(404, { message: 'Not found' });
}

/** A page of a new context, signed in, the API answered by the fake; every number given to the app's icon is kept. */
async function open(path, { device = DESKTOP, colorScheme = 'light', w = world(), wait } = {}) {
  const context = await browser.newContext({ ...device, colorScheme });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const request = route.request();
    const url = request.url();
    if (url.startsWith(API)) {
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204 });
      let body;
      try {
        body = request.postData() ? JSON.parse(request.postData()) : undefined;
      } catch {
        body = undefined;
      }
      const { status, data } = answer(w, request.method(), url, body);
      return route.fulfill({
        status,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: data === undefined || data === null ? '' : JSON.stringify(data),
      });
    }
    // A listing's cover: a small picture of its own.
    if (url.startsWith('https://photos.example/'))
      return route.fulfill({ status: 200, contentType: 'image/png', body: COVER });
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<title>mocked</title>' });
  });
  await context.addInitScript(() => {
    localStorage.setItem('akoste.token', 'a-token');
    window.__badges = [];
    navigator.setAppBadge = async n => window.__badges.push(n);
    navigator.clearAppBadge = async () => window.__badges.push(0);
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const response = await page.goto(`${origin}${path}`);
  if (wait) await page.waitForSelector(wait);
  return { page, context, response, errors, w };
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

for (const { path, lang, more } of [
  { path: '/notifications/', lang: 'fr', more: 'Vous avez 2 messages non lus' },
  { path: '/en/notifications/', lang: 'en', more: 'You have 2 unread messages' },
]) {
  for (const [deviceName, device] of [
    ['phone', PHONE],
    ['desktop', DESKTOP],
  ]) {
    for (const colorScheme of ['light', 'dark']) {
      test(`${path} on a ${deviceName}, ${colorScheme}: the list, the messages line, fits, and passes axe`, async () => {
        const { page, context, response, errors } = await open(path, { device, colorScheme, wait: '.notice-item' });
        try {
          assert.equal(response.status(), 200);
          assert.equal(await page.getAttribute('html', 'lang'), lang);
          assert.equal((await page.textContent('h1')).trim(), 'Notifications');
          assert.equal(await page.locator('.notice-item').count(), 3);
          assert.equal(await page.locator('.notice-item.is-new').count(), 2);
          assert.match(await page.locator('#messages-line').textContent(), new RegExp(more));
          assert.equal(await page.locator('.bell-link').isVisible(), true);
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
          assert.ok(overflow <= 0, `the page is ${overflow}px wider than the screen`);
          assert.deepEqual(await axe(page), []);
          assert.deepEqual(errors, []);
          if (SHOTS) {
            await mkdir(SHOTS, { recursive: true });
            await page.screenshot({
              path: join(SHOTS, `notifications-${lang}-${deviceName}-${colorScheme}.png`),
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

test('each notification opens its page, from the site’s root, in the page’s language', async () => {
  const { page, context, errors } = await open('/notifications/', { wait: '.notice-item' });
  try {
    assert.deepEqual(
      await page.$$eval('.notice-item a', as => as.map(a => new URL(a.href).pathname + new URL(a.href).hash)),
      ['/request/#B3', '/host/', '/passport/'],
    );
    assert.equal(new URL(await page.locator('#messages-line').evaluate(a => a.href)).pathname, '/messages/');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('opening the page reads what it shows: the newest is marked, and the bell and the app’s icon count what is left', async () => {
  const { page, context, w, errors } = await open('/notifications/', { wait: '.notice-item' });
  try {
    await page.waitForFunction(() => window.__badges.at(-1) === 2);
    assert.deepEqual(w.sent, [{ upTo: 'n3' }]);
    // The new ones stay marked on this visit; the bell no longer counts them; the icon counts the two messages.
    assert.equal(await page.locator('.notice-item.is-new').count(), 2);
    await page.waitForFunction(() => !document.querySelector('.bell-link .count-badge'));
    assert.equal(await page.locator('a[data-unread] .count-badge').first().textContent(), '2');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('another page carries the count on the bell, and the app’s icon counts the notifications and the messages', async () => {
  const { page, context, w, errors } = await open('/bookings/', { wait: '.bell-link .count-badge' });
  try {
    assert.equal(await page.locator('.bell-link .count-badge').textContent(), '2');
    // The bell is named by its label: the count it shows is said in it, so that what is read out holds what is seen (WCAG 2.5.3).
    assert.equal(await page.locator('.bell-link').getAttribute('aria-label'), 'Notifications, 2 non lus');
    assert.equal(await page.locator('.bell-link .count-badge').getAttribute('aria-hidden'), 'true');
    assert.deepEqual(await axe(page), []);
    await page.waitForFunction(() => window.__badges.at(-1) === 4);
    assert.deepEqual(w.sent, []);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('with nothing yet, the page says so, marks nothing, and the icon is cleared', async () => {
  const { page, context, w, errors } = await open('/en/notifications/', {
    w: world({ notifications: [], messages: 0 }),
    wait: '.notice-empty:not(:empty)',
  });
  try {
    await page.waitForFunction(() => /Nothing yet/.test(document.querySelector('.notice-empty').textContent));
    assert.equal(await page.locator('#messages-line').isVisible(), false);
    await page.waitForFunction(() => window.__badges.at(-1) === 0);
    assert.deepEqual(w.sent, []);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('each notification shows the listing it is about and the other side of the stay, every text escaped', async () => {
  for (const [path, line] of [
    ['/notifications/', 'Cabane du port · Marie D., voyageur'],
    ['/en/notifications/', 'Cabane du port · Marie D., traveller'],
  ]) {
    const { page, context, errors } = await open(path, { wait: '.notice-item' });
    try {
      const [requested, booked, welcome] = await page.locator('.notice-item').all();
      // The cover, as a thumbnail that says nothing a screen reader would read twice.
      const cover = requested.locator('img.notice-thumb');
      assert.equal(await cover.getAttribute('src'), 'https://photos.example/l1.png');
      assert.equal(await cover.getAttribute('alt'), '');
      await page.waitForFunction(() => document.querySelector('img.notice-thumb')?.naturalWidth > 0);
      assert.equal((await requested.locator('.notice-about').textContent()).trim(), line);
      // A cover that is no web address is not used: the tile shows the title's initial; the title is text.
      assert.equal(await booked.locator('img').count(), 0);
      assert.equal((await booked.locator('.notice-thumb.is-empty').textContent()).trim(), 's');
      assert.equal((await booked.locator('.notice-about').textContent()).trim(), 'studio <b>bleu</b>');
      assert.equal(await booked.locator('.notice-about b').count(), 0);
      // A notification about the account itself shows neither.
      assert.equal(await welcome.locator('.notice-thumb, .notice-about').count(), 0);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  }
});
