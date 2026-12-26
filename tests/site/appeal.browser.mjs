// The appeal of a moderation decision and the administrators' reports page (ADR 154), in a real browser (Chromium, through
// Playwright): the owner opens the link of their notice, says why and is told the appeal is sent, or why it is refused; the page
// without a report says where to open it from; the administrators read the appeals beside the open reports, each note said to be
// sent to the person concerned, and confirm or reverse one; both pages in both languages pass axe's WCAG 2.2 AA rules. The site is
// served from site/ by a static server in this process and the API is a fake answered here: nothing outside is reached.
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

const DESKTOP = { viewport: { width: 1280, height: 900 } };
const PHONE = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true };

/** The fake API's state: one appeal waiting and one open report; what the pages sent, by path. */
function world({ appealRefusal } = {}) {
  return {
    appealRefusal,
    sent: [],
    appeals: [
      {
        reportId: 'R1',
        kind: 'listing',
        subjectId: 'L1',
        ownerId: 'host',
        reason: 'The photos are of my flat, taken last spring.',
        madeAt: '2026-12-10T10:00:00.000Z',
        decisionNote: 'The photos are not of this home.',
        decidedBy: 'first-admin',
        decidedAt: '2026-12-01T10:00:00.000Z',
        digest: 'd1',
      },
    ],
    reports: [
      {
        id: 'R2',
        kind: 'message',
        subjectId: 'M1',
        reporterId: 'traveller',
        reason: 'off-platform-payment',
        details: 'Asks for a transfer.',
        createdAt: '2026-12-12T10:00:00.000Z',
        digest: 'd2',
      },
    ],
  };
}

function answer(w, method, url, body) {
  const path = url.slice(API.length).split('?')[0];
  const json = (status, data) => ({ status, data });
  let m;
  if (method === 'GET' && path === '/accounts/me')
    return json(200, { id: 'me', email: 'me@example.com', roles: ['traveller', 'host'], emailVerified: true });
  if (method === 'GET' && path === '/conversations/unread') return json(200, { total: 0 });
  if (method === 'GET' && path === '/accounts/me/notifications') return json(200, { unread: 0, notifications: [] });
  if (method === 'GET' && path === '/admin/verification-requests') return json(200, []);
  if (method === 'GET' && path === '/admin/appeals') return json(200, w.appeals);
  if (method === 'GET' && path === '/admin/reports') return json(200, w.reports);
  if (method === 'POST' && (m = path.match(/^\/reports\/([^/]+)\/appeal$/))) {
    w.sent.push({ path, body });
    if (w.appealRefusal) return json(422, { error: w.appealRefusal, message: w.appealRefusal });
    return json(200, { id: m[1], appeal: 'open' });
  }
  if (method === 'POST' && (m = path.match(/^\/admin\/reports\/([^/]+)\/appeal\/(confirm|reverse)$/))) {
    w.sent.push({ path, body });
    w.appeals = w.appeals.filter(each => each.reportId !== m[1]);
    return json(200, { id: m[1], appeal: m[2] === 'confirm' ? 'confirmed' : 'reversed' });
  }
  return json(404, { message: 'Not found' });
}

async function open(path, { device = DESKTOP, w = world(), wait } = {}) {
  const context = await browser.newContext({ ...device });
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

for (const { path, lang, sent } of [
  { path: '/appeal/?report=R1', lang: 'fr', sent: /Votre contestation est envoyée/ },
  { path: '/en/appeal/?report=R1', lang: 'en', sent: /Your appeal is sent/ },
]) {
  for (const [deviceName, device] of [
    ['phone', PHONE],
    ['desktop', DESKTOP],
  ]) {
    test(`${path} on a ${deviceName}: the reason is sent as the appeal of the report, the page says so, and passes axe`, async () => {
      const { page, context, response, errors, w } = await open(path, { device, wait: '#appeal' });
      try {
        assert.equal(response.status(), 200);
        assert.equal(await page.getAttribute('html', 'lang'), lang);
        assert.deepEqual(await axe(page), []);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert.ok(overflow <= 0, `the page is ${overflow}px wider than the screen`);
        await page.fill('#reason', 'The photos are of my flat.');
        await page.click('#appeal button');
        await page.waitForSelector('#alert.ok');
        assert.match(await page.textContent('#alert'), sent);
        assert.equal(await page.locator('#appeal').isVisible(), false);
        assert.deepEqual(w.sent, [{ path: '/reports/R1/appeal', body: { reason: 'The photos are of my flat.' } }]);
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    });
  }
}

test('a refused appeal says the rule that refused it, and the form stays', async () => {
  const { page, context, errors } = await open('/en/appeal/?report=R1', {
    w: world({ appealRefusal: 'AppealPeriodOver' }),
    wait: '#appeal',
  });
  try {
    await page.fill('#reason', 'Too late?');
    await page.click('#appeal button');
    await page.waitForSelector('#alert.error');
    assert.match(await page.textContent('#alert'), /six months to appeal this decision have passed/);
    assert.equal(await page.locator('#appeal').isVisible(), true);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('without a report, the page says where to open it from and sends nothing', async () => {
  const { page, context, errors, w } = await open('/appeal/', { wait: '#alert.error' });
  try {
    assert.match(await page.textContent('#alert'), /depuis la notification/);
    assert.equal(await page.locator('#appeal').isVisible(), false);
    assert.deepEqual(w.sent, []);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

for (const { path, lang, hint } of [
  { path: '/admin/reports/', lang: 'fr', hint: /envoyée à la personne concernée/ },
  { path: '/en/admin/reports/', lang: 'en', hint: /sent to the person concerned/ },
]) {
  test(`${path}: the appeals beside the open reports, the note said to be sent, and axe`, async () => {
    const { page, context, response, errors } = await open(path, { wait: '.appeal-item' });
    try {
      assert.equal(response.status(), 200);
      assert.equal(await page.getAttribute('html', 'lang'), lang);
      assert.equal(await page.locator('.appeal-item').count(), 1);
      assert.equal(await page.locator('.report-item').count(), 1);
      assert.match(await page.locator('.appeal-item').textContent(), /taken last spring/);
      assert.match(await page.locator('.appeal-item').textContent(), /not of this home/);
      assert.match(await page.locator('.appeal-item .report-form p').first().textContent(), hint);
      assert.deepEqual(await axe(page), []);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}

test('an administrator reverses an appealed decision with a note, and the appeal leaves the list', async () => {
  const { page, context, errors, w } = await open('/en/admin/reports/', { wait: '.appeal-item' });
  try {
    const card = page.locator('.appeal-item');
    await card.locator('summary', { hasText: 'Reverse the decision' }).click();
    await card.locator('form[data-act="appeal/reverse"] textarea').fill('The photos are of the flat.');
    await card.locator('form[data-act="appeal/reverse"] button').click();
    await page.waitForSelector('#alert.ok');
    assert.match(await page.textContent('#alert'), /The decision is reversed/);
    await page.waitForSelector('#appeals .empty');
    assert.deepEqual(w.sent, [
      { path: '/admin/reports/R1/appeal/reverse', body: { note: 'The photos are of the flat.' } },
    ]);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
