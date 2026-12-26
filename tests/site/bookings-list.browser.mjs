// My bookings as a list, in a real browser (Chromium, through Playwright): in the order they were made, the first first, even
// when two are for the same nights; a confirmed booking says whether it is paid or still to pay; and each status has its own
// colour, in the light theme and the dark one. The site is served from site/ by a static server in this process, and the API is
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

const booking = (id, checkIn, checkOut, madeAt, rest) => ({
  id,
  listingId: 'l1',
  checkIn,
  checkOut,
  guests: 1,
  total: 100,
  currency: 'EUR',
  lines: [{ label: '1 nuit', amount: 100, for: 'host' }],
  cancellationPolicy: 'flexible',
  madeAt,
  paidAt: null,
  paidBy: null,
  ...rest,
});

// The reader's own days, as the page reads them.
const localDay = offset => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// The API answers the latest made first; the list orders them by their stay.
const MINE = [
  booking('b4', localDay(10), localDay(11), '2026-12-17T09:30:00.000Z', {
    status: 'confirmed',
    paidAt: '2026-12-17T09:31:00.000Z',
    paidBy: 'direct',
  }),
  booking('b3', localDay(6), localDay(7), '2026-12-17T09:00:00.000Z', {
    status: 'confirmed',
    paidAt: '2026-12-17T09:05:00.000Z',
    paidBy: 'card',
  }),
  booking('b5', localDay(7), localDay(8), '2026-12-17T08:00:00.000Z', { status: 'requested' }),
  booking('b2', localDay(7), localDay(8), '2026-12-16T18:00:00.000Z', { status: 'confirmed' }),
  booking('b1', localDay(7), localDay(8), '2026-12-16T10:00:00.000Z', { status: 'lapsed' }),
];

async function page(colorScheme, mine = MINE) {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, colorScheme });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
    const url = new URL(route.request().url());
    if (/fonts\.(googleapis|gstatic)\.com/.test(url.host)) return route.fulfill({ status: 200, contentType: 'text/css', body: '' }); // prettier-ignore
    const answers = {
      '/v1/bookings/mine': mine,
      '/v1/listings/l1': { id: 'l1', title: 'Maison au Gué', city: 'Le Gué' },
      '/v1/receipts/mine': [],
      '/v1/conversations/unread': { total: 0 },
    };
    const body = answers[url.pathname];
    return route.fulfill({
      status: body ? 200 : 404,
      contentType: 'application/json',
      body: JSON.stringify(body ?? {}),
    });
  });
  const p = await context.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(origin + '/bookings/');
  await p.evaluate(() => localStorage.setItem('akoste.token', 'token-1'));
  await p.goto(origin + '/bookings/');
  await p.waitForSelector('.booking-row');
  return { context, page: p, errors };
}

const rows = p =>
  p.$$eval('.booking-row', all =>
    all.map(a => ({
      id: a.getAttribute('href').slice(1),
      section: a.closest('.bookings-section')?.dataset.section,
      pills: [...a.querySelectorAll('.pill')].map(s => s.textContent.trim().toLowerCase()),
      made: a.querySelector('.muted.small')?.textContent ?? '',
    })),
  );

const bySection = listed => listed.reduce((all, r) => ({ ...all, [r.section]: [...(all[r.section] || []), r.id] }), {});

test('three sections: settled stays to come, those being processed, those closed; the same nights, the latest made first', async () => {
  const { context, page: p, errors } = await page('light');
  const listed = await rows(p);
  // b3 and b4 are paid; b5 waits for its host and b2 for its payment, of the same nights, b5 made later; b1 lapsed.
  assert.deepEqual(bySection(listed), { now: ['b3', 'b4'], pending: ['b5', 'b2'], past: ['b1'] });
  assert.deepEqual(await p.$$eval('.bookings-section > h2', hs => hs.map(h => h.textContent)), [
    'En cours et à venir',
    'En cours de traitement',
    'Passées et annulées',
  ]);
  assert.match(listed[0].made, /^Réservée le /);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the stay under way leads its section, the stays to come nearest first, the closed ones the latest first; an empty section is not shown', async () => {
  const at = '2026-12-01T10:00:00.000Z';
  const paid = { status: 'confirmed', paidAt: at, paidBy: 'card' };
  const { context, page: p } = await page('light', [
    booking('p1', localDay(-20), localDay(-18), at, paid),
    booking('p2', localDay(-5), localDay(-3), at, { status: 'cancelled' }),
    booking('u2', localDay(9), localDay(10), at, paid),
    booking('now', localDay(-1), localDay(2), '2026-11-01T10:00:00.000Z', paid),
    booking('u1', localDay(3), localDay(4), at, paid),
    booking('p3', localDay(4), localDay(5), at, { status: 'lapsed' }),
  ]);
  assert.deepEqual(bySection(await rows(p)), { now: ['now', 'u1', 'u2'], past: ['p3', 'p2', 'p1'] });
  assert.equal(await p.$$eval('.bookings-section', all => all.length), 2);
  await context.close();
});

test('a confirmed booking says whether it is paid, declared paid or still to pay; a lapsed one says only that', async () => {
  const { context, page: p } = await page('light');
  const pills = Object.fromEntries((await rows(p)).map(r => [r.id, r.pills]));
  assert.deepEqual(pills.b1, ['caduque']);
  assert.deepEqual(pills.b2, ['confirmée', 'à payer']);
  assert.deepEqual(pills.b3, ['confirmée', 'payée']);
  assert.deepEqual(pills.b4, ['confirmée', 'déclarée payée']);
  await context.close();
});

for (const scheme of ['light', 'dark']) {
  test(`each status has its own colour (${scheme})`, async () => {
    const { context, page: p } = await page(scheme);
    const colour = sel => p.$eval(sel, el => getComputedStyle(el).backgroundColor);
    const lapsed = await colour('a[href="#b1"] .pill.lapsed');
    const confirmed = await colour('a[href="#b2"] .pill.confirmed');
    const due = await colour('a[href="#b2"] .pill.pay-due');
    const paid = await colour('a[href="#b3"] .pill.pay-paid');
    assert.equal(new Set([lapsed, confirmed, due, paid]).size, 4, `${lapsed} ${confirmed} ${due} ${paid}`);
    await context.close();
  });
}

test('a confirmed stay reads « bientôt » the day before it begins, « en cours » while it lasts and « terminée » once over and settled; a lapsed one none', async () => {
  const at = '2026-12-01T10:00:00.000Z';
  const { context, page: p } = await page('light', [
    booking('s1', localDay(1), localDay(3), at, { status: 'confirmed', paidAt: at, paidBy: 'card' }),
    booking('s2', localDay(-1), localDay(1), '2026-12-03T10:00:00.000Z', {
      status: 'confirmed',
      paidAt: at,
      paidBy: 'card',
    }),
    booking('s3', localDay(0), localDay(1), '2026-12-02T10:00:00.000Z', {
      status: 'confirmed',
      paidAt: at,
      paidBy: 'card',
    }),
    booking('s4', localDay(2), localDay(3), at, { status: 'confirmed', paidAt: at, paidBy: 'card' }),
    booking('s5', localDay(-3), localDay(0), at, { status: 'confirmed', paidAt: at, paidBy: 'card' }),
    booking('s6', localDay(1), localDay(2), at, { status: 'lapsed' }),
    booking('s7', localDay(-4), localDay(-2), at, { status: 'confirmed', paidAt: at, paidBy: 'direct' }),
    booking('s8', localDay(-4), localDay(-2), at, { status: 'confirmed', total: 0 }),
    booking('s9', localDay(-4), localDay(-2), at, { status: 'confirmed' }),
  ]);
  const listed = await rows(p);
  // The stays under way first, then in the order they were made.
  assert.deepEqual(
    listed
      .slice(0, 2)
      .map(r => r.id)
      .sort(),
    ['s2', 's3'],
  );
  const pills = Object.fromEntries(listed.map(r => [r.id, r.pills]));
  assert.deepEqual(pills.s1, ['confirmée', 'payée', 'bientôt']);
  assert.deepEqual(pills.s2, ['confirmée', 'payée', 'en cours']);
  assert.deepEqual(pills.s3, ['confirmée', 'payée', 'en cours']);
  assert.deepEqual(pills.s4, ['confirmée', 'payée']);
  // A stay over that went well reads « terminée »: paid, declared paid, or free; one left unpaid stays confirmed and to pay.
  assert.deepEqual(pills.s5, ['terminée', 'payée']);
  assert.deepEqual(pills.s6, ['caduque']);
  assert.deepEqual(pills.s7, ['terminée', 'déclarée payée']);
  assert.deepEqual(pills.s8, ['terminée']);
  assert.deepEqual(pills.s9, ['confirmée', 'à payer']);
  const colour = sel => p.$eval(sel, el => getComputedStyle(el).backgroundColor);
  assert.notEqual(await colour('a[href="#s1"] .pill.stay-soon'), await colour('a[href="#s2"] .pill.stay-ongoing'));
  await context.close();
});

test('the sections sit close together: a list, not the landing page sections', async () => {
  const { context, page: p } = await page('light');
  const gaps = await p.$$eval('.bookings-section', parts =>
    parts.slice(1).map((part, i) => part.getBoundingClientRect().top - parts[i].getBoundingClientRect().bottom),
  );
  assert.ok(gaps.length >= 1 && gaps.every(gap => gap <= 40), `gaps ${gaps}`);
  await context.close();
});
