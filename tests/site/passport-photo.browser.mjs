// The page a passport photo's upload link opens, in a real browser (Chromium, through Playwright): both languages, on a phone and
// on a desktop, in the light and the dark scheme, without signing in — the link read from the fragment, the photo sent as its bytes
// with PUT, the passport's answer said in the page's words: set, refused, a link used, replaced or expired, one that never existed;
// with axe's WCAG 2.2 AA rules. The API is a fake answered here: nothing outside is reached. `yarn test:web`; SCREENSHOTS=<dir>
// also writes a screenshot of each page and scheme.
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
const SECRET = 'a1b2c3d4e5'.repeat(4);

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }; // prettier-ignore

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
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'); // prettier-ignore

/** The fake API's state: the link as it reads, what was sent, and the refusal the photo meets, if any. */
const world = ({ status = 'open', hasPhoto = true, refuse = null } = {}) => ({ status, hasPhoto, refuse, sent: [] });

function answer(w, method, path, request) {
  const json = (status, data) => ({ status, data });
  const link = `/passport-photo-upload-links/${SECRET}`;
  if (method === 'GET' && path === link)
    return json(200, {
      status: w.status,
      hasPhoto: w.hasPhoto,
      expiresAt: w.status === 'open' ? '2026-12-15T10:30:00.000Z' : null,
    });
  if (method === 'GET' && path.startsWith('/passport-photo-upload-links/'))
    return json(404, { error: 'PassportPhotoUploadLinkNotFound' });
  if (method === 'PUT' && path === `${link}/photo`) {
    w.sent.push({ method, path, bytes: request.postDataBuffer()?.length ?? 0 });
    return json(202, { operationId: w.refuse ? 'refused' : 'ok' });
  }
  if (method === 'GET' && path === '/operations/ok') return json(200, { status: 'SUCCESS', result: { id: 'p2' } });
  if (method === 'GET' && path === '/operations/refused') return json(200, { status: 'ERROR', error: w.refuse });
  return json(404, { message: 'Not found' });
}

async function open(path, { device = DESKTOP, colorScheme = 'light', w = world(), hash = SECRET } = {}) {
  const context = await browser.newContext({ ...device, colorScheme });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const request = route.request();
    const url = request.url();
    if (url.startsWith(API)) {
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204 });
      const { status, data } = answer(w, request.method(), url.slice(API.length).split('?')[0], request);
      return route.fulfill({
        status,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: data === undefined ? '' : JSON.stringify(data),
      });
    }
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<title>mocked</title>' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const response = await page.goto(`${origin}${path}#${hash}`);
  return { page, context, response, errors, w };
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

async function shot(page, name) {
  if (!SHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
}

for (const { path, lang, h1, choose, replaces } of [
  {
    path: '/passport-photo/',
    lang: 'fr',
    h1: 'Ma photo de passeport',
    choose: 'Choisir ma photo',
    replaces: /remplacera/,
  },
  { path: '/en/passport-photo/', lang: 'en', h1: 'My passport photo', choose: 'Choose my photo', replaces: /replace/ },
]) {
  for (const [deviceName, device] of [
    ['phone', PHONE],
    ['desktop', DESKTOP],
  ]) {
    for (const colorScheme of ['light', 'dark']) {
      test(`${path} on a ${deviceName}, ${colorScheme}: an open link, without signing in, fits and passes axe`, async () => {
        const { page, context, response, errors } = await open(path, { device, colorScheme });
        try {
          assert.equal(response.status(), 200);
          assert.equal(await page.getAttribute('html', 'lang'), lang);
          assert.equal((await page.textContent('h1')).trim(), h1);
          await page.waitForSelector('label[for=file]');
          assert.equal((await page.textContent('label[for=file]')).trim(), choose);
          assert.match(await page.textContent('#upload'), replaces);
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
          assert.ok(overflow <= 0, `the page is ${overflow}px wider than the screen`);
          assert.deepEqual(await axe(page), []);
          assert.deepEqual(errors, []);
          await shot(page, `passport-photo-${lang}-${deviceName}-${colorScheme}`);
        } finally {
          await context.close();
        }
      });
    }
  }
}

test('the photo chosen is sent as its bytes with PUT, and the page says it is on the passport', async () => {
  const { page, context, w, errors } = await open('/passport-photo/');
  try {
    await page.waitForSelector('#file', { state: 'attached' });
    await page.setInputFiles('#file', { name: 'me.png', mimeType: 'image/png', buffer: PNG });
    await page.waitForSelector('#alert.ok');
    assert.match(await page.textContent('#alert'), /sur votre passeport/);
    assert.deepEqual(w.sent, [
      { method: 'PUT', path: `/passport-photo-upload-links/${SECRET}/photo`, bytes: PNG.length },
    ]);
    assert.equal(await page.getAttribute('#upload a', 'href'), '../passport/');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('a photo the passport refuses is said in the page’s words', async () => {
  const { page, context, errors } = await open('/en/passport-photo/', { w: world({ refuse: 'PassportPhotoRefused' }) });
  try {
    await page.waitForSelector('#file', { state: 'attached' });
    await page.setInputFiles('#file', { name: 'me.png', mimeType: 'image/png', buffer: PNG });
    await page.waitForSelector('#alert.error');
    assert.match(await page.textContent('#alert'), /JPEG, PNG or WebP photo of 5 MB at most/);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

for (const [name, options, said] of [
  ['used or replaced', { w: world({ status: 'closed' }) }, /déjà servi/],
  ['expired', { w: world({ status: 'expired' }) }, /a expiré/],
  ['that never existed', { hash: 'f'.repeat(40) }, /n'existe pas/],
  ['that is no secret', { hash: 'nope' }, /n'existe pas/],
]) {
  test(`a link ${name} is said so, and offers no file`, async () => {
    const { page, context, errors } = await open('/passport-photo/', options);
    try {
      await page.waitForSelector('#alert.error');
      assert.match(await page.textContent('#alert'), said);
      assert.equal(await page.locator('#file').count(), 0);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}
