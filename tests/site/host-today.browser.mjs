// The host's day (host/today/, the host-today storm), in a real browser (Chromium, through Playwright): who arrives, who leaves and
// who is staying, each with its listing, a stay taken elsewhere marked; the requests to answer, each linking to where it is answered;
// the unread conversations and the month's figures; the cards drawn shimmering while the day is read; an account that is not a host —
// in both languages and both colour schemes, with axe's WCAG 2.2 AA rules. The API is a fake answered here. `yarn test:web`.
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

const booking = (id, listingId, checkIn, checkOut, status, more) => ({
  id,
  listingId,
  travellerId: 't1',
  hostId: 'h1',
  checkIn,
  checkOut,
  guests: 2,
  total: 30000,
  currency: 'EUR',
  status,
  elsewhere: false,
  ...more,
});

const DAY = {
  day: '2027-07-10',
  arrivals: [
    booking('b1', 'l1', '2027-07-10', '2027-07-13', 'confirmed', { contact: { email: 'ana@example.com' } }),
    {
      id: 's1',
      listingId: 'l2',
      source: 'imported',
      checkIn: '2027-07-10',
      checkOut: '2027-07-12',
      nights: 2,
      channel: 'airbnb',
      guestName: 'Léo',
      guests: 3,
      status: 'active',
      stayed: true,
      guestErased: false,
      elsewhere: true,
    },
  ],
  departures: [booking('b2', 'l2', '2027-07-07', '2027-07-10', 'confirmed')],
  staying: [],
  requests: [booking('r1', 'l1', '2027-08-01', '2027-08-04', 'requested', { expiresAt: '2027-07-11T09:00:00.000Z' })],
  coming: {
    nights: Array.from({ length: 14 }, (_, n) => new Date(Date.UTC(2027, 6, 10 + n)).toISOString().slice(0, 10)),
    listings: [
      {
        listingId: 'l1',
        title: 'Casa Azul',
        nights: ['booked', 'booked', 'booked', ...Array(9).fill('free'), 'waiting', 'waiting'],
      },
      {
        listingId: 'l2',
        title: 'Loft du port',
        nights: ['elsewhere', 'elsewhere', 'free', 'blocked', ...Array(10).fill('free')],
      },
    ],
  },
};

/** The fake API: the host's day (or a refusal), their listings, the unread conversations, the year's earnings. */
function world({ status = 200, hold } = {}) {
  const asked = [];
  const answer = async (method, url) => {
    const u = new URL(url);
    const path = u.pathname.slice(new URL(API).pathname.length);
    asked.push(path + u.search);
    if (path === '/hosts/me/day') {
      if (hold) await hold;
      return status === 200 ? { status, data: DAY } : { status, data: { message: 'refused' } };
    }
    if (path === '/listings/mine')
      return {
        status: 200,
        data: [
          { id: 'l1', title: 'Casa Azul', city: 'Arles', status: 'published', nightlyPrice: 11300, currency: 'EUR' },
          {
            id: 'l2',
            title: 'Loft du port',
            city: 'Cassis',
            status: 'published',
            nightlyPrice: 17400,
            currency: 'EUR',
          },
          {
            id: 'l3',
            title: 'Loft avec jardin',
            city: 'Cassis',
            status: 'draft',
            nightlyPrice: 14500,
            currency: 'EUR',
          },
          { id: 'l4', title: 'Vieux mas', city: 'Arles', status: 'archived', nightlyPrice: 9000, currency: 'EUR' },
        ],
      };
    if (path === '/hosts/me/bookings')
      return {
        status: 200,
        data: [
          { listingId: 'l1', checkIn: '2027-07-10', status: 'confirmed', elsewhere: false },
          { listingId: 'l1', checkIn: '2027-08-01', status: 'requested', elsewhere: false },
          { listingId: 'l2', checkIn: '2027-07-14', status: 'active', elsewhere: true },
          { listingId: 'l2', checkIn: '2027-07-30', status: 'confirmed', elsewhere: false },
          { listingId: 'l3', checkIn: '2027-07-20', status: 'cancelled', elsewhere: true },
        ],
      };
    if (path === '/conversations/unread') return { status: 200, data: { total: 2 } };
    if (path === '/hosts/me/earnings')
      return {
        status: 200,
        data: [
          { month: '2027-06', currency: 'EUR', charged: 99900, fees: 0, refunded: 0, paidOut: 99900 },
          { month: '2027-07', currency: 'EUR', charged: 120000, fees: 0, refunded: 0, paidOut: 45000 },
        ],
      };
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
      const { status, data } = await w.answer(request.method(), url);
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

const items = (page, id) => page.$$eval(`#${id} li`, lis => lis.map(li => li.textContent.replace(/\s+/g, ' ').trim()));

for (const { prefix, lang, words } of [
  {
    prefix: '',
    lang: 'fr',
    words: {
      day: 'samedi 10 juillet',
      elsewhere: 'réservé ailleurs (Airbnb)',
      attention: '2 choses demandent votre attention',
      total: '300,00',
      unread: '2 conversations non lues',
      charged: '1 200,00',
      paidOut: '450,00',
      notHost: 'n’a pas le rôle hôte',
      booked: 'Réservé et payé',
    },
  },
  {
    prefix: '/en',
    lang: 'en',
    words: {
      day: 'Saturday 10 July',
      elsewhere: 'booked elsewhere (Airbnb)',
      attention: '2 things need your attention',
      total: '300.00',
      unread: '2 unread conversations',
      charged: '1,200.00',
      paidOut: '450.00',
      notHost: 'does not have the host role',
      booked: 'Booked and paid',
    },
  },
]) {
  for (const colorScheme of ['light', 'dark']) {
    test(`host/today (${lang}, ${colorScheme}): the day's arrivals, departures and requests, the messages and the month`, async () => {
      const { page, context, errors, w } = await open(`${prefix}/host/today/`, { colorScheme });
      try {
        await page.waitForSelector('#moves li');
        assert.equal(await page.getAttribute('html', 'lang'), lang);
        assert.ok((await page.textContent('h1')).toLowerCase().includes(words.day.toLowerCase()));
        assert.equal(await page.textContent('.today-attention'), words.attention);
        const moves = await page.$$eval('#moves li', lis =>
          lis.map(li => [li.dataset.kind, li.textContent.replace(/\s+/g, ' ').trim()]),
        );
        assert.deepEqual(
          moves.map(([kind]) => kind),
          ['arrival', 'arrival', 'departure'],
        );
        assert.match(moves[0][1], /Casa Azul/);
        assert.match(moves[0][1], /ana@example\.com/);
        assert.match(moves[1][1], /Loft du port/);
        assert.match(moves[1][1], /Léo/);
        assert.ok(moves[1][1].includes(words.elsewhere), moves[1][1]);
        assert.match(moves[2][1], /Loft du port/);
        const request = (await page.textContent('#todo li[data-request="r1"]')).replace(/\s+/g, ' ');
        assert.match(request, /Casa Azul/);
        assert.ok(request.includes(words.total), request);
        assert.equal(await page.getAttribute('#todo li[data-request="r1"] a', 'href'), '../../request/#r1');
        assert.ok((await page.textContent('#unread')).includes(words.unread));
        const figures = (await page.textContent('#earnings dl')).replace(/\s/g, ' ');
        assert.ok(figures.includes(words.charged) && figures.includes(words.paidOut), figures);
        assert.ok(!figures.includes('999'), 'only this month');
        assert.ok(w.asked.includes('/hosts/me/earnings?year=2027'));
        // The host's listings, the archived ones left out, each with its next arrival, searched and filtered on the page.
        assert.ok(w.asked.includes('/hosts/me/bookings?from=2027-07-10&to=2028-07-09'));
        const listed = () => page.$$eval('#listings tbody tr', trs => trs.map(tr => tr.dataset.listing));
        assert.deepEqual(await listed(), ['l1', 'l2', 'l3']);
        const nextOf = id => page.textContent(`#listings tr[data-listing="${id}"] td:nth-of-type(2)`);
        assert.ok((await nextOf('l1')).includes('10'), 'the confirmed stay of tonight');
        assert.ok((await nextOf('l2')).includes('14'), 'the stay taken elsewhere comes first');
        assert.equal(await nextOf('l3'), '—', 'a cancelled stay is no arrival');
        assert.equal(await page.getAttribute('#listings tr[data-listing="l1"] a', 'href'), '../#l1');
        await page.selectOption('#listing-city', 'Cassis');
        assert.deepEqual(await listed(), ['l2', 'l3']);
        await page.fill('#listing-search', 'jardin');
        assert.deepEqual(await listed(), ['l3']);
        await page.fill('#listing-search', '');
        await page.selectOption('#listing-city', '');
        await page.selectOption('#listing-status', 'archived');
        assert.deepEqual(await listed(), ['l4']);
        await page.selectOption('#listing-status', '');

        // The fourteen coming nights: a row a listing, a cell a night, coloured and named by what the night is.
        const rows = await page.$$eval('#coming tbody tr', trs =>
          trs.map(tr => [
            tr.querySelector('th').textContent,
            [...tr.querySelectorAll('td')].map(td => td.dataset.night),
          ]),
        );
        assert.deepEqual(
          rows.map(([title]) => title),
          ['Casa Azul', 'Loft du port'],
        );
        assert.equal(rows[0][1].length, 14);
        assert.deepEqual(rows[1][1].slice(0, 4), ['elsewhere', 'elsewhere', 'free', 'blocked']);
        assert.equal(await page.textContent('#coming tbody tr:first-child td:first-of-type .sr-only'), words.booked);
        assert.equal(await page.$$eval('#coming thead th', ths => ths.length), 15);
        const colours = await page.$$eval('#coming tbody tr:first-child td', tds =>
          [0, 3, 12].map(n => getComputedStyle(tds[n]).backgroundColor),
        );
        assert.equal(new Set(colours).size, 3, `booked, free and waiting look apart: ${colours}`);
        // The host's space opens here: the bar's first host link, marked as the page.
        assert.equal(await page.getAttribute('.nav a[aria-current="page"]', 'href'), '../../host/today/');
        assert.deepEqual(await axe(page), []);
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    });
  }

  test(`host/today (${lang}): shimmering cards while the day is read, and an account that is not a host`, async () => {
    let release;
    const hold = new Promise(r => (release = r));
    const { page, context } = await open(`${prefix}/host/today/`, { w: world({ hold }) });
    try {
      await page.waitForSelector('#today[aria-busy="true"] .skeleton-card');
      assert.equal(await page.$$eval('.today-layout .skeleton-card', cards => cards.length), 4);
      release();
      await page.waitForSelector('#moves li');
      assert.equal(await page.$('.skeleton-card'), null);
    } finally {
      await context.close();
    }
    const refused = await open(`${prefix}/host/today/`, { w: world({ status: 403 }) });
    try {
      await refused.page.waitForSelector('#today .empty');
      assert.ok((await refused.page.textContent('#today .empty')).includes(words.notHost));
    } finally {
      await refused.context.close();
    }
  });
}

test('host/today on a phone: one column, and the coming days scroll in their own area, never the page', async () => {
  const { page, context, errors } = await open('/host/today/', { viewport: { width: 390, height: 844 } });
  try {
    await page.waitForSelector('#coming tbody tr');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `the page scrolls sideways by ${overflow}px`);
    const area = await page.$eval('.today-coming', el => [el.scrollWidth, el.clientWidth]);
    assert.ok(area[0] > area[1], 'the nights scroll in their own area');
    assert.deepEqual(await axe(page), []);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
