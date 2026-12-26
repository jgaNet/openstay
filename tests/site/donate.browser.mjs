// Supporting Akoste (ADR 139), in a real browser (Chromium, through Playwright): the donation page in both languages, on a
// phone and on a desktop, in the light and the dark scheme — giving every month or once, then going to the provider's page the
// API answers; the account's monthly donations, each stopped or given a new amount; a refusal in the page's words; a visitor
// who is not signed in sent to sign in and back; a donor the provider sends back to their bookings sent here, thanked — with
// axe's WCAG 2.2 AA rules. The API is a fake answered here: nothing outside is reached.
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

/** The fake API's state: the account's monthly donations, what was sent, and the refusal the next command meets, if any. */
function world({ refuse = null } = {}) {
  return {
    refuse,
    dialogs: [],
    sent: [],
    operations: {},
    monthly: [
      {
        id: 'md1',
        amount: 1000,
        public: true,
        name: 'Ada',
        status: 'active',
        payUrl: null,
        monthsPaid: 3,
        createdAt: '2026-09-10T09:00:00Z',
        endedAt: null,
      },
      {
        id: 'md2',
        amount: 500,
        public: false,
        name: null,
        status: 'pending',
        payUrl: 'https://pay.example/cs_2',
        monthsPaid: 0,
        createdAt: '2026-12-09T09:00:00Z',
        endedAt: null,
      },
      {
        id: 'md3',
        amount: 2000,
        public: false,
        name: null,
        status: 'lapsed',
        payUrl: null,
        monthsPaid: 5,
        createdAt: '2026-01-10T09:00:00Z',
        endedAt: '2026-06-12T09:00:00Z',
      },
    ],
  };
}

function answer(w, method, url, body) {
  const [path] = url.slice(API.length).split('?');
  const json = (status, data) => ({ status, data });
  const refused = () => (w.refuse ? json(422, { message: 'Refused', error: w.refuse }) : null);
  let m;
  if (method === 'GET' && path === '/conversations/unread') return json(200, { total: 0 });
  if (method === 'GET' && path === '/monthly-donations/mine') return json(200, w.monthly);
  if (method === 'POST' && path === '/monthly-donations') {
    w.sent.push({ path, body });
    const no = refused();
    if (no) return no;
    w.monthly.unshift({
      id: 'md9',
      amount: body.amount,
      public: body.public,
      name: body.public ? body.name : null,
      status: 'pending',
      payUrl: null,
      monthsPaid: 0,
      createdAt: '2026-12-10T09:00:00Z',
      endedAt: null,
    });
    return json(200, { id: 'md9' });
  }
  if (method === 'POST' && path === '/donations') {
    w.sent.push({ path, body });
    const no = refused();
    if (no) return no;
    return json(200, { id: 'd9' });
  }
  if (method === 'GET' && path === '/donations/d9') return json(200, { id: 'd9', payUrl: 'https://pay.example/pay_9' });
  if (method === 'GET' && (m = path.match(/^\/monthly-donations\/([^/]+)$/))) {
    const found = w.monthly.find(x => x.id === m[1]);
    // The provider's page is opened by a reaction: the first read has none yet.
    if (found && found.id === 'md9') found.payUrl = found.read ? 'https://pay.example/cs_9' : null;
    if (found) found.read = true;
    return found ? json(200, found) : json(404, { message: 'Not found', error: 'NotFound' });
  }
  if (method === 'POST' && (m = path.match(/^\/monthly-donations\/([^/]+)\/(stop|change-amount)$/))) {
    w.sent.push({ path, body });
    const no = refused();
    if (no) return no;
    const found = w.monthly.find(x => x.id === m[1]);
    if (m[2] === 'stop') Object.assign(found, { status: 'stopped', endedAt: '2026-12-10T10:00:00Z' });
    else found.amount = body.amount;
    return json(200, { id: found.id });
  }
  if (method === 'GET' && (m = path.match(/^\/operations\/(.+)$/)))
    return json(200, w.operations[m[1]] || { status: 'PENDING' });
  return json(404, { message: 'Not found' });
}

/** A page of a new context, signed in unless `signedIn` is false, with every outside request answered by the fake API or mocked. */
async function open(
  path,
  { device = DESKTOP, colorScheme = 'light', w = world(), wait, notifications, dialogs = true, signedIn = true } = {},
) {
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
  if (signedIn) await context.addInitScript(() => localStorage.setItem('akoste.token', 'a-token'));
  const page = await context.newPage();
  page.on('dialog', dialog => (w.dialogs.push(dialog.message()), dialogs ? dialog.accept() : dialog.dismiss()));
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

async function fits(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `the page is ${overflow}px wider than the screen`);
}

async function shot(page, name) {
  if (!SHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
}

for (const { path, lang, h1, perMonth } of [
  { path: '/donate/', lang: 'fr', h1: 'Soutenir Akoste', perMonth: /10,00\s€ par mois/ },
  { path: '/en/donate/', lang: 'en', h1: 'Support Akoste', perMonth: /€10\.00 a month/ },
]) {
  for (const [deviceName, device] of [
    ['phone', PHONE],
    ['desktop', DESKTOP],
  ]) {
    for (const colorScheme of ['light', 'dark']) {
      test(`${path} on a ${deviceName}, ${colorScheme}: the form and the monthly donations, fits, and passes axe`, async () => {
        const { page, context, response, errors } = await open(path, { device, colorScheme, wait: '.monthly' });
        try {
          assert.equal(response.status(), 200);
          assert.equal(await page.getAttribute('html', 'lang'), lang);
          assert.equal((await page.textContent('h1')).trim(), h1);
          assert.equal(await page.locator('.monthly').count(), 3);
          assert.match(await page.locator('.monthly').first().textContent(), perMonth);
          // Only a running one is given a new amount; an ended one is only read; a pending one is paid or stopped.
          assert.equal(await page.locator('.monthly[data-status=active] form[data-change]').count(), 1);
          assert.equal(await page.locator('.monthly[data-status=lapsed] button').count(), 0);
          assert.equal(
            await page.locator('.monthly[data-status=pending] a[href="https://pay.example/cs_2"]').count(),
            1,
          );
          await fits(page);
          assert.deepEqual(await axe(page), []);
          assert.deepEqual(errors, []);
          await shot(page, `donate-${lang}-${deviceName}-${colorScheme}`);
        } finally {
          await context.close();
        }
      });
    }
  }
}

test('a donor gives every month, in euros as typed, under a public name, and is sent to the provider’s page', async () => {
  const { page, context, w, errors } = await open('/donate/', { wait: '.monthly' });
  try {
    await page.fill('#amount', '7,50');
    await page.check('input[name=public]');
    await page.fill('#name', 'Ada');
    await Promise.all([page.waitForURL('https://pay.example/cs_9'), page.click('#give')]);
    assert.deepEqual(w.sent, [{ path: '/monthly-donations', body: { amount: 750, public: true, name: 'Ada' } }]);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('a donor gives once from a preset, and is sent to the provider’s page', async () => {
  const { page, context, w } = await open('/en/donate/', { wait: '.monthly' });
  try {
    await page.click('label.chip-pick:has(input[value=once])');
    assert.equal((await page.textContent('#give')).trim(), 'Give once');
    await page.click('button[data-amount="20"]');
    await Promise.all([page.waitForURL('https://pay.example/pay_9'), page.click('#give')]);
    assert.deepEqual(w.sent, [{ path: '/donations', body: { amount: 2000, public: false } }]);
  } finally {
    await context.close();
  }
});

test('a donor stops a monthly donation after confirming, and gives a running one a new amount', async () => {
  const { page, context, w } = await open('/donate/', { wait: '.monthly' });
  try {
    await page.fill('.monthly[data-status=active] input[name=amount]', '15');
    await page.click('.monthly[data-status=active] form button');
    await page.waitForSelector('#alert.ok');
    assert.match(await page.textContent('#alert'), /mois prochain/);
    assert.match(await page.locator('.monthly').first().textContent(), /15,00\s€ par mois/);

    await page.click('.monthly[data-status=pending] button[data-stop]');
    await page.waitForSelector('.monthly[data-status=stopped]');
    assert.equal(w.dialogs.length, 1);
    assert.deepEqual(w.sent, [
      { path: '/monthly-donations/md1/change-amount', body: { amount: 1500 } },
      { path: '/monthly-donations/md2/stop', body: {} },
    ]);
  } finally {
    await context.close();
  }
});

test('a refusal is said in the page’s words, and an amount that is not one is not sent', async () => {
  const { page, context, w } = await open('/donate/', { w: world({ refuse: 'NoPaymentProvider' }), wait: '.monthly' });
  try {
    await page.fill('#amount', 'dix');
    await page.click('#give');
    assert.match(await page.textContent('#alert'), /montant en euros/);
    assert.deepEqual(w.sent, []);

    await page.fill('#amount', '10');
    await page.click('#give');
    await page.waitForFunction(() => /prestataire de paiement/.test(document.getElementById('alert').textContent));
    assert.equal(await page.getAttribute('#alert', 'class'), 'alert error');
  } finally {
    await context.close();
  }
});

test('a visitor who is not signed in is asked to, and sent to sign in and back here to give', async () => {
  const { page, context, w } = await open('/donate/', { signedIn: false });
  try {
    assert.equal(await page.isVisible('#signin'), true);
    assert.equal(await page.isVisible('#mine-card'), false);
    await page.fill('#amount', '10');
    await Promise.all([page.waitForURL(/\/login\//), page.click('#give')]);
    assert.equal(new URL(page.url()).searchParams.get('next'), '/donate/');
    assert.deepEqual(w.sent, []);
  } finally {
    await context.close();
  }
});

test('a donor the provider sends back to their bookings is sent here, and thanked', async () => {
  const { page, context } = await open('/bookings/?reference=monthly-donation:md9');
  try {
    await page.waitForURL(/\/donate\/\?returned/);
    await page.waitForSelector('#alert.ok');
    assert.match(await page.textContent('#alert'), /Merci/);
  } finally {
    await context.close();
  }
});
