// The home page's first screen, in a real browser (Chromium, through Playwright), in both languages: on a desktop window the
// hero is the window under the bar and the whole horizon is in it, the sun and the water included, with no scroll; below it, the
// four ways to open a door fill the sentence's kind, and the venues lead to their search. The API is not reached.
// `yarn test:web`.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

// The web client as `yarn web:build` writes it (web/dist); SITE_ROOT, another build of it.
const SITE = join(process.cwd(), process.env.SITE_ROOT || 'web/dist');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' }; // prettier-ignore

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

/** The page at a window's size, in its final picture (no animation), the API refused. */
async function open(path, viewport) {
  const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.route(/^https:\/\/api\./, route => route.abort());
  await page.goto(origin + path);
  return { page, close: () => context.close() };
}

const WINDOWS = [
  { width: 1288, height: 718 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
];

for (const path of ['/', '/en/']) {
  for (const viewport of WINDOWS) {
    test(`${path} shows the whole horizon without a scroll in a ${viewport.width}×${viewport.height} window`, async () => {
      const { page, close } = await open(path, viewport);
      try {
        const at = await page.evaluate(() => {
          const box = s => document.querySelector(s).getBoundingClientRect();
          return { hero: box('.hero').bottom, sun: box('.hz-sun').bottom, scene: box('.horizon-scene').height };
        });
        assert.ok(at.hero <= viewport.height, `the hero ends at ${at.hero}, below the window's ${viewport.height}`);
        assert.ok(at.sun <= viewport.height, 'the sun is in the window');
        assert.ok(at.scene >= 220, `the scene is ${at.scene}px tall`);
      } finally {
        await close();
      }
    });
  }

  test(`${path} sets the four ways to open a door below the hero, each kind filling the sentence, and the venues to their search`, async () => {
    const { page, close } = await open(path, WINDOWS[0]);
    try {
      const fr = path === '/';
      const order = await page.$$eval('main > section', ss => ss.map(s => s.id || s.className));
      assert.deepEqual(order, fr
        ? ['hero horizon', 'logements', 'prix', 'comment', 'evenements', 'heberger', 'assistant', 'faq', 'app', 'transparence']
        : ['hero horizon', 'homes', 'price', 'how', 'venues', 'host', 'assistant', 'faq', 'app', 'transparency']); // prettier-ignore
      assert.equal(await page.locator('.hp-way').count(), 4);
      // Every way out of the new sections stays in the page's language: no link climbs out of /en/.
      assert.equal(await page.locator('.hp-venues .hp-btn').getAttribute('href'), 'search/?venues=true');
      const hrefs = await page.$$eval('main > section[class^="hp-"] a, #assistant a', as =>
        as.map(a => a.getAttribute('href')),
      );
      assert.deepEqual(
        hrefs.filter(h => h.startsWith('../')),
        [],
      );
      await page.locator('.hp-way[data-kind="hotels"]').click();
      await page.locator('#ask-edit').waitFor({ state: 'visible' });
      assert.equal(await page.locator('#ask-edit').getAttribute('data-blank'), 'place');
      assert.equal(
        await page.locator('[data-blank="kind"]').textContent(),
        fr ? "une chambre d'hôtel" : 'a hotel room',
      );
      assert.equal(new URL(page.url()).pathname, path);
      await page.keyboard.press('Escape');
      await page.locator('.hp-way[data-kind="free"]').click();
      assert.equal(await page.locator('[data-blank="kind"]').textContent(), fr ? 'un accueil gratuit' : 'a free stay');
    } finally {
      await close();
    }
  });
}

for (const path of ['/', '/en/']) {
  test(`${path} sets the hosts' message as a card beside the title on a wide window, and as a pill under the search below`, async () => {
    for (const viewport of [...WINDOWS, { width: 1199, height: 800 }]) {
      const { page, close } = await open(path, viewport);
      try {
        const at = await page.evaluate(() => {
          const box = s => document.querySelector(s).getBoundingClientRect();
          const a = document.querySelector('.hero a.announce');
          return {
            card: getComputedStyle(a).position === 'absolute',
            announce: box('.hero a.announce'),
            others: ['.hero h1', '.hero .lede', '#ask'].map(s => [s, box(s)]),
          };
        });
        const where = `${viewport.width}×${viewport.height}`;
        if (viewport.width >= 1200) {
          assert.ok(at.card, `a card at ${where}`);
          for (const [name, b] of at.others) {
            const apart = at.announce.right <= b.left || b.right <= at.announce.left || at.announce.bottom <= b.top || b.bottom <= at.announce.top; // prettier-ignore
            assert.ok(apart, `the card overlaps ${name} at ${where}`);
          }
        } else {
          assert.ok(!at.card, `a pill at ${where}`);
          assert.ok(at.announce.top >= at.others[2][1].bottom, `the pill is under the search at ${where}`);
        }
      } finally {
        await close();
      }
    }
  });
}

// The ask box is a sentence with blanks: each blank opens its editor, the place leads to the dates, a suggestion fills
// them all, and "On Akoste" opens the search page with the criteria the sentence says; with no place, it asks where.
for (const [path, empty, town, filled, search] of [
  [
    '/',
    'Je cherche un logement où ? quand ? pour 2 voyageurs, à tout prix.',
    'Douarnenez',
    'Je cherche un logement à Douarnenez du 10/07/2027 au 17/07/2027 pour 3 voyageurs, à 150 € max la nuit.',
    { city: 'Douarnenez', checkIn: '2027-07-10', checkOut: '2027-07-17', guests: '3', maxPrice: '150' },
  ],
  [
    '/en/',
    "I'm looking for a place to stay where? when? for 2 guests, at any price.",
    'Lisbon',
    "I'm looking for a place to stay in Lisbon from 10 to 17 Jul for 3 guests, at €150 max a night.",
    { city: 'Lisbon', checkIn: '2027-07-10', checkOut: '2027-07-17', guests: '3', maxPrice: '150' },
  ],
]) {
  test(`${path} asks three questions in tabs: where to sleep, a trip to prepare, what to do (ADR 236)`, async () => {
    const en = path === '/en/';
    const { page, close } = await open(path, { width: 1280, height: 800 });
    try {
      await page.waitForSelector('#ask-trip', { state: 'attached' });
      const names = await page.locator('[role="tab"]').allInnerTexts();
      assert.deepEqual(names, en ? ['Stay', 'Travel', 'Things to do'] : ['Dormir', 'Voyager', 'Que faire']);
      assert.ok(await page.locator('#ask').isVisible(), 'the first question is asked first');
      assert.ok(await page.locator('.hero .wrap > .chips').isVisible());

      // The arrows move along the tabs, as ARIA's tabs do.
      await page.focus('#tab-sleep');
      await page.keyboard.press('ArrowRight');
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'tab-trip');
      assert.equal(await page.getAttribute('#tab-trip', 'aria-selected'), 'true');
      assert.equal(await page.getAttribute('#tab-sleep', 'tabindex'), '-1');
      assert.ok(await page.locator('#ask-trip').isVisible());
      assert.equal(await page.locator('#ask').isVisible(), false);
      assert.equal(
        await page.locator('.hero .wrap > .chips').isVisible(),
        false,
        'the stay’s examples are the first tab’s',
      );

      // A trip said: opens the trips with it filled in.
      await page.fill('#ask-trip input[name="name"]', 'Été');
      await page.fill('#ask-trip input[name="from"]', '2027-08-01');
      await page.fill('#ask-trip input[name="to"]', '2027-08-08');
      // Where the person is sent is what is read: signed out, that page sends on to sign in.
      const toTrips = page.waitForRequest(r => /\/trips\/\?/.test(r.url()));
      await page.click('#ask-trip button[type="submit"]');
      const trip = new URL((await toTrips).url());
      assert.equal(trip.pathname, `${path}trips/`);
      assert.deepEqual(Object.fromEntries(trip.searchParams), { name: 'Été', from: '2027-08-01', to: '2027-08-08' });

      // What to do: an example fills the place and the coming Saturday, and opens the calendar's finder with them.
      await page.goto(origin + path);
      await page.click('#tab-do');
      await page.locator('#panel-do .tab-chip').first().click();
      assert.equal(await page.inputValue('#ask-do input[name="place"]'), 'Arles');
      // The day as the form sends it (a French field shows it in figures, api.js).
      const day = await page.$eval('#ask-do input[name="day"]', input => input.value);
      assert.equal(new Date(`${day}T12:00:00Z`).getUTCDay(), 6, `${day} is a Saturday`);
      const toCalendar = page.waitForRequest(r => /\/calendar\/\?/.test(r.url()));
      await page.keyboard.press('Enter');
      const outing = new URL((await toCalendar).url());
      assert.equal(outing.pathname, `${path}calendar/`);
      assert.deepEqual(Object.fromEntries(outing.searchParams), { place: 'Arles', day });
    } finally {
      await close();
    }
  });

  test(`${path} asks with a sentence whose blanks the person fills, then opens the search with them`, async () => {
    const { page, close } = await open(path, { width: 1280, height: 860 });
    try {
      const said = async () =>
        (await page.locator('#ask-sentence').innerText())
          .replace(/\s+/g, ' ')
          .replace(/ ([,.])/g, '$1')
          .trim();
      assert.equal(await said(), empty);
      // With no place, Akoste asks where before searching.
      await page.click('#ask-go');
      await page.click('[data-dest="akoste"]');
      assert.ok(await page.locator('#ask-edit input[name="place"]').isVisible(), 'the place is asked first');
      await page.fill('#ask-edit input[name="place"]', town);
      await page.press('#ask-edit input[name="place"]', 'Enter');
      // The place leads to the dates.
      await page.fill('#ask-edit input[name="checkIn"]', '2027-07-10');
      await page.fill('#ask-edit input[name="checkOut"]', '2027-07-17');
      await page.press('#ask-edit input[name="checkOut"]', 'Enter');
      await page.click('[data-blank="guests"]');
      await page.fill('#ask-edit input[name="guests"]', '3');
      await page.press('#ask-edit input[name="guests"]', 'Enter');
      await page.click('[data-blank="budget"]');
      await page.fill('#ask-edit input[name="budget"]', '150');
      await page.press('#ask-edit input[name="budget"]', 'Enter');
      assert.equal(await said(), filled);
      await page.click('#ask-go');
      await page.click('[data-dest="akoste"]');
      await page.waitForURL(/\/search\/\?/);
      const asked = new URL(page.url()).searchParams;
      for (const [k, v] of Object.entries(search)) assert.equal(asked.get(k), v, k);
      // Back on the page, the sentence is the one the person left; a suggestion fills it again, without searching.
      await page.goBack();
      assert.equal(await said(), filled);
      await page.locator('.chips .chip').first().click();
      assert.ok(!page.url().includes('search'), 'a suggestion fills the sentence, it does not search');
      assert.match(await said(), path === '/' ? /à Lisbonne/ : /in Lisbon/);
    } finally {
      await close();
    }
  });
}

for (const [path, chip, place, dates] of [
  ['/', 'Annecy', "à 50 km autour d'Annecy", 'en juillet (4 nuits)'],
  ['/en/', 'Annecy', 'within 50 km of Annecy', 'in July (4 nights)'],
]) {
  test(`${path} suggests a flexible place and flexible dates, and opens the search with a radius and a period`, async () => {
    const { page, close } = await open(path, { width: 1280, height: 860 });
    try {
      await page.route(/^https:\/\/photon\./, route => route.abort());
      await page.locator('.chips .chip', { hasText: chip }).click();
      const said = (await page.locator('#ask-sentence').innerText()).replace(/\s+/g, ' ');
      assert.ok(said.includes(place), said);
      assert.ok(said.includes(dates), said);
      await page.click('#ask-go');
      await page.click('[data-dest="akoste"]');
      await page.waitForURL(/\/search\/\?/);
      const asked = new URL(page.url()).searchParams;
      assert.equal(asked.get('city'), 'Annecy');
      assert.equal(asked.get('radius'), '50');
      assert.equal(asked.get('nights'), '4');
      assert.match(asked.get('from'), /^\d{4}-07-01$/);
      assert.match(asked.get('to'), /^\d{4}-08-01$/);
      // The search page says the same request with the same sentence: the radius, and the month as a period of 4 nights.
      await page.locator('#ask-sentence [data-blank="dates"].loose').waitFor({ state: 'attached' });
      const there = (await page.locator('#ask-sentence').textContent()).replace(/\s+/g, ' ');
      assert.ok(there.includes(place), there);
      assert.match(
        there,
        path === '/'
          ? /entre le 01\/07\/\d{4} et le 01\/08\/\d{4} \(4 nuits\)/
          : /between 1 Jul and 1 Aug \(4 nights\)/,
      );
    } finally {
      await close();
    }
  });
}
