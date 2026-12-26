// The bookings a host received (host-bookings/), in a real browser (Chromium, through Playwright): the Akoste bookings and the stays
// taken elsewhere of a period on one page, each with its listing, its origin and its status; a request waiting links to the page where
// it is answered; the origin filter; a range the API refuses; an account that is not a host — in both languages and both colour
// schemes, with axe's WCAG 2.2 AA rules. The API is a fake answered here: nothing outside is reached. `yarn test:web`.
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

/** A booking made on Akoste, as the list answers it. */
const booking = (id, listingId, checkIn, checkOut, status, total) => ({
  id,
  listingId,
  travellerId: 't1',
  hostId: 'h1',
  checkIn,
  checkOut,
  guests: 2,
  lines: [],
  nightlyPrices: [],
  total,
  currency: 'EUR',
  cancellationPolicy: 'flexible',
  houseRules: {},
  status,
  elsewhere: false,
});

/** A stay taken elsewhere, as the list answers it. */
const stay = (id, listingId, checkIn, checkOut, nights, more) => ({
  id,
  listingId,
  source: 'imported',
  checkIn,
  checkOut,
  nights,
  channel: null,
  guestName: null,
  guests: null,
  amount: null,
  currency: null,
  notes: null,
  status: 'active',
  stayed: true,
  guestErased: false,
  elsewhere: true,
  ...more,
});

const ENTRIES = [
  booking('b1', 'l1', '2027-03-02', '2027-03-05', 'confirmed', 36000),
  stay('s1', 'l2', '2027-03-04', '2027-03-08', 4, {
    channel: 'airbnb',
    guestName: 'Ana',
    guests: 3,
    amount: 52000,
    currency: 'EUR',
  }),
  booking('b2', 'l2', '2027-03-10', '2027-03-12', 'requested', 24000),
  stay('s2', 'l1', '2027-03-20', '2027-03-21', 1),
];

/** The fake API: the host's bookings in a period (or a refusal), their listings, and what was asked. */
function world({ status = 200, entries = ENTRIES } = {}) {
  const asked = [];
  const answer = (method, url) => {
    const u = new URL(url);
    const path = u.pathname.slice(new URL(API).pathname.length);
    if (path === '/hosts/me/bookings') {
      asked.push({ from: u.searchParams.get('from'), to: u.searchParams.get('to') });
      if (status !== 200) return { status, data: { message: 'refused' } };
      return { status: 200, data: entries };
    }
    if (path === '/listings/mine')
      return {
        status: 200,
        data: [
          { id: 'l1', title: 'Casa Azul' },
          { id: 'l2', title: 'Loft du port' },
        ],
      };
    if (path === '/conversations/unread') return { status: 200, data: { total: 0 } };
    // The bar asks who is signed in: a host, so that it shows what a host sees.
    if (path === '/accounts/me')
      return { status: 200, data: { id: 'h1', email: 'host@example.com', roles: ['traveller', 'host'] } };
    return { status: 404, data: { message: 'Not found' } };
  };
  return { asked, answer };
}

async function open(path, { w = world(), colorScheme = 'light', viewport = { width: 1280, height: 900 } } = {}) {
  const context = await browser.newContext({ viewport, colorScheme });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const request = route.request();
    const url = request.url();
    if (url.startsWith(API)) {
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204 });
      const { status, data } = w.answer(request.method(), url);
      return route.fulfill({
        status,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(data),
      });
    }
    if (/fonts\.(googleapis|gstatic)\.com/.test(url))
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<title>mocked</title>' });
  });
  await context.addInitScript(() => {
    if (location.protocol === 'http:') localStorage.setItem('akoste.token', 'a-token');
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${origin}${path}`);
  return { page, context, errors, w };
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

const rows = page => page.$$eval('table.host-bookings tbody tr', trs => trs.map(tr => tr.dataset.id));

for (const { prefix, lang, words } of [
  {
    prefix: '',
    lang: 'fr',
    words: {
      summary: '2 réservation(s) Akoste, 2 séjour(s) pris ailleurs, 10 nuit(s).',
      period: 'Période : 1 mars – 1 avril 2027',
      stay: '04/03/2027 – 08/03/2027',
      airbnb: 'Airbnb',
      waiting: 'Demande en attente',
      elsewhere: 'Ailleurs',
      notHost: "n'a pas le rôle hôte",
      badRange: 'Cette période',
    },
  },
  {
    prefix: '/en',
    lang: 'en',
    words: {
      summary: '2 Akoste booking(s), 2 stay(s) taken elsewhere, 10 night(s).',
      period: 'Period: 1 March – 1 April 2027',
      stay: '4 – 8 Mar 2027',
      airbnb: 'Airbnb',
      waiting: 'Request waiting',
      elsewhere: 'Elsewhere',
      notHost: 'has no host role',
      badRange: 'This period',
    },
  },
]) {
  for (const colorScheme of ['light', 'dark']) {
    test(`${lang}, ${colorScheme}: the bookings received in a period, here and elsewhere, on one page, and the page passes axe`, async () => {
      const { page, context, errors, w } = await open(`${prefix}/host-bookings/?from=2027-03-01&to=2027-04-01`, {
        colorScheme,
      });
      try {
        await page.waitForSelector('table.host-bookings');
        assert.deepEqual(w.asked[0], { from: '2027-03-01', to: '2027-04-01' });
        assert.deepEqual(await rows(page), ['b1', 's1', 'b2', 's2']);
        // The page is a tab of "My bookings": the host goes from the stays they booked to the bookings received, and the
        // bar marks Bookings.
        await page.waitForSelector('.sub-tabs', { state: 'visible' });
        assert.deepEqual(
          await page.$$eval('.sub-tabs a', as => as.map(a => [a.getAttribute('href'), a.getAttribute('aria-current')])),
          [
            ['../bookings/', null],
            ['../host-bookings/', 'page'],
          ],
        );
        assert.equal(await page.getAttribute('.tabbar a[href$="/bookings/"]', 'aria-current'), 'page');
        assert.equal(await page.textContent('#period'), words.period);
        // A legend says what each origin's colour means.
        assert.deepEqual(await page.$$eval('.origin-legend .origin-badge', bs => bs.map(b => b.className)), [
          'origin-badge',
          'origin-badge away',
        ]);
        assert.match(await page.textContent('#summary'), new RegExp(words.summary.replace(/[().]/g, '\\$&')));
        // A stay is written in few words, as the locale writes a range.
        assert.equal(await page.textContent('tr[data-id="s1"] .stay-dates'), words.stay);

        const airbnb = await page.textContent('tr[data-id="s1"]');
        assert.match(airbnb, new RegExp(words.airbnb));
        assert.match(airbnb, /Ana/);
        assert.match(airbnb, /Loft du port/);
        assert.match(await page.textContent('tr[data-id="s2"]'), new RegExp(words.elsewhere));
        assert.match(await page.textContent('tr[data-id="b1"]'), /Casa Azul/);

        // A request waiting for its host links to the page where it is answered.
        assert.match(await page.textContent('tr[data-id="b2"]'), new RegExp(words.waiting));
        assert.equal(await page.getAttribute('tr[data-id="b2"] .action a', 'href'), '../request/#b2');
        assert.equal(await page.$('tr[data-id="b1"] .action a'), null);
        // A booking made on Akoste links to its traveller's passport; a stay taken elsewhere has none.
        assert.equal(await page.getAttribute('tr[data-id="b1"] td:nth-child(4) a', 'href'), '../passport/#t1');
        assert.equal(await page.$('tr[data-id="s1"] td:nth-child(4) a'), null);
        // Each booking, here or elsewhere, links to its listing's page.
        assert.deepEqual(
          await page.$$eval('table.host-bookings tbody tr', trs =>
            trs.map(tr => tr.querySelector('td:nth-child(2) a')?.getAttribute('href')),
          ),
          ['../listing/#l1', '../listing/#l2', '../listing/#l2', '../listing/#l1'],
        );

        assert.deepEqual(await axe(page), []);
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    });
  }

  test(`${lang}: on a phone, the two dates sit side by side, nothing overflows, each booking is a card, and the page passes axe`, async () => {
    const { page, context, errors } = await open(`${prefix}/host-bookings/?from=2027-03-01&to=2027-04-01`, {
      viewport: { width: 390, height: 844 },
      colorScheme: 'dark',
    });
    try {
      await page.waitForSelector('table.host-bookings');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
      const [from, to] = await Promise.all(
        ['#from', '#to'].map(id => page.$eval(id, el => el.getBoundingClientRect())),
      );
      assert.equal(Math.round(from.top), Math.round(to.top));
      assert.ok(to.right <= 390 && from.width > 120);
      // Each booking is a card that opens on where it came from, its colour telling Akoste from elsewhere.
      assert.equal(await page.$eval('table.host-bookings tbody tr', tr => getComputedStyle(tr).display), 'flex');
      const tops = await page.$eval('tr[data-id="s1"]', tr =>
        ['td.origin', 'td[data-label]'].map(q => tr.querySelector(q).getBoundingClientRect().top),
      );
      assert.ok(tops[0] < tops[1]);
      const edges = await page.$$eval('tr[data-id="b1"], tr[data-id="s1"]', trs =>
        trs.map(tr => getComputedStyle(tr).borderLeftColor),
      );
      assert.notEqual(edges[0], edges[1]);
      assert.deepEqual(await axe(page), []);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`${lang}: a notice's link opens the page on the stay's range, the booking it is about marked and in view`, async () => {
    const { page, context, errors, w } = await open(`${prefix}/host-bookings/?from=2027-03-01&to=2027-04-01#b2`, {
      viewport: { width: 390, height: 500 },
    });
    try {
      await page.waitForSelector('table.host-bookings');
      assert.deepEqual(await page.$$eval('tr.named', trs => trs.map(tr => tr.dataset.id)), ['b2']);
      assert.equal(await page.getAttribute('tr[data-id="b2"]', 'aria-current'), 'true');
      assert.equal(await page.getAttribute('tr[data-id="b1"]', 'aria-current'), null);
      await page.waitForFunction(() => {
        const box = document.querySelector('tr.named').getBoundingClientRect();
        return box.top >= 0 && box.bottom <= window.innerHeight + 1;
      });
      assert.deepEqual(w.asked[0], { from: '2027-03-01', to: '2027-04-01' });
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`${lang}: the origin filter shows the stays taken elsewhere or the Akoste bookings alone, and a new range asks the API`, async () => {
    const { page, context, errors, w } = await open(`${prefix}/host-bookings/?from=2027-03-01&to=2027-04-01`);
    try {
      await page.waitForSelector('table.host-bookings');
      await page.selectOption('#origin', 'elsewhere');
      assert.deepEqual(await rows(page), ['s1', 's2']);
      await page.selectOption('#origin', 'akoste');
      assert.deepEqual(await rows(page), ['b1', 'b2']);

      await page.fill('#from', '2027-05-01');
      await page.fill('#to', '2027-06-01');
      await page.click('#range button[type=submit]');
      await page.waitForFunction(() => document.querySelectorAll('table.host-bookings tbody tr').length > 0);
      assert.deepEqual(w.asked.at(-1), { from: '2027-05-01', to: '2027-06-01' });
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`${lang}: a range the API refuses is said, and an account that is not a host is offered to become one`, async () => {
    const refused = await open(`${prefix}/host-bookings/?from=2027-03-01&to=2029-04-01`, { w: world({ status: 400 }) });
    try {
      await refused.page.waitForSelector('#alert:not([hidden])');
      assert.match(await refused.page.textContent('#alert'), new RegExp(words.badRange));
      assert.equal(await refused.page.$('table.host-bookings'), null);
    } finally {
      await refused.context.close();
    }
    const guest = await open(`${prefix}/host-bookings/`, { w: world({ status: 403 }) });
    try {
      await guest.page.waitForSelector('.empty');
      assert.match(await guest.page.textContent('.empty'), new RegExp(words.notHost));
      assert.equal(await guest.page.getAttribute('.empty a', 'href'), '../signup/?role=host');
    } finally {
      await guest.context.close();
    }
  });
}

for (const { prefix, lang, awaiting, confirmed } of [
  { prefix: '', lang: 'fr', awaiting: 'En attente de paiement', confirmed: 'Confirmée' },
  { prefix: '/en', lang: 'en', awaiting: 'Awaiting payment', confirmed: 'Confirmed' },
]) {
  test(`${lang}: a booking whose payment is still due awaits it, and is confirmed once paid, or when it costs nothing (ADR 165)`, async () => {
    const entries = [
      { ...booking('due', 'l1', '2027-03-02', '2027-03-05', 'confirmed', 36000), paidAt: null, paidBy: null },
      { ...booking('unsaid', 'l1', '2027-03-06', '2027-03-08', 'confirmed', 24000) },
      {
        ...booking('paid', 'l2', '2027-03-10', '2027-03-12', 'confirmed', 24000),
        paidAt: '2027-02-01T10:00:00Z',
        paidBy: 'card',
      },
      {
        ...booking('direct', 'l2', '2027-03-14', '2027-03-15', 'confirmed', 12000),
        paidAt: '2027-02-02T10:00:00Z',
        paidBy: 'direct',
      },
      { ...booking('free', 'l2', '2027-03-20', '2027-03-22', 'confirmed', 0), paidAt: null, paidBy: null },
    ];
    const { page, context, errors } = await open(`${prefix}/host-bookings/?from=2027-03-01&to=2027-04-01`, {
      w: world({ entries }),
    });
    try {
      await page.waitForSelector('table.host-bookings');
      const statuses = await page.$$eval('table.host-bookings tbody tr', trs =>
        trs.map(tr => [tr.dataset.id, tr.querySelector('td:nth-child(5)').textContent.trim()]),
      );
      assert.deepEqual(statuses, [
        ['due', awaiting],
        ['unsaid', awaiting],
        ['paid', confirmed],
        ['direct', confirmed],
        ['free', confirmed],
      ]);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}
