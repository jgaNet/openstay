// The search page, in a real browser (Chromium, through Playwright): in both languages, on a phone and on a desktop, in the light
// and the dark scheme — a search read from the page's address and from the form, the homes and the hotels' rooms with each
// home's total for the stay, the filters and the order sent to the API, the address kept for going back, a search the form
// can tell is wrong said in the page's words before anything is asked, a refusal of the API said too, the place asked
// first — with axe's WCAG 2.2 AA rules. The API is a fake answered here: nothing outside is reached.
// `yarn test:site`; SCREENSHOTS=<dir> also writes a screenshot of each page and scheme.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const SITE = join(process.cwd(), 'site');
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

const HOMES = [
  { id: 'l-1', title: 'Flat by the river', city: 'Lisbon', capacity: 4, nightlyPrice: 12000, currency: 'EUR', free: false, example: false, verified: true, photos: [], location: { latitude: 38.71, longitude: -9.14 }, rating: { overall: 4.8, count: 12 } }, // prettier-ignore
  { id: 'l-2', title: 'Room with a view', city: 'Lisbon', capacity: 2, nightlyPrice: 6000, currency: 'EUR', free: false, example: false, verified: false, photos: [], location: { latitude: 38.72, longitude: -9.13 }, rating: null }, // prettier-ignore
];
const ROOMS = [
  { id: 't-1', establishmentId: 'e-1', establishmentName: 'Hotel Tejo', city: 'Lisbon', country: 'PT', location: { latitude: 38.7, longitude: -9.15 }, name: 'Double room', description: '', capacity: 2, nightlyPrice: 9000, currency: 'EUR', freeUnits: 3, coverPhotoUrl: null, language: 'en' }, // prettier-ignore
];

/** The fake API: the searches it was asked, and its answers. */
function answer(w, method, url) {
  const u = new URL(url);
  const path = u.pathname.replace(/^\/v1/, '');
  w.asked.push(path + u.search);
  if (method !== 'GET') return { status: 404, data: { error: 'NotFound' } };
  if (path === '/listings') {
    if (u.searchParams.get('city') === 'Nowhere') return { status: 400, data: { message: 'A search names a city' } };
    return { status: 200, data: u.searchParams.get('city') === 'Empty' ? [] : HOMES };
  }
  if (path === '/room-types') return { status: 200, data: u.searchParams.get('city') === 'Empty' ? [] : ROOMS };
  const price = /^\/listings\/([^/]+)\/price$/.exec(path);
  if (price) {
    const home = HOMES.find(h => h.id === price[1]);
    const nights = (Date.parse(u.searchParams.get('checkOut')) - Date.parse(u.searchParams.get('checkIn'))) / 86400000;
    return { status: 200, data: { total: home.nightlyPrice * nights + 3000, nights, currency: 'EUR' } };
  }
  return { status: 404, data: { error: 'NotFound' } };
}

async function open(path, { device = DESKTOP, colorScheme = 'light' } = {}) {
  const w = { asked: [] };
  const context = await browser.newContext({ ...device, colorScheme });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const request = route.request();
    const url = request.url();
    if (url.startsWith(API)) {
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204 });
      const { status, data } = answer(w, request.method(), url);
      return route.fulfill({
        status,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(data),
      });
    }
    return route.abort();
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

async function fits(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `the page is ${overflow}px wider than the screen`);
}

async function shot(page, name) {
  if (!SHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
}

const PAGES = [
  { path: '/search/', lang: 'fr', h1: 'Rechercher un séjour', found: '3 résultats à Lisbonne', city: 'Lisbonne', total: /270\s€ pour 2 nuits, tout compris/, none: 'Aucun logement libre à Empty', needPlace: 'Indiquez une ville pour lancer la recherche.', notPaired: "Indiquez la date d'arrivée et la date de départ, ou aucune des deux.", refused: /refusée\u00A0: A search names a city/, submit: 'Rechercher' }, // prettier-ignore
  { path: '/en/search/', lang: 'en', h1: 'Search for a stay', found: '3 results in Lisbon', city: 'Lisbon', total: /€270 for 2 nights, all in/, none: 'No place free in Empty', needPlace: 'Enter a city to search.', notPaired: 'Give both the check-in and the check-out date, or neither.', refused: /refused: A search names a city/, submit: 'Search' }, // prettier-ignore
];
const STAY = 'city=Lisbon&checkIn=2027-03-12&checkOut=2027-03-14&guests=2';
const cardTitles = page => page.locator('#results h3').allTextContents();

for (const t of PAGES) {
  for (const [deviceName, device] of [
    ['phone', PHONE],
    ['desktop', DESKTOP],
  ]) {
    for (const colorScheme of ['light', 'dark']) {
      test(`${t.path} shows the homes and rooms of a stay, with each home's total and its city in the page's language (${deviceName}, ${colorScheme})`, async () => {
        const { page, context, errors } = await open(`${t.path}?${STAY}`, { device, colorScheme });
        try {
          assert.equal((await page.locator('h1').textContent()).trim(), t.h1);
          await page.waitForFunction(() => document.querySelectorAll('#results li').length === 3);
          assert.equal((await page.locator('#results-title').textContent()).trim(), t.found);
          assert.match(await page.locator('#results li').first().textContent(), t.total);
          assert.equal((await page.locator('#results .sub').first().textContent()).split(' · ')[0], t.city);
          assert.equal(await page.locator('.search-filters').evaluate(d => getComputedStyle(d).borderTopStyle), 'none');
          assert.equal(await page.inputValue('#city'), 'Lisbon');
          assert.equal(await page.inputValue('#checkIn'), '2027-03-12');
          await fits(page);
          assert.deepEqual(await axe(page), []);
          assert.deepEqual(errors, []);
          await shot(page, `search-${t.lang}-${deviceName}-${colorScheme}`);
        } finally {
          await context.close();
        }
      });
    }
  }

  test(`${t.path} leads each card to its page with the stay asked`, async () => {
    const { page, context } = await open(`${t.path}?${STAY}`);
    try {
      await page.waitForFunction(() => document.querySelectorAll('#results li').length === 3);
      const hrefs = await page.locator('#results a').evaluateAll(as => as.map(a => new URL(a.href)));
      const [home, , room] = await page.locator('#results a').evaluateAll(as => as.map(a => a.href));
      assert.equal(hrefs.length, 3);
      assert.match(home, /\/listing\/\?checkIn=2027-03-12&checkOut=2027-03-14&guests=2#l-1$/);
      assert.match(room, /\/room\/\?checkIn=2027-03-12&checkOut=2027-03-14&guests=2&rooms=1#e-1\/t-1$/);
    } finally {
      await context.close();
    }
  });

  test(`${t.path} sends the filters and the order to the API, a city by the API's name, and keeps them in the address`, async () => {
    const { page, context, w } = await open(t.path);
    try {
      await page.fill('#city', 'Lisbonne');
      await page.fill('#checkIn', '2027-03-12');
      await page.fill('#checkOut', '2027-03-14');
      await page.fill('#guests', '3');
      await page.locator('.search-filters summary').click();
      await page.fill('#maxPrice', '150');
      await page.locator('label.chip-pick', { has: page.locator('input[name="pets"]') }).click();
      await page.locator('label.chip-pick', { has: page.locator('input[value="wifi"]') }).click();
      await page.locator('label.chip-pick', { has: page.locator('input[value="seaside"]') }).click();
      await page.locator('.search-fields button[type="submit"]').click();
      await page.waitForFunction(() => document.querySelectorAll('#results li').length === 2);
      const search = new URLSearchParams(w.asked.find(a => a.startsWith('/listings?')).split('?')[1]);
      assert.deepEqual(Object.fromEntries(search), { city: 'Lisbon', guests: '3', checkIn: '2027-03-12', checkOut: '2027-03-14', maxPrice: '15000', pets: 'true', amenities: 'wifi', settings: 'seaside' }); // prettier-ignore
      assert.ok(!w.asked.some(a => a.startsWith('/room-types')), 'a filter only homes have leaves the rooms out');
      const address = new URL(page.url()).searchParams;
      assert.equal(address.get('city'), 'Lisbonne', 'the address keeps the city as the person wrote it');
      assert.equal(address.get('maxPrice'), '150');
      assert.equal(address.get('amenities'), 'wifi');
      await page.selectOption('select[name="sort"]', 'rating');
      await page.waitForFunction(() => /sort=rating/.test(location.search));
      assert.ok(w.asked.some(a => a.startsWith('/listings?') && a.includes('sort=rating')));
    } finally {
      await context.close();
    }
  });

  test(`${t.path} asks the API for the event venues the home page sends to it, and keeps asking while the search changes`, async () => {
    const { page, context, w } = await open(`${t.path}?city=Lisbonne&venues=true`);
    try {
      await page.waitForFunction(() => document.querySelectorAll('#results li').length > 0);
      const first = new URLSearchParams(w.asked.find(a => a.startsWith('/listings?')).split('?')[1]);
      assert.equal(first.get('venues'), 'true');
      assert.ok(!w.asked.some(a => a.startsWith('/room-types')), 'a hotel room is no venue');
      await page.fill('#guests', '40');
      await page.locator('.search-fields button[type="submit"]').click();
      await page.waitForFunction(() => /guests=40/.test(location.search));
      assert.equal(new URL(page.url()).searchParams.get('venues'), 'true');
      assert.ok(w.asked.some(a => a.startsWith('/listings?') && a.includes('guests=40') && a.includes('venues=true')));
    } finally {
      await context.close();
    }
  });

  test(`${t.path} sorts by the lowest price and narrows to one type, kept in the address`, async () => {
    const { page, context, w } = await open(`${t.path}?${STAY}&sort=price`);
    try {
      await page.waitForFunction(() => document.querySelectorAll('#results li').length === 3);
      assert.deepEqual(await cardTitles(page), ['Room with a view', 'Double room', 'Flat by the river']);
      await page.selectOption('select[name="kind"]', 'hotels');
      await page.waitForFunction(() => document.querySelectorAll('#results li').length === 1);
      assert.deepEqual(await cardTitles(page), ['Double room']);
      const before = w.asked.filter(a => a.startsWith('/listings?')).length;
      await page.selectOption('select[name="kind"]', 'homes');
      await page.waitForFunction(() => document.querySelectorAll('#results li').length === 2);
      assert.equal(w.asked.filter(a => a.startsWith('/listings?')).length, before + 1);
      await page.reload();
      await page.waitForFunction(() => document.querySelectorAll('#results li').length === 2);
      assert.equal(await page.inputValue('select[name="kind"]'), 'homes');
    } finally {
      await context.close();
    }
  });

  test(`${t.path} asks for a place first, says what the form gets wrong, and what the API refuses, in its words`, async () => {
    const { page, context, w } = await open(t.path);
    try {
      assert.equal((await page.locator('#search-status').textContent()).trim(), t.needPlace);
      await page.fill('#city', 'Lisbon');
      await page.fill('#checkIn', '2027-03-12');
      await page.locator('.search-fields button[type="submit"]').click();
      assert.equal((await page.locator('#search-status').textContent()).trim(), t.notPaired);
      assert.equal(w.asked.length, 0);
      await page.fill('#checkIn', '');
      await page.fill('#city', 'Empty');
      await page.locator('.search-fields button[type="submit"]').click();
      await page.waitForFunction(none => document.getElementById('results-title').textContent.trim() === none, t.none);
      await page.fill('#city', 'Nowhere');
      await page.locator('.search-fields button[type="submit"]').click();
      await page.waitForFunction(() => document.getElementById('search-status').classList.contains('error'));
      assert.match(await page.locator('#search-status').textContent(), t.refused);
    } finally {
      await context.close();
    }
  });
}
