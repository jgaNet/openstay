// Placing a home (ADR 115, the listing-region change), in a real browser (Chromium, through Playwright): the host reads the postal code
// of its address under the map, writes or corrects it, and saves it with the point, the code a search by region reads — in both
// languages, with axe's WCAG 2.2 AA rules. The API is a fake answered here, and the map's library is not reached: nothing outside is.
// `yarn test:web`; SCREENSHOTS=<dir> also writes a screenshot of each page.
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

/** The fake API's state: the host's one listing, placed at Brest with its postal code, and the commands sent. */
function world() {
  return {
    sent: [],
    listing: {
      id: 'l1',
      hostId: 'h1',
      organisationId: null,
      title: 'Une maison au bout du monde',
      description: '',
      language: 'fr',
      defaultLanguage: 'fr',
      city: 'Brest',
      country: 'FR',
      capacity: 4,
      bedrooms: null,
      beds: null,
      bathrooms: null,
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
      bookingMode: 'request',
      amenities: [],
      settings: [],
      houseRules: RULES,
      photos: [],
      visibility: 'listed',
      verified: false,
      verifiedAt: null,
      location: { latitude: 48.39, longitude: -4.49, withinMetres: 0, postalCode: '29200' },
    },
  };
}

function answer(w, method, url, body) {
  const [path] = url.slice(API.length).split('?');
  const json = (status, data) => ({ status, data });
  if (method === 'GET' && path === '/conversations/unread') return json(200, { total: 0 });
  if (method === 'GET' && path === '/listings/mine') return json(200, [w.listing]);
  if (method === 'GET' && path === '/establishments/mine') return json(200, []);
  if (method === 'GET' && path === '/listing-settings') return json(200, []);
  if (method === 'GET' && path === '/listings/l1') return json(200, w.listing);
  if (method === 'GET' && path === '/listings/l1/reviews') return json(200, []);
  if (method === 'GET' && path === '/listings/l1/verification') return json(200, { status: 'none', documents: [] });
  if (method === 'GET' && path === '/listings/l1/calendar') return json(200, []);
  if (method === 'GET' && path === '/accounts/me') return json(200, { id: 'h1', email: 'host@example.com' });
  if (method === 'PUT' && path === '/listings/l1/location') {
    w.sent.push({ method, path, body });
    return json(200, { id: 'l1' });
  }
  return json(404, { message: 'Not found' });
}

/** A page of a new context, signed in, with every outside request answered by the fake API or mocked. */
async function open(path, { w = world(), wait } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const request = route.request();
    const url = request.url();
    if (url.startsWith(API)) {
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204 });
      const body = request.postData() ? JSON.parse(request.postData()) : undefined;
      const { status, data } = answer(w, request.method(), url, body);
      return route.fulfill({
        status,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: data === undefined || data === null ? 'null' : JSON.stringify(data),
      });
    }
    return route.abort();
  });
  await context.addInitScript(() => localStorage.setItem('akoste.token', 'a-token'));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${origin}${path}`);
  if (wait) await page.waitForSelector(wait);
  return { page, context, errors, w };
}

/** axe's findings on the page, or on the part of it `scope` names (the host page's other tools are held elsewhere). */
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

for (const { prefix, lang, label, saved } of [
  { prefix: '', lang: 'fr', label: 'Code postal', saved: 'Le logement est placé sur la carte.' },
  { prefix: '/en', lang: 'en', label: 'Postcode', saved: 'The home is placed on the map.' },
]) {
  test(`${lang}: the host reads the postal code of the home's address, corrects it and saves it with the point`, async () => {
    const { page, context, w, errors } = await open(`${prefix}/host/#l1`, {
      wait: 'details:has(input[name=postalCode])',
    });
    try {
      const place = page.locator('details:has(input[name=postalCode])');
      await place.locator('summary').click();
      const postal = place.getByLabel(label);
      assert.equal(await postal.inputValue(), '29200');
      assert.equal(await place.locator('.actions button').isDisabled(), true, 'nothing changed yet');
      await postal.fill('29000');
      await place.locator('.actions button').click();
      await page.waitForSelector(`#alert:has-text("${saved}")`);
      assert.deepEqual(w.sent.at(-1), {
        method: 'PUT',
        path: '/listings/l1/location',
        body: { latitude: 48.39, longitude: -4.49, postalCode: '29000' },
      });
      assert.deepEqual(await axe(page, '.postal-field'), []);
      await shot(page, `host-place-${lang}`);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}
