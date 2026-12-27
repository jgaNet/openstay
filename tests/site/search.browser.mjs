// The search page, in a real browser (Chromium, through Playwright): in both languages, on a phone and on a desktop, in the light
// and the dark scheme — a search read from the page's address and from the form, the homes and the hotels' rooms with each
// home's total for the stay, the filters and the order sent to the API, the address kept for going back, a search the form
// can tell is wrong said in the page's words before anything is asked, a refusal of the API said too, the place asked
// first — with axe's WCAG 2.2 AA rules. The API is a fake answered here: nothing outside is reached.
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

const HOMES = [
  { id: 'l-1', title: 'Flat by the river', city: 'Lisbon', capacity: 4, nightlyPrice: 12000, currency: 'EUR', free: false, example: false, verified: true, photos: [], location: { latitude: 38.71, longitude: -9.14 }, rating: { overall: 4.8, count: 12 } }, // prettier-ignore
  { id: 'l-2', title: 'Room with a view', city: 'Lisbon', capacity: 2, nightlyPrice: 6000, currency: 'EUR', free: false, example: false, verified: false, photos: [], location: { latitude: 38.72, longitude: -9.13 }, rating: null }, // prettier-ignore
];
const PORTO = [
  { id: 'l-3', title: 'House by the Douro', city: 'Porto', capacity: 4, nightlyPrice: 9000, currency: 'EUR', free: false, example: false, verified: false, photos: [], location: { latitude: 41.14, longitude: -8.61 }, rating: null }, // prettier-ignore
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
    // Around a town: the 20 km area finds nothing, the area widened to 40 km finds the homes.
    if (u.searchParams.get('south'))
      return {
        status: 200,
        data: Number(u.searchParams.get('north')) - Number(u.searchParams.get('south')) < 0.5 ? [] : HOMES,
      };
    // A journey by road with no road service: the minutes estimated, what to check, the way on Google Maps; a way anywhere else
    // is never linked.
    if (u.searchParams.get('travelFrom') && u.searchParams.get('travelMode') !== 'transit')
      return {
        status: 200,
        data: HOMES.map((home, i) => ({
          ...home,
          travelMinutes: 20 + i,
          travelEstimated: true,
          travelAdvice: i === 0 ? ['Mountains'] : [],
          travelDirections:
            i === 0
              ? 'https://www.google.com/maps/dir/?api=1&origin=45.76400,4.83570&destination=45.80,4.90&travelmode=bicycling'
              : 'https://evil.example/maps/dir/',
        })),
      };
    if (u.searchParams.get('city') === 'Nowhere') return { status: 400, data: { message: 'A search names a city' } };
    if (u.searchParams.get('city') === 'Porto') return { status: 200, data: PORTO };
    return { status: 200, data: u.searchParams.get('city') === 'Empty' ? [] : HOMES };
  }
  if (path === '/room-types' && u.searchParams.get('south')) return { status: 200, data: [] };
  // As the API: a hotel's rooms are searched for nights, and a search without them is refused.
  if (path === '/room-types' && !(u.searchParams.get('from') && u.searchParams.get('to')))
    return { status: 400, data: { error: 'InvalidNights', message: 'The nights run from a day to a later one' } };
  if (path === '/room-types') return { status: 200, data: u.searchParams.get('city') === 'Empty' ? [] : ROOMS };
  // The nights of a period: every night free, but the second home's second night taken.
  const calendar = /^\/listings\/([^/]+)\/calendar$/.exec(path);
  if (calendar) {
    const nights = [];
    for (let day = u.searchParams.get('from'); day < u.searchParams.get('to');) {
      nights.push({ date: day, available: !(calendar[1] === 'l-2' && nights.length === 1) });
      const next = new Date(`${day}T00:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      day = next.toISOString().slice(0, 10);
    }
    return { status: 200, data: nights };
  }
  const price = /^\/listings\/([^/]+)\/price$/.exec(path);
  if (price) {
    const home = [...HOMES, ...PORTO].find(h => h.id === price[1]);
    const nights = (Date.parse(u.searchParams.get('checkOut')) - Date.parse(u.searchParams.get('checkIn'))) / 86400000;
    return { status: 200, data: { total: home.nightlyPrice * nights + 3000, nights, currency: 'EUR' } };
  }
  return { status: 404, data: { error: 'NotFound' } };
}

// The towns the fake Photon knows: Lyon, and a Lyons that is not it.
const TOWNS = [
  { name: 'Lyon', state: 'Auvergne-Rhône-Alpes', country: 'France', at: [4.8357, 45.764] },
  { name: 'Lyons', state: 'Colorado', country: 'United States', at: [-105.2705, 40.2247] },
];

async function open(path, { device = DESKTOP, colorScheme = 'light' } = {}) {
  const w = { asked: [], geocoded: [], suggested: [] };
  const context = await browser.newContext({ ...device, colorScheme });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const request = route.request();
    const url = request.url();
    // Photon (komoot), faked: the towns whose name starts like the text asked. A town's point is asked for one town (two
    // features), the suggestions for several.
    if (url.startsWith('https://photon.komoot.io/')) {
      const params = new URL(url).searchParams;
      const q = params.get('q');
      (params.get('limit') === '2' ? w.geocoded : w.suggested).push(q);
      const features = TOWNS.filter(town => town.name.toLowerCase().startsWith(q.toLowerCase())).map(town => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: town.at },
        properties: { osm_key: 'place', osm_value: 'city', name: town.name, state: town.state, country: town.country },
      }));
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ type: 'FeatureCollection', features }),
      });
    }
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
  { path: '/search/', lang: 'fr', h1: 'Rechercher un séjour', found: '3 résultats à Lisbonne', city: 'Lisbonne', total: /270\s€ pour 2 nuits, tout compris/, none: 'Aucun logement libre à Empty', needPlace: 'Indiquez une ville, un département ou une région pour lancer la recherche.', notPaired: "Indiquez la date d'arrivée et la date de départ, ou aucune des deux.", refused: /refusée\u00A0: A search names a city/, submit: 'Rechercher' }, // prettier-ignore
  { path: '/en/search/', lang: 'en', h1: 'Search for a stay', found: '3 results in Lisbon', city: 'Lisbon', total: /€270 for 2 nights, all in/, none: 'No place free in Empty', needPlace: 'Enter a town, a department or a region to search.', notPaired: 'Give both the check-in and the check-out date, or neither.', refused: /refused: A search names a city/, submit: 'Search' }, // prettier-ignore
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
          // A French page shows the day in figures, whatever the browser's language (ADR 185); its value stays the calendar day.
          assert.equal(await page.inputValue('#checkIn'), t.path.startsWith('/en/') ? '2027-03-12' : '12/03/2027');
          assert.equal(await page.locator('#checkIn').evaluate(input => input.value), '2027-03-12');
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

  test(`${t.path} sends the quick filters to the API (instant booking, flexible cancellation, verified, a lowest rating), and keeps them`, async () => {
    const { page, context, w } = await open(`${t.path}?city=Lisbonne&guests=2`);
    try {
      await page.waitForFunction(() => document.querySelectorAll('#results li').length > 0);
      await page.locator('.search-filters summary').click();
      for (const name of ['instant', 'flexibleCancellation', 'verified'])
        await page.locator('label.chip-pick', { has: page.locator(`input[name="${name}"]`) }).click();
      await page.selectOption('#minRating', '4.5');
      w.asked.length = 0;
      await page.locator('.search-fields button[type="submit"]').click();
      await page.waitForFunction(() => /minRating=4\.5/.test(location.search));
      await page.waitForFunction(() => document.querySelectorAll('#results li').length > 0);
      const search = new URLSearchParams(w.asked.find(a => a.startsWith('/listings?')).split('?')[1]);
      assert.equal(search.get('instant'), 'true');
      assert.equal(search.get('cancellation'), 'flexible');
      assert.equal(search.get('verified'), 'true');
      assert.equal(search.get('minRating'), '4.5');
      assert.ok(!w.asked.some(a => a.startsWith('/room-types')), "a hotel's rooms answer none of the quick filters");
      assert.equal((await page.locator('#filters-count').textContent()).trim(), '(4)');
      // Read back from the address, the form shows them as chosen.
      await page.reload();
      await page.waitForFunction(() => document.querySelectorAll('#results li').length > 0);
      assert.equal(await page.isChecked('input[name="instant"]'), true);
      assert.equal(await page.isChecked('input[name="flexibleCancellation"]'), true);
      assert.equal(await page.isChecked('input[name="verified"]'), true);
      assert.equal(await page.inputValue('#minRating'), '4.5');
      assert.deepEqual(await axe(page), []);
    } finally {
      await context.close();
    }
  });

  test(`${t.path} sends the deals and the language of the listing to the API, and keeps them`, async () => {
    const { page, context, w } = await open(`${t.path}?city=Lisbonne&guests=2&checkIn=2027-03-12&checkOut=2027-03-19`);
    try {
      await page.waitForFunction(() => document.querySelectorAll('#results li').length > 0);
      await page.locator('.search-filters summary').click();
      await page.locator('label.chip-pick', { has: page.locator('input[name="deals"]') }).click();
      await page.selectOption('#writtenIn', 'en');
      w.asked.length = 0;
      await page.locator('.search-fields button[type="submit"]').click();
      await page.waitForFunction(() => /writtenIn=en/.test(location.search));
      await page.waitForFunction(() => document.querySelectorAll('#results li').length > 0);
      const search = new URLSearchParams(w.asked.find(a => a.startsWith('/listings?')).split('?')[1]);
      assert.equal(search.get('deals'), 'true');
      assert.equal(search.get('writtenIn'), 'en');
      assert.ok(!w.asked.some(a => a.startsWith('/room-types')), "a hotel's rooms answer neither");
      await page.reload();
      await page.waitForFunction(() => document.querySelectorAll('#results li').length > 0);
      assert.equal(await page.isChecked('input[name="deals"]'), true);
      assert.equal(await page.inputValue('#writtenIn'), 'en');
      assert.deepEqual(await axe(page), []);
    } finally {
      await context.close();
    }
  });

  test(`${t.path} asks the API for the nearest first around a town, and keeps a city alone in its order`, async () => {
    const { page, context, w } = await open(`${t.path}?city=Lyon&radius=20&guests=2&sort=distance`);
    try {
      await page.waitForFunction(() => document.querySelectorAll('#results li').length > 0);
      assert.ok(w.asked.some(a => a.startsWith('/listings?') && a.includes('sort=distance')));
      assert.equal(await page.inputValue('select[name="sort"]'), 'distance');
    } finally {
      await context.close();
    }
    const alone = await open(`${t.path}?city=Lisbonne&sort=distance`);
    try {
      await alone.page.waitForFunction(() => document.querySelectorAll('#results li').length > 0);
      assert.ok(!alone.w.asked.some(a => a.includes('sort=distance')), 'a city alone has no centre to measure from');
    } finally {
      await alone.context.close();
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

// ---- A flexible place (a radius around a town) and flexible dates (a period and its nights). ----
const FLEX = [
  { path: '/search/', around: 'à 40 km autour de Lyon', widened: 'Rien à 20 km : recherche élargie à 40 km.', notFound: /Nous n'avons pas trouvé « Atlantis »/, toggle: 'Mes dates sont flexibles', nightsNeeded: 'Indiquez le nombre de nuits, de 1 à 30.', freeDates: 'Dates libres' }, // prettier-ignore
  { path: '/en/search/', around: 'within 40 km of Lyon', widened: 'Nothing within 20 km: search widened to 40 km.', notFound: /We could not find “Atlantis”/, toggle: 'My dates are flexible', nightsNeeded: 'Say the number of nights, from 1 to 30.', freeDates: 'Free dates' }, // prettier-ignore
];
const PERIOD = 'city=Lisbon&from=2027-07-01&to=2027-07-08&nights=3&guests=2';

for (const t of FLEX) {
  test(`${t.path} searches around a town, widens the radius when nothing is found and says how far`, async () => {
    const { page, context, w, errors } = await open(`${t.path}?city=Lyon&radius=20&guests=2`);
    try {
      await page.waitForFunction(() => document.querySelectorAll('#results li').length === 2);
      assert.match((await page.locator('#results-title').textContent()).replace(/\s/g, ' '), new RegExp(t.around));
      assert.match((await page.locator('#search-status').textContent()).replace(/\s/g, ' '), new RegExp(t.widened));
      assert.deepEqual(w.geocoded, ['Lyon']);
      const areas = w.asked
        .filter(a => a.startsWith('/listings?'))
        .map(a => new URLSearchParams(a.split('?')[1]))
        .map(p => Math.round((Number(p.get('north')) - Number(p.get('south'))) * 111.195));
      assert.deepEqual(areas, [40, 80], 'the 20 km area, then the 40 km one, each side of the point');
      assert.equal(await page.inputValue('#radius'), '20');
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`${t.path} searches within a journey from a town: its point, the minutes and the mode, and no hotel rooms`, async () => {
    const { page, context, w, errors } = await open(`${t.path}?city=Lyon&travel=cycling-30&guests=2`);
    try {
      await page.waitForFunction(() => document.querySelector('#results-title')?.textContent.includes('30'));
      assert.deepEqual(w.geocoded, ['Lyon']);
      const search = new URLSearchParams(w.asked.find(a => a.startsWith('/listings?')).split('?')[1]);
      assert.match(search.get('travelFrom'), /^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/);
      assert.equal(search.get('travelMinutes'), '30');
      assert.equal(search.get('travelMode'), 'cycling');
      assert.equal(search.get('city'), null, 'the journey says where, not the city');
      assert.ok(!w.asked.some(a => a.startsWith('/room-types')), 'a journey is timed for the homes alone');
      assert.equal(await page.inputValue('#radius'), 'cycling-30');
      // Estimated: about so many minutes, what to check on the way, the Google Maps way, and a word on how it was estimated.
      const first = page.locator('#results > li').first();
      assert.match(await first.textContent(), t.path.startsWith('/en/') ? /about 20 min/ : /environ 20 min/);
      assert.match(
        await first.locator('.journey-note').textContent(),
        t.path.startsWith('/en/') ? /Mountain roads/ : /Routes de montagne/,
      );
      assert.equal(
        await first.locator('.journey-note a').getAttribute('href'),
        'https://www.google.com/maps/dir/?api=1&origin=45.76400,4.83570&destination=45.80,4.90&travelmode=bicycling',
      );
      assert.equal(
        await page.locator('#results > li').nth(1).locator('.journey-note').count(),
        0,
        'only Google Maps is linked',
      );
      assert.match(await page.locator('#search-status').textContent(), /Google Maps/);
      await page.selectOption('#radius', 'transit-120');
      await page.locator('.search-fields button[type="submit"]').click();
      await page.waitForFunction(() => /travel=transit-120/.test(location.search));
      await page.waitForFunction(() => document.querySelector('#results-title')?.textContent.includes('120'));
      const byTrain = new URLSearchParams(
        w.asked
          .filter(a => a.startsWith('/listings?'))
          .at(-1)
          .split('?')[1],
      );
      assert.equal(byTrain.get('travelMode'), 'transit');
      assert.equal(byTrain.get('travelMinutes'), '120');
      assert.match(await page.locator('#search-status').textContent(), /SNCF.*ODbL/, 'the timetable is credited');
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`${t.path} says so when the town is not on the map, and asks the API nothing`, async () => {
    const { page, context, w } = await open(`${t.path}?city=Atlantis&radius=50`);
    try {
      await page.locator('#search-status.error').waitFor();
      assert.match((await page.locator('#search-status').textContent()).replace(/\s/g, ' '), t.notFound);
      assert.ok(!w.asked.some(a => a.startsWith('/listings')));
    } finally {
      await context.close();
    }
  });

  test(`${t.path} finds the free stays of a period, each priced, each a link to the home on those dates`, async () => {
    const { page, context, w, errors } = await open(`${t.path}?${PERIOD}`);
    try {
      await page.waitForFunction(() => document.querySelectorAll('#results .windows li').length === 3);
      assert.equal(await page.isChecked('#flexible'), true);
      assert.equal(await page.isVisible('#nights'), true);
      assert.equal(await page.isVisible('#checkIn'), false);
      const [first, second] = await page.locator('#results > li').all();
      const links = async card => card.locator('.windows a').evaluateAll(as => as.map(a => new URL(a.href).search));
      assert.deepEqual(await links(first), ['?checkIn=2027-07-01&checkOut=2027-07-04&guests=2', '?checkIn=2027-07-04&checkOut=2027-07-07&guests=2']); // prettier-ignore
      // The second home's second night is taken: its first run of three free nights starts on the third.
      assert.deepEqual(await links(second), ['?checkIn=2027-07-03&checkOut=2027-07-06&guests=2']);
      assert.match((await first.locator('.windows a').first().textContent()).replace(/\s/g, ' '), /390 €|€390/);
      assert.equal(await first.locator('.windows').getAttribute('aria-label'), t.freeDates);
      assert.ok(!w.asked.some(a => a.startsWith('/room-types')), 'the hotels’ rooms are not searched on a period');
      const search = new URLSearchParams(w.asked.find(a => a.startsWith('/listings?')).split('?')[1]);
      assert.equal(search.get('checkIn'), null, 'the homes are searched without dates');
      await fits(page);
      assert.deepEqual(await axe(page), []);
      assert.deepEqual(errors, []);
      await shot(page, `search-flexible-${t.path.includes('/en/') ? 'en' : 'fr'}`);
    } finally {
      await context.close();
    }
  });

  test(`${t.path} turns the dates flexible from the form, and says what is missing before asking`, async () => {
    const { page, context } = await open(`${t.path}?city=Lisbon`, { device: PHONE });
    try {
      // On a phone the form of a search already asked is folded into one line: touching it opens it.
      await page.locator('#search-summary').click();
      await page.locator('label.flexible-toggle').click();
      assert.equal(await page.isVisible('#from'), true);
      await page.fill('#from', '2027-07-01');
      await page.fill('#to', '2027-07-08');
      await page.locator('.search-fields button[type="submit"]').click();
      assert.equal((await page.locator('#search-status').textContent()).trim(), t.nightsNeeded);
      await page.fill('#nights', '3');
      await page.locator('.search-fields button[type="submit"]').click();
      await page.waitForFunction(() => /nights=3/.test(location.search));
      await page.waitForFunction(() => document.querySelectorAll('#results .windows li').length === 3);
      await fits(page);
      assert.deepEqual(await axe(page), []);
    } finally {
      await context.close();
    }
  });
}

for (const t of [
  { path: '/search/', summary: 'Lisbon · 12 mars – 14 mars · 2 voyageurs', edit: 'Modifier' },
  { path: '/en/search/', summary: 'Lisbon · 12 Mar – 14 Mar · 2 guests', edit: 'Change' },
]) {
  test(`${t.path} folds the form of a search into one line on a phone, the results first, and opens it again`, async () => {
    const { page, context } = await open(`${t.path}?city=Lisbon&checkIn=2027-03-12&checkOut=2027-03-14&guests=2`, {
      device: PHONE,
    });
    try {
      await page.waitForFunction(() => document.querySelectorAll('#results li').length > 0);
      assert.equal(await page.isVisible('#search-form'), false);
      assert.equal((await page.textContent('#search-summary .what')).trim(), t.summary);
      assert.equal((await page.textContent('#search-summary .edit')).trim(), t.edit);
      assert.equal(await page.getAttribute('#search-summary', 'aria-expanded'), 'false');
      // A home is a row, its picture beside its words, not a picture a screen high.
      const [cover, card] = await page.$$eval('#results li:first-child', ([li]) => [
        li.querySelector('.cover').getBoundingClientRect().height,
        li.querySelector('.card').getBoundingClientRect().height,
      ]);
      assert.ok(cover <= 120 && card < 200, `cover ${cover}px, card ${card}px`);
      await page.click('#search-summary');
      assert.equal(await page.isVisible('#search-form'), true);
      assert.equal(await page.getAttribute('#search-summary', 'aria-expanded'), 'true');
      await page.locator('.search-fields button[type="submit"]').click();
      await page.waitForFunction(() => getComputedStyle(document.querySelector('#search-form')).display === 'none');
      assert.deepEqual(await axe(page), []);
    } finally {
      await context.close();
    }
  });

  test(`${t.path} keeps its form open on a desktop, with no line in its place`, async () => {
    const { page, context } = await open(`${t.path}?city=Lisbon&checkIn=2027-03-12&checkOut=2027-03-14&guests=2`);
    try {
      await page.waitForFunction(() => document.querySelectorAll('#results li').length > 0);
      assert.equal(await page.isVisible('#search-form'), true);
      assert.equal(await page.isVisible('#search-summary'), false);
    } finally {
      await context.close();
    }
  });
}

for (const t of [
  { path: '/search/', addDates: /les chambres d'hôtel/ },
  { path: '/en/search/', addDates: /the hotel rooms/ },
]) {
  test(`${t.path} asks for no hotel rooms without dates, and says to add them`, async () => {
    const { page, context, w, errors } = await open(`${t.path}?city=Lisbon&guests=2`);
    try {
      await page.waitForFunction(() => document.querySelectorAll('#results li').length > 0);
      assert.ok(!w.asked.some(a => a.startsWith('/room-types')), 'no nights, no search of rooms');
      assert.match(await page.locator('#search-status').textContent(), t.addDates);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}

for (const t of [
  { path: '/search/', title: '4 résultats à Lisbonne, Porto', notFound: /Nous n'avons pas trouvé « Atlantis »/ },
  { path: '/en/search/', title: '4 results in Lisbon, Porto', notFound: /We could not find “Atlantis”/ },
]) {
  test(`${t.path} searches several towns at once, one result from each in turn, each once`, async () => {
    // The rooms of a hotel are searched for nights (GET /room-types requires them): the stay has its dates.
    const { page, context, w, errors } = await open(
      `${t.path}?city=Lisbon,%20Porto&checkIn=2027-03-12&checkOut=2027-03-14&guests=2`,
    );
    try {
      await page.waitForFunction(() => document.querySelectorAll('#results li').length === 4);
      assert.equal((await page.locator('#results-title').textContent()).trim(), t.title);
      assert.deepEqual(await cardTitles(page), ['Flat by the river', 'House by the Douro', 'Room with a view', 'Double room']); // prettier-ignore
      const cities = w.asked
        .filter(a => a.startsWith('/listings?'))
        .map(a => new URLSearchParams(a.split('?')[1]).get('city'));
      assert.deepEqual(cities, ['Lisbon', 'Porto']);
      assert.equal(await page.inputValue('#city'), 'Lisbon, Porto');
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`${t.path} searches around several towns, says which one is not on the map, and widens them together`, async () => {
    const { page, context, w } = await open(`${t.path}?city=Lyon,Atlantis&radius=20`);
    try {
      await page.waitForFunction(() => document.querySelectorAll('#results li').length === 2);
      const said = (await page.locator('#search-status').textContent()).replace(/\s/g, ' ');
      assert.match(said, t.notFound);
      assert.match(said, /40 km/);
      assert.deepEqual(w.geocoded.sort(), ['Atlantis', 'Lyon']);
    } finally {
      await context.close();
    }
  });
}

for (const t of [
  { path: '/search/', label: 'Lieux proposés', around: 'à 20 km autour de Lyon' },
  { path: '/en/search/', label: 'Suggested places', around: 'within 20 km of Lyon' },
]) {
  test(`${t.path} suggests the towns of the world as one types, picked with the keyboard, and searches around the one picked`, async () => {
    const { page, context, w, errors } = await open(`${t.path}?guests=2`);
    try {
      await page.locator('#city').fill('Lisbon, Ly');
      await page.locator('#city-suggestions li').nth(1).waitFor();
      assert.equal(await page.getAttribute('#city', 'aria-expanded'), 'true');
      assert.equal(await page.getAttribute('#city-suggestions', 'aria-label'), t.label);
      assert.deepEqual(await page.locator('#city-suggestions li').allTextContents(), ['Lyon, Auvergne-Rhône-Alpes, France', 'Lyons, Colorado, United States']); // prettier-ignore
      assert.deepEqual(w.suggested, ['Ly'], 'only the town being typed is asked, once the typing pauses');
      assert.deepEqual(await axe(page), []);
      await shot(page, `search-suggestions-${t.path.includes('/en/') ? 'en' : 'fr'}`);
      await page.keyboard.press('ArrowDown');
      assert.equal(await page.getAttribute('#city', 'aria-activedescendant'), 'city-option-0');
      await page.keyboard.press('Enter');
      assert.equal(await page.inputValue('#city'), 'Lisbon, Lyon');
      assert.equal(await page.isVisible('#city-suggestions'), false);
      assert.equal(await page.getAttribute('#city', 'aria-expanded'), 'false');

      await page.locator('#city').fill('Lyon');
      await page.locator('#city-suggestions li').first().waitFor();
      await page.locator('#city-suggestions li').first().click();
      await page.selectOption('#radius', '20');
      await page.locator('.search-fields button[type="submit"]').click();
      await page.waitForFunction(() => document.querySelectorAll('#results li').length === 2);
      assert.match(
        (await page.locator('#results-title').textContent()).replace(/\s/g, ' '),
        new RegExp(t.around.replace('20', '40')),
      );
      assert.deepEqual(w.geocoded, [], 'the point of a town picked is the one suggested, not asked again');
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`${t.path} closes the suggestions with Escape, and suggests nothing for one letter`, async () => {
    const { page, context, w } = await open(`${t.path}?guests=2`);
    try {
      await page.locator('#city').fill('L');
      await page.waitForTimeout(400);
      assert.deepEqual(w.suggested, []);
      await page.locator('#city').fill('Lyo');
      await page.locator('#city-suggestions li').first().waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await page.isVisible('#city-suggestions'), false);
      assert.equal(await page.inputValue('#city'), 'Lyo');
    } finally {
      await context.close();
    }
  });
}

for (const t of [
  { path: '/search/', region: 'Bretagne', title: '2 résultats en Bretagne' },
  { path: '/en/search/', region: 'Brittany', title: '2 results in Brittany' },
]) {
  test(`${t.path} finds the free weeks of a month in a region by its code, as the home page's Brittany example asks, and says the region`, async () => {
    const { page, context, w, errors } = await open(
      `${t.path}?region=${t.region}&from=2027-07-01&to=2027-08-01&nights=7&guests=5&pets=true&kind=homes`,
    );
    try {
      await page.waitForFunction(() => document.querySelectorAll('#results .windows li').length > 0);
      assert.equal(await page.isChecked('#flexible'), true);
      assert.equal((await page.locator('#results-title').textContent()).replace(/\s/g, ' ').trim(), t.title);
      assert.equal(await page.inputValue('#city'), t.region, 'the region is the destination');
      assert.equal(await page.isVisible('#area-note'), false, 'a region is not the map’s zone');
      const search = new URLSearchParams(w.asked.find(a => a.startsWith('/listings?')).split('?')[1]);
      assert.equal(
        search.get('region'),
        'FR-BRE',
        "a region of France is searched by its code: its listings' postal codes",
      );
      assert.equal(search.get('south'), null);
      assert.equal(search.get('pets'), 'true');
      assert.equal(search.get('checkIn'), null);
      assert.deepEqual(w.geocoded, [], 'a region is no town to find');
      assert.ok(!w.asked.some(a => a.startsWith('/room-types')), 'a hotel has no postal code yet');
      assert.deepEqual(errors, []);
      // Searched again from the form, the region stays a region: its area, its name.
      await page.fill('#nights', '5');
      await page.locator('.search-fields button[type="submit"]').click();
      await page.waitForFunction(() => /nights=5/.test(location.search));
      const again = new URL(page.url()).searchParams;
      assert.equal(again.get('region'), t.region);
      assert.equal(again.get('south'), null);
      assert.equal(again.get('city'), null);
      await page.waitForFunction(() => document.querySelectorAll('#results .windows li').length > 0);
      await shot(page, `search-region-flexible-${t.path.includes('/en/') ? 'en' : 'fr'}`);
    } finally {
      await context.close();
    }
  });
}

for (const t of [
  { path: '/search/', title: /dans le département Finistère \(29\)/ },
  { path: '/en/search/', title: /in Finistère \(29\)/ },
]) {
  test(`${t.path} suggests a département as one types its name, and searches it by its code`, async () => {
    const { page, context, w, errors } = await open(`${t.path}?guests=2`);
    try {
      await page.locator('#city').fill('Finist');
      await page.locator('#city-suggestions li').first().waitFor();
      assert.equal(await page.locator('#city-suggestions li').first().textContent(), 'Finistère (29)');
      await page.locator('#city-suggestions li').first().click();
      assert.equal(await page.inputValue('#city'), 'Finistère (29)');
      await page.locator('.search-fields button[type="submit"]').click();
      await page.waitForFunction(() => /region=/.test(location.search));
      // The title says « Recherche en cours… » until the listings are in: wait for the search's own title.
      await page.waitForFunction(
        source =>
          new RegExp(source).test((document.querySelector('#results-title')?.textContent || '').replace(/\s/g, ' ')),
        t.title.source,
      );
      const search = new URLSearchParams(w.asked.findLast(a => a.startsWith('/listings?')).split('?')[1]);
      assert.equal(search.get('region'), 'FR-29', "a département is searched by its code: its listings' postal codes");
      assert.equal(search.get('south'), null);
      assert.match((await page.locator('#results-title').textContent()).replace(/\s/g, ' '), t.title);
      assert.deepEqual(w.geocoded, [], 'a département is no town to find');
      assert.deepEqual(errors, []);

      // Typed by its number, it is the same département.
      w.asked.length = 0;
      await page.goto(page.url().replace(/region=[^&]*/, 'region=29'));
      await page.waitForFunction(() => document.querySelector('#results-title')?.textContent.trim());
      assert.equal(await page.inputValue('#city'), 'Finistère (29)');
      const again = new URLSearchParams(w.asked.findLast(a => a.startsWith('/listings?')).split('?')[1]);
      assert.equal(again.get('region'), 'FR-29');
    } finally {
      await context.close();
    }
  });
}

test('/search/ searches a region that is no region of France (the Alps) by its area, and says its name', async () => {
  const { page, context, w } = await open('/search/?south=44&west=5.5&north=46.5&east=7.8&region=Alpes&guests=2');
  try {
    await page.waitForFunction(() => document.querySelectorAll('#results li').length > 0);
    const search = new URLSearchParams(w.asked.find(a => a.startsWith('/listings?')).split('?')[1]);
    assert.equal(search.get('south'), '44');
    assert.equal(search.get('region'), null);
    assert.match((await page.locator('#results-title').textContent()).replace(/\s/g, ' '), /dans les Alpes/);
  } finally {
    await context.close();
  }
});
