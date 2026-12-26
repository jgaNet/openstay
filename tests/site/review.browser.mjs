// Reviewing a stay that ended, in a real browser (Chromium, through Playwright): its host rates the guest and picks the word the
// traveller's passport shows on the stay's stamp; its traveller rates the stay; a review already left is shown, not asked again;
// a refusal is named in the reader's words. The site is served from site/ by a static server in this process, and the API is
// answered here. `yarn test:web`.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

// The web client as `yarn web:build` writes it (web/dist); SITE_ROOT, another build of it.
const SITE = join(process.cwd(), process.env.SITE_ROOT || 'web/dist');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain' }; // prettier-ignore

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

const BOOKING = {
  id: 'b1',
  listingId: 'l1',
  travellerId: 'traveller-1',
  hostId: 'host-1',
  checkIn: '2026-12-17',
  checkOut: '2026-12-19',
  guests: 2,
  total: 200,
  currency: 'EUR',
  status: 'confirmed',
};

// The API as the page reads it, for the account `me`; `outcome` is what the review's operation ends in.
async function page(me, { outcome = { status: 'SUCCESS', result: { id: 'r1' } }, written = null } = {}) {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const sent = [];
  let reviews = { traveller: null, host: null, ...(written || {}) };
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
    const request = route.request();
    const url = new URL(request.url());
    if (/fonts\.(googleapis|gstatic)\.com/.test(url.host)) return route.fulfill({ status: 200, contentType: 'text/css', body: '' }); // prettier-ignore
    const json = (status, body) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (request.method() === 'POST') {
      const body = JSON.parse(request.postData() || '{}');
      sent.push({ path: url.pathname, body });
      if (outcome.status === 'SUCCESS') {
        const at = '2026-12-20T10:00:00.000Z';
        if (url.pathname.endsWith('/guest-review'))
          reviews = { ...reviews, host: { id: 'r1', bookingId: 'b1', authorId: me, createdAt: at, ...body } };
        else reviews = { ...reviews, traveller: { id: 'r1', bookingId: 'b1', authorId: me, createdAt: at, reply: null, ...body } }; // prettier-ignore
      }
      return json(202, { operationId: 'op1' });
    }
    const answers = {
      '/v1/bookings/b1': BOOKING,
      '/v1/accounts/me': { id: me },
      '/v1/listings/l1': { id: 'l1', title: 'Maison au Gué', city: 'Le Gué' },
      '/v1/bookings/b1/reviews': reviews,
      '/v1/review-rules': { minLength: 20, maxLength: 2000, forbidden: ['contact-details', 'links'] },
      '/v1/operations/op1': outcome,
      '/v1/conversations/unread': { total: 0 },
    };
    const body = answers[url.pathname];
    return json(body ? 200 : 404, body ?? {});
  });
  const p = await context.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(origin + '/review/');
  await p.evaluate(() => localStorage.setItem('akoste.token', 'token-1'));
  await p.goto(origin + '/review/#b1');
  await p.waitForSelector('#review-form, #review-done, #review .alert');
  return { context, page: p, errors, sent };
}

test('the host rates the guest and picks the word on the stay’s stamp; once sent, the review is shown with its word', async () => {
  const { context, page: p, errors, sent } = await page('host-1');
  assert.equal(await p.textContent('.kicker'), 'Noter le voyageur');
  const words = await p.$$eval('input[name=appreciation]', all => all.map(i => i.value));
  assert.equal(words.length, 17, 'no word, and the sixteen words of the list');
  assert.ok(words.includes('warm') && words.includes(''));
  await p.click('input[name=rating][value="5"] + span');
  await p.fill('#review-comment', 'Un voyageur charmant, tout était parfait.');
  await p.click('input[name=appreciation][value="warm"] + span');
  await p.click('#review-form button[type=submit]');
  await p.waitForSelector('#review-done');
  assert.deepEqual(sent, [
    {
      path: '/v1/bookings/b1/guest-review',
      body: { rating: 5, comment: 'Un voyageur charmant, tout était parfait.', appreciation: 'warm' },
    },
  ]);
  assert.equal(await p.textContent('#stamp-word'), 'Plein de chaleur');
  assert.deepEqual(errors, []);
  await context.close();
});

test('the host who gives no word sends none', async () => {
  const { context, page: p, sent } = await page('host-1');
  await p.click('input[name=rating][value="4"] + span');
  await p.fill('#review-comment', 'Séjour sans histoire, merci beaucoup.');
  await p.click('#review-form button[type=submit]');
  await p.waitForSelector('#review-done');
  assert.equal(sent[0].body.appreciation, null);
  await context.close();
});

test('the traveller rates the stay on its three marks', async () => {
  const { context, page: p, sent } = await page('traveller-1');
  assert.equal(await p.textContent('.kicker'), 'Noter le séjour');
  assert.equal(await p.$('input[name=appreciation]'), null);
  for (const [name, n] of [
    ['cleanliness', 5],
    ['accuracy', 4],
    ['communication', 5],
  ])
    // prettier-ignore
    await p.click(`input[name=${name}][value="${n}"] + span`);
  await p.fill('#review-comment', 'Une maison très agréable et un accueil parfait.');
  await p.click('#review-form button[type=submit]');
  await p.waitForSelector('#review-done');
  assert.deepEqual(sent[0], {
    path: '/v1/bookings/b1/review',
    body: { cleanliness: 5, accuracy: 4, communication: 5, comment: 'Une maison très agréable et un accueil parfait.' },
  });
  await context.close();
});

test('a review already left is shown, not asked again', async () => {
  const written = {
    host: { id: 'r0', bookingId: 'b1', authorId: 'host-1', rating: 5, comment: 'Parfait en tout point, merci !', appreciation: 'spotless', createdAt: '2026-12-19T10:00:00.000Z' }, // prettier-ignore
  };
  const { context, page: p } = await page('host-1', { written });
  assert.equal(await p.$('#review-form'), null);
  assert.equal(await p.textContent('#stamp-word'), 'Impeccable');
  await context.close();
});

test('a refusal is named in the reader’s words', async () => {
  const { context, page: p } = await page('host-1', { outcome: { status: 'ERROR', error: 'OutsideReviewWindow' } });
  await p.click('input[name=rating][value="5"] + span');
  await p.fill('#review-comment', 'Un voyageur charmant, tout était parfait.');
  await p.click('#review-form button[type=submit]');
  await p.waitForSelector('#alert.error:not([hidden])');
  assert.match(await p.textContent('#alert'), /14 jours après/);
  assert.ok(await p.$('#review-form'));
  await context.close();
});
