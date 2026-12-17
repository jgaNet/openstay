// An approval's page (ADR 100), in a real browser (Chromium, through Playwright): a payment the person approves reads as what
// it is — nothing is charged here, so its effect is a notice, never the red warning of an operation that cannot be undone —
// and the booking's lines read in the page's language, in both languages, with axe's WCAG 2.2 AA rules. The API is a fake
// answered here: nothing outside is reached. `yarn test:site`.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const SITE = join(process.cwd(), 'site');
const AXE = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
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

const LINES = [
  { label: 'Nights', for: 'host', amount: 100 },
  { label: 'Cleaning fee', for: 'host', amount: 0 },
  { label: 'Tourist tax', for: 'external', amount: 0 },
  { label: 'Platform share', for: 'platform', amount: 0 },
];

/** The fake API's state: the person's approvals, and the booking and listing they name. */
function world(operation = 'PayBooking') {
  return {
    approvals: [
      {
        id: 'a1',
        operation,
        intentionId: 'b1',
        status: 'requested',
        arguments: {},
        client: { id: 'c1', name: 'Claude' },
        requestedAt: '2026-12-16T20:50:00.000Z',
        expiresAt: '2099-12-17T20:50:00.000Z',
      },
    ],
    booking: {
      id: 'b1',
      listingId: 'l1',
      checkIn: '2026-12-23',
      checkOut: '2026-12-24',
      lines: LINES,
      total: 100,
      currency: 'EUR',
      status: 'confirmed',
    },
    listing: { id: 'l1', title: 'Cabane du port', city: 'Lisbon', nightlyPrice: 100, currency: 'EUR' },
  };
}

function answer(w, method, url) {
  const json = (status, data) => ({ status, data });
  const path = new URL(url).pathname.replace(/^\/v1/, '');
  if (method === 'GET' && path === '/accounts/me/approvals') return json(200, w.approvals);
  if (method === 'GET' && path === '/bookings/b1') return json(200, w.booking);
  if (method === 'GET' && path === '/bookings/mine') return json(200, [w.booking]);
  if (method === 'GET' && path === '/listings/l1') return json(200, w.listing);
  const decided = path.match(/^\/accounts\/me\/approvals\/([^/]+)\/(grant|refuse)$/);
  if (method === 'POST' && decided) {
    const approval = w.approvals.find(x => x.id === decided[1]);
    approval.status = decided[2] === 'grant' ? 'executed' : 'refused';
    if (decided[2] === 'grant') approval.result = {};
    return json(200, {});
  }
  return json(404, { message: 'Not found' });
}

/** A page of a new context, signed in or not, with every outside request answered by the fake API or mocked. */
async function open(path, { w = world(), wait, signedIn = true, viewport = { width: 1280, height: 900 } } = {}) {
  const context = await browser.newContext({ viewport });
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
        body: data === undefined || data === null ? 'null' : JSON.stringify(data),
      });
    }
    if (/fonts\.(googleapis|gstatic)\.com/.test(url))
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<title>mocked</title>' });
  });
  // Whether the page asked to close itself: kept on the window, where the test reads it.
  await context.addInitScript(() => {
    window.close = () => (window.__closed = true);
  });
  // A new tab starts on about:blank, which has no storage: the token is kept on the site's pages only.
  if (signedIn)
    await context.addInitScript(() => {
      if (location.protocol === 'http:') localStorage.setItem('akoste.token', 'a-token');
    });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${origin}${path}`);
  if (wait) await page.waitForSelector(wait);
  return { page, context, errors, w };
}

/** axe's findings on the page, or on the part of it `scope` names. */
async function axe(page, scope = null) {
  await page.addScriptTag({ content: AXE });
  return page.evaluate(async scope => {
    const result = await window.axe.run(scope ? document.querySelector(scope) : document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
    });
    return result.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`);
  }, scope);
}

for (const [lang, prefix] of [
  ['fr', ''],
  ['en', '/en'],
]) {
  test(`${lang}: a payment to approve reads as a notice, with the booking's lines in the page's language`, async () => {
    const { page, context, errors } = await open(`${prefix}/approvals/#a1`, { wait: '.ledger-table' });
    try {
      const effect = page.locator('.effect');
      assert.equal(await effect.count(), 1);
      assert.match((await effect.getAttribute('class')) || '', /\bnotice\b/);
      assert.doesNotMatch((await effect.getAttribute('class')) || '', /\berror\b/);
      const labels = await page.locator('.ledger-table td:first-child').allTextContents();
      assert.deepEqual(
        labels,
        lang === 'fr'
          ? ['Nuits', 'Frais de ménage', 'Taxe de séjour', 'Part de la plateforme', 'Total']
          : ['Nights', 'Cleaning fee', 'Tourist tax', 'Platform share', 'Total'],
      );
      assert.deepEqual(await axe(page), []);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`${lang}: a cancellation, which cannot be undone, still reads as a warning`, async () => {
    const { page, context, errors } = await open(`${prefix}/approvals/#a1`, {
      w: world('CancelBooking'),
      wait: '.ledger-table',
    });
    try {
      assert.match((await page.locator('.effect').getAttribute('class')) || '', /\berror\b/);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}

/** The fake API's world, with the approval asked by a client of that name. */
function askedBy(name, operation = 'CancelBooking') {
  const w = world(operation);
  w.approvals[0].client = { id: 'c1', name };
  return w;
}

for (const [decision, button] of [
  ['approves', '#grant'],
  ['says no', '#refuse'],
]) {
  test(`once the person ${decision}, the page offers the way back to the assistant that asked, and closes itself`, async () => {
    const { page, context, errors } = await open('/approvals/#a1', { w: askedBy('ChatGPT'), wait: button });
    try {
      await page.click(button);
      const back = page.locator('#back');
      await back.waitFor();
      assert.equal(await back.getAttribute('href'), 'https://chatgpt.com/');
      assert.equal((await back.textContent()).trim(), 'Retourner à ChatGPT');
      await page.waitForFunction(() => window.__closed === true, null, { timeout: 5000 });
      assert.deepEqual(await axe(page, '#decision'), []);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}

test('an assistant the page does not know is linked to nothing: the page says to go back, and closes itself', async () => {
  const { page, context, errors } = await open('/en/approvals/#a1', { w: askedBy('Some agent'), wait: '#grant' });
  try {
    await page.click('#grant');
    await page.locator('.back-to-assistant').waitFor();
    assert.equal(await page.locator('#back').count(), 0);
    assert.match(await page.locator('.back-to-assistant').textContent(), /your assistant carries on/);
    await page.waitForFunction(() => window.__closed === true, null, { timeout: 5000 });
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('an approval decided earlier, opened again, neither offers the way back nor closes the page', async () => {
  const w = askedBy('Claude');
  w.approvals[0].status = 'executed';
  w.approvals[0].result = {};
  const { page, context, errors } = await open('/approvals/#a1', { w, wait: '.alert.ok' });
  try {
    await page.waitForTimeout(3000);
    assert.equal(await page.locator('#back').count(), 0);
    assert.equal(await page.evaluate(() => window.__closed === true), false);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('a payment approved goes on to the provider’s page, not back to the assistant', async () => {
  const w = askedBy('ChatGPT', 'PayBooking');
  const { page, context, errors } = await open('/approvals/#a1', { w, wait: '#grant' });
  try {
    w.approvals[0].result = undefined;
    await page.route('**/accounts/me/approvals/a1/grant', route => {
      w.approvals[0].status = 'executed';
      w.approvals[0].result = { payUrl: 'https://checkout.stripe.com/c/pay/cs_1' };
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: '{}',
      });
    });
    await page.click('#grant');
    await page.waitForURL(/checkout\.stripe\.com/, { timeout: 5000 });

    // Back from the provider, paid: the booking is shown, with the way back to the assistant, and the page closes itself.
    w.booking.payment = { status: 'paid', amount: 100, currency: 'EUR' };
    await page.goto(`${origin}/bookings/?reference=b1`);
    const back = page.locator('#back-to');
    await back.waitFor();
    assert.equal(await back.getAttribute('href'), 'https://chatgpt.com/');
    assert.match(page.url(), /#b1$/);
    await page.waitForFunction(() => window.__closed === true, null, { timeout: 5000 });
    assert.deepEqual(await axe(page, '.back-to-assistant'), []);

    // The way back is offered once: the same page, opened again, is the booking alone.
    await page.goto(`${origin}/bookings/?reference=b1&again#b1`);
    await page.locator('#one-body h1, #one-body h2').first().waitFor();
    await page.waitForTimeout(1000);
    assert.equal(await page.locator('.back-to-assistant').count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
