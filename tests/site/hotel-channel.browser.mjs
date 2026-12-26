// The channel manager of an establishment (ADR 151, ADR 162), in a real browser (Chromium, through Playwright): connecting an
// establishment answers the hotel code its host enters in Channex, shown with what to do with it and until when; a pending connection
// is neither paused nor resumed; an expired code is replaced by connecting again; a viewer of the organisation reads no code; a
// connected one keeps its code in sight — in both languages, with axe's WCAG 2.2 AA rules. The API is a fake answered here: nothing
// outside is reached. `yarn test:web`.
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
const CODE = '3f9c2a7b1d4e6f8091a2b3c4d5e6f7a8b9c0d1e2';
const NEW_CODE = '0123456789abcdef0123456789abcdef01234567';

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

/** The fake API's state: one published establishment of the host's organisation, and its connection, if any. */
function world(connection = null) {
  return {
    sent: [],
    connection,
    establishment: {
      id: 'est-1',
      organisationId: 'org-1',
      name: 'Hôtel Azur',
      description: 'Au bord de la mer',
      address: '1 quai Azur',
      city: 'Nice',
      country: 'FR',
      currency: 'EUR',
      status: 'published',
      receptionHours: null,
      location: null,
      language: 'fr',
      translations: [],
      roomTypes: [{ id: 'type-1', name: 'Double', description: '', capacity: 2, nightlyPrice: 9000, units: [] }],
    },
  };
}

const pending = (over = {}) => ({
  id: 'conn-1',
  establishmentId: 'est-1',
  organisationId: 'org-1',
  channel: 'channex',
  propertyId: 'prop-azur',
  status: 'pending',
  connectedAt: '2026-12-16T09:00:00Z',
  mappings: [],
  hotelCode: CODE,
  hotelCodeExpiresAt: '2026-12-18T09:00:00Z',
  hotelCodeExpired: false,
  ...over,
});

function answer(w, method, url, body) {
  const [path] = url.slice(API.length).split('?');
  const json = (status, data) => ({ status, data });
  if (method === 'GET' && path === '/organisations/mine') return json(200, [{ id: 'org-1', name: 'Azur SAS' }]);
  if (method === 'GET' && path === '/hosts/me/trader')
    return json(200, { legalName: 'Azur SAS', registrationNumber: '123', address: '1 quai Azur' });
  if (method === 'GET' && path === '/establishments/mine') return json(200, [w.establishment]);
  if (method === 'GET' && path === '/establishments/est-1/channel-connection')
    return w.connection ? json(200, w.connection) : json(404, { error: 'NotFound', message: 'Not connected' });
  if (method === 'POST' && path === '/establishments/est-1/channel-connection') {
    w.sent.push({ path, body });
    const code = w.connection ? NEW_CODE : CODE;
    w.connection = pending({ propertyId: body.propertyId, hotelCode: code });
    return json(200, { id: 'conn-1', hotelCode: code, hotelCodeExpiresAt: '2026-12-18T09:00:00Z' });
  }
  if (method === 'GET' && path === '/channel-connections/conn-1/activity')
    return json(200, {
      connectionId: 'conn-1',
      establishmentId: 'est-1',
      organisationId: 'org-1',
      entries: [],
      notTold: [],
    });
  return json(404, { message: 'Not found' });
}

async function open(path, w) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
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
        body: data === undefined || data === null ? '' : JSON.stringify(data),
      });
    }
    return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
  });
  await context.addInitScript(() => localStorage.setItem('akoste.token', 'a-token'));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${origin}${path}`);
  await page.waitForSelector('#e-est-1');
  return { page, context, errors };
}

/** Opens the establishment's channel manager, and waits for it to be read. */
async function channel(page) {
  const box = page.locator('#e-est-1 details', { has: page.locator('summary', { hasText: /canal|Channel manager/ }) });
  await box.locator('summary').first().click();
  await box.locator('summary .muted').waitFor();
  return box;
}

async function axe(page) {
  await page.addScriptTag({ content: AXE });
  return page.evaluate(async () => {
    const result = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    return result.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`);
  });
}

for (const { path, lang, steps, state } of [
  { path: '/hotels/', lang: 'fr', steps: /Hotel Code/, state: 'en attente du code' },
  { path: '/en/hotels/', lang: 'en', steps: /Hotel Code/, state: 'waiting for the code' },
]) {
  test(`${path} (${lang}): connecting answers the hotel code to enter in Channex, pending, with no pause; passes axe`, async () => {
    const w = world();
    const { page, context, errors } = await open(path, w);
    try {
      const box = await channel(page);
      await box.locator('input[name=propertyId]').fill('prop-azur');
      await box.locator('button[type=submit]').click();
      await box.locator('code').waitFor();
      assert.deepEqual(w.sent, [
        { path: '/establishments/est-1/channel-connection', body: { propertyId: 'prop-azur' } },
      ]);
      assert.equal((await box.locator('code').textContent()).trim(), CODE);
      assert.match(await box.textContent(), steps);
      assert.match(await box.locator('summary').first().textContent(), new RegExp(state));
      // A pending connection is connected by Channex sending its code only: it is neither paused nor resumed.
      assert.equal(await box.locator('.actions button').count(), 1);
      assert.deepEqual(await axe(page), []);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}

test('an expired code is said, and replaced by connecting again', async () => {
  const w = world(pending({ hotelCodeExpired: true }));
  const { page, context } = await open('/en/hotels/', w);
  try {
    const box = await channel(page);
    assert.match(await box.textContent(), /expired before Channex sent it/);
    await box.locator('button[type=submit]', { hasText: 'Get a new code' }).click();
    await box.locator('code').waitFor();
    assert.equal((await box.locator('code').textContent()).trim(), NEW_CODE);
  } finally {
    await context.close();
  }
});

test('a viewer reads no code, and a connected one keeps its code in sight with a pause', async () => {
  const viewer = world(pending({ hotelCode: null }));
  let { page, context } = await open('/hotels/', viewer);
  try {
    const box = await channel(page);
    assert.equal(await box.locator('code').count(), 0);
    assert.match(await box.textContent(), /propriétaire et les gestionnaires/);
  } finally {
    await context.close();
  }
  ({ page, context } = await open('/en/hotels/', world(pending({ status: 'connected', hotelCodeExpiresAt: null }))));
  try {
    const box = await channel(page);
    assert.match(await box.textContent(), new RegExp(`Hotel code entered in Channex: ${CODE}`));
    assert.equal(await box.locator('.actions button', { hasText: 'Pause' }).count(), 1);
  } finally {
    await context.close();
  }
});
