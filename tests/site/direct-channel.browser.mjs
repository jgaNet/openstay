// The direct channel (the direct-channel storm), in a real browser (Chromium, through Playwright): a host's page at /h/<name>, whose
// cards open the listing saying where the traveller came from; the source kept through the price, the sign-in and the booking; the
// widget a host frames in their own site, whose button opens the listing in a new tab with the stay and source=widget; and the
// host's tools: opening, renaming and picking the page, the widget's code, where the bookings came from — in both languages, with
// axe's WCAG 2.2 AA rules. The API is a fake answered here: nothing outside is reached. `yarn test:web`.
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

const RULES = { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' };

/** The fake API's state: two listings, the host's page (or none), the figures by source, and what was sent. */
function world({ page = { id: 'p1', name: 'casa-azul', owner: { kind: 'account', id: 'h1' }, picked: false } } = {}) {
  const listing = (id, title) => ({
    id,
    hostId: 'h1',
    organisationId: null,
    title,
    description: 'A house.',
    language: 'fr',
    defaultLanguage: 'fr',
    city: 'Porto',
    country: 'PT',
    capacity: 4,
    bedrooms: 2,
    beds: 2,
    bathrooms: 1,
    nightlyPrice: 9000,
    free: false,
    freeMaxNights: null,
    freeCardRequired: false,
    cleaningFee: 0,
    currency: 'EUR',
    cancellationPolicy: 'flexible',
    status: 'published',
    suspendedBy: null,
    minNights: 1,
    maxNights: 30,
    touristTax: 0,
    bookingMode: 'instant',
    amenities: [],
    settings: [],
    houseRules: RULES,
    photos: [],
    visibility: 'listed',
    verified: false,
    verifiedAt: null,
    location: null,
  });
  const lines = [
    { label: 'Nights', for: 'host', amount: 18000 },
    { label: 'Platform share', for: 'platform', amount: 0 },
  ];
  return {
    sent: [],
    listings: [listing('l1', 'Casa Azul'), listing('l2', 'Casa Verde')],
    page,
    stay: {
      lines,
      total: 18000,
      currency: 'EUR',
      cancellationPolicy: 'flexible',
      houseRules: RULES,
      nightlyPrices: [],
    },
    sources: [
      { month: '2027-06', source: 'hostPage', bookings: 2, nights: 5 },
      { month: '2027-06', source: 'widget', bookings: 1, nights: 3 },
      { month: '2027-07', source: 'search', bookings: 1, nights: 7 },
    ],
  };
}

function answer(w, method, url, body) {
  const [path, query] = url.slice(API.length).split('?');
  const json = (status, data) => ({ status, data });
  const sent = () => w.sent.push({ method, path, body });
  const card = l => ({ id: l.id, title: l.title, city: l.city, coverPhoto: null, nightlyPrice: l.nightlyPrice, currency: 'EUR', free: false, rating: null }); // prettier-ignore
  const mine = p => ({ ...p, listingIds: p.picked ? p.listingIds : [], shownListingIds: p.picked ? p.listingIds : w.listings.map(l => l.id) }); // prettier-ignore
  if (method === 'GET' && path === '/conversations/unread') return json(200, { total: 0 });
  if (method === 'GET' && path === '/listings/mine') return json(200, w.listings);
  if (method === 'GET' && path === '/establishments/mine') return json(200, []);
  if (method === 'GET' && path === '/organisations/mine') return json(200, []);
  if (method === 'GET' && path === '/listing-settings') return json(200, []);
  if (method === 'GET' && path === '/host-pages/mine') return json(200, w.page ? [mine(w.page)] : []);
  if (method === 'GET' && path === '/host-pages/casa-azul' && w.page) {
    const shown = w.page.picked ? w.listings.filter(l => w.page.listingIds.includes(l.id)) : w.listings;
    return json(200, { name: 'casa-azul', ownerName: 'Maison Azul SARL', listings: shown.map(card) });
  }
  if (method === 'GET' && path === '/hosts/me/booking-sources') {
    w.year = new URLSearchParams(query).get('year');
    return json(200, w.sources);
  }
  const listing = w.listings.find(l => path.startsWith('/listings/' + l.id));
  if (listing) {
    const at = '/listings/' + listing.id;
    if (method === 'GET' && path === at) return json(200, listing);
    if (method === 'GET' && path === at + '/reviews') return json(200, []);
    if (method === 'GET' && path === at + '/verification') return json(200, { status: 'none', documents: [] });
    if (method === 'GET' && path === at + '/calendar') {
      const q = new URLSearchParams(query);
      return json(200, [{ date: q.get('from'), available: q.get('from') !== '2027-08-01', source: 'free' }]);
    }
    if (method === 'GET' && path === at + '/price') return json(200, { ...w.stay, nights: 2, code: null, at: '2027-05-01T10:00:00Z' }); // prettier-ignore
  }
  if (method === 'GET' && path === '/hosts/h1/rating') return json(200, null);
  if (method === 'GET' && path === '/accounts/me') return json(200, { id: 't1', email: 'traveller@example.com' });
  if (method === 'GET' && path === '/quotes/q1') return json(200, { ...w.stay, id: 'q1', nights: 2, validUntil: '2099-01-01T00:00:00Z' }); // prettier-ignore
  if (method === 'GET' && path === '/bookings/b1') return json(200, { ...w.stay, id: 'b1', listingId: 'l1', status: 'confirmed' }); // prettier-ignore
  if (method === 'POST' && path === '/quotes') return (sent(), json(200, { id: 'q1' }));
  if (method === 'POST' && path === '/bookings') return (sent(), json(200, { id: 'b1' }));
  if (method === 'POST' && path === '/host-pages') {
    sent();
    w.page = { id: 'p1', name: body.name, owner: { kind: 'account', id: 'h1' }, picked: false };
    return json(200, { id: 'p1' });
  }
  if (method === 'PUT' && path === '/host-pages/p1/name') return (sent(), (w.page.name = body.name), json(200, { id: 'p1' })); // prettier-ignore
  if (method === 'PUT' && path === '/host-pages/p1/listings') {
    sent();
    Object.assign(w.page, { picked: true, listingIds: body.listingIds });
    return json(200, { id: 'p1' });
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

async function shot(page, name) {
  if (!SHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
}

/** Asks for the quote of the stay the form holds, and books it: the booking the API was sent. */
async function book(page, w) {
  await page.fill('#checkIn', '2027-06-01');
  await page.fill('#checkOut', '2027-06-03');
  await page.click('#stay button[type=submit]');
  await page.click('#ask-quote');
  await page.waitForSelector('#book');
  await Promise.all([page.waitForURL(/\/bookings\//), page.click('#book')]);
  return w.sent.findLast(x => x.path === '/bookings');
}

for (const { prefix, lang, free } of [
  { prefix: '', lang: 'fr', free: /la nuit/ },
  { prefix: '/en', lang: 'en', free: /a night/ },
]) {
  test(`${lang}: a host's page at /h/<name> shows their homes, and a booking from it says it came from the page`, async () => {
    const { page, context, w, errors } = await open(`${prefix}/h/casa-azul`, { wait: '.card' });
    try {
      assert.equal(new URL(page.url()).pathname, `${prefix}/h/`);
      assert.equal(new URL(page.url()).hash, '#casa-azul');
      assert.equal((await page.textContent('h1')).trim(), 'Maison Azul SARL');
      assert.deepEqual(await page.$$eval('.card h3', x => x.map(h => h.textContent)), ['Casa Azul', 'Casa Verde']);
      assert.match(await page.textContent('.card'), free);
      const href = await page.getAttribute('.card', 'href');
      assert.match(href, /^\.\.\/listing\/\?source=hostPage#l1$/);
      assert.deepEqual(await axe(page), []);
      await shot(page, `host-page-${lang}`);
      await Promise.all([page.waitForURL(/\/listing\//), page.click('.card')]);
      await page.waitForSelector('h1');
      // The stay priced replaces the address; the source stays in it.
      const booked = await book(page, w);
      assert.deepEqual(booked.body, { quoteId: 'q1', source: 'hostPage' });
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}

test('a host page no one has answers that it does not exist', async () => {
  const { page, context, errors } = await open('/h/nobody', { w: world({ page: null }), wait: '#page .alert' });
  try {
    assert.match(await page.textContent('#page'), /Aucune page d'hôte ne porte ce nom/);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('the source survives the sign-in, and a source the site does not know is a link', async () => {
  const signedOut = await open('/listing/?checkIn=2027-06-01&checkOut=2027-06-03&source=widget#l1', {
    signedIn: false,
    wait: '#ask-quote',
  });
  try {
    await Promise.all([signedOut.page.waitForURL(/\/login\//), signedOut.page.click('#ask-quote')]);
    const next = new URL(signedOut.page.url()).searchParams.get('next');
    assert.equal(next, '/listing/?checkIn=2027-06-01&checkOut=2027-06-03&source=widget#l1');
  } finally {
    await signedOut.context.close();
  }
  const odd = await open('/listing/?source=assistant#l1', { wait: 'h1' });
  try {
    assert.deepEqual((await book(odd.page, odd.w)).body, { quoteId: 'q1', source: 'link' });
    assert.deepEqual(odd.errors, []);
  } finally {
    await odd.context.close();
  }
});

for (const { lang, listing, total } of [
  { lang: 'fr', listing: '/listing/', total: /pour 2 nuit\(s\)/ },
  { lang: 'en', listing: '/en/listing/', total: /for 2 night\(s\)/ },
]) {
  test(`${lang}: the widget prices a stay and opens the listing in a new tab, saying it came from the widget`, async () => {
    const { page, context, w, errors } = await open(`/embed/listing.html?id=l1&lang=${lang}`, {
      signedIn: true,
      wait: '#title:has-text("Casa Azul")',
    });
    try {
      await page.fill('#checkIn', '2027-06-01');
      await page.fill('#checkOut', '2027-06-03');
      await page.dispatchEvent('#checkOut', 'change');
      await page.waitForSelector('.total');
      assert.match(await page.textContent('.total'), total);
      assert.equal(await page.getAttribute('#book', 'target'), '_blank');
      const href = new URL(await page.getAttribute('#book', 'href'));
      assert.equal(href.pathname, listing);
      assert.equal(href.hash, '#l1');
      assert.deepEqual(Object.fromEntries(href.searchParams), {
        checkIn: '2027-06-01',
        checkOut: '2027-06-03',
        guests: '2',
        source: 'widget',
      });
      assert.deepEqual(await axe(page), []);
      await shot(page, `widget-${lang}`);
      const [tab] = await Promise.all([context.waitForEvent('page'), page.click('#book')]);
      tab.on('pageerror', e => errors.push(e.message));
      await tab.waitForSelector('#ask-quote');
      await tab.click('#ask-quote');
      await tab.waitForSelector('#book');
      await Promise.all([tab.waitForURL(/\/bookings\//), tab.click('#book')]);
      assert.deepEqual(w.sent.findLast(x => x.path === '/bookings').body, { quoteId: 'q1', source: 'widget' });
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}

test('on a phone, where the bookings came from scrolls within its card, the page does not, and every source can be read', async () => {
  const w = world();
  w.sources.push({ month: '2027-07', source: 'assistant', bookings: 1, nights: 2 });
  const { page, context, errors } = await open('/host/', {
    w,
    wait: '.sources-table',
    viewport: { width: 360, height: 800 },
  });
  try {
    const widths = await page.evaluate(() => {
      const scroller = document.querySelector('#sources-tool .table-scroll');
      return {
        page: document.documentElement.scrollWidth,
        view: window.innerWidth,
        inner: scroller.scrollWidth,
        box: scroller.clientWidth,
      };
    });
    assert.ok(widths.page <= widths.view, `the page is ${widths.page}px wide on a ${widths.view}px screen`);
    assert.ok(widths.inner > widths.box, 'the table scrolls within its card');
    await page.locator('.sources-table thead th').last().scrollIntoViewIfNeeded();
    assert.ok(await page.locator('.sources-table thead th', { hasText: 'Assistant' }).isVisible());
    // Each cell keeps its count above its nights, never split across the columns.
    const cell = await page.$eval('.sources-table tbody tr:last-child td:last-child', td => td.innerText);
    assert.match(cell, /^1\n2 nuits$/);
    assert.equal(await page.$eval('#sources-year', el => getComputedStyle(el).borderRadius), '12px');
    assert.deepEqual(await axe(page, '#sources-tool'), []);
    await shot(page, 'host-sources-phone');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('a listing opens on a page of its own, and the host comes back to all of them by the link or the back button', async () => {
  const { page, context, errors } = await open('/host/', { wait: '#list .listing-card' });
  try {
    const visible = () => page.$$eval('#list .listing-card', cards => cards.filter(c => c.offsetParent).map(c => c.id));
    // The list: every listing, folded, under the page's title and beside the host's other tools.
    assert.deepEqual(await visible(), ['l-l1', 'l-l2']);
    assert.equal(await page.isVisible('#l-l1 .listing-more'), false);
    assert.equal(await page.isVisible('#all-listings'), false);

    // A click opens the listing's page: it alone, open, named in the address bar; the list's title and tools wait.
    await page.click('#l-l2 .listing-summary');
    await page.waitForSelector('#l-l2 .listing-more', { state: 'visible' });
    assert.equal(new URL(page.url()).hash, '#l2');
    assert.deepEqual(await visible(), ['l-l2']);
    assert.equal(await page.isVisible('main h1'), false);
    assert.equal(await page.isVisible('#sources-tool'), false);
    assert.equal(await page.textContent('#all-listings'), '← Toutes mes annonces');
    await shot(page, 'host-listing-page');

    // The link back: the list again, every listing folded.
    await page.click('#all-listings');
    await page.waitForSelector('#all-listings', { state: 'hidden' });
    assert.equal(new URL(page.url()).hash, '');
    assert.deepEqual(await visible(), ['l-l1', 'l-l2']);
    assert.equal(await page.isVisible('main h1'), true);

    // The browser's back button, from a listing's page, comes back to the list too.
    await page.click('#l-l1 .listing-summary');
    await page.waitForSelector('#l-l1 .listing-more', { state: 'visible' });
    await page.goBack();
    await page.waitForSelector('#all-listings', { state: 'hidden' });
    assert.deepEqual(await visible(), ['l-l1', 'l-l2']);

    // A link to a listing (#<id>, as the assistant gives for the photos) opens its page at once.
    await page.goto(page.url().split('#')[0] + '#l1');
    await page.waitForSelector('#l-l1 .listing-more', { state: 'visible' });
    assert.deepEqual(await visible(), ['l-l1']);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('the widget says which nights are taken', async () => {
  const { page, context, errors } = await open('/embed/listing.html?id=l1&lang=en', {
    wait: '#title:has-text("Casa")',
  });
  try {
    await page.fill('#checkIn', '2027-08-01');
    await page.fill('#checkOut', '2027-08-03');
    await page.dispatchEvent('#checkOut', 'change');
    await page.waitForSelector('.taken');
    assert.match(await page.textContent('#out'), /Nights already taken/);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

for (const { prefix, lang, open: openLabel, rename, pick, title, widget } of [
  { prefix: '', lang: 'fr', open: 'Ouvrir ma page', rename: 'Renommer', pick: 'Enregistrer le choix', title: 'D’où viennent vos réservations', widget: 'Widget de réservation' }, // prettier-ignore
  { prefix: '/en', lang: 'en', open: 'Open my page', rename: 'Rename', pick: 'Save the choice', title: 'Where your bookings came from', widget: 'Booking widget' }, // prettier-ignore
]) {
  test(`${lang}: a host opens their page, renames it, picks its homes, reads the widget's code and where the bookings came from`, async () => {
    const { page, context, w, errors } = await open(`${prefix}/host/`, {
      w: world({ page: null }),
      wait: '#host-page-tool form',
    });
    try {
      // The listings come first on the page; the host's page, the sources and the figures elsewhere come after them.
      await page.waitForSelector('#list .listing-card');
      const tops = await page.$$eval(['#list .listing-card', '#host-page-tool', '#sources-tool'].join(','), els =>
        els.map(el => (el.closest('#list') ? 'list' : el.id)),
      );
      assert.deepEqual([...new Set(tops)], ['list', 'host-page-tool', 'sources-tool']);
      await page.fill('#hp-open-name', 'casa-azul');
      await page.click(`#host-page-tool button:has-text("${openLabel}")`);
      await page.waitForSelector('#host-page-tool .host-page');
      assert.deepEqual(w.sent.at(-1), { method: 'POST', path: '/host-pages', body: { name: 'casa-azul' } });
      assert.equal(await page.textContent('.host-page .page-link'), `${origin}${prefix}/h/casa-azul`);

      await page.fill('.host-page input[name=name]', 'casa-azul-porto');
      await page.click(`.host-page button:has-text("${rename}")`);
      await page.waitForSelector('.host-page .page-link:has-text("casa-azul-porto")');
      assert.deepEqual(w.sent.at(-1), {
        method: 'PUT',
        path: '/host-pages/p1/name',
        body: { name: 'casa-azul-porto' },
      });

      await page.uncheck('.host-page input[value=l1]');
      await page.click(`.host-page button:has-text("${pick}")`);
      await page.waitForFunction(() => document.querySelector('.host-page input[value=l1]')?.checked === false);
      assert.deepEqual(w.sent.at(-1), { method: 'PUT', path: '/host-pages/p1/listings', body: { listingIds: ['l2'] } });
      assert.deepEqual(await axe(page, '#host-page-tool'), []);

      await page.waitForSelector('.sources-table');
      assert.equal((await page.textContent('#sources-tool h2')).trim(), title);
      assert.equal(w.year, String(new Date().getFullYear()));
      const rows = await page.$$eval('.sources-table tbody tr', trs =>
        trs.map(tr => [...tr.cells].map(c => c.textContent.trim())),
      );
      assert.equal(rows.length, 2);
      assert.match(rows[0][1], /^2/);
      assert.match(rows[0][2], /^1/);
      assert.equal(rows[0][3], '—');
      assert.match(rows[1][3], /^1/);
      assert.deepEqual(await axe(page, '#sources-tool'), []);

      await page.click('#l-l1 .listing-summary');
      await page.click(`#l-l1 .widget-tool summary:has-text("${widget}")`);
      const code = await page.inputValue('#widget-l1');
      assert.ok(code.includes(`src="${origin}/embed/listing.html?id=l1&amp;lang=${lang}"`) || code.includes(`src="${origin}/embed/listing.html?id=l1&lang=${lang}"`), code); // prettier-ignore
      assert.deepEqual(await axe(page, '#l-l1 .widget-tool'), []);
      await shot(page, `host-direct-channel-${lang}`);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}
