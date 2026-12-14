// The home page's first screen, in a real browser (Chromium, through Playwright), in both languages: on a desktop window the
// hero is the window under the bar and the whole horizon is in it, the sun and the water included, with no scroll; the kinds
// of stay are above the results' title, not in the hero. The API is not reached.
// `yarn test:site`.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const SITE = join(process.cwd(), 'site');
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

  test(`${path} sets the kinds of stay above the results' title, not in the hero`, async () => {
    const { page, close } = await open(path, WINDOWS[0]);
    try {
      const placed = await page.evaluate(() => {
        const cats = document.querySelector('.cats');
        const head = document.querySelector('.sec-head');
        return {
          inHero: !!cats.closest('.hero'),
          before:
            cats.parentElement === head.parentElement &&
            !!(cats.compareDocumentPosition(head) & Node.DOCUMENT_POSITION_FOLLOWING),
        };
      });
      assert.equal(placed.inHero, false);
      assert.equal(placed.before, true);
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

// The ask box on Akoste: what the sentence says is shown as chips, a chip corrects or removes a criterion, and the search
// page opens with the criteria the chips say. The suggestions are read, not sent.
for (const [path, sentence, chipsRead, chipsAfter, search] of [
  [
    '/',
    'Une maison à Douarnenez pour 4, du 10 au 17 juillet, moins de 150 €, avec le chien',
    ['Douarnenez', '10–17 juil. · 7 nuits', '4 voyageurs', '150 € max la nuit', 'Animaux acceptés'],
    ['Douarnenez', '10–17 juil. · 7 nuits', '3 voyageurs', '150 € max la nuit'],
    { city: 'Douarnenez', guests: '3', maxPrice: '150', pets: null },
  ],
  [
    '/en/',
    'A flat in Lisbon from the 10th to the 17th of July for 4, under €120 a night, with my dog',
    ['Lisbon', '10–17 Jul · 7 nights', '4 guests', '€120 max a night', 'Pets welcome'],
    ['Lisbon', '10–17 Jul · 7 nights', '3 guests', '€120 max a night'],
    { city: 'Lisbon', guests: '3', maxPrice: '120', pets: null },
  ],
]) {
  test(`${path} reads the sentence as chips the person corrects, then opens the search with them`, async () => {
    const { page, close } = await open(path, { width: 1280, height: 860 });
    try {
      const chips = () => page.locator('#ask-chips > li > :first-child').allTextContents();
      const clean = list => list.map(t => t.replace(/[\u00a0\u202f]/g, ' '));
      assert.ok(await page.locator('#ask-read').isHidden(), 'nothing read before a sentence');
      await page.fill('#ask-input', sentence);
      assert.deepEqual(clean(await chips()), chipsRead);
      await page.locator('#ask-chips [data-field="guests"] > button').first().click();
      await page.locator('#ask-edit input[name="guests"]').fill('3');
      await page.locator('#ask-edit input[name="guests"]').press('Enter');
      await page.locator('#ask-chips [data-field="pets"] .ask-chip-x').click();
      assert.deepEqual(clean(await chips()), chipsAfter);
      await page.click('#ask-search');
      await page.waitForURL(/\/search\/\?/);
      const asked = new URL(page.url()).searchParams;
      for (const [k, v] of Object.entries(search)) assert.equal(asked.get(k), v, k);
      assert.match(asked.get('checkIn'), /^\d{4}-07-10$/);
      assert.match(asked.get('checkOut'), /^\d{4}-07-17$/);
      await page.goto(origin + path);
      await page.locator('.chips .chip').first().click();
      assert.ok(
        page.url().startsWith(origin + path) && !page.url().includes('search'),
        'a suggestion is read, not sent',
      );
      assert.ok((await chips()).length >= 2, 'a suggestion shows its reading');
    } finally {
      await close();
    }
  });
}
