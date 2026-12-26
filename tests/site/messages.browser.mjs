// The messages page, the notifications of the account page and the installable app, in a real browser (Chromium, through
// Playwright): the list and one conversation in both languages, on a phone and on a desktop, in the light and the dark scheme;
// writing, starting a conversation from a listing and a booking, reporting; the unread count in the bar; the notice settings
// and this device's push; the manifest and the service worker; and axe's WCAG 2.2 AA rules. The site is served from site/ by a
// static server in this process and the API is a fake answered here: nothing outside is reached, nobody signs in.
// `yarn test:web`; SCREENSHOTS=<dir> also writes a screenshot of each page and scheme.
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

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.xml': 'application/xml', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json' }; // prettier-ignore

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

/** The fake API's state: the signed-in account (a traveller), two conversations, the notice preferences, the push key. */
function world({ pushKey = null } = {}) {
  return {
    pushKey,
    sent: [],
    conversations: {
      c1: {
        id: 'c1',
        listingId: 'L1',
        travellerId: 'me',
        hostId: 'h1',
        bookingId: 'B1',
        messages: [
          {
            id: 'm1',
            senderId: 'me',
            text: 'Bonjour, le parking est-il gratuit ?',
            sentAt: '2026-12-01T09:00:00Z',
            attachments: [],
            masked: false,
          },
          {
            id: 'm2',
            senderId: 'h1',
            text: 'Oui. Appelez-moi au [masqué].',
            sentAt: '2026-12-01T10:00:00Z',
            attachments: [{ id: 'f1', name: 'plan.pdf', type: 'application/pdf', size: 20480 }],
            masked: true,
          },
        ],
      },
      c2: {
        id: 'c2',
        listingId: 'L2',
        travellerId: 'me',
        hostId: 'h2',
        bookingId: null,
        messages: [
          {
            id: 'm3',
            senderId: 'h2',
            text: 'Bienvenue',
            sentAt: '2026-11-20T08:00:00Z',
            attachments: [],
            masked: false,
          },
        ],
      },
    },
    unread: { c1: 1, c2: 0 },
    notices: {
      'booking-confirmed': true,
      'booking-requested': true,
      message: true,
      'booking-withdrawn': true,
      'booking-cancelled': true,
      'email-verification': true,
    },
    operations: {},
  };
}

function answer(w, method, url, body) {
  const path = url.slice(API.length).split('?')[0];
  const json = (status, data) => ({ status, data });
  const accepted = result => {
    const id = 'op-' + Object.keys(w.operations).length;
    w.operations[id] = { status: 'SUCCESS', result };
    return json(202, { operationId: id });
  };
  let m;
  if (method === 'GET' && path === '/accounts/me')
    return json(200, {
      id: 'me',
      email: 'me@example.com',
      roles: ['traveller'],
      emailVerified: true,
      twoFactor: false,
      language: 'fr',
    });
  if (method === 'GET' && path === '/conversations/mine')
    return json(
      200,
      Object.values(w.conversations).map(c => ({
        id: c.id,
        listingId: c.listingId,
        travellerId: c.travellerId,
        hostId: c.hostId,
        lastMessageAt: c.messages.at(-1).sentAt,
        unread: w.unread[c.id] || 0,
      })),
    );
  if (method === 'GET' && path === '/conversations/unread')
    return json(200, { total: Object.values(w.unread).reduce((a, b) => a + b, 0) });
  if (method === 'GET' && (m = path.match(/^\/conversations\/([^/]+)$/)))
    return w.conversations[m[1]] ? json(200, w.conversations[m[1]]) : json(404, { message: 'Not found' });
  if (method === 'POST' && (m = path.match(/^\/conversations\/([^/]+)\/read$/))) {
    w.unread[m[1]] = 0;
    return accepted(undefined);
  }
  if (method === 'POST' && (m = path.match(/^\/conversations\/([^/]+)\/messages$/))) {
    w.sent.push({ conversationId: m[1], ...body });
    w.conversations[m[1]].messages.push({
      id: 'n' + w.sent.length,
      senderId: 'me',
      text: body.text,
      sentAt: '2026-12-08T10:00:00Z',
      attachments: [],
      masked: false,
    });
    return accepted(undefined);
  }
  if (method === 'POST' && path === '/conversations') {
    w.sent.push({ start: true, ...body });
    w.conversations.c3 = {
      id: 'c3',
      listingId: body.listingId,
      travellerId: 'me',
      hostId: 'h3',
      bookingId: body.bookingId || null,
      messages: [
        { id: 'n0', senderId: 'me', text: body.text, sentAt: '2026-12-08T11:00:00Z', attachments: [], masked: false },
      ],
    };
    return accepted({ id: 'c3' });
  }
  if (method === 'POST' && (m = path.match(/^\/messages\/([^/]+)\/report$/))) {
    w.sent.push({ report: m[1], ...body });
    return accepted({ id: 'r1' });
  }
  if (method === 'GET' && (m = path.match(/^\/operations\/(.+)$/)))
    return json(200, w.operations[m[1]] || { status: 'PENDING' });
  if (method === 'GET' && (m = path.match(/^\/listings\/([^/]+)$/)))
    return json(200, {
      id: m[1],
      title: { L1: 'Maison du port', L2: 'Chalet des cimes', L3: 'Studio' }[m[1]] || 'Logement',
      city: 'Lisbonne',
      hostId: 'h1',
    });
  if (method === 'GET' && path === '/accounts/me/notices') return json(200, w.notices);
  if (method === 'PUT' && path === '/accounts/me/notices') {
    w.sent.push({ notices: body });
    Object.assign(w.notices, body);
    return json(200, null);
  }
  if (method === 'GET' && path === '/push-subscriptions/key') return json(200, { publicKey: w.pushKey });
  if (method === 'GET' && path === '/bookings/mine') return json(200, []);
  return json(404, { message: 'Not found' });
}

/** A page of a new context, signed in, with every outside request answered by the fake API or mocked. */
async function open(path, { device = DESKTOP, colorScheme = 'light', w = world(), wait, notifications } = {}) {
  const context = await browser.newContext({ ...device, colorScheme });
  // Headless Chromium answers every page that notifications are denied: a test of a browser that has not asked yet says so.
  if (notifications)
    await context.addInitScript(
      state => Object.defineProperty(Notification, 'permission', { get: () => state }),
      notifications,
    );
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
    if (/fonts\.(googleapis|gstatic)\.com/.test(url))
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<title>mocked</title>' });
  });
  await context.addInitScript(() => localStorage.setItem('akoste.token', 'a-token'));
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

for (const { path, lang, h1 } of [
  { path: '/messages/', lang: 'fr', h1: 'Mes messages' },
  { path: '/en/messages/', lang: 'en', h1: 'My messages' },
]) {
  for (const [deviceName, device] of [
    ['phone', PHONE],
    ['desktop', DESKTOP],
  ]) {
    for (const colorScheme of ['light', 'dark']) {
      test(`${path}#c1 on a ${deviceName}, ${colorScheme}: the conversation, fits, and passes axe`, async () => {
        const { page, context, response, errors } = await open(path + '#c1', { device, colorScheme, wait: '.msg' });
        try {
          assert.equal(response.status(), 200);
          assert.equal(await page.getAttribute('html', 'lang'), lang);
          assert.equal((await page.textContent('h1')).trim(), h1);
          assert.equal(await page.locator('.msg.mine').count(), 1);
          assert.equal(await page.locator('.msg.theirs').count(), 1);
          assert.equal(await page.locator('.masked').count(), 1);
          assert.equal(await page.locator('[data-file]').textContent(), 'plan.pdf');
          assert.equal(await page.locator('#list').isVisible(), deviceName === 'desktop');
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
          assert.ok(overflow <= 0, `the page is ${overflow}px wider than the screen`);
          assert.deepEqual(await axe(page), []);
          assert.deepEqual(errors, []);
          if (SHOTS) {
            await mkdir(SHOTS, { recursive: true });
            await page.screenshot({
              path: join(SHOTS, `messages-${lang}-${deviceName}-${colorScheme}.png`),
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

test('the list says what is unread, opening marks it read, and the bar counts what is left', async () => {
  const { page, context, w, errors } = await open('/messages/', { wait: '.convo-row' });
  try {
    assert.deepEqual(await page.$$eval('.convo-row b', bs => bs.map(b => b.textContent)), [
      'Maison du port, Lisbonne',
      'Chalet des cimes, Lisbonne',
    ]);
    assert.equal(await page.locator('.convo-row.unread .count-badge').textContent(), '1');
    assert.match(await page.locator('#thread').textContent(), /Choisissez une conversation/);
    await page.click('.convo-row >> nth=0');
    await page.waitForSelector('.msg');
    await page.waitForFunction(() => !document.querySelector('.convo-row.unread'));
    assert.equal(w.unread.c1, 0);
    assert.equal(await page.locator('.convo-row.current').getAttribute('aria-current'), 'page');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('writing sends the text, with Ctrl+Enter too, and shows it in the conversation', async () => {
  const { page, context, w, errors } = await open('/messages/#c1', { wait: '.msg' });
  try {
    await page.fill('#composer-text', '  Merci beaucoup !  ');
    await page.click('#composer button[type="submit"]');
    await page.waitForFunction(() => document.querySelectorAll('.msg').length === 3);
    assert.deepEqual(w.sent.at(-1), { conversationId: 'c1', text: 'Merci beaucoup !' });
    await page.waitForFunction(() => document.getElementById('composer-text').value === '');

    await page.fill('#composer-text', 'À demain');
    await page.press('#composer-text', 'Control+Enter');
    await page.waitForFunction(() => document.querySelectorAll('.msg').length === 4);
    assert.equal(w.sent.at(-1).text, 'À demain');
    await page.waitForFunction(() => !document.querySelector('#composer button[type="submit"]').disabled);

    await page.click('#composer button[type="submit"]');
    assert.equal(await page.locator('#alert').isVisible(), true);
    assert.equal(w.sent.length, 2);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('a first message from a booking starts the conversation about it, then shows it', async () => {
  const { page, context, w, errors } = await open('/en/messages/?listing=L3&booking=B9', { wait: '#composer' });
  try {
    assert.match(await page.locator('.thread-head').textContent(), /Studio, Lisbonne/);
    await page.fill('#composer-text', 'Hello, what time is check-in?');
    await page.click('#composer button[type="submit"]');
    await page.waitForFunction(() => location.hash === '#c3' && document.querySelectorAll('.msg').length === 1);
    assert.deepEqual(w.sent.at(-1), {
      start: true,
      listingId: 'L3',
      text: 'Hello, what time is check-in?',
      bookingId: 'B9',
    });
    assert.equal(new URL(page.url()).search, '');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('a message of the other side is reported with a reason; one of mine cannot be', async () => {
  const { page, context, w, errors } = await open('/messages/#c1', { wait: '.msg' });
  try {
    assert.equal(await page.locator('.msg.mine [data-report]').count(), 0);
    await page.click('.msg.theirs [data-report]');
    await page.fill('.report-form textarea', 'Il me demande de payer en dehors du site.');
    await page.click('.report-form button[type="submit"]');
    await page.waitForSelector('#alert.ok');
    assert.deepEqual(w.sent.at(-1), { report: 'm2', reason: 'Il me demande de payer en dehors du site.' });
    assert.equal(await page.locator('.report-form').count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('on a phone, the back link leaves the conversation for the list', async () => {
  const { page, context } = await open('/messages/#c2', { device: PHONE, wait: '.msg' });
  try {
    assert.equal(await page.locator('#list').isVisible(), false);
    await page.click('.thread-back');
    await page.waitForFunction(() => !document.getElementById('messages').classList.contains('has-thread'));
    assert.equal(await page.locator('#list').isVisible(), true);
    assert.equal(await page.locator('#thread').isVisible(), false);
  } finally {
    await context.close();
  }
});

test('a signed-out visitor is sent to sign in, and brought back to the conversation', async () => {
  const context = await browser.newContext();
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => route.fulfill({ status: 200, body: '' }));
  const page = await context.newPage();
  try {
    await page.goto(`${origin}/messages/#c1`);
    await page.waitForURL(/\/login\//);
    assert.equal(new URL(page.url()).searchParams.get('next'), '/messages/#c1');
  } finally {
    await context.close();
  }
});

test('the bar of the account pages counts the unread messages', async () => {
  const { page, context } = await open('/bookings/', { wait: '.nav a[data-unread] .count-badge' });
  try {
    assert.equal(await page.locator('.nav a[data-unread] .count-badge').textContent(), '1');
    assert.equal(await page.locator('.nav a[data-unread] .count-badge').getAttribute('aria-label'), '1 non lus');
  } finally {
    await context.close();
  }
});

test('the account page sets the notices the email and the push follow, the always-on ones shown as such', async () => {
  const { page, context, w, errors } = await open('/account/#notifications', { wait: '#form-notices' });
  try {
    const kinds = await page.$$eval('#form-notices input', inputs => inputs.map(i => [i.name, i.checked, i.disabled]));
    assert.deepEqual(kinds, [
      ['message', true, false],
      ['booking-requested', true, false],
      ['booking-confirmed', true, false],
      ['booking-withdrawn', true, false],
      ['booking-cancelled', true, true],
      ['email-verification', true, true],
    ]);
    await page.uncheck('#form-notices input[name="message"]');
    await page.click('#form-notices button[type="submit"]');
    await page.waitForSelector('#notices-alert.ok');
    assert.deepEqual(w.sent.at(-1), {
      notices: { message: false, 'booking-requested': true, 'booking-confirmed': true, 'booking-withdrawn': true },
    });
    await page.waitForFunction(() => !/Vérification/.test(document.getElementById('push-state').textContent));
    assert.match(await page.textContent('#push-state'), /pas encore ouvertes/);
    assert.equal(await page.locator('#push-actions button').count(), 0);
    assert.deepEqual(await axe(page), []);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('with a push key, this device is offered to turn notifications on', async () => {
  const w = world({
    pushKey: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
  });
  const { page, context, errors } = await open('/en/account/#notifications', {
    w,
    wait: '#form-notices',
    notifications: 'default',
  });
  try {
    await page.waitForSelector('#push-actions button');
    assert.equal(await page.textContent('#push-actions button'), 'Turn on notifications');
    assert.match(await page.textContent('#push-state'), /Also get a notification on this device/);
    if (SHOTS) await page.screenshot({ path: join(SHOTS, 'account-notifications-en.png'), fullPage: true });
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('notifications this browser blocks are said to be blocked, with no button that cannot work', async () => {
  const w = world({
    pushKey: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
  });
  const { page, context } = await open('/account/#notifications', { w, wait: '#form-notices' });
  try {
    await page.waitForFunction(() => /bloquées/.test(document.getElementById('push-state').textContent));
    assert.equal(await page.locator('#push-actions button').count(), 0);
  } finally {
    await context.close();
  }
});

test('the site is installable: its manifest, its icons and its service worker, registered at the root', async () => {
  const { page, context } = await open('/messages/', { wait: '.convo-row' });
  try {
    const href = await page.getAttribute('link[rel="manifest"]', 'href');
    const manifestUrl = new URL(href, page.url());
    const manifest = await (await page.request.get(manifestUrl.href)).json();
    assert.equal(manifest.display, 'standalone');
    assert.equal(new URL(manifest.start_url, manifestUrl).pathname, '/');
    assert.ok(manifest.icons.some(i => i.sizes === '512x512'));
    for (const icon of manifest.icons)
      assert.equal((await page.request.get(new URL(icon.src, manifestUrl).href)).status(), 200);
    const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
    assert.equal(new URL(scope).pathname, '/');
  } finally {
    await context.close();
  }
});

test('a listing and a booking lead to writing to the host', async () => {
  const { page, context } = await open('/listing/#L1', { wait: '#contact-host' });
  try {
    assert.equal(new URL(await page.locator('#contact-host').evaluate(a => a.href)).search, '?listing=L1');
  } finally {
    await context.close();
  }
});
