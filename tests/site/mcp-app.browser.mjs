// The listing preview, an MCP Apps view (ADR 135), in a real browser (Chromium, through Playwright), inside a host that speaks the
// standard bridge as ChatGPT or any MCP Apps host does: the view is loaded in a frame of another origin, under the Content Security
// Policy a host builds from the resource's `_meta.ui.csp` (images from the photos' origin only, no connection, no frame), handed the
// tool's input and result, and asked to refresh through `tools/call`. Real photos load from the declared origin; one gone and one
// from an origin the policy does not name are shown as unavailable, and nothing replaces them. Light and dark, French and English,
// on a phone and a desktop, and axe's WCAG 2.2 AA rules. `yarn test:web`; SCREENSHOTS=<dir> also writes a screenshot of each.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium, devices } from 'playwright';
import sharp from 'sharp';

const require = createRequire(import.meta.url);
const AXE = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
// The views as the server serves them, what they share inlined (`yarn plugin:views`).
const VIEWS = JSON.parse(
  execFileSync('npx', ['tsx', '--tsconfig', './tsconfig.json', 'src/Bootstrap/Mcp/views.ts'], {
    encoding: 'utf8',
    maxBuffer: 1 << 24,
  }),
);
const SHOTS = process.env.SCREENSHOTS || '';

const png = (r, g, b, { width = 600, height = 400 } = {}) =>
  sharp({ create: { width, height, channels: 3, background: { r, g, b } } })
    .png()
    .toBuffer();
const PHOTOS = {
  '/p1.png': await png(20, 120, 110),
  '/p2.png': await png(200, 120, 40),
  '/p3.png': await png(60, 60, 160),
  // A portrait, as a phone takes a room: 3:4, the shape the 3:2 frame cut in two.
  '/portrait.png': await png(150, 90, 60, { width: 450, height: 600 }),
};

let app; // the host and the view, on two names of the loopback, so two origins
let photos; // the photos' origin, the one the policy names
let elsewhere; // an origin the policy does not name
let hostOrigin;
let viewOrigin;
let photoOrigin;
let otherOrigin;
let browser;
const cases = new Map();

const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

before(async () => {
  app = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const view = url.pathname.match(/^\/views\/([a-z-]+)\.html$/);
    if (view && VIEWS[view[1]]) {
      // The policy a host builds from the resource's metadata: resourceDomains → img-src, beside the data: images the MCP Apps
      // default policy allows (the passport's photo, answered inline); connectDomains [] → connect-src 'none'.
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: ${photoOrigin}; connect-src 'none'; frame-src 'none'; base-uri 'self'`,
      });
      return res.end(VIEWS[view[1]].html);
    }
    if (url.pathname === '/host.html') {
      const config = cases.get(url.searchParams.get('case'));
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(host(config));
    }
    res.writeHead(404).end();
  });
  const port = await listen(app);
  hostOrigin = `http://localhost:${port}`;
  viewOrigin = `http://127.0.0.1:${port}`;
  photos = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    // A map's tiles, served from the photos' origin, the one the policy names: every tile the same small picture.
    const body = path.startsWith('/tiles/') ? PHOTOS['/p1.png'] : PHOTOS[path];
    if (!body) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': 'image/png' });
    res.end(body);
  });
  photoOrigin = `http://127.0.0.1:${await listen(photos)}`;
  elsewhere = createServer((req, res) => res.writeHead(200, { 'content-type': 'image/png' }).end(PHOTOS['/p1.png']));
  otherOrigin = `http://127.0.0.1:${await listen(elsewhere)}`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  for (const server of [app, photos, elsewhere]) await new Promise(resolve => server?.close(resolve));
});

/** A value written into the host page's script: `<` escaped, so that a `</script>` in a title stays in the string. */
const inline = value => JSON.stringify(value).replace(/</g, '\\u003c');

/** The host page: a frame for the view, and the bridge's other end, keeping every message on window.__log. */
function host({
  view = 'listing-preview',
  context,
  result,
  refreshed,
  input = { listingId: 'listing-1' },
  messages = true,
  tools = {},
  delivery = 'standard',
  silent = [],
  capabilities = {},
  frameHeight = 1400,
}) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Host</title>
<style>body{margin:0}iframe{border:0;width:100%;height:${frameHeight}px;display:block}</style></head><body>
<iframe id="view" title="Akoste" src="${viewOrigin}/views/${view}.html" sandbox="allow-scripts"></iframe>
<script>
window.__log = [];
const frame = document.getElementById('view');
const post = message => frame.contentWindow.postMessage({ jsonrpc: '2.0', ...message }, '*');
window.__post = post;
window.addEventListener('message', event => {
  if (event.source !== frame.contentWindow) return;
  const message = event.data;
  window.__log.push(message);
  if (message.method === 'ui/initialize')
    post({ id: message.id, result: { protocolVersion: '2026-01-26', hostInfo: { name: 'test-host', version: '1' }, hostCapabilities: ${inline(capabilities)}, hostContext: ${inline(context)} } });
  // How the host hands the tool's arguments and answer: in the protocol's order, the answer first, the answer alone, or neither
  // (a host that gives them on window.openai only).
  if (message.method === 'ui/notifications/initialized') {
    const input = { method: 'ui/notifications/tool-input', params: { arguments: ${inline(input)} } };
    const result = { method: 'ui/notifications/tool-result', params: ${inline(result)} };
    const order = { standard: [input, result], 'result-first': [result, input], 'result-only': [result], none: [] }[${inline(delivery)}];
    for (const each of order) post(each);
  }
  // A tool the host never answers for the view (a call it does not pass on).
  if (message.method === 'tools/call' && ${inline(silent)}.includes(message.params.name)) return;
  if (message.method === 'tools/call') {
    const others = ${inline(tools)};
    post({ id: message.id, result: others[message.params.name] ?? ${inline(refreshed ?? result)} });
  }
  // The extension's types: the content is a list of blocks; a host that checks them refuses anything else.
  if (message.method === 'ui/message')
    post(!Array.isArray(message.params.content)
      ? { id: message.id, error: { code: -32602, message: 'Invalid message format' } }
      : ${messages} ? { id: message.id, result: {} } : { id: message.id, error: { code: -32000, message: 'Not allowed' } });
  if (message.method === 'ui/request-display-mode') post({ id: message.id, result: { mode: message.params.mode } });
  if (message.method === 'ui/open-link') post({ id: message.id, result: {} });
  if (message.method === 'ui/update-model-context' || message.method === 'ui/set-view-state') post({ id: message.id, result: {} });
});
</script></body></html>`;
}

/** A listing as show_listing_preview answers it: no arrival instructions, the photos at their addresses. */
const listing = (photoUrls, overrides = {}) => ({
  id: 'listing-1',
  title: 'Maison face à la mer',
  description: 'Une maison lumineuse.\nÀ deux pas de la plage. <b>pas de balise</b>',
  city: 'Châtelaillon-Plage',
  country: 'FR',
  capacity: 4,
  bedrooms: 2,
  beds: 3,
  bathrooms: 1,
  nightlyPrice: 20000,
  cleaningFee: 2000,
  currency: 'EUR',
  cancellationPolicy: 'flexible',
  status: 'draft',
  minNights: 2,
  maxNights: 14,
  amenities: ['wifi', 'washing-machine'],
  houseRules: { pets: false, smoking: false, events: false, checkInFrom: '16:00', checkOutBefore: '11:00' },
  rating: null,
  example: false,
  photos: photoUrls.map((url, index) => ({
    id: `photo-${index + 1}`,
    url,
    type: 'image/png',
    size: 1000,
    addedAt: '2026-12-08T10:00:00Z',
  })),
  ...overrides,
});
const answered = data => ({ content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });

let serial = 0;
async function open(config, { device = { viewport: { width: 1280, height: 900 } }, colorScheme = 'light' } = {}) {
  const id = String(++serial);
  cases.set(id, config);
  const context = await browser.newContext({ ...device, colorScheme });
  const requests = [];
  context.on('request', request => requests.push(request.url()));
  // ChatGPT gives the view's frame its own bridge, window.openai: a follow-up message goes to the host page's log; the tool's
  // arguments and answer, where a case gives them, under the names ChatGPT documents (toolInput, toolOutput).
  if (config.openai)
    await context.addInitScript(
      globals => {
        if (!location.pathname.startsWith('/views/')) return;
        window.openai = {
          ...globals,
          notifyIntrinsicHeight: height =>
            window.parent.postMessage({ jsonrpc: '2.0', method: 'openai/intrinsicHeight', params: height }, '*'),
          sendFollowUpMessage: async params =>
            window.parent.postMessage({ jsonrpc: '2.0', method: 'openai/followUp', params }, '*'),
          setWidgetState: state => {
            window.openai.widgetState = state;
            window.parent.postMessage({ jsonrpc: '2.0', method: 'openai/widgetState', params: state }, '*');
          },
        };
      },
      config.openai === true ? {} : config.openai,
    );
  const page = await context.newPage();
  await page.goto(`${hostOrigin}/host.html?case=${id}`);
  const frame = page.frameLocator('#view');
  const view = page.frames().find(each => each.url().startsWith(`${viewOrigin}/views/`));
  return { page, frame, view, context, requests };
}

async function axe(view) {
  await view.addScriptTag({ content: AXE });
  return view.evaluate(async () => {
    const result = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
    });
    return result.violations.map(
      violation => `${violation.id}: ${violation.nodes.map(node => node.target.join(' ')).join(', ')}`,
    );
  });
}

const shot = async (page, name) => {
  if (!SHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `mcp-app-${name}.png`), fullPage: true });
};

test('initialises over the bridge, shows the listing with its real photos, and tells the host its height', async () => {
  const data = listing([`${photoOrigin}/p1.png`, `${photoOrigin}/p2.png`, `${photoOrigin}/p3.png`]);
  const { page, frame, view, context, requests } = await open({
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(data),
  });
  await frame.locator('h1').waitFor();
  assert.equal(await frame.locator('h1').textContent(), 'Maison face à la mer');
  // Host text is text: the tag it carries is shown, never made an element.
  assert.match(await frame.locator('.description').textContent(), /<b>pas de balise<\/b>/);
  assert.equal(await frame.locator('.description b').count(), 0);
  assert.match(await frame.locator('.notice.warn').first().textContent(), /n’est pas publiée/);
  assert.match(await frame.locator('.price').textContent(), /200,00\s€/);
  assert.equal(await frame.locator('.counter').textContent(), 'Photo 1 sur 3');
  assert.equal(await frame.locator('.thumb').count(), 3);
  // The photos load, from the declared origin: their real size, not a placeholder's.
  await frame.locator('.stage img.photo').evaluate(img => img.decode());
  assert.equal(await frame.locator('.stage img.photo').evaluate(img => img.naturalWidth), 600);
  assert.equal(await frame.locator('.stage img.photo').getAttribute('src'), `${photoOrigin}/p1.png`);
  // The lazy thumbnails load as they come into view.
  await frame.locator('.thumb img').nth(2).scrollIntoViewIfNeeded();
  await frame
    .locator('.thumb img')
    .nth(2)
    .evaluate(img => img.decode());
  const log = await page.evaluate(() => window.__log);
  const init = log.find(message => message.method === 'ui/initialize');
  assert.equal(init.params.protocolVersion, '2026-01-26');
  assert.ok(log.some(message => message.method === 'ui/notifications/initialized'));
  assert.ok(log.some(message => message.method === 'ui/notifications/size-changed' && message.params.height > 300));
  // Nothing but the frame and the photos was asked for: the view fetches nothing of its own.
  const asked = requests.filter(url => !url.startsWith(`${hostOrigin}/host.html`));
  assert.ok(
    asked.every(url => url.startsWith(`${viewOrigin}/views/`) || url.startsWith(`${photoOrigin}/`)),
    asked.join('\n'),
  );
  assert.deepEqual(await axe(view), []);
  await shot(page, 'desktop-light');
  await context.close();
});

test('shows a portrait photo whole, on a blurred copy of itself, and lets a photo of the frame’s shape fill it', async () => {
  const data = listing([`${photoOrigin}/portrait.png`, `${photoOrigin}/p1.png`]);
  const { page, frame, context } = await open(
    { context: { theme: 'dark', locale: 'fr-FR' }, result: answered(data) },
    { device: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  );
  const stage = frame.locator('.stage');
  await frame.locator('.stage[data-fit]').waitFor();
  assert.equal(await stage.getAttribute('data-fit'), 'contain');
  // The whole photo is in the frame: the image's box is the frame's, and the photo drawn in it, contained, is no taller than
  // the frame and a 3:4 share of its width, so nothing is cropped.
  const drawn = await frame.locator('.stage img.photo').evaluate(img => {
    const box = img.getBoundingClientRect();
    const frame = img.closest('.stage').getBoundingClientRect();
    const scale = Math.min(box.width / img.naturalWidth, box.height / img.naturalHeight);
    return {
      box: { width: box.width, height: box.height },
      frame: { width: frame.width, height: frame.height },
      drawn: { width: img.naturalWidth * scale, height: img.naturalHeight * scale },
      fit: getComputedStyle(img).objectFit,
    };
  });
  assert.equal(drawn.fit, 'contain');
  assert.ok(Math.abs(drawn.box.height - drawn.frame.height) < 1, JSON.stringify(drawn));
  assert.ok(Math.abs(drawn.box.width - drawn.frame.width) < 1, JSON.stringify(drawn));
  assert.ok(Math.abs(drawn.drawn.height - drawn.frame.height) < 1, JSON.stringify(drawn));
  assert.ok(drawn.drawn.width < drawn.frame.width * 0.6, JSON.stringify(drawn));
  // Behind it, the same photo, blurred, fills the sides; it says nothing to a screen reader.
  const backdrop = frame.locator('.stage img.backdrop');
  assert.equal(await backdrop.getAttribute('src'), `${photoOrigin}/portrait.png`);
  assert.equal(await backdrop.getAttribute('aria-hidden'), 'true');
  assert.equal(await backdrop.getAttribute('alt'), '');
  assert.match(await backdrop.evaluate(img => getComputedStyle(img).filter), /blur/);
  await shot(page, 'portrait-photo');

  // A 3:2 photo fills the frame, as before; no backdrop shows.
  await frame.getByRole('button', { name: 'Photo suivante' }).click();
  await frame.locator('.stage[data-fit="cover"]').waitFor();
  assert.equal(await frame.locator('.stage img.photo').evaluate(img => getComputedStyle(img).objectFit), 'cover');
  assert.equal(await frame.locator('.stage img.backdrop').evaluate(img => getComputedStyle(img).display), 'none');
  await context.close();
});

test('moves through the gallery with its buttons, its thumbnails and the arrow keys', async () => {
  const data = listing([`${photoOrigin}/p1.png`, `${photoOrigin}/p2.png`, `${photoOrigin}/p3.png`]);
  const { frame, context } = await open({ context: { theme: 'light', locale: 'fr-FR' }, result: answered(data) });
  await frame.locator('.stage img.photo').waitFor();
  await frame.getByRole('button', { name: 'Photo suivante' }).click();
  assert.equal(await frame.locator('.counter').textContent(), 'Photo 2 sur 3');
  await frame.locator('.gallery').press('ArrowRight');
  assert.equal(await frame.locator('.counter').textContent(), 'Photo 3 sur 3');
  await frame.locator('.gallery').press('ArrowRight');
  assert.equal(await frame.locator('.counter').textContent(), 'Photo 1 sur 3');
  await frame.locator('.thumb').nth(1).click();
  assert.equal(await frame.locator('.stage img.photo').getAttribute('src'), `${photoOrigin}/p2.png`);
  assert.equal(await frame.locator('.thumb').nth(1).getAttribute('aria-current'), 'true');
  await context.close();
});

test('says which photos could not be loaded, gone or from an origin the policy does not name, and puts nothing in their place', async () => {
  const data = listing([`${photoOrigin}/p1.png`, `${photoOrigin}/expired.png`, `${otherOrigin}/p1.png`]);
  const { page, frame, context } = await open({ context: { theme: 'light', locale: 'fr-FR' }, result: answered(data) });
  await frame.locator('h1').waitFor();
  for (const index of [1, 2]) await frame.locator('.thumb').nth(index).scrollIntoViewIfNeeded();
  await frame.locator('[data-missing="photo-2"]').first().waitFor();
  await frame.locator('[data-missing="photo-3"]').first().waitFor();
  assert.match(await frame.locator('.gallery .notice.warn').textContent(), /^2 photos n’ont pas pu être chargées/);
  await frame.locator('.thumb').nth(1).click();
  assert.equal(await frame.locator('.stage [data-missing="photo-2"]').textContent(), 'Photo indisponible');
  assert.equal(await frame.locator('.stage img.photo').count(), 0);
  // The one image that loads is the listing's own (its blurred backdrop beside it is the same photo).
  assert.deepEqual(
    await frame.locator('img:not(.backdrop)').evaluateAll(images => images.map(img => img.getAttribute('src'))),
    [`${photoOrigin}/p1.png`],
  );
  await shot(page, 'missing-photos');
  await context.close();
});

test('says so when the listing has no photo, without a stand-in image', async () => {
  const { frame, context } = await open({
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(listing([])),
  });
  await frame.locator('h1').waitFor();
  assert.match(await frame.locator('.notice.warn').nth(1).textContent(), /Aucune photo pour l’instant/);
  assert.equal(await frame.locator('img').count(), 0);
  await context.close();
});

test('refreshes through the host with the same tool, and shows the photos in their new order', async () => {
  const before = listing([`${photoOrigin}/p1.png`, `${photoOrigin}/p2.png`]);
  const after = listing([`${photoOrigin}/p2.png`, `${photoOrigin}/p1.png`, `${photoOrigin}/p3.png`]);
  const { page, frame, context } = await open({
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(before),
    refreshed: answered(after),
  });
  await frame.locator('.stage img.photo').waitFor();
  await frame.getByRole('button', { name: 'Actualiser' }).click();
  await frame.locator('.thumb').nth(2).waitFor();
  const call = (await page.evaluate(() => window.__log)).find(message => message.method === 'tools/call');
  assert.deepEqual(call.params, { name: 'show_listing_preview', arguments: { listingId: 'listing-1' } });
  assert.equal(await frame.locator('.stage img.photo').getAttribute('src'), `${photoOrigin}/p2.png`);
  assert.equal(await frame.locator('.counter').textContent(), 'Photo 1 sur 3');
  assert.equal(await frame.locator('#status').textContent(), 'Annonce actualisée.');
  await context.close();
});

test('shows a refusal by the name of the rule that refused it', async () => {
  const refusal = {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify({ error: 'NotFound', message: 'Listing not found', status: 404 }) }],
  };
  const { frame, context } = await open({ context: { theme: 'light', locale: 'fr-FR' }, result: refusal });
  const alert = frame.getByRole('alert');
  await alert.waitFor();
  assert.match(await alert.textContent(), /NotFound/);
  assert.equal(await frame.getByRole('button', { name: 'Actualiser' }).count(), 1);
  await context.close();
});

for (const [name, device] of [
  ['phone', { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true }],
  ['desktop', { viewport: { width: 1280, height: 900 } }],
]) {
  for (const theme of ['light', 'dark']) {
    test(`follows the host's ${theme} theme and English locale on a ${name}, fits the width, and passes axe`, async () => {
      const data = listing([`${photoOrigin}/p1.png`, `${photoOrigin}/p2.png`], {
        status: 'published',
        rating: { overall: 4.6, count: 12, cleanliness: 5, accuracy: 4, communication: 5 },
      });
      const { page, frame, view, context } = await open(
        { context: { theme, locale: 'en-GB' }, result: answered(data) },
        { device, colorScheme: theme === 'dark' ? 'light' : 'dark' }, // the host's theme wins over the device's scheme
      );
      await frame.locator('h1').waitFor();
      assert.equal(await frame.locator('.counter').textContent(), 'Photo 1 of 2');
      assert.equal(await frame.locator('html').getAttribute('lang'), 'en');
      const background = await frame.locator('body').evaluate(body => getComputedStyle(body).backgroundColor);
      assert.equal(background, theme === 'dark' ? 'rgb(18, 52, 71)' : 'rgb(255, 255, 255)');
      assert.equal(await frame.locator('.notice.warn:visible').count(), 0);
      // Nothing but what the listing says: no stray text where a part is absent.
      assert.doesNotMatch(await frame.locator('main').textContent(), /null|undefined/);
      assert.match(await frame.locator('main').textContent(), /4\.6 \/ 5 · 12 reviews/);
      const overflow = await view.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      assert.ok(overflow <= 0, `the view is ${overflow}px wider than its frame`);
      assert.deepEqual(await axe(view), []);
      await shot(page, `${name}-${theme}`);
      await context.close();
    });
  }
}

test('changes theme when the host says its context changed, without loading again', async () => {
  const { page, frame, context, requests } = await open({
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(listing([`${photoOrigin}/p1.png`])),
  });
  await frame.locator('h1').waitFor();
  const loaded = requests.length;
  await page.evaluate(() =>
    window.__post({ method: 'ui/notifications/host-context-changed', params: { theme: 'dark' } }),
  );
  await frame.locator('html[data-theme="dark"]').waitFor();
  assert.equal(await frame.locator('body').evaluate(body => getComputedStyle(body).backgroundColor), 'rgb(18, 52, 71)');
  assert.equal(requests.length, loaded);
  await context.close();
});

// ---- The gallery (show_listing_photos): the photos in their order, the cover first, each opened; a refresh says what changed. ----

const photosOf = (urls, overrides = {}) => {
  const { id, title, status, photos } = listing(urls, overrides);
  return { id, title, status, photos };
};

test('the gallery shows the photos in their order, the cover marked, each with its format and size, and opens one', async () => {
  const data = photosOf([`${photoOrigin}/p1.png`, `${photoOrigin}/p2.png`, `${photoOrigin}/p3.png`]);
  const { page, frame, view, context, requests } = await open({
    view: 'listing-gallery',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(data),
  });
  await frame.locator('h1').waitFor();
  assert.equal(await frame.locator('h1').textContent(), 'Maison face à la mer');
  assert.match(await frame.locator('main').textContent(), /3 photos/);
  assert.equal(await frame.locator('ol.grid li').count(), 3);
  assert.deepEqual(await frame.locator('ol.grid .position').allTextContents(), ['1', '2', '3']);
  assert.equal(await frame.locator('ol.grid li').first().locator('.cover').textContent(), 'Couverture');
  assert.equal(await frame.locator('ol.grid .cover').count(), 1);
  assert.match(await frame.locator('ol.grid .meta').first().textContent(), /^PNG · 1 Ko$/);
  await frame.getByRole('button', { name: 'Ouvrir la photo 3 sur 3' }).click();
  assert.equal(await frame.locator('.counter').textContent(), 'Photo 3 sur 3');
  assert.equal(await frame.locator('.stage img.photo').getAttribute('src'), `${photoOrigin}/p3.png`);
  for (const index of [0, 1, 2]) {
    const tile = frame.locator('ol.grid img').nth(index);
    await tile.scrollIntoViewIfNeeded();
    assert.equal(await tile.evaluate(async img => (await img.decode(), img.naturalWidth)), 600);
  }
  const asked = requests.filter(url => !url.startsWith(`${hostOrigin}/host.html`));
  assert.ok(
    asked.every(url => url.startsWith(`${viewOrigin}/views/`) || url.startsWith(`${photoOrigin}/`)),
    asked.join('\n'),
  );
  assert.deepEqual(await axe(view), []);
  await shot(page, 'gallery-desktop-light');
  await context.close();
});

test('the gallery, refreshed after photos were imported, removed and reordered, shows them as they are and says what changed', async () => {
  const before = photosOf([`${photoOrigin}/p1.png`, `${photoOrigin}/p2.png`, `${photoOrigin}/p3.png`]);
  const after = {
    ...before,
    photos: [
      before.photos[2],
      before.photos[0],
      { ...before.photos[1], id: 'photo-new', url: `${photoOrigin}/p2.png` },
    ],
  };
  const { page, frame, context } = await open({
    view: 'listing-gallery',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(before),
    refreshed: answered(after),
  });
  await frame.locator('ol.grid li').nth(2).waitFor();
  await frame.getByRole('button', { name: 'Actualiser' }).click();
  const notice = frame.locator('.notice.changes');
  await notice.waitFor();
  assert.equal(await notice.textContent(), 'Galerie actualisée : 1 photo ajoutée, 1 photo retirée, ordre modifié.');
  assert.deepEqual(await frame.locator('ol.grid img').evaluateAll(images => images.map(img => img.dataset.photo)), [
    'photo-3',
    'photo-1',
    'photo-new',
  ]);
  const call = (await page.evaluate(() => window.__log)).find(message => message.method === 'tools/call');
  assert.deepEqual(call.params, { name: 'show_listing_photos', arguments: { listingId: 'listing-1' } });
  await shot(page, 'gallery-refreshed');
  await context.close();
});

test('the gallery, refreshed with nothing changed, says so', async () => {
  const data = photosOf([`${photoOrigin}/p1.png`]);
  const { frame, context } = await open({
    view: 'listing-gallery',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered(data),
  });
  await frame.locator('ol.grid li').waitFor();
  await frame.getByRole('button', { name: 'Refresh' }).click();
  await frame.locator('.notice.changes').waitFor();
  assert.equal(await frame.locator('.notice.changes').textContent(), 'Gallery refreshed: nothing changed.');
  await context.close();
});

test('the gallery marks a photo it cannot load in the grid and in the viewer, and puts nothing in its place', async () => {
  const data = photosOf([`${photoOrigin}/p1.png`, `${photoOrigin}/expired.png`]);
  const { frame, context } = await open({
    view: 'listing-gallery',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(data),
  });
  await frame.locator('ol.grid li').nth(1).scrollIntoViewIfNeeded();
  await frame.locator('ol.grid [data-missing="photo-2"]').waitFor();
  assert.equal(await frame.locator('ol.grid [data-missing="photo-2"]').textContent(), 'Photo indisponible');
  assert.deepEqual(
    await frame.locator('ol.grid img').evaluateAll(images => images.map(img => img.getAttribute('src'))),
    [`${photoOrigin}/p1.png`],
  );
  await context.close();
});

test('the gallery asks the host for the full screen where the host offers it, and not where it does not', async () => {
  const data = photosOf([`${photoOrigin}/p1.png`]);
  const offered = await open({
    view: 'listing-gallery',
    context: {
      theme: 'light',
      locale: 'fr-FR',
      availableDisplayModes: ['inline', 'fullscreen'],
      displayMode: 'inline',
    },
    result: answered(data),
  });
  await offered.frame.locator('h1').waitFor();
  await offered.frame.getByRole('button', { name: 'Plein écran' }).click();
  await offered.frame.getByRole('button', { name: 'Quitter le plein écran' }).waitFor();
  const asked = (await offered.page.evaluate(() => window.__log)).find(
    message => message.method === 'ui/request-display-mode',
  );
  assert.deepEqual(asked.params, { mode: 'fullscreen' });
  await offered.context.close();

  const notOffered = await open({
    view: 'listing-gallery',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(data),
  });
  await notOffered.frame.locator('h1').waitFor();
  assert.equal(await notOffered.frame.getByRole('button', { name: 'Plein écran' }).count(), 0);
  await notOffered.context.close();
});

test('the gallery says so when the listing has no photo', async () => {
  const { frame, context } = await open({
    view: 'listing-gallery',
    context: { theme: 'dark', locale: 'fr-FR' },
    result: answered(photosOf([])),
  });
  await frame.locator('h1').waitFor();
  assert.match(await frame.locator('main').textContent(), /Aucune photo pour l’instant/);
  assert.equal(await frame.locator('img').count(), 0);
  assert.equal(await frame.locator('ol.grid').count(), 0);
  await context.close();
});

for (const theme of ['light', 'dark']) {
  test(`the gallery on a phone, ${theme}: fits the width, follows the host, and passes axe`, async () => {
    const data = photosOf([`${photoOrigin}/p1.png`, `${photoOrigin}/p2.png`, `${photoOrigin}/p3.png`], {
      status: 'published',
    });
    const { page, frame, view, context } = await open(
      { view: 'listing-gallery', context: { theme, locale: 'en-GB' }, result: answered(data) },
      { device: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } },
    );
    await frame.locator('h1').waitFor();
    assert.equal(
      await frame.locator('body').evaluate(body => getComputedStyle(body).backgroundColor),
      theme === 'dark' ? 'rgb(18, 52, 71)' : 'rgb(255, 255, 255)',
    );
    const overflow = await view.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    assert.ok(overflow <= 0, `the view is ${overflow}px wider than its frame`);
    assert.deepEqual(await axe(view), []);
    await shot(page, `gallery-phone-${theme}`);
    await context.close();
  });
}

// ---- The search results (show_search_results): the listings as cards, what was searched for, a preview asked in the conversation. ----

const found = (listings, order = 'default') => ({ order, listings });
const result = (id, title, photoUrls, overrides = {}) => ({
  ...listing(photoUrls, {
    id,
    title,
    status: 'published',
    verified: false,
    verifiedAt: null,
    location: null,
    ...overrides,
  }),
});
const SEARCH = {
  city: 'La Rochelle',
  checkIn: '2027-07-01',
  checkOut: '2027-07-08',
  guests: '4',
  maxPrice: '25000',
  currency: 'EUR',
};

test('the results show each listing as a card: its cover, place, capacity, rating, price; and what was searched for', async () => {
  const data = found(
    [
      result('l-1', 'Maison face à la mer', [`${photoOrigin}/p1.png`, `${photoOrigin}/p2.png`], {
        rating: { overall: 4.8, count: 21, cleanliness: 5, accuracy: 5, communication: 5 },
        verified: true,
      }),
      result('l-2', 'Studio du port', [`${photoOrigin}/p3.png`], {
        nightlyPrice: 9000,
        cleaningFee: 0,
        currency: 'GBP',
        indicative: { currency: 'EUR', nightlyPrice: 10500, rate: 1.1667 },
      }),
      result('l-3', 'Cabane <script>alert(1)</script>', [], { example: true }),
    ],
    'rating',
  );
  const { page, frame, view, context, requests } = await open({
    view: 'search-results',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(data),
    input: SEARCH,
  });
  await frame.locator('article.card').nth(2).waitFor();
  assert.match(await frame.locator('main').textContent(), /3 logements trouvés/);
  assert.match(await frame.locator('main').textContent(), /Les mieux notés d’abord/);
  assert.deepEqual(
    (await frame.locator('.criteria li').allTextContents()).map(text => text.replace(/\s/g, ' ')),
    ['La Rochelle', 'du 2027-07-01 au 2027-07-08', '4 voyageurs', 'jusqu’à 250,00 € la nuit'],
  );
  const first = frame.locator('article.card').nth(0);
  assert.equal(await first.locator('h3').textContent(), 'Maison face à la mer');
  assert.match(await first.textContent(), /4 voyageurs · ★ 4,8 \(21\)/);
  assert.match(await first.textContent(), /Vérifiée/);
  assert.match(await first.locator('.card-price').textContent(), /200,00\s€ par nuit/);
  assert.match(await first.textContent(), /\+ ménage 20,00\s€/);
  assert.equal(await first.locator('.counter').textContent(), '2 photos');
  await first.locator('img').evaluate(img => img.decode());
  assert.equal(await first.locator('img').evaluate(img => img.naturalWidth), 600);
  const second = frame.locator('article.card').nth(1);
  assert.match(await second.locator('.card-price').textContent(), /90,00\s£GB par nuit \(environ 105,00\s€\)/);
  const third = frame.locator('article.card').nth(2);
  // Host text is text: a tag in a title is shown, never run.
  assert.equal(await third.locator('h3').textContent(), 'Cabane <script>alert(1)</script>');
  assert.equal(await third.locator('script').count(), 0);
  assert.match(await third.textContent(), /Démonstration, non réservable/);
  assert.equal(await third.locator('.card-cover .missing').textContent(), 'Pas encore de photo');
  const asked = requests.filter(url => !url.startsWith(`${hostOrigin}/host.html`));
  assert.ok(
    asked.every(url => url.startsWith(`${viewOrigin}/views/`) || url.startsWith(`${photoOrigin}/`)),
    asked.join('\n'),
  );
  assert.deepEqual(await axe(view), []);
  await shot(page, 'search-desktop-light');
  await context.close();
});

test('the results ask for a preview by sending the person’s request in the conversation, and say whether the host passed it on', async () => {
  const data = found([result('l-1', 'Maison face à la mer', [`${photoOrigin}/p1.png`])]);
  const sent = await open({
    view: 'search-results',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(data),
    input: SEARCH,
  });
  await sent.frame.locator('article.card').waitFor();
  await sent.frame.getByRole('button', { name: 'Voir l’aperçu' }).click();
  await sent.frame.locator('#status', { hasText: 'Demande envoyée' }).waitFor();
  const request = (await sent.page.evaluate(() => window.__log)).find(message => message.method === 'ui/message');
  assert.deepEqual(request.params, {
    role: 'user',
    content: [{ type: 'text', text: 'Montre-moi l’aperçu de l’annonce « Maison face à la mer ».' }],
  });
  // The view calls no tool to open a listing: the model does, on the person's request.
  assert.equal(
    (await sent.page.evaluate(() => window.__log)).filter(message => message.method === 'tools/call').length,
    0,
  );
  await sent.context.close();

  const refused = await open({
    view: 'search-results',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(data),
    input: SEARCH,
    messages: false,
  });
  await refused.frame.locator('article.card').waitFor();
  await refused.frame.getByRole('button', { name: 'Voir l’aperçu' }).click();
  await refused.frame.locator('#status', { hasText: 'n’a pas transmis' }).waitFor();
  await refused.context.close();
});

test('the results run the same search again through the host, with the criteria the model gave', async () => {
  const before = found([result('l-1', 'Maison face à la mer', [`${photoOrigin}/p1.png`])]);
  const after = found([
    result('l-2', 'Studio du port', [`${photoOrigin}/p3.png`]),
    result('l-1', 'Maison face à la mer', [`${photoOrigin}/p1.png`]),
  ]);
  const { page, frame, context } = await open({
    view: 'search-results',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered(before),
    refreshed: answered(after),
    input: SEARCH,
  });
  await frame.locator('article.card').waitFor();
  await frame.getByRole('button', { name: 'Search again' }).click();
  await frame.locator('article.card').nth(1).waitFor();
  const call = (await page.evaluate(() => window.__log)).find(message => message.method === 'tools/call');
  assert.deepEqual(call.params, { name: 'show_search_results', arguments: SEARCH });
  assert.deepEqual(await frame.locator('article.card h3').allTextContents(), [
    'Studio du port',
    'Maison face à la mer',
  ]);
  assert.equal(await frame.locator('#status').textContent(), 'Results refreshed.');
  await context.close();
});

test('the results say so when nothing is found, and a refused search by its rule', async () => {
  const empty = await open({
    view: 'search-results',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(found([])),
    input: SEARCH,
  });
  await empty.frame.locator('.notice.warn').waitFor();
  assert.match(await empty.frame.locator('.notice.warn').textContent(), /Aucun logement publié ne correspond/);
  assert.equal(await empty.frame.locator('article.card').count(), 0);
  await empty.context.close();

  const refusal = {
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify({ error: 'InvalidSearch', message: 'checkIn and checkOut go together', status: 400 }),
      },
    ],
  };
  const refused = await open({
    view: 'search-results',
    context: { theme: 'light', locale: 'fr-FR' },
    result: refusal,
    input: { checkIn: '2027-07-01' },
  });
  await refused.frame.getByRole('alert').waitFor();
  assert.match(await refused.frame.getByRole('alert').textContent(), /InvalidSearch/);
  await refused.context.close();
});

for (const theme of ['light', 'dark']) {
  test(`the results on a phone, ${theme}: one card a row, fit the width, and pass axe`, async () => {
    const data = found([
      result('l-1', 'Maison face à la mer', [`${photoOrigin}/p1.png`]),
      result('l-2', 'Studio du port', [`${photoOrigin}/expired.png`]),
    ]);
    const { page, frame, view, context } = await open(
      { view: 'search-results', context: { theme, locale: 'en-GB' }, result: answered(data), input: SEARCH },
      { device: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } },
    );
    await frame.locator('article.card').nth(1).waitFor();
    await frame.locator('article.card').nth(1).scrollIntoViewIfNeeded();
    await frame.locator('[data-missing]').waitFor();
    const [a, b] = await frame
      .locator('article.card')
      .evaluateAll(cards => cards.map(card => card.getBoundingClientRect().top));
    assert.ok(b > a, 'the second card is under the first');
    const overflow = await view.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    assert.ok(overflow <= 0, `the view is ${overflow}px wider than its frame`);
    assert.deepEqual(await axe(view), []);
    await shot(page, `search-phone-${theme}`);
    await context.close();
  });
}

// ---- The booking summary (show_quote, show_booking): what Akoste answered, and requests sent in the conversation. ----
const STAY = {
  listingId: 'listing-1',
  checkIn: '2027-07-10',
  checkOut: '2027-07-13',
  guests: 3,
  children: 1,
  lines: [
    { label: 'Nights', for: 'host', amount: 60000 },
    { label: 'Weekly discount', for: 'host', amount: 0 },
    { label: 'Cleaning fee', for: 'host', amount: 2000 },
    { label: 'Tourist tax', for: 'external', amount: 1350 },
    { label: 'Platform share', for: 'platform', amount: 0 },
  ],
  nightlyPrices: [
    { date: '2027-07-10', price: 20000 },
    { date: '2027-07-11', price: 20000 },
    { date: '2027-07-12', price: 20000 },
  ],
  total: 63350,
  currency: 'EUR',
  cancellationPolicy: 'moderate',
  houseRules: { pets: false, smoking: false, events: false, checkInFrom: '16:00', checkOutBefore: '11:00' },
};
const quote = (overrides = {}) => ({
  id: 'quote-1',
  ...STAY,
  nights: 3,
  validUntil: '2026-12-09T10:00:00Z',
  code: null,
  ...overrides,
});
const booking = (overrides = {}) => ({
  id: 'booking-1',
  ...STAY,
  travellerId: 'traveller-1',
  hostId: 'host-1',
  status: 'confirmed',
  termsVersion: null,
  payment: {
    status: 'due',
    verified: false,
    disputed: false,
    amount: 63350,
    fee: 0,
    dueBy: '2026-12-15T10:00:00Z',
    refunded: 0,
    transfer: null,
  },
  cancellationNow: { by: 'traveller', refundable: 63350 },
  ...overrides,
});

test('the summary of a quote: the stay, each line in words, the total, until when it holds; booking is asked in the conversation', async () => {
  const { page, frame, view, context } = await open({
    view: 'booking-summary',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(quote({ indicative: { currency: 'CHF', total: 59000, rate: 0.93 } })),
    input: { quoteId: 'quote-1', display: 'CHF' },
  });
  await frame.locator('h1', { hasText: 'Devis' }).waitFor();
  const text = (await frame.locator('main').textContent()).replace(/\s+/g, ' ');
  assert.match(text, /3 nuits/);
  assert.match(text, /3 voyageurs, dont 1 enfant/);
  assert.match(text, /à partir de 16:00/);
  assert.deepEqual(
    (await frame.locator('tbody tr[data-for] td:first-child').allInnerTexts()).map(each => each.replace(/\s+/g, ' ')),
    ['Nuits', 'Réduction à la semaine', 'Ménage', 'Taxe de séjour pour un tiers', 'Part d’Akoste'],
  );
  assert.equal((await frame.locator('#total').textContent()).replace(/\s/g, ' '), '633,50 €');
  assert.match(text, /environ 590,00 CHF/);
  assert.match(text, /Prix garanti jusqu’au/);
  assert.match(text, /Modérée/);
  assert.equal(await frame.locator('[data-action="pay"]').count(), 0);
  await frame.getByRole('button', { name: 'Réserver ce séjour' }).click();
  await frame.locator('#status', { hasText: 'Demande envoyée' }).waitFor();
  const log = await page.evaluate(() => window.__log);
  assert.deepEqual(log.find(message => message.method === 'ui/message').params, {
    role: 'user',
    content: [{ type: 'text', text: 'Je veux réserver ce séjour, du 10 juil. 2027 au 13 juil. 2027.' }],
  });
  // The view books nothing itself: no tool is called to book.
  assert.equal(log.filter(message => message.method === 'tools/call').length, 0);
  assert.deepEqual(await axe(view), []);
  await shot(page, 'quote-desktop-light');
  await context.close();
});

test('the summary of a booking: its status, its payment, what cancelling now refunds; paying and cancelling are asked in the conversation', async () => {
  const { page, frame, context } = await open({
    view: 'booking-summary',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered(booking()),
    input: { bookingId: 'booking-1' },
  });
  await frame.locator('h1', { hasText: 'Booking' }).waitFor();
  assert.deepEqual(await frame.locator('.badge').allTextContents(), ['Confirmed', 'Due']);
  assert.match(await frame.locator('#refund-now').textContent(), /you would be refunded €633\.50/);
  await frame.getByRole('button', { name: 'Pay the booking' }).click();
  await frame.locator('#status', { hasText: 'Request sent' }).waitFor();
  await frame.getByRole('button', { name: 'Cancel the booking' }).click();
  await page.waitForFunction(() => window.__log.filter(message => message.method === 'ui/message').length === 2);
  const log = await page.evaluate(() => window.__log);
  assert.deepEqual(
    log.filter(message => message.method === 'ui/message').map(message => message.params.content[0].text),
    [
      'I want to pay my booking from Jul 10, 2027 to Jul 13, 2027.',
      'I want to cancel my booking from Jul 10, 2027 to Jul 13, 2027.',
    ],
  );
  assert.equal(log.filter(message => message.method === 'tools/call').length, 0);
  assert.match(await frame.locator('main').textContent(), /always confirmed on Akoste’s approval page/);
  await context.close();
});

test('the summary, read by the host, offers no payment, and a cancelled booking offers nothing to do', async () => {
  const asHost = await open({
    view: 'booking-summary',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered(booking({ cancellationNow: { by: 'host', refundable: 63350 } })),
    input: { bookingId: 'booking-1' },
  });
  await asHost.frame.locator('#refund-now').waitFor();
  assert.match(await asHost.frame.locator('#refund-now').textContent(), /the traveller would be refunded/);
  assert.equal(await asHost.frame.locator('[data-action="pay"]').count(), 0);
  assert.equal(await asHost.frame.locator('[data-action="cancel"]').count(), 1);
  await asHost.context.close();

  const cancelled = await open({
    view: 'booking-summary',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(
      booking({
        status: 'cancelled',
        cancellation: { by: 'traveller', at: '2026-12-01T09:00:00Z', refundable: 31675 },
        payment: { ...booking().payment, status: 'paid', verified: true, refunded: 31675 },
      }),
    ),
    input: { bookingId: 'booking-1' },
  });
  await cancelled.frame.locator('h1').waitFor();
  const text = (await cancelled.frame.locator('main').textContent()).replace(/\s+/g, ' ');
  assert.match(text, /Annulée par le voyageur le/);
  assert.match(text, /Déjà remboursé : 316,75/);
  assert.match(text, /Confirmé par le prestataire de paiement/);
  assert.equal(
    await cancelled.frame.locator('[data-action="pay"], [data-action="cancel"], [data-action="book"]').count(),
    0,
  );
  assert.equal(await cancelled.frame.locator('#refund-now').count(), 0);
  await cancelled.context.close();
});

test('the summary reads again through the host with the tool that answered it', async () => {
  const forBooking = await open({
    view: 'booking-summary',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered(booking()),
    refreshed: answered(booking({ payment: { ...booking().payment, status: 'paid', verified: true } })),
    input: { bookingId: 'booking-1' },
  });
  await forBooking.frame.getByRole('button', { name: 'Refresh' }).click();
  await forBooking.frame.locator('.badge', { hasText: 'Paid' }).waitFor();
  const call = (await forBooking.page.evaluate(() => window.__log)).find(message => message.method === 'tools/call');
  assert.deepEqual(call.params, { name: 'show_booking', arguments: { bookingId: 'booking-1' } });
  assert.equal(await forBooking.frame.locator('[data-action="pay"]').count(), 0);
  await forBooking.context.close();

  const forQuote = await open({
    view: 'booking-summary',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered(quote()),
    input: { quoteId: 'quote-1', display: 'GBP' },
  });
  await forQuote.frame.getByRole('button', { name: 'Refresh' }).click();
  await forQuote.frame.locator('#status', { hasText: 'Summary refreshed' }).waitFor();
  const asked = (await forQuote.page.evaluate(() => window.__log)).find(message => message.method === 'tools/call');
  assert.deepEqual(asked.params, { name: 'show_quote', arguments: { quoteId: 'quote-1', display: 'GBP' } });
  await forQuote.context.close();
});

test('the summary shows a refused read by the name of the rule, and offers to read again the tool it was given', async () => {
  const refusal = {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify({ error: 'NotFound', message: 'No booking', status: 404 }) }],
  };
  const { page, frame, context } = await open({
    view: 'booking-summary',
    context: { theme: 'light', locale: 'fr-FR' },
    result: refusal,
    refreshed: answered(booking()),
    input: { bookingId: 'booking-1' },
  });
  await frame.getByRole('alert').waitFor();
  assert.match(await frame.getByRole('alert').textContent(), /NotFound/);
  await frame.getByRole('button', { name: 'Actualiser' }).click();
  await frame.locator('h1', { hasText: 'Réservation' }).waitFor();
  const call = (await page.evaluate(() => window.__log)).find(message => message.method === 'tools/call');
  assert.equal(call.params.name, 'show_booking');
  await context.close();
});

for (const theme of ['light', 'dark']) {
  test(`the summary on a phone, ${theme}: fits the width, and passes axe`, async () => {
    const { page, frame, view, context } = await open(
      {
        view: 'booking-summary',
        context: { theme, locale: 'fr-FR' },
        result: answered(booking()),
        input: { bookingId: 'booking-1' },
      },
      { device: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } },
    );
    await frame.locator('h1').waitFor();
    const overflow = await view.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    assert.ok(overflow <= 0, `the view is ${overflow}px wider than its frame`);
    assert.deepEqual(await axe(view), []);
    await shot(page, `booking-phone-${theme}`);
    await context.close();
  });
}

// ---- The availability calendar (show_availability): the nights as Akoste says, a month read through the host. ----
const nightsOf = (from, to, { taken = [], imported = [] } = {}) => {
  const items = [];
  for (let time = Date.parse(`${from}T00:00:00Z`); time < Date.parse(`${to}T00:00:00Z`); time += 86_400_000) {
    const date = new Date(time).toISOString().slice(0, 10);
    const outside = imported.includes(date);
    items.push({ date, available: !outside && !taken.includes(date), source: outside ? 'import' : null });
  }
  return { items };
};
const JULY = { listingId: 'listing-1', from: '2027-07-01', to: '2027-08-01' };

test('the calendar shows a month, each night free, taken or blocked by an outside calendar; picked dates are asked as a quote', async () => {
  const { page, frame, view, context } = await open({
    view: 'availability-calendar',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(
      nightsOf('2027-07-01', '2027-08-01', { taken: ['2027-07-14', '2027-07-15'], imported: ['2027-07-20'] }),
    ),
    input: JULY,
  });
  await frame.locator('.month h2').waitFor();
  assert.equal(await frame.locator('.month h2').textContent(), 'juillet 2027');
  assert.equal(await frame.locator('#summary').textContent(), '28 nuits libres sur 31');
  assert.equal(await frame.locator('.day[data-night="taken"]').count(), 2);
  assert.equal(await frame.locator('.day[data-night="import"]').count(), 1);
  assert.match(
    await frame.locator('[data-date="2027-07-20"]').getAttribute('aria-label'),
    /20 juillet 2027, Bloquée par un calendrier extérieur/,
  );
  // July 1st 2027 is a Thursday: three empty cells before it, Monday first.
  assert.equal(
    await frame.locator('tbody tr').first().locator('td').nth(3).locator('button').getAttribute('data-date'),
    '2027-07-01',
  );

  await frame.locator('[data-date="2027-07-14"]').click();
  await frame.locator('#status', { hasText: 'n’est pas libre' }).waitFor();
  await frame.locator('[data-date="2027-07-05"]').click();
  assert.equal(await frame.locator('#picked').textContent(), 'Choisissez le jour du départ.');
  await frame.locator('[data-date="2027-07-09"]').click();
  assert.equal(await frame.locator('#picked').textContent(), 'Du 5 juillet 2027 au 9 juillet 2027, 4 nuits.');
  assert.equal(await frame.locator('.day[data-picked="between"]').count(), 3);
  assert.deepEqual(await axe(view), []);
  await shot(page, 'calendar-desktop-light');
  await frame.getByRole('button', { name: 'Demander un devis pour ces dates' }).click();
  await frame.locator('#status', { hasText: 'Demande envoyée' }).waitFor();
  // The button says the message left, and rests a moment: a second press does not ask twice.
  const sent = frame.locator('[data-action="quote"]');
  assert.equal(await sent.textContent(), 'Envoyé ↓');
  assert.equal(await sent.isDisabled(), true);
  const log = await page.evaluate(() => window.__log);
  // The message is written for the person, without ids; the ids go to the model beside it, before it.
  assert.deepEqual(log.find(message => message.method === 'ui/message').params.content, [
    { type: 'text', text: 'Fais-moi un devis pour cette annonce du 5 juillet 2027 au 9 juillet 2027.' },
  ]);
  const told = log.findIndex(message => message.method === 'ui/update-model-context');
  assert.ok(told >= 0 && told < log.findIndex(message => message.method === 'ui/message'));
  assert.deepEqual(log[told].params.structuredContent, {
    view: 'akoste-availability-calendar',
    listingId: 'listing-1',
    checkIn: '2027-07-05',
    checkOut: '2027-07-09',
  });
  await frame
    .locator('[data-action="quote"]', { hasText: 'Demander un devis pour ces dates' })
    .waitFor({ timeout: 8000 });
  assert.equal(await sent.isDisabled(), false);
  assert.equal(log.filter(message => message.method === 'tools/call').length, 0);
  await context.close();
});

test('in ChatGPT, picked dates are asked as a quote through its own bridge, as a follow-up message', async () => {
  const { page, frame, context } = await open({
    view: 'availability-calendar',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(nightsOf('2027-07-01', '2027-08-01')),
    input: JULY,
    openai: true,
  });
  await frame.locator('[data-date="2027-07-05"]').click();
  await frame.locator('[data-date="2027-07-09"]').click();
  await frame.getByRole('button', { name: 'Demander un devis pour ces dates' }).click();
  await frame.locator('#status', { hasText: 'Demande envoyée' }).waitFor();
  // The bridge posts to the page, which receives it after the view has said it is sent.
  await page.waitForFunction(() => window.__log.some(message => message.method === 'openai/followUp'));
  const log = await page.evaluate(() => window.__log);
  assert.deepEqual(log.find(message => message.method === 'openai/followUp').params, {
    prompt: 'Fais-moi un devis pour cette annonce du 5 juillet 2027 au 9 juillet 2027.',
    // ChatGPT scrolls the conversation to the message: said, not left to its default.
    scrollToBottom: true,
  });
  // ChatGPT reads the ids from the widget state's model content.
  assert.deepEqual(log.find(message => message.method === 'openai/widgetState').params.modelContent, {
    view: 'akoste-availability-calendar',
    listingId: 'listing-1',
    checkIn: '2027-07-05',
    checkOut: '2027-07-09',
  });
  assert.equal(log.filter(message => message.method === 'ui/message').length, 0);
  await context.close();
});

test('a view in full screen goes back to its place in the conversation before it asks there, so that the answer is seen', async () => {
  const { page, frame, context } = await open({
    view: 'availability-calendar',
    context: {
      theme: 'light',
      locale: 'fr-FR',
      availableDisplayModes: ['inline', 'fullscreen'],
      displayMode: 'fullscreen',
    },
    result: answered(nightsOf('2027-07-01', '2027-08-01')),
    input: JULY,
  });
  await frame.getByRole('button', { name: 'Quitter le plein écran' }).waitFor();
  await frame.locator('[data-date="2027-07-05"]').click();
  await frame.locator('[data-date="2027-07-09"]').click();
  await frame.getByRole('button', { name: 'Demander un devis pour ces dates' }).click();
  await page.waitForFunction(() => window.__log.some(message => message.method === 'ui/message'));
  const asked = (await page.evaluate(() => window.__log))
    .filter(message => ['ui/request-display-mode', 'ui/message'].includes(message.method))
    .map(message => [message.method, message.params.mode ?? message.params.content[0].text]);
  assert.deepEqual(asked, [
    ['ui/request-display-mode', 'inline'],
    ['ui/message', 'Fais-moi un devis pour cette annonce du 5 juillet 2027 au 9 juillet 2027.'],
  ]);
  await frame.getByRole('button', { name: 'Plein écran' }).waitFor();
  await frame.locator('#status', { hasText: 'Demande envoyée' }).waitFor();
  await context.close();

  // Inline, nothing is asked of the display.
  const inline = await open({
    view: 'availability-calendar',
    context: {
      theme: 'light',
      locale: 'fr-FR',
      availableDisplayModes: ['inline', 'fullscreen'],
      displayMode: 'inline',
    },
    result: answered(nightsOf('2027-07-01', '2027-08-01')),
    input: JULY,
  });
  await inline.frame.locator('[data-date="2027-07-05"]').click();
  await inline.frame.locator('[data-date="2027-07-09"]').click();
  await inline.frame.getByRole('button', { name: 'Demander un devis pour ces dates' }).click();
  await inline.page.waitForFunction(() => window.__log.some(message => message.method === 'ui/message'));
  assert.equal(
    (await inline.page.evaluate(() => window.__log)).filter(message => message.method === 'ui/request-display-mode')
      .length,
    0,
  );
  await inline.context.close();
});

test('the calendar says when picked dates include a night that is not free, and offers no quote for them', async () => {
  const { frame, context } = await open({
    view: 'availability-calendar',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered(nightsOf('2027-07-01', '2027-08-01', { taken: ['2027-07-14'] })),
    input: JULY,
  });
  await frame.locator('[data-date="2027-07-12"]').click();
  // The day a stay ends on may be a taken night: the traveller leaves that morning.
  await frame.locator('[data-date="2027-07-14"]').click();
  assert.equal(await frame.locator('.notice.warn').count(), 0);
  await frame.locator('[data-date="2027-07-12"]').click();
  await frame.locator('[data-date="2027-07-16"]').click();
  assert.equal(await frame.locator('.notice.warn').textContent(), 'These dates include a night that is not free.');
  assert.equal(await frame.locator('[data-action="quote"]').count(), 0);
  await context.close();
});

test('the calendar reads the next month through the host, with the same tool and the listing', async () => {
  const { page, frame, context } = await open({
    view: 'availability-calendar',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered(nightsOf('2027-07-01', '2027-08-01')),
    refreshed: answered(nightsOf('2027-08-01', '2027-09-01', { taken: ['2027-08-15'] })),
    input: JULY,
  });
  await frame.getByRole('button', { name: /Next month/ }).click();
  await frame.locator('.month h2', { hasText: 'August 2027' }).waitFor();
  const call = (await page.evaluate(() => window.__log)).find(message => message.method === 'tools/call');
  assert.deepEqual(call.params, {
    name: 'show_availability',
    arguments: { listingId: 'listing-1', from: '2027-08-01', to: '2027-09-01' },
  });
  assert.equal(await frame.locator('#summary').textContent(), '30 free nights of 31');
  await context.close();
});

for (const theme of ['light', 'dark']) {
  test(`the calendar on a phone, ${theme}: fits the width, and passes axe`, async () => {
    const { page, frame, view, context } = await open(
      {
        view: 'availability-calendar',
        context: { theme, locale: 'fr-FR' },
        result: answered(nightsOf('2027-07-01', '2027-08-01', { taken: ['2027-07-14'], imported: ['2027-07-20'] })),
        input: JULY,
      },
      { device: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } },
    );
    await frame.locator('.month').waitFor();
    await frame.locator('[data-date="2027-07-05"]').click();
    await frame.locator('[data-date="2027-07-08"]').click();
    const overflow = await view.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    assert.ok(overflow <= 0, `the view is ${overflow}px wider than its frame`);
    assert.deepEqual(await axe(view), []);
    await shot(page, `calendar-phone-${theme}`);
    await context.close();
  });
}

// ---- The host dashboard (show_host_dashboard): the bookings over a range, the listings and their occupancy read beside. ----
const hostBooking = (id, listingId, overrides = {}) => ({
  ...booking({ id, listingId, cancellationNow: undefined }),
  ...overrides,
});
const WEEK = { from: '2027-07-05', to: '2027-07-12' };
const DASHBOARD = [
  hostBooking('b-request', 'l-1', {
    status: 'requested',
    payment: null,
    checkIn: '2027-07-20',
    checkOut: '2027-07-24',
    expiresAt: '2027-07-06T12:00:00Z',
  }),
  hostBooking('b-arrival', 'l-1', { checkIn: '2027-07-06', checkOut: '2027-07-09' }),
  hostBooking('b-leaving', 'l-2', {
    checkIn: '2027-07-01',
    checkOut: '2027-07-07',
    payment: { ...booking().payment, status: 'paid', verified: true },
  }),
];
const MY_LISTINGS = answered({
  items: [
    { id: 'l-1', title: 'Maison face à la mer', status: 'published', arrivalInstructions: 'code 2468' },
    { id: 'l-2', title: 'Studio du port', status: 'published' },
    { id: 'l-3', title: 'Cabane', status: 'draft' },
  ],
});
const OCCUPANCY = answered({
  items: [
    { listingId: 'l-1', availableNights: 7, bookedNights: 3, occupancy: 42 },
    { listingId: 'l-2', availableNights: 7, bookedNights: 2, occupancy: 28 },
    { listingId: 'l-3', availableNights: 0, bookedNights: 0, occupancy: 0 },
  ],
});

test('the dashboard counts requests, arrivals, departures and payments due, names the listings and shows their occupancy', async () => {
  const { page, frame, view, context } = await open({
    view: 'host-dashboard',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered({ items: DASHBOARD }),
    input: WEEK,
    tools: { get_my_listings: MY_LISTINGS, get_host_occupancy: OCCUPANCY },
  });
  await frame.locator('tr[data-listing="l-3"]').waitFor();
  const counts = Object.fromEntries(
    await frame
      .locator('[data-count]')
      .evaluateAll(tiles => tiles.map(tile => [tile.dataset.count, tile.querySelector('strong').textContent])),
  );
  // b-arrival leaves on the 9th and b-leaving on the 7th: both inside the week.
  assert.deepEqual(counts, { requests: '1', arrivals: '1', departures: '2', due: '1' });
  assert.equal(await frame.locator('[data-booking="b-request"] h3').textContent(), 'Maison face à la mer');
  assert.equal(await frame.locator('tr[data-listing="l-2"] th .name').textContent(), 'Studio du port');
  assert.match(await frame.locator('tr[data-listing="l-1"]').textContent(), /3 \/ 7.*42 %/);
  assert.equal(await frame.locator('tr[data-listing="l-3"] .badge').textContent(), 'Brouillon');
  // Nothing private to a listing is shown, even where a read answers it.
  assert.doesNotMatch(await frame.locator('main').textContent(), /2468/);
  const log = await page.evaluate(() => window.__log);
  assert.deepEqual(
    log
      .filter(message => message.method === 'tools/call')
      .map(message => [message.params.name, message.params.arguments])
      .sort(),
    [
      ['get_host_occupancy', WEEK],
      ['get_my_listings', {}],
    ],
  );
  assert.deepEqual(await axe(view), []);
  await shot(page, 'dashboard-desktop-light');
  await context.close();
});

test('the dashboard sends accepting, declining and opening as the person’s request, and accepts nothing itself', async () => {
  const { page, frame, context } = await open({
    view: 'host-dashboard',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered({ items: DASHBOARD }),
    input: WEEK,
    tools: { get_my_listings: MY_LISTINGS, get_host_occupancy: OCCUPANCY },
  });
  await frame.locator('tr[data-listing="l-1"]').waitFor();
  const card = frame.locator('[data-booking="b-request"]');
  await card.getByRole('button', { name: 'Accept' }).click();
  await card.getByRole('button', { name: 'Decline' }).click();
  // A booking may be in several lists (arriving, leaving and owing in the same week): it is opened from the arrivals.
  await frame
    .getByRole('list', { name: 'Arrivals' })
    .locator('[data-booking="b-arrival"]')
    .getByRole('button', { name: 'Open' })
    .click();
  await page.waitForFunction(() => window.__log.filter(message => message.method === 'ui/message').length === 3);
  const log = await page.evaluate(() => window.__log);
  assert.deepEqual(
    log.filter(message => message.method === 'ui/message').map(message => message.params.content[0].text),
    [
      'I want to accept the booking request for “Maison face à la mer”, from Jul 20 to Jul 24.',
      'I want to decline the booking request for “Maison face à la mer”, from Jul 20 to Jul 24.',
      'Show me the booking of “Maison face à la mer”, from Jul 6 to Jul 9.',
    ],
  );
  const called = log.filter(message => message.method === 'tools/call').map(message => message.params.name);
  assert.ok(
    called.every(name => name === 'get_my_listings' || name === 'get_host_occupancy'),
    called.join(),
  );
  await context.close();
});

test('the dashboard shows the bookings by listing id when the listings cannot be read, and says the occupancy could not be', async () => {
  const refusal = {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify({ error: 'InsufficientScope', message: 'no', status: 403 }) }],
  };
  const { frame, context } = await open({
    view: 'host-dashboard',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered({ items: DASHBOARD }),
    input: WEEK,
    tools: { get_my_listings: refusal, get_host_occupancy: refusal },
  });
  await frame.locator('.notice.warn').nth(1).waitFor();
  assert.deepEqual(await frame.locator('.notice.warn').allTextContents(), [
    'Your listings could not be read.',
    'The listings’ occupancy could not be read.',
  ]);
  assert.equal(await frame.locator('[data-booking="b-request"] h3').textContent(), 'Listing l-1');
  await context.close();
});

/** What every section of the dashboard shows for an empty range: its counts at zero and the sentence each empty list says. */
async function emptyDashboard(frame) {
  const counts = Object.fromEntries(
    await frame
      .locator('[data-count]')
      .evaluateAll(tiles => tiles.map(tile => [tile.dataset.count, tile.querySelector('strong').textContent])),
  );
  assert.deepEqual(counts, { requests: '0', arrivals: '0', departures: '0', due: '0' });
  const empty = Object.fromEntries(
    await frame
      .locator('[data-empty]:not([data-empty="listings"])')
      .evaluateAll(nodes => nodes.map(node => [node.dataset.empty, node.textContent])),
  );
  assert.deepEqual(Object.keys(empty).sort(), ['arrivals', 'departures', 'due', 'elsewhere', 'requests']);
  assert.equal(await frame.locator('.booking').count(), 0);
  return empty;
}

const EMPTY_OCCUPANCY = answered({
  items: OCCUPANCY.structuredContent.items.map(entry => ({
    ...entry,
    bookedNights: 0,
    elsewhereNights: 0,
    occupancy: 0,
  })),
});

test('the dashboard of an empty range: the period, every count at zero, each list’s empty state, and the listings at 0 %', async () => {
  const errors = [];
  const { page, frame, view, context } = await open({
    view: 'host-dashboard',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered({ items: [] }),
    input: WEEK,
    tools: { get_my_listings: MY_LISTINGS, get_host_occupancy: EMPTY_OCCUPANCY },
  });
  page.on('pageerror', error => errors.push(error.message));
  await frame.locator('tr[data-listing="l-1"] .bar').waitFor();
  assert.equal(await frame.locator('h1').textContent(), 'Tableau de bord');
  assert.match(await frame.locator('#range').textContent(), /Du 5 juil\. au 11 juil\./);
  assert.equal(await frame.getByRole('button', { name: /Période précédente/ }).count(), 1);
  assert.equal(await frame.getByRole('button', { name: /Période suivante/ }).count(), 1);
  assert.deepEqual(await emptyDashboard(frame), {
    requests: 'Aucune demande en attente.',
    arrivals: 'Aucune arrivée sur la période.',
    departures: 'Aucun départ sur la période.',
    due: 'Aucun paiement attendu.',
    elsewhere: 'Aucun séjour pris ailleurs sur la période.',
  });
  // The listings stay visible without a booking, by name, each at 0 %.
  assert.equal(await frame.locator('tbody tr').count(), MY_LISTINGS.structuredContent.items.length);
  assert.equal(await frame.locator('tr[data-listing="l-2"] th .name').textContent(), 'Studio du port');
  assert.match(await frame.locator('tr[data-listing="l-1"]').textContent(), /0 \/ 7.*0 %/);
  assert.deepEqual(errors, []);
  assert.deepEqual(await axe(view), []);
  await shot(page, 'dashboard-empty');
  await context.close();
});

test('the dashboard of a host without a listing says so, beside the empty lists', async () => {
  const { frame, context } = await open({
    view: 'host-dashboard',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered({ items: [] }),
    input: WEEK,
    tools: { get_my_listings: answered({ items: [] }), get_host_occupancy: answered({ items: [] }) },
  });
  await frame.locator('[data-empty="listings"]').waitFor();
  assert.equal(await frame.locator('[data-empty="listings"]').textContent(), 'No listing yet.');
  await emptyDashboard(frame);
  assert.equal(await frame.locator('table').count(), 0);
  await context.close();
});

test('the dashboard names the listings while their occupancy is still unanswered', async () => {
  const { frame, context } = await open({
    view: 'host-dashboard',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered({ items: [] }),
    input: WEEK,
    tools: { get_my_listings: MY_LISTINGS },
    silent: ['get_host_occupancy'],
  });
  await frame.locator('tr[data-listing="l-2"]').waitFor();
  assert.equal(await frame.locator('tr[data-listing="l-2"] th .name').textContent(), 'Studio du port');
  assert.ok((await frame.locator('tr[data-listing="l-2"] .skeleton').count()) > 0);
  await emptyDashboard(frame);
  await context.close();
});

test('the dashboard draws its period and reads the occupancy when the host gives the arguments after the answer', async () => {
  const { page, frame, context } = await open({
    view: 'host-dashboard',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered({ items: [] }),
    input: WEEK,
    delivery: 'result-first',
    tools: { get_my_listings: MY_LISTINGS, get_host_occupancy: EMPTY_OCCUPANCY },
  });
  await frame.locator('tr[data-listing="l-1"] .bar').waitFor();
  assert.match(await frame.locator('#range').textContent(), /Jul 5 to Jul 11/);
  const calls = (await page.evaluate(() => window.__log)).filter(message => message.method === 'tools/call');
  assert.deepEqual(
    calls.filter(message => message.params.name === 'get_host_occupancy').map(message => message.params.arguments),
    [WEEK],
  );
  await emptyDashboard(frame);
  await context.close();
});

test('the dashboard in ChatGPT: the arguments and the answer from window.openai, the period read through the host', async () => {
  const errors = [];
  const { page, frame, context } = await open({
    view: 'host-dashboard',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered({ items: [] }),
    refreshed: answered({ items: [] }),
    input: WEEK,
    delivery: 'none',
    openai: { toolInput: WEEK, toolOutput: { items: [] } },
    tools: { get_my_listings: MY_LISTINGS, get_host_occupancy: EMPTY_OCCUPANCY },
  });
  page.on('pageerror', error => errors.push(error.message));
  await frame.locator('tr[data-listing="l-1"] .bar').waitFor();
  assert.match(await frame.locator('#range').textContent(), /Jul 5 to Jul 11/);
  await emptyDashboard(frame);
  await frame.getByRole('button', { name: /Next period/ }).click();
  await frame
    .locator('#range')
    .getByText(/Jul 12 to Jul 18/)
    .waitFor();
  const calls = (await page.evaluate(() => window.__log))
    .filter(message => message.method === 'tools/call')
    .map(message => [message.params.name, message.params.arguments]);
  assert.deepEqual(
    calls.find(([name]) => name === 'show_host_dashboard'),
    ['show_host_dashboard', { from: '2027-07-12', to: '2027-07-19' }],
  );
  // A later change of ChatGPT's globals (the theme) does not take the period the person chose back to the first.
  await frame
    .locator('main')
    .evaluate(() => window.dispatchEvent(new CustomEvent('openai:set_globals', { detail: { globals: {} } })));
  assert.match(await frame.locator('#range').textContent(), /Jul 12 to Jul 18/);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the dashboard in ChatGPT renders an answer given after it loaded, when ChatGPT says its globals changed', async () => {
  const { frame, context } = await open({
    view: 'host-dashboard',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered({ items: [] }),
    input: WEEK,
    delivery: 'none',
    openai: {},
    tools: { get_my_listings: MY_LISTINGS, get_host_occupancy: EMPTY_OCCUPANCY },
  });
  await frame.getByText('Loading the dashboard…').waitFor();
  await frame.locator('main').evaluate((main, week) => {
    window.openai.toolInput = week;
    window.openai.toolOutput = { items: [] };
    window.dispatchEvent(
      new CustomEvent('openai:set_globals', { detail: { globals: { toolInput: week, toolOutput: { items: [] } } } }),
    );
  }, WEEK);
  await frame.locator('tr[data-listing="l-1"] .bar').waitFor();
  assert.match(await frame.locator('#range').textContent(), /Jul 5 to Jul 11/);
  await emptyDashboard(frame);
  await context.close();
});

test('the dashboard reads the next period through the host, of the same length', async () => {
  const { page, frame, context } = await open({
    view: 'host-dashboard',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered({ items: DASHBOARD }),
    refreshed: answered({ items: [] }),
    input: WEEK,
    tools: { get_my_listings: MY_LISTINGS, get_host_occupancy: OCCUPANCY },
  });
  await frame.locator('tr[data-listing="l-1"]').waitFor();
  await frame.getByRole('button', { name: /Next period/ }).click();
  await frame.getByText('No request waiting.').waitFor();
  const calls = (await page.evaluate(() => window.__log))
    .filter(message => message.method === 'tools/call')
    .map(message => [message.params.name, message.params.arguments]);
  assert.deepEqual(
    calls.find(([name]) => name === 'show_host_dashboard'),
    ['show_host_dashboard', { from: '2027-07-12', to: '2027-07-19' }],
  );
  assert.deepEqual(calls.filter(([name]) => name === 'get_host_occupancy').at(-1), [
    'get_host_occupancy',
    { from: '2027-07-12', to: '2027-07-19' },
  ]);
  assert.match(await frame.locator('#range').textContent(), /Jul 12 to Jul 18/);
  await context.close();
});

for (const theme of ['light', 'dark']) {
  test(`the dashboard on a phone, ${theme}: fits the width, and passes axe`, async () => {
    const { page, frame, view, context } = await open(
      {
        view: 'host-dashboard',
        context: { theme, locale: 'fr-FR' },
        result: answered({ items: DASHBOARD }),
        input: WEEK,
        tools: { get_my_listings: MY_LISTINGS, get_host_occupancy: OCCUPANCY },
      },
      { device: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } },
    );
    await frame.locator('tr[data-listing="l-3"]').waitFor();
    const overflow = await view.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    assert.ok(overflow <= 0, `the view is ${overflow}px wider than its frame`);
    assert.deepEqual(await axe(view), []);
    await shot(page, `dashboard-phone-${theme}`);
    await context.close();
  });
}

// ---- The traveller dashboard (show_traveller_dashboard): the traveller's bookings with their stay, what is theirs to do read beside. ----
const trip = (id, listingId, overrides = {}) => ({
  id,
  listingId,
  travellerId: 'traveller-1',
  hostId: 'host-1',
  checkIn: '2027-07-06',
  checkOut: '2027-07-09',
  guests: 2,
  children: 0,
  lines: [{ label: 'Nights', for: 'host', amount: 30000 }],
  nightlyPrices: [],
  total: 30000,
  currency: 'EUR',
  cancellationPolicy: 'flexible',
  houseRules: { pets: false, smoking: false, events: false, checkInFrom: '16:00', checkOutBefore: '11:00' },
  status: 'confirmed',
  stay: 'upcoming',
  ...overrides,
});
const TRIPS = [
  trip('t-later', 'l-2', { checkIn: '2027-08-10', checkOut: '2027-08-12' }),
  trip('t-request', 'l-1', {
    status: 'requested',
    checkIn: '2027-09-01',
    checkOut: '2027-09-03',
    expiresAt: '2027-07-07T12:00:00Z',
  }),
  trip('t-now', 'l-1', { stay: 'ongoing', checkIn: '2027-07-05', checkOut: '2027-07-08' }),
  trip('t-gone', 'l-2', { stay: 'past', checkIn: '2027-05-01', checkOut: '2027-05-03' }),
  trip('t-cancelled', 'l-2', { status: 'cancelled', checkIn: '2027-07-20', checkOut: '2027-07-22' }),
];
const TRIP_TOOLS = {
  get_accommodation_details: answered({ id: 'l-1', title: 'Maison face à la mer', city: 'Châtelaillon-Plage' }),
  get_booking_payment: answered({ status: 'due', amount: 30000, currency: 'EUR', dueBy: '2027-07-06T10:00:00Z' }),
  get_arrival_instructions: answered({
    bookingId: 't-now',
    confirmable: true,
    arrival: null,
    instructions: 'code 2468',
  }),
  get_my_favourites: answered({
    items: [
      { id: 'f-1', title: 'Cabane du port', city: 'Porto', nightlyPrice: 9000, currency: 'EUR', status: 'published' },
    ],
  }),
  get_unread_messages: answered({ total: 2 }),
};

test('the trips: the next stay, what is to do, the stays to come, the favourites and the past, as the server placed each stay', async () => {
  const { page, frame, view, context } = await open({
    view: 'traveller-dashboard',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered({ items: TRIPS }),
    input: {},
    tools: TRIP_TOOLS,
  });
  await frame.locator('#favourites [data-listing="f-1"]').waitFor();
  await frame.locator('#todo [data-action="confirm"]').waitFor();
  const counts = Object.fromEntries(
    await frame
      .locator('[data-count]')
      .evaluateAll(tiles => tiles.map(tile => [tile.dataset.count, tile.querySelector('strong').textContent])),
  );
  // Two payments due, an arrival to confirm, a request waiting; the cancelled stay is nowhere.
  assert.deepEqual(counts, { coming: '3', todo: '4', unread: '2', favourites: '1' });
  // The next stay is the one under way, before those to come.
  assert.equal(await frame.locator('.next').getAttribute('data-booking'), 't-now');
  assert.match(await frame.locator('.next').textContent(), /Maison face à la mer.*En cours.*À payer/);
  assert.equal(await frame.locator('#past [data-booking]').getAttribute('data-booking'), 't-gone');
  assert.equal(await frame.locator('[data-booking="t-cancelled"]').count(), 0);
  assert.match(await frame.locator('#todo').textContent(), /Paiement à faire avant le/);
  assert.match(await frame.locator('#todo').textContent(), /En attente de la réponse de l’hôte/);
  // Nothing an arrival's read answers is shown but whether it is to confirm.
  assert.doesNotMatch(await frame.locator('main').textContent(), /2468/);
  const called = (await page.evaluate(() => window.__log))
    .filter(message => message.method === 'tools/call')
    .map(message => message.params.name);
  assert.deepEqual([...new Set(called)].sort(), [
    'get_accommodation_details',
    'get_arrival_instructions',
    'get_booking_payment',
    'get_my_favourites',
    'get_unread_messages',
  ]);
  // The arrival is read for the stay under way only, the payments for the confirmed stays to come.
  assert.equal(called.filter(name => name === 'get_arrival_instructions').length, 1);
  assert.equal(called.filter(name => name === 'get_booking_payment').length, 2);
  assert.deepEqual(await axe(view), []);
  await shot(page, 'trips-desktop-light');
  await context.close();
});

test('the trips send paying, confirming, opening and the passport as the person’s request, and pay nothing themselves', async () => {
  const { page, frame, context } = await open({
    view: 'traveller-dashboard',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered({ items: TRIPS }),
    input: {},
    tools: TRIP_TOOLS,
  });
  await frame.locator('#todo [data-action="confirm"]').waitFor();
  await frame.locator('#todo [data-booking="t-later"] [data-action="pay"]').click();
  await frame.locator('#todo [data-action="confirm"]').click();
  await frame.locator('.next [data-action="instructions"]').click();
  await frame.locator('#favourites [data-action="listing"]').click();
  await frame.getByRole('button', { name: 'See my passport' }).click();
  await page.waitForFunction(() => window.__log.filter(message => message.method === 'ui/message').length === 5);
  const log = await page.evaluate(() => window.__log);
  assert.deepEqual(
    log.filter(message => message.method === 'ui/message').map(message => message.params.content[0].text),
    [
      'I want to pay for my booking at “Maison face à la mer”, from Aug 10 to Aug 12.',
      'I want to confirm my arrival at “Maison face à la mer”.',
      'Show me the arrival instructions for “Maison face à la mer”.',
      'Show me the listing “Cabane du port”.',
      'Show me my passport.',
    ],
  );
  const called = log.filter(message => message.method === 'tools/call').map(message => message.params.name);
  assert.ok(
    called.every(name => name.startsWith('get_')),
    called.join(),
  );
  await context.close();
});

test('the trips show what they have when the other reads are refused: places by id, nothing to pay they cannot know', async () => {
  const refusal = {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify({ error: 'InsufficientScope', message: 'no', status: 403 }) }],
  };
  const { frame, context } = await open({
    view: 'traveller-dashboard',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered({ items: TRIPS }),
    input: {},
    tools: Object.fromEntries(Object.keys(TRIP_TOOLS).map(name => [name, refusal])),
  });
  await frame.getByText('The favourites could not be read.').waitFor();
  assert.equal(await frame.locator('.next h3').textContent(), 'Place l-1');
  const counts = Object.fromEntries(
    await frame
      .locator('[data-count]')
      .evaluateAll(tiles => tiles.map(tile => [tile.dataset.count, tile.querySelector('strong').textContent])),
  );
  // Only the request waiting is known to be to do; the unread and the favourites are not known.
  assert.deepEqual(counts, { coming: '3', todo: '1', unread: '—', favourites: '—' });
  await context.close();
});

test('the trips say so when there is no stay to come and nothing past', async () => {
  const { frame, context } = await open({
    view: 'traveller-dashboard',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered({ items: [] }),
    input: {},
    tools: TRIP_TOOLS,
  });
  await frame.getByText('Aucun séjour à venir. Demandez à l’assistant de chercher un logement.').waitFor();
  await frame.getByText('Rien à faire pour l’instant.').waitFor();
  await frame.getByText('Aucun voyage passé pour l’instant.').waitFor();
  await context.close();
});

for (const theme of ['light', 'dark']) {
  test(`the trips on a phone, ${theme}: fit the width, and pass axe`, async () => {
    const { page, frame, view, context } = await open(
      {
        view: 'traveller-dashboard',
        context: { theme, locale: 'fr-FR' },
        result: answered({ items: TRIPS }),
        input: {},
        tools: TRIP_TOOLS,
      },
      { device: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } },
    );
    await frame.locator('#favourites [data-listing="f-1"]').waitFor();
    const overflow = await view.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    assert.ok(overflow <= 0, `the view is ${overflow}px wider than its frame`);
    assert.deepEqual(await axe(view), []);
    await shot(page, `trips-phone-${theme}`);
    await context.close();
  });
}

// ---- The photo manager (manage_listing_photos): actions run through the host, the photos as each answer gives them. ----
const managed = urls => {
  const { id, title, status, photos } = listing(urls);
  return { id, title, status, photos };
};
// A function: the photos' origin is known once the servers listen.
const three = () => [`${photoOrigin}/p1.png`, `${photoOrigin}/p2.png`, `${photoOrigin}/p3.png`];
const reordered = (data, order) => ({ photos: order.map(i => data.photos[i]) });

test('the manager moves a photo through the host and shows the order the listing answered', async () => {
  const data = managed(three());
  const { page, frame, view, context } = await open({
    view: 'photo-manager',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(data),
    tools: { reorder_listing_photos: answered(reordered(data, [1, 0, 2])) },
  });
  await frame.locator('li.photo').nth(2).waitFor();
  assert.equal(await frame.locator('#count').textContent(), '3 photos, dans l’ordre où les voyageurs les voient');
  assert.equal(await frame.locator('li.photo').first().locator('[data-action="before"]').isDisabled(), true);
  assert.equal(await frame.locator('li.photo').last().locator('[data-action="after"]').isDisabled(), true);
  assert.deepEqual(await axe(view), []);
  await shot(page, 'photos-manager-desktop-light');
  await frame.getByRole('button', { name: 'Déplacer la photo 1 après la suivante' }).click();
  await frame.locator('#status', { hasText: 'Photo 1 placée en position 2.' }).waitFor();
  const call = (await page.evaluate(() => window.__log)).find(message => message.method === 'tools/call');
  assert.deepEqual(call.params, {
    name: 'reorder_listing_photos',
    arguments: { listingId: 'listing-1', photoIds: ['photo-2', 'photo-1', 'photo-3'] },
  });
  assert.deepEqual(await frame.locator('li.photo').evaluateAll(items => items.map(item => item.dataset.photo)), [
    'photo-2',
    'photo-1',
    'photo-3',
  ]);
  assert.equal(await frame.locator('li.photo').first().locator('.cover').textContent(), 'Couverture');
  await context.close();
});

test('the manager makes a photo the cover, and removes one only after a second tap', async () => {
  const data = managed(three());
  const { page, frame, context } = await open({
    view: 'photo-manager',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered(data),
    tools: {
      reorder_listing_photos: answered(reordered(data, [2, 0, 1])),
      remove_listing_photo: answered(reordered(data, [2, 1])),
    },
  });
  await frame.getByRole('button', { name: 'Make photo 3 the cover' }).click();
  await frame.locator('#status', { hasText: 'Photo made the cover.' }).waitFor();
  const calls = () =>
    page.evaluate(() => window.__log.filter(message => message.method === 'tools/call').map(message => message.params));
  assert.deepEqual((await calls())[0].arguments.photoIds, ['photo-3', 'photo-1', 'photo-2']);

  await frame.getByRole('button', { name: 'Remove photo 2' }).click();
  assert.match(await frame.locator('.confirm').textContent(), /Remove photo 2\? Travellers will no longer see it/);
  assert.equal((await calls()).length, 1, 'nothing is removed on the first tap');
  await frame.getByRole('button', { name: 'Keep' }).click();
  assert.equal(await frame.locator('.confirm').count(), 0);
  await frame.getByRole('button', { name: 'Remove photo 2' }).click();
  await frame.getByRole('button', { name: 'Remove the photo' }).click();
  await frame.locator('#status', { hasText: 'Photo removed.' }).waitFor();
  assert.deepEqual((await calls())[1], {
    name: 'remove_listing_photo',
    arguments: { listingId: 'listing-1', photoId: 'photo-1' },
  });
  assert.equal(await frame.locator('li.photo').count(), 2);
  await context.close();
});

test('the manager shows a refusal by its rule’s name and keeps the photos it had; adding is asked in the conversation', async () => {
  const data = managed(three());
  const refusal = {
    isError: true,
    content: [
      { type: 'text', text: JSON.stringify({ error: 'InvalidPhotoOrder', message: 'Not the photos', status: 422 }) },
    ],
  };
  const { page, frame, context } = await open({
    view: 'photo-manager',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered(data),
    tools: { reorder_listing_photos: refusal },
  });
  await frame.getByRole('button', { name: 'Move photo 2 before the previous one' }).click();
  await frame.getByRole('alert').waitFor();
  assert.match(
    await frame.getByRole('alert').textContent(),
    /InvalidPhotoOrder.*Refresh to see the photos as they are/,
  );
  assert.deepEqual(await frame.locator('li.photo').evaluateAll(items => items.map(item => item.dataset.photo)), [
    'photo-1',
    'photo-2',
    'photo-3',
  ]);
  await frame.getByRole('button', { name: 'Add photos' }).click();
  await frame.locator('#status', { hasText: 'Request sent' }).waitFor();
  const asked = (await page.evaluate(() => window.__log)).find(message => message.method === 'ui/message');
  assert.equal(asked.params.content[0].text, 'I want to add photos to my listing “Maison face à la mer”.');
  await context.close();
});

test('the manager marks a photo it cannot load and still lets the host remove it', async () => {
  const data = managed([`${photoOrigin}/p1.png`, `${photoOrigin}/expired.png`]);
  const { frame, context } = await open({
    view: 'photo-manager',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered(data),
  });
  await frame.locator('[data-missing="photo-2"]').waitFor();
  assert.equal(await frame.locator('[data-photo="photo-2"] [data-action="remove"]').isEnabled(), true);
  await context.close();
});

for (const theme of ['light', 'dark']) {
  test(`the manager on a phone, ${theme}: fits the width, and passes axe`, async () => {
    const { page, frame, view, context } = await open(
      { view: 'photo-manager', context: { theme, locale: 'fr-FR' }, result: answered(managed(three())) },
      { device: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } },
    );
    await frame.locator('li.photo').nth(2).waitFor();
    await frame
      .locator('li.photo')
      .nth(1)
      .getByRole('button', { name: /Retirer la photo 2/ })
      .click();
    const overflow = await view.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    assert.ok(overflow <= 0, `the view is ${overflow}px wider than its frame`);
    assert.deepEqual(await axe(view), []);
    await shot(page, `photos-manager-phone-${theme}`);
    await context.close();
  });
}

// ---- The listing editor (edit_listing): each form saved by its tool through the host, refusals shown beside it. ----
const editable = (overrides = {}) => {
  const all = listing([], { language: 'fr', defaultLanguage: 'fr', ...overrides });
  const keep = [
    'id',
    'title',
    'status',
    'description',
    'language',
    'defaultLanguage',
    'city',
    'capacity',
    'bedrooms',
    'beds',
    'bathrooms',
    'nightlyPrice',
    'cleaningFee',
    'currency',
    'cancellationPolicy',
    'minNights',
    'maxNights',
    'houseRules',
    'amenities',
  ];
  return Object.fromEntries(keep.map(key => [key, all[key]]));
};
const callsOf = page =>
  page.evaluate(() => window.__log.filter(message => message.method === 'tools/call').map(message => message.params));

test('the editor shows the listing in its forms and saves the description through describe_listing, in the minor unit', async () => {
  const data = editable();
  const { page, frame, view, context } = await open({
    view: 'listing-editor',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(data),
    tools: { describe_listing: answered({ ...data, title: 'Maison face à l’océan', nightlyPrice: 21050 }) },
  });
  await frame.locator('form[data-form="describe_listing"]').waitFor();
  assert.equal(await frame.getByLabel('Titre').inputValue(), 'Maison face à la mer');
  assert.equal(await frame.getByLabel('Prix par nuit (EUR)').inputValue(), '200');
  assert.equal(await frame.getByLabel('Annulation').inputValue(), 'flexible');
  assert.equal(await frame.getByLabel('Arrivée à partir de').inputValue(), '16:00');
  assert.equal(await frame.getByLabel('Wi-Fi').isChecked(), true);
  assert.equal(await frame.getByLabel('Piscine').isChecked(), false);
  // An amenity the fixed list lacks is shown as it is, never dropped in silence.
  assert.equal(await frame.getByLabel('washing-machine').isChecked(), true);
  assert.deepEqual(await axe(view), []);
  await shot(page, 'editor-desktop-light');

  await frame.getByLabel('Titre').fill('Maison face à l’océan');
  await frame.getByLabel('Prix par nuit (EUR)').fill('210.5');
  await frame.locator('[data-action="save-describe_listing"]').click();
  await frame.locator('form[data-form="describe_listing"] .saved', { hasText: 'enregistré' }).waitFor();
  assert.deepEqual((await callsOf(page))[0], {
    name: 'describe_listing',
    arguments: {
      listingId: 'listing-1',
      title: 'Maison face à l’océan',
      city: 'Châtelaillon-Plage',
      capacity: 4,
      nightlyPrice: 21050,
      cleaningFee: 2000,
      cancellationPolicy: 'flexible',
      description: data.description,
      bedrooms: 2,
      beds: 3,
      bathrooms: 1,
    },
  });
  assert.equal(await frame.getByLabel('Prix par nuit (EUR)').inputValue(), '210.5');
  await context.close();
});

test('the editor saves the rules, the stay and the amenities each through its tool, and shows a refusal by name beside its form', async () => {
  const data = editable();
  const refusal = {
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify({ error: 'UnknownAmenity', message: 'washing-machine is not on the list', status: 422 }),
      },
    ],
  };
  const { page, frame, context } = await open({
    view: 'listing-editor',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered(data),
    tools: {
      declare_house_rules: answered({ ...data, houseRules: { ...data.houseRules, pets: true, checkInFrom: '15:00' } }),
      set_stay_limits: answered({ ...data, minNights: 3 }),
      declare_amenities: refusal,
    },
  });
  await frame.getByLabel('Pets allowed').check();
  await frame.getByLabel('Check-in from').fill('15:00');
  await frame.locator('[data-action="save-declare_house_rules"]').click();
  await frame.locator('form[data-form="declare_house_rules"] .saved', { hasText: 'saved' }).waitFor();
  await frame.getByLabel('Fewest nights').fill('3');
  await frame.locator('[data-action="save-set_stay_limits"]').click();
  await frame.locator('form[data-form="set_stay_limits"] .saved', { hasText: 'saved' }).waitFor();
  await frame.getByLabel('Pool').check();
  await frame.locator('[data-action="save-declare_amenities"]').click();
  await frame.locator('form[data-form="declare_amenities"] [role="alert"]:not([hidden])').waitFor();
  assert.match(
    await frame.locator('form[data-form="declare_amenities"] [role="alert"]').textContent(),
    /UnknownAmenity\. washing-machine is not on the list/,
  );
  assert.deepEqual(
    (await callsOf(page)).map(({ name, arguments: args }) => [name, args]),
    [
      [
        'declare_house_rules',
        {
          listingId: 'listing-1',
          pets: true,
          smoking: false,
          events: false,
          checkInFrom: '15:00',
          checkOutBefore: '11:00',
        },
      ],
      ['set_stay_limits', { listingId: 'listing-1', minNights: 3, maxNights: 14 }],
      ['declare_amenities', { listingId: 'listing-1', amenities: ['wifi', 'pool', 'washing-machine'] }],
    ],
  );
  await context.close();
});

test('the editor sends nothing for a form whose required field is empty, and asks to publish in the conversation', async () => {
  const { page, frame, context } = await open({
    view: 'listing-editor',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered(editable()),
  });
  await frame.getByLabel('Title').fill('');
  await frame.locator('[data-action="save-describe_listing"]').click();
  assert.equal((await callsOf(page)).length, 0);
  await frame.getByRole('button', { name: 'Ask to publish' }).click();
  await frame.locator('#status', { hasText: 'Request sent' }).waitFor();
  const asked = (await page.evaluate(() => window.__log)).find(message => message.method === 'ui/message');
  assert.equal(asked.params.content[0].text, 'I want to publish my listing “Maison face à la mer”.');
  assert.equal((await callsOf(page)).length, 0);
  await context.close();
});

test('the editor never writes a translation over the listing’s own text, and reads it in its language', async () => {
  const translated = editable({ language: 'en', description: 'A bright house.' });
  const { page, frame, context } = await open({
    view: 'listing-editor',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered(translated),
    refreshed: answered(editable()),
    tools: { describe_listing: answered(translated) },
    input: { listingId: 'listing-1', language: 'en' },
  });
  await frame.locator('[data-action="read-default"]').waitFor();
  assert.equal(await frame.locator('#f-description').count(), 0);
  await frame.locator('[data-action="save-describe_listing"]').click();
  await frame.locator('form[data-form="describe_listing"] .saved').filter({ hasText: 'saved' }).waitFor();
  assert.equal('description' in (await callsOf(page))[0].arguments, false);
  await frame.locator('[data-action="read-default"]').click();
  await frame.locator('#f-description').waitFor();
  assert.deepEqual((await callsOf(page))[1], {
    name: 'edit_listing',
    arguments: { listingId: 'listing-1', language: 'fr' },
  });
  await context.close();
});

for (const theme of ['light', 'dark']) {
  test(`the editor on a phone, ${theme}: fits the width, and passes axe`, async () => {
    const { page, frame, view, context } = await open(
      { view: 'listing-editor', context: { theme, locale: 'fr-FR' }, result: answered(editable()) },
      { device: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } },
    );
    await frame.locator('form[data-form="declare_amenities"]').waitFor();
    const overflow = await view.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    assert.ok(overflow <= 0, `the view is ${overflow}px wider than its frame`);
    assert.deepEqual(await axe(view), []);
    await shot(page, `editor-phone-${theme}`);
    await context.close();
  });
}

/** A passport as show_my_passport answers it: the traveller's own, every element and its visibility. */
const passport = (overrides = {}) => ({
  accountId: 'account-1',
  firstName: 'Camille',
  lastName: 'Martin',
  presentation: 'J’aime les maisons calmes. <b>pas de balise</b>',
  languages: ['fr', 'en'],
  city: 'Lyon',
  since: '2025-04',
  photo: null,
  shown: ['presentation', 'languages'],
  visas: { emailVerified: true, twoFactor: false },
  welcome: { on: '2025-03-14' },
  stamps: [
    { bookingId: 'b2', city: 'Annecy', country: 'FR', month: '2026-08', appreciation: 'fun' },
    { bookingId: 'b1', city: 'Biarritz', country: 'FR', month: '2025-04', appreciation: null },
  ],
  preferences: { adults: 2, children: 1, pet: true, settings: ['Wi-Fi'], currency: 'EUR' },
  ...overrides,
});

test('the passport: the card as the host sees it, the stamps, the preferences; a switch shows an element through set_passport_visibility', async () => {
  const { page, frame, view, context } = await open({
    view: 'traveller-passport',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(passport()),
    input: {},
    tools: { set_passport_visibility: answered(passport({ shown: ['presentation', 'languages', 'city'] })) },
  });
  await frame.locator('h1', { hasText: 'Mon passeport' }).waitFor();
  const card = frame.locator('section.pass');
  assert.match(await card.textContent(), /Camille M\./);
  assert.match(await card.textContent(), /<b>pas de balise<\/b>/);
  assert.doesNotMatch(await card.textContent(), /Lyon/);
  assert.match(await card.textContent(), /Double authentification — à obtenir/);
  // Ink stamps: the appreciation its host gave on the band, the month in small, short where room is scarce (ADR 146).
  assert.deepEqual(
    await frame
      .locator('ul.stamps')
      .last()
      .locator('svg[role=img]')
      .evaluateAll(all => all.map(each => each.getAttribute('aria-label'))),
    ['Annecy, France, Fun, août 2026', 'Biarritz, France, avr. 2025', 'Bienvenue, Akoste, 14 mars 2025'],
  );
  assert.match(await frame.locator('ul.stamps').last().locator('.stamp').first().textContent(), /🎉 FUN/);
  // The welcome stamp is on the card a host sees, though the traveller shows no stamp (ADR 145).
  assert.deepEqual(
    await frame
      .locator('section.pass svg[role=img]')
      .evaluateAll(all => all.map(each => each.getAttribute('aria-label'))),
    ['Bienvenue, Akoste, 14 mars 2025'],
  );
  assert.equal(await frame.locator('section.pass .stamp').getAttribute('data-shape'), 'welcome');
  assert.match(await frame.locator('dl.prefs').textContent(), /2 adultes, 1 enfant/);
  const city = frame.locator('[data-element="city"]');
  assert.equal(await city.getAttribute('aria-pressed'), 'false');
  // A switch keeps its size, whatever a button's shared height, and its thumb sits in its middle.
  assert.deepEqual(
    await city.evaluate(button => {
      const thumb = getComputedStyle(button, '::after');
      return [button.getBoundingClientRect().height, getComputedStyle(button).alignItems, thumb.height];
    }),
    [26, 'center', '20px'],
  );
  await city.click();
  await frame.locator('section.pass', { hasText: 'Lyon' }).waitFor();
  assert.equal(await city.getAttribute('aria-pressed'), 'true');
  const calls = (await page.evaluate(() => window.__log)).filter(message => message.method === 'tools/call');
  assert.deepEqual(calls.at(-1).params, { name: 'set_passport_visibility', arguments: { shown: { city: true } } });
  await view.evaluate(() => Promise.all(document.getAnimations().map(each => each.finished)));
  assert.deepEqual(await axe(view), []);
  await shot(page, 'passport-desktop-light');
  await context.close();
});

/** A 1×1 PNG, inline as the passport answers a photo. */
const PHOTO =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

test('the passport: the traveller sees their own photo while it is hidden from hosts, and shows it in one gesture', async () => {
  const photo = { id: 'p1', url: '/accounts/passport-photos/p1', dataUrl: PHOTO };
  const { page, frame, view, context } = await open({
    view: 'traveller-passport',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(passport({ photo })),
    input: {},
    tools: { set_passport_visibility: answered(passport({ photo, shown: ['presentation', 'languages', 'photo'] })) },
  });
  await frame.locator('h1', { hasText: 'Mon passeport' }).waitFor();
  const own = frame.locator('.own-photo');
  assert.equal(await own.getAttribute('data-photo'), 'hidden');
  assert.ok((await own.locator('img').evaluate(img => img.decode().then(() => img.naturalWidth))) > 0);
  assert.match(await own.textContent(), /Cachée aux hôtes/);
  assert.equal(await frame.locator('section.pass img').count(), 0);
  await frame.locator('[data-action="show-photo"]').click();
  await frame.locator('section.pass img.face').waitFor();
  assert.equal(await own.getAttribute('data-photo'), 'shown');
  assert.equal(await frame.locator('[data-action="show-photo"]').count(), 0);
  const calls = (await page.evaluate(() => window.__log)).filter(message => message.method === 'tools/call');
  assert.deepEqual(calls.at(-1).params, { name: 'set_passport_visibility', arguments: { shown: { photo: true } } });
  await view.evaluate(() => Promise.all(document.getAnimations().map(each => each.finished)));
  assert.deepEqual(await axe(view), []);
  await shot(page, 'passport-own-photo');
  await context.close();
});

/** A passport as show_traveller_passport answers it to a host: what the traveller shows, nothing else. */
const hostPassport = (overrides = {}) => ({
  accountId: 'account-1',
  name: 'Camille M.',
  visas: { emailVerified: true, twoFactor: false },
  welcome: { on: '2025-03-14' },
  photo: { id: 'p1', url: '/accounts/passport-photos/p1', dataUrl: PHOTO },
  presentation: 'J’aime les maisons calmes. <b>pas de balise</b>',
  languages: ['fr', 'en'],
  city: 'Lyon',
  stamps: [{ bookingId: 'b2', city: 'Annecy', country: 'FR', month: '2026-08', appreciation: 'fun' }],
  ...overrides,
});

test('the passport as the host reads it: the card, the stamps and the reviews by hosts read through get_guest_reviews', async () => {
  const { page, frame, view, context } = await open({
    view: 'host-traveller-passport',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(hostPassport()),
    input: { accountId: 'account-1' },
    tools: {
      get_guest_reviews: answered({
        items: [
          {
            id: 'r1',
            bookingId: 'b2',
            authorId: 'h1',
            rating: 5,
            comment: 'Parfait.',
            appreciation: 'fun',
            createdAt: '2026-08-12T10:00:00Z',
          },
          {
            id: 'r2',
            bookingId: 'b1',
            authorId: 'h2',
            rating: 4,
            comment: null,
            appreciation: null,
            createdAt: '2025-04-12T10:00:00Z',
          },
        ],
      }),
    },
  });
  await frame.locator('h1', { hasText: 'Passeport du voyageur' }).waitFor();
  const card = frame.locator('section.pass');
  assert.match(await card.textContent(), /Camille M\./);
  assert.match(await card.textContent(), /<b>pas de balise<\/b>/);
  assert.match(await card.textContent(), /Lyon/);
  assert.match(await card.textContent(), /Double authentification — pas encore/);
  assert.ok((await card.locator('img.face').evaluate(img => img.decode().then(() => img.naturalWidth))) > 0);
  await frame.locator('p.rating').waitFor();
  assert.match(await frame.locator('p.rating').textContent(), /4,5 \/ 5 · 2 avis/);
  assert.match(await frame.locator('ul.reviews').textContent(), /Parfait\./);
  assert.deepEqual(
    await frame.locator('ul.stamps svg[role=img]').evaluateAll(all => all.map(each => each.getAttribute('aria-label'))),
    ['Annecy, France, Fun, août 2026', 'Bienvenue, Akoste, 14 mars 2025'],
  );
  const calls = (await page.evaluate(() => window.__log)).filter(message => message.method === 'tools/call');
  assert.deepEqual(calls.at(-1).params, { name: 'get_guest_reviews', arguments: { travellerId: 'account-1' } });
  await view.evaluate(() => Promise.all(document.getAnimations().map(each => each.finished)));
  assert.deepEqual(await axe(view), []);
  await shot(page, 'host-passport-desktop-light');
  await context.close();
});

test('the passport as the host reads it, on a phone, dark, in English: what the traveller hides is absent, and it fits', async () => {
  const { page, frame, view, context } = await open(
    {
      view: 'host-traveller-passport',
      context: { theme: 'dark', locale: 'en-GB' },
      result: answered({
        accountId: 'account-1',
        name: 'Camille M.',
        visas: { emailVerified: false, twoFactor: false },
        welcome: { on: '2026-12-11' },
      }),
      input: { accountId: 'account-1' },
      tools: { get_guest_reviews: answered({ items: [] }) },
    },
    { device: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true }, colorScheme: 'dark' },
  );
  await frame.locator('h1', { hasText: 'Traveller passport' }).waitFor();
  assert.equal(await frame.locator('section.pass img').count(), 0);
  assert.match(await frame.locator('section.pass .face').textContent(), /CM/);
  assert.match(await frame.locator('main').textContent(), /No stay stamp shown/);
  assert.deepEqual(
    await frame.locator('ul.stamps svg[role=img]').evaluateAll(all => all.map(each => each.getAttribute('aria-label'))),
    ['Welcome, Akoste, Dec 11, 2026'],
  );
  await frame.locator('main', { hasText: 'No review by a host yet' }).waitFor();
  const overflow = await view.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  assert.ok(overflow <= 0, `the view is ${overflow}px wider than its frame`);
  assert.deepEqual(await axe(view), []);
  await shot(page, 'host-passport-phone-dark');
  await context.close();
});

test('the passport on a phone, dark, in English: fits the width, says what is missing, and passes axe', async () => {
  const { page, frame, view, context } = await open(
    {
      view: 'traveller-passport',
      context: { theme: 'dark', locale: 'en-GB' },
      result: answered(passport({ firstName: null, lastName: null, stamps: [], preferences: null })),
      input: {},
    },
    { device: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true }, colorScheme: 'dark' },
  );
  await frame.locator('h1', { hasText: 'My passport' }).waitFor();
  assert.match(await frame.locator('section.pass').textContent(), /Akoste traveller/);
  assert.match(await frame.locator('main').textContent(), /No stay stamp yet/);
  assert.match(await frame.locator('main').textContent(), /No preference saved/);
  const overflow = await view.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  assert.ok(overflow <= 0, `the view is ${overflow}px wider than its frame`);
  await view.evaluate(() => Promise.all(document.getAnimations().map(each => each.finished)));
  assert.deepEqual(await axe(view), []);
  await shot(page, 'passport-phone-dark');
  await context.close();
});

// ---- The trip (plan_trip): the trip as a calendar, each stage and its options; a quote, and keeping it, asked in the conversation. ----
const option = (id, title, photo, total, overrides = {}) => ({
  id,
  title,
  city: 'Annecy',
  rating: { overall: 4.6, count: 12 },
  currency: 'EUR',
  photos: photo ? [{ id: `${id}-photo`, url: photo }] : [],
  total,
  ...overrides,
});
const plannedTrip = () => ({
  start: '2027-07-05',
  end: '2027-07-10',
  nights: 5,
  guests: '2',
  stages: [
    {
      label: 'Lyon',
      found: 2,
      place: { name: 'Lyon', lat: null, lng: null },
      checkIn: '2027-07-05',
      checkOut: '2027-07-07',
      nights: 2,
      options: [option('l-1', 'Loft des Pentes', `${photoOrigin}/p1.png`, 24000, { city: 'Lyon' })],
    },
    {
      label: 'Annecy <b>lac</b>',
      found: 3,
      place: { name: 'Annecy <b>lac</b>', lat: null, lng: null },
      widenedToKm: 60,
      checkIn: '2027-07-07',
      checkOut: '2027-07-10',
      nights: 3,
      options: [
        option('l-2', 'Chalet du lac', `${photoOrigin}/p2.png`, 51000),
        option('l-3', 'Studio du vieux port', null, 39000),
      ],
    },
  ],
  cheapest: { total: 63000, currency: 'EUR' },
  keep: {
    stages: [
      { place: { name: 'Lyon', lat: null, lng: null }, checkIn: '2027-07-05', checkOut: '2027-07-07' },
      { place: { name: 'Annecy', lat: null, lng: null }, checkIn: '2027-07-07', checkOut: '2027-07-10' },
    ],
  },
});
const TRIP_INPUT = {
  start: '2027-07-05',
  stages: [
    { city: 'Lyon', nights: 2 },
    { city: 'Annecy', nights: 3 },
  ],
  guests: '2',
};

// ---- The trip on a phone in ChatGPT (ADR 231): in its place in the conversation, its frame stayed higher than what it drew, the
// rest the host's black, because the view told the document's scroll height, never less than the frame it was given. ----
/** Waits until the last height the view told (by `method`) is the height it draws, once its photos and map are in; answers it. */
async function settled(page, view, method, heightOf) {
  for (let tries = 0; tries < 50; tries++) {
    const told = await page.evaluate(
      name => window.__log.filter(message => message.method === name).at(-1)?.params ?? null,
      method,
    );
    const drawn = await view.evaluate(() => Math.ceil(document.body.getBoundingClientRect().height));
    if (told !== null && heightOf(told) === drawn) return drawn;
    await new Promise(done => setTimeout(done, 100));
  }
  assert.fail(`the view never told the height it draws (${method})`);
}

test('the trip in its place tells the height of what it draws, not the height of the frame it was given', async () => {
  // The host gives the frame more than the trip draws, as a host's first guess or a return from the full screen leaves it.
  const { page, view, context } = await open(
    {
      view: 'trip',
      context: { theme: 'dark', locale: 'fr-FR' },
      result: answered(plannedTrip()),
      input: TRIP_INPUT,
      frameHeight: 4000,
    },
    { device: devices['iPhone 13'], colorScheme: 'dark' },
  );
  const drawn = await settled(page, view, 'ui/notifications/size-changed', params => params.height);
  assert.ok(drawn < 4000, `the trip draws ${drawn}px, less than its frame`);
  assert.equal(await view.evaluate(() => getComputedStyle(document.body).paddingTop), '0px');
  await context.close();
});

test('the trip tells ChatGPT its height the way it documents, and again once back from the full screen', async () => {
  const { page, frame, view, context } = await open(
    {
      view: 'trip',
      context: { theme: 'light', locale: 'fr-FR', availableDisplayModes: ['inline', 'fullscreen'] },
      openai: { displayMode: 'inline' },
      result: answered(plannedTrip()),
      input: TRIP_INPUT,
      frameHeight: 4000,
    },
    { device: devices['iPhone 13'] },
  );
  const drawn = await settled(page, view, 'openai/intrinsicHeight', params => params);
  // Into the full screen and back: the frame is told the view's height again, not the screen's.
  await page.evaluate(() => (window.__log.length = 0));
  await frame.getByRole('button', { name: 'Plein écran' }).click();
  await frame.getByRole('button', { name: 'Quitter le plein écran' }).click();
  const again = await settled(page, view, 'ui/notifications/size-changed', params => params.height);
  assert.ok(Math.abs(again - drawn) <= 2, `back in its place, the view says ${again}px, it draws ${drawn}px`);
  await context.close();
});

test('the trip in full screen keeps clear of the controls the host says it draws over it, and fills the screen', async () => {
  const { page, frame, view, context } = await open(
    {
      view: 'trip',
      context: {
        theme: 'dark',
        locale: 'fr-FR',
        displayMode: 'fullscreen',
        availableDisplayModes: ['inline', 'fullscreen'],
        safeAreaInsets: { top: 72, right: 0, bottom: 140, left: 0 },
      },
      result: answered(plannedTrip()),
      input: TRIP_INPUT,
    },
    { device: devices['iPhone 13'], colorScheme: 'dark' },
  );
  await frame.locator('section.leg').nth(1).waitFor();
  const title = await frame.locator('h1').first().boundingBox();
  assert.ok(title.y >= 72, `the title starts at ${title.y}px, under the host's 72px`);
  const room = await view.evaluate(() => ({
    bottom: parseFloat(getComputedStyle(document.body).paddingBottom),
    height: document.body.getBoundingClientRect().height,
    screen: innerHeight,
  }));
  assert.ok(room.bottom >= 140, `the page keeps ${room.bottom}px clear at its end`);
  assert.ok(room.height >= room.screen, 'the full screen is filled to its bottom, in the view’s own background');
  await shot(page, 'trip-fullscreen-phone-dark');
  await context.close();
});

test('the trip shows its nights as a calendar in each stage’s colour, each stage’s options priced, and the cheapest total', async () => {
  const { page, frame, view, context } = await open({
    view: 'trip',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(plannedTrip()),
    input: TRIP_INPUT,
  });
  await frame.locator('section.leg').nth(1).waitFor();
  const text = (await frame.locator('main').textContent()).replace(/\s/g, ' ');
  assert.match(text, /5 nuits · 2 étapes/);
  assert.match(text, /À partir de 630,00 € pour tout le séjour/);
  // Five nights, the first a Monday: no empty cell before it; two in the first stage's colour, three in the second's.
  assert.equal(await frame.locator('.calendar .night.s0').count(), 2);
  assert.equal(await frame.locator('.calendar .night.s1').count(), 3);
  assert.equal(
    await frame
      .locator('.calendar .night')
      .first()
      .locator('xpath=preceding-sibling::div[not(@class="weekday")]')
      .count(),
    0,
  );
  const second = frame.locator('section.leg').nth(1);
  // Host and person text is text: a tag in a place's name is shown, never parsed.
  assert.match(await second.locator('h2').textContent(), /Étape 2 · Annecy <b>lac<\/b>/);
  assert.equal(await second.locator('h2 b').count(), 0);
  assert.match(await second.textContent(), /recherche élargie à 60 km/);
  assert.equal(await second.locator('article.option').count(), 2);
  assert.match((await second.locator('article.option').nth(0).textContent()).replace(/\s/g, ' '), /510,00 €/);
  assert.equal(await second.locator('article.option').nth(1).locator('.missing').textContent(), 'Pas encore de photo');
  await second.getByRole('button', { name: 'Demander un devis' }).first().click();
  await frame.locator('#status', { hasText: 'Demande envoyée' }).waitFor();
  const request = (await page.evaluate(() => window.__log)).find(message => message.method === 'ui/message');
  assert.deepEqual(request.params.content, [
    { type: 'text', text: 'Fais-moi un devis pour « Chalet du lac » du mer. 7 juil. au sam. 10 juil.' },
  ]);
  // A trip planned and not kept yet: keeping it is asked in the conversation, where the person agrees.
  await frame.getByRole('button', { name: 'Garder ce voyage' }).click();
  // The status already says the quote was sent: the second message itself is waited for.
  await page.waitForFunction(() => window.__log.filter(message => message.method === 'ui/message').length === 2);
  const keep = (await page.evaluate(() => window.__log)).filter(message => message.method === 'ui/message').at(-1);
  assert.deepEqual(keep.params.content, [
    { type: 'text', text: 'Garde ce voyage dans mes voyages, pour le partager avec mon groupe.' },
  ]);
  assert.deepEqual(await axe(view), []);
  await shot(page, 'trip-desktop-light');
  await context.close();
});

test('the trip says when a stage has no free accommodation, and gives no total', async () => {
  const full = plannedTrip();
  const incomplete = {
    ...full,
    stages: [full.stages[0], { ...full.stages[1], widenedToKm: undefined, options: [] }],
    cheapest: null,
  };
  const { frame, context } = await open({
    view: 'trip',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered(incomplete),
    input: TRIP_INPUT,
  });
  await frame.locator('section.leg').nth(1).waitFor();
  const text = await frame.locator('main').textContent();
  assert.match(text, /A stage has no free accommodation yet/);
  assert.match(text, /No accommodation free on these dates/);
  assert.doesNotMatch(text, /for the whole trip/);
  await context.close();
});

test('a kept trip (ADR 179): its name, a booked stage without options, each visit under the stage whose days hold it', async () => {
  const full = plannedTrip();
  const kept = {
    ...full,
    trip: { id: 't-1', name: 'Les Alpes en famille' },
    today: '2027-07-08',
    map: { url: `${photoOrigin}/tiles/{z}/{x}/{y}.png`, attribution: '© OpenStreetMap' },
    days: [
      {
        day: '2027-07-08',
        route: 'https://www.google.com/maps/dir/?api=1&origin=Annecy&destination=Annecy&waypoints=45.9%2C6.13',
        points: [
          { n: null, label: 'Annecy', kind: 'stage', lat: 45.899, lng: 6.129 },
          { n: 1, label: 'Le lac <i>bleu</i>', kind: 'nature', lat: 45.9, lng: 6.13 },
        ],
      },
    ],
    stages: [
      {
        ...full.stages[0],
        stageId: 's-1',
        place: { name: 'Lyon', lat: 45.76, lng: 4.84 },
        route: 'https://www.google.com/maps/dir/?api=1&destination=45.76%2C4.84',
        options: [],
        booking: { id: 'b-1', cancelled: false, listingTitle: 'Loft des Pentes' },
      },
      {
        ...full.stages[1],
        stageId: 's-2',
        place: { name: 'Annecy', lat: null, lng: null },
        route: 'https://www.google.com/maps/dir/?api=1&origin=45.76%2C4.84&destination=Annecy',
        booking: null,
      },
    ],
    visits: [
      {
        id: 'v-2',
        title: 'Le lac <i>bleu</i>',
        kind: 'nature',
        day: '2027-07-08',
        time: '10:00',
        duration: 90,
        place: { name: 'Annecy', lat: 45.9, lng: 6.13 },
        route: 'https://www.google.com/maps/dir/?api=1&destination=45.9%2C6.13',
        note: 'Pique-nique',
      },
      { id: 'v-1', title: 'Fourvière', day: '2027-07-05', time: null, duration: null, place: null, note: null },
      {
        id: 'v-3',
        title: 'Retour par Chambéry',
        day: '2027-07-10',
        time: null,
        duration: null,
        place: null,
        note: null,
      },
    ],
  };
  const { page, frame, view, context } = await open({
    view: 'trip',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(kept),
    input: { tripId: 't-1' },
  });
  await frame.locator('section.leg').nth(1).waitFor();
  assert.equal(await frame.locator('h1').textContent(), 'Les Alpes en famille');
  const first = frame.locator('section.leg').nth(0);
  assert.match(await first.textContent(), /Réservé : Loft des Pentes/);
  assert.equal(await first.locator('article.option').count(), 0);
  assert.equal(await first.locator('[data-visit]').count(), 1);
  const second = frame.locator('section.leg').nth(1);
  assert.match(
    (await second.locator('[data-visit="v-2"]').textContent()).replace(/\s/g, ' '),
    /10:00.*1 h 30.*Le lac <i>bleu<\/i>.*Annecy.*Pique-nique/,
  );
  // The visits are listed by day, under the day's date; one with no time says so.
  assert.match(await second.locator('.visit-day h4').first().textContent(), /jeu\. 8 juil\./);
  assert.equal(await second.locator('[data-visit="v-2"] .title').textContent(), 'Le lac <i>bleu</i>');
  assert.equal(await second.locator('[data-visit="v-2"] .place').textContent(), 'Annecy');
  assert.match(await first.locator('[data-visit="v-1"] .when').textContent(), /Journée/);
  assert.equal(await second.locator('[data-visit] i').count(), 0);
  // A visit on the day of departure is in no stage's nights: it is listed after the stages.
  const other = frame.locator('section.leg').nth(2);
  assert.match(await other.textContent(), /Autres visites du voyage.*Retour par Chambéry/);
  assert.doesNotMatch(await frame.locator('main').textContent(), /n’a pas encore d’hébergement libre/);
  assert.match(await frame.locator('.calendar .night').first().textContent(), /1 visite/);
  // Each visit shows its kind, as an icon and a colour; a visit with none is "other".
  assert.equal(await second.locator('[data-visit="v-2"]').getAttribute('data-kind'), 'nature');
  assert.equal(await second.locator('[data-visit="v-2"] .kind').getAttribute('aria-label'), 'Nature');
  assert.equal(await first.locator('[data-visit="v-1"]').getAttribute('data-kind'), 'other');
  // A visit, then a stage, asked in detail in the conversation: the visit itself, the stage's route and its visits.
  await second.locator('[data-visit="v-2"] button.visit-open').click();
  await page.waitForFunction(() => window.__log.filter(message => message.method === 'ui/message').length === 1);
  await second.locator('[data-stage-more]').click();
  await page.waitForFunction(() => window.__log.filter(message => message.method === 'ui/message').length === 2);
  const [visitAsk, stageAsk] = (await page.evaluate(() => window.__log))
    .filter(message => message.method === 'ui/message')
    .map(message => message.params.content[0].text);
  assert.equal(
    visitAsk,
    'Parle-moi en détail de « Le lac <i>bleu</i> » (Annecy), prévu le jeu. 8 juil. à 10:00 : ce qu’on y fait, combien de temps prévoir, comment y aller depuis l’hébergement de l’étape, et des conseils pratiques.',
  );
  assert.match(
    stageAsk,
    /^Détaille l’étape 2 de mon voyage, .* : l’itinéraire depuis .*, puis chaque visite prévue en détail \(Le lac <i>bleu<\/i>\)/,
  );
  // The route plan_trip answers to each stage, from the stage before, and to each visit with a place, opened by the host.
  assert.equal(await first.locator('[data-stage-route]').textContent(), 'Itinéraire');
  assert.equal(await second.locator('[data-stage-route]').textContent(), 'Itinéraire depuis Lyon');
  assert.equal(await first.locator('[data-visit="v-1"] .route').count(), 0);
  assert.equal(await second.locator('[data-route="v-2"]').getAttribute('aria-label'), 'Itinéraire jusqu’à Annecy');
  await second.locator('[data-stage-route]').click();
  await page.waitForFunction(() => window.__log.filter(message => message.method === 'ui/open-link').length === 1);
  await second.locator('[data-route="v-2"]').click();
  await page.waitForFunction(() => window.__log.filter(message => message.method === 'ui/open-link').length === 2);
  assert.deepEqual(
    (await page.evaluate(() => window.__log))
      .filter(message => message.method === 'ui/open-link')
      .map(message => message.params.url),
    [
      'https://www.google.com/maps/dir/?api=1&origin=45.76%2C4.84&destination=Annecy',
      'https://www.google.com/maps/dir/?api=1&destination=45.9%2C6.13',
    ],
  );
  assert.doesNotMatch(await frame.locator('#status').textContent(), /ne s’est pas ouvert/);
  // The day's map: the tiles from the address the answer gives, the stage a house and the visit its number; and its route.
  const map = second.locator('.day-map');
  assert.equal(await map.getAttribute('aria-label'), 'Carte du jour : Annecy, 1. Le lac <i>bleu</i>');
  assert.ok((await map.locator('img.tile').count()) >= 2);
  // The tiles load from the address the answer gives, under the frame's policy.
  assert.match(await map.locator('img.tile').first().getAttribute('src'), /\/tiles\/\d+\/\d+\/\d+\.png$/);
  await map
    .locator('img.tile')
    .first()
    .evaluate(img => img.decode());
  assert.deepEqual(await map.locator('.pin').allTextContents(), ['⌂', '1']);
  assert.equal(await map.locator('.pin.k-nature').count(), 1);
  assert.equal(await map.locator('.path polyline').count(), 1);
  assert.equal(await map.locator('.credit').textContent(), '© OpenStreetMap');
  assert.equal(await first.locator('.day-map').count(), 0);
  await second.locator('[data-day-route="2027-07-08"]').click();
  await page.waitForFunction(() => window.__log.filter(message => message.method === 'ui/open-link').length === 3);
  assert.equal(
    (await page.evaluate(() => window.__log)).filter(message => message.method === 'ui/open-link').at(-1).params.url,
    'https://www.google.com/maps/dir/?api=1&origin=Annecy&destination=Annecy&waypoints=45.9%2C6.13',
  );
  // What to do now, asked with the trip's context: the server's day, the stage it falls in, the day's programme.
  await frame.locator('[data-now]').click();
  await page.waitForFunction(() => window.__log.filter(message => message.method === 'ui/message').length === 3);
  assert.equal(
    (await page.evaluate(() => window.__log)).filter(message => message.method === 'ui/message').at(-1).params
      .content[0].text,
    'Que faire maintenant ? Nous sommes le jeu. 8 juil., à l’étape 2 de mon voyage « Les Alpes en famille » (Annecy <b>lac</b>). Au programme aujourd’hui : 10:00 Le lac <i>bleu</i>. Propose-moi quoi faire à partir de maintenant, selon l’heure et le temps qu’il fait, avec l’itinéraire pour y aller.',
  );
  // A kept trip is not offered to be kept again.
  assert.equal(await frame.getByRole('button', { name: 'Garder ce voyage' }).count(), 0);
  assert.deepEqual(await axe(view), []);
  await shot(page, 'trip-kept-trip');
  await context.close();
});

test('a kept trip: a stage booked elsewhere is booked, and each visit says whether it is to book or booked', async () => {
  const full = plannedTrip();
  const kept = {
    ...full,
    trip: { id: 't-1', name: 'Les Alpes' },
    stages: [
      { ...full.stages[0], stageId: 's-1', options: [], booking: null, bookedElsewhere: null },
      {
        ...full.stages[1],
        stageId: 's-2',
        options: [],
        booking: null,
        bookedElsewhere: { name: 'Camping <b>du lac</b>', address: '1 route du Lac', reference: 'CL-7' },
      },
    ],
    visits: [
      {
        id: 'v-1',
        title: 'Dîner',
        kind: 'meal',
        day: full.stages[0].checkIn,
        time: '20:00',
        reservation: 'needed',
        reservationRef: null,
      },
      {
        id: 'v-2',
        title: 'Bateau',
        kind: 'activity',
        day: full.stages[1].checkIn,
        time: null,
        reservation: 'booked',
        reservationRef: 'B-12',
      },
      {
        id: 'v-3',
        title: 'Balade',
        kind: 'walk',
        day: full.stages[1].checkIn,
        time: null,
        reservation: 'none',
        reservationRef: null,
      },
    ],
  };
  const { frame, view, context } = await open({
    view: 'trip',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(kept),
    input: { tripId: 't-1' },
  });
  await frame.locator('section.leg').nth(1).waitFor();
  const [first, second] = [frame.locator('section.leg').nth(0), frame.locator('section.leg').nth(1)];
  // The stage with nothing free still says so; the one booked elsewhere says it is booked, with what the members gave.
  assert.match(await first.textContent(), /Aucun hébergement libre/);
  assert.equal(await second.locator('[data-elsewhere]').count(), 1);
  assert.match(
    await second.locator('[data-elsewhere]').textContent(),
    /^Réservé ailleurs : Camping <b>du lac<\/b>1 route du Lac · CL-7$/,
  );
  assert.doesNotMatch(await second.textContent(), /Aucun hébergement libre/);
  assert.equal(await frame.locator('[data-visit="v-1"] [data-resa="needed"]').textContent(), 'À réserver');
  assert.equal(await frame.locator('[data-visit="v-2"] [data-resa="booked"]').textContent(), 'Réservé · B-12');
  assert.equal(await frame.locator('[data-visit="v-3"] [data-resa]').count(), 0);
  assert.deepEqual(await axe(view), []);
  await context.close();
});

test('a kept trip on a phone, dark: a visit is a card whose title, place and note run across its width, its route below', async () => {
  const full = plannedTrip();
  const kept = {
    ...full,
    trip: { id: 't-1', name: 'Paris en famille' },
    today: '2027-07-12',
    map: { url: `${photoOrigin}/tiles/{z}/{x}/{y}.png`, attribution: '© OpenStreetMap' },
    days: [
      {
        day: '2027-07-12',
        route: 'https://www.google.com/maps/dir/?api=1&origin=Paris&destination=Paris&waypoints=48.843%2C2.36',
        points: [
          { n: null, label: 'Paris', kind: 'stage', lat: 48.853, lng: 2.349 },
          { n: 1, label: 'Jardin des Plantes en famille', kind: 'nature', lat: 48.843, lng: 2.36 },
          { n: 2, label: 'Dîner au Marais', kind: 'meal', lat: 48.857, lng: 2.358 },
        ],
      },
    ],
    start: '2027-07-12',
    end: '2027-07-14',
    nights: 2,
    stages: [
      {
        ...full.stages[0],
        label: 'Paris',
        stageId: 's-1',
        place: { name: 'Paris', lat: 48.853, lng: 2.349 },
        options: [],
        booking: { id: 'b-1', cancelled: false, listingTitle: 'Appartement Saint-Louis' },
        checkIn: '2027-07-12',
        checkOut: '2027-07-14',
      },
    ],
    visits: [
      {
        id: 'v-1',
        title: 'Jardin des Plantes en famille',
        kind: 'nature',
        day: '2027-07-12',
        time: '10:00',
        duration: 90,
        place: { name: 'Jardin des Plantes, Paris', lat: 48.843, lng: 2.36 },
        route: 'https://www.google.com/maps/dir/?api=1&destination=48.843%2C2.36',
        note: "Promenade extérieure; Grande Galerie de l'Évolution facultative sous réserve d'ouverture et de billet. Prévoir pauses bébé.",
      },
      {
        id: 'v-2',
        title: 'Dîner au Marais',
        kind: 'meal',
        day: '2027-07-12',
        time: '19:30',
        duration: null,
        place: { name: 'Le Marais', lat: 48.857, lng: 2.358 },
        route: 'https://www.google.com/maps/dir/?api=1&destination=48.857%2C2.358',
        note: null,
        reservation: 'needed',
      },
    ],
  };
  const { page, frame, view, context } = await open(
    { view: 'trip', context: { theme: 'dark', locale: 'fr-FR' }, result: answered(kept), input: { tripId: 't-1' } },
    { device: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true }, colorScheme: 'dark' },
  );
  const visit = frame.locator('[data-visit="v-1"]');
  await visit.waitFor();
  const [card, what] = await Promise.all([visit.boundingBox(), visit.locator('.what').boundingBox()]);
  assert.ok(what.width >= card.width * 0.6, `the visit's text is ${what.width}px wide on a card of ${card.width}px`);
  assert.match(
    await visit.getByRole('button', { name: 'Itinéraire jusqu’à Jardin des Plantes, Paris' }).textContent(),
    /Itinéraire/,
  );
  const overflow = await view.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  assert.ok(overflow <= 0, `the view is ${overflow}px wider than its frame`);
  assert.deepEqual(await axe(view), []);
  await shot(page, 'trip-visits-phone-dark');
  await context.close();
});

test('the whole trip (ADR 191): its stages numbered on one map in their colours, and its route through them all, on a phone', async () => {
  const full = plannedTrip();
  const route =
    'https://www.google.com/maps/dir/?api=1&origin=45.76%2C4.84&destination=45.92%2C6.87&waypoints=' +
    encodeURIComponent('45.899,6.129');
  const trip = {
    ...full,
    map: { url: `${photoOrigin}/tiles/{z}/{x}/{y}.png`, attribution: '© OpenStreetMap' },
    journey: {
      route,
      points: [
        { n: 1, label: 'Lyon', kind: 'leg', lat: 45.76, lng: 4.84 },
        { n: 2, label: 'Annecy <b>lac</b>', kind: 'leg', lat: 45.899, lng: 6.129 },
        { n: 3, label: 'Chamonix', kind: 'leg', lat: 45.92, lng: 6.87 },
      ],
    },
  };
  const { page, frame, view, context } = await open(
    { view: 'trip', context: { theme: 'light', locale: 'fr-FR' }, result: answered(trip), input: TRIP_INPUT },
    { device: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } },
  );
  const journey = frame.locator('[data-journey]');
  await journey.waitFor();
  assert.equal(await journey.locator('h2').textContent(), 'L’itinéraire du voyage');
  assert.deepEqual(await journey.locator('.pin').allTextContents(), ['1', '2', '3']);
  assert.equal(await journey.locator('.pin.stop.s1').count(), 1);
  assert.equal(
    await journey.locator('.day-map').getAttribute('aria-label'),
    'Carte du voyage : 1. Lyon, 2. Annecy <b>lac</b>, 3. Chamonix',
  );
  assert.equal(await journey.locator('.day-map b').count(), 0);
  await journey.getByRole('button', { name: /Itinéraire complet · 2 étapes/ }).click();
  await page.waitForFunction(() => window.__log.some(message => message.method === 'ui/open-link'));
  assert.equal((await page.evaluate(() => window.__log)).find(m => m.method === 'ui/open-link').params.url, route);
  assert.deepEqual(await axe(view), []);
  await shot(page, 'trip-journey-phone');
  await context.close();
});

for (const theme of ['light', 'dark']) {
  test(`the trip on a phone, ${theme}: fits the width, and passes axe`, async () => {
    const { page, frame, view, context } = await open(
      { view: 'trip', context: { theme, locale: 'en-GB' }, result: answered(plannedTrip()), input: TRIP_INPUT },
      { device: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } },
    );
    await frame.locator('section.leg').nth(1).waitFor();
    const overflow = await view.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    assert.ok(overflow <= 0, `the view is ${overflow}px wider than its frame`);
    assert.deepEqual(await axe(view), []);
    await shot(page, `trip-phone-${theme}`);
    await context.close();
  });
}

// ---- The cards of a stage (ADR 189): the visits proposed first, then what DATAtourisme knows, kept or passed one at a time. ----
const STAGE = { id: 'S1', place: 'Lyon', checkIn: '2027-07-05', checkOut: '2027-07-07' };
const SOURCE = { name: 'DATAtourisme', licence: 'Licence Ouverte 2.0', url: 'https://www.datatourisme.fr' };
const proposedTrip = {
  id: 'T1',
  members: [
    { accountId: 'me', name: 'Jeanne D.', owner: true, joinedAt: '2027-01-01T00:00:00Z' },
    { accountId: 'p2', name: 'Paul M.', owner: false, joinedAt: '2027-01-02T00:00:00Z' },
  ],
  visits: [{ id: 'V1', title: 'Fourvière', day: '2027-07-05' }],
  suggestions: [
    {
      id: 'P1',
      stageId: 'S1',
      title: 'Bouchon <i>lyonnais</i>',
      kind: 'meal',
      day: null,
      time: null,
      duration: null,
      place: null,
      note: null,
      url: null,
      reason: 'Une spécialité à ne pas manquer',
      suggestedBy: 'me',
      assistant: 'ChatGPT',
    },
    {
      id: 'P2',
      stageId: 'S1',
      title: 'Guignol',
      kind: 'culture',
      day: '2027-07-06',
      time: '15:00',
      duration: null,
      place: null,
      note: null,
      url: null,
      reason: 'Pour les enfants',
      suggestedBy: 'p2',
      assistant: null,
    },
  ],
};
const sightsAnswer = {
  stage: STAGE,
  from: '2027-07-05',
  to: '2027-07-07',
  days: ['2027-07-05', '2027-07-06', '2027-07-07'],
  source: SOURCE,
  sights: [
    {
      id: 'M1',
      title: 'Musée des Confluences',
      summary: 'Sciences et sociétés.',
      kind: 'culture',
      place: { name: 'Lyon', lat: 45.733, lng: 4.818 },
      distanceKm: 3.2,
      hoursKnown: true,
      openDays: [
        { day: '2027-07-06', opens: '10:30', closes: '18:30' },
        { day: '2027-07-07', opens: '10:30', closes: '18:30' },
      ],
      day: '2027-07-06',
      imageUrl: 'javascript:alert(1)',
      url: 'https://museedesconfluences.example/',
      publisher: null,
    },
  ],
};

test('the places to visit of a stage: the visit proposed first, named for the assistant, kept on a day chosen, then a place kept', async () => {
  const { page, frame, view, context } = await open({
    view: 'stage-cards',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(sightsAnswer),
    input: { tripId: 'T1', stageId: 'S1' },
    tools: {
      get_trip: answered(proposedTrip),
      keep_trip_suggestion: answered(proposedTrip),
      add_trip_visits: answered(proposedTrip),
    },
  });
  await frame.locator('[data-card="P1"]').waitFor();
  const card = frame.locator('.card');
  assert.match(await frame.locator('h1').textContent(), /À visiter autour de Lyon/);
  assert.equal(await card.locator('h2').textContent(), 'Bouchon <i>lyonnais</i>');
  assert.equal(await card.locator('h2 i').count(), 0);
  assert.match(await card.textContent(), /Proposé par l’assistant \(ChatGPT\)/);
  assert.match(await card.textContent(), /Une spécialité à ne pas manquer/);
  // The first day of the stage with nothing planned is chosen; the person chooses another.
  assert.equal(await card.locator('.days input:checked').inputValue(), '2027-07-06');
  assert.equal(await frame.locator('[data-count]').textContent(), '1 sur 2');
  assert.deepEqual(await axe(view), []);
  await card.getByRole('radio', { name: /^mercredi 7 juillet/ }).check();
  await frame.getByRole('button', { name: 'Garder « Bouchon <i>lyonnais</i> » dans le programme' }).click();
  await frame.locator('[data-card="M1"]').waitFor();
  const calls = () =>
    page.evaluate(() => window.__log.filter(message => message.method === 'tools/call').map(m => m.params));
  assert.deepEqual((await calls()).at(-1), {
    name: 'keep_trip_suggestion',
    arguments: { tripId: 'T1', suggestionId: 'P1', day: '2027-07-07' },
  });

  // The place: its days open with their hours; no picture that is not http(s). Kept with the → key, on the day it shows.
  assert.equal(await frame.locator('.card img').count(), 0);
  assert.match(await frame.locator('.card .days label').first().textContent(), /10:30–18:30/);
  await shot(page, 'stage-cards-sight-fr');
  await frame.locator('.deck').focus();
  await page.keyboard.press('ArrowRight');
  await frame.locator('[data-end]').waitFor();
  assert.deepEqual((await calls()).at(-1), {
    name: 'add_trip_visits',
    arguments: {
      tripId: 'T1',
      visits: [
        {
          title: 'Musée des Confluences',
          kind: 'culture',
          day: '2027-07-06',
          time: null,
          place: { name: 'Lyon', lat: 45.733, lng: 4.818 },
          note: 'Sciences et sociétés.',
          url: 'https://museedesconfluences.example/',
          window: [
            { day: '2027-07-06', opens: '10:30', closes: '18:30' },
            { day: '2027-07-07', opens: '10:30', closes: '18:30' },
          ],
        },
      ],
    },
  });
  assert.match(await frame.locator('[data-end]').textContent(), /2\svisites gardées au programme/);
  await frame.getByRole('button', { name: 'Envoyer mes choix à l’assistant' }).click();
  await page.waitForFunction(() => window.__log.some(message => message.method === 'ui/message'));
  const said = (await page.evaluate(() => window.__log)).find(message => message.method === 'ui/message');
  assert.deepEqual(said.params.content, [
    { type: 'text', text: 'J’ai gardé pour Lyon : Bouchon <i>lyonnais</i>, Musée des Confluences.' },
  ]);
  await shot(page, 'stage-cards-fr');
  await context.close();
});

test('a place to visit with a picture found for it: the picture under the title, its author and licence credited, on a phone', async () => {
  const pictured = {
    ...sightsAnswer,
    sights: [
      {
        ...sightsAnswer.sights[0],
        imageUrl: `${photoOrigin}/p1.png`,
        imageCredit: {
          author: 'Jules <b>V.</b>',
          licence: 'CC BY-SA 4.0',
          page: 'https://commons.wikimedia.org/wiki/File:Confluences.jpg',
        },
        publisher: 'Office de tourisme',
      },
    ],
  };
  const { page, frame, view, context } = await open(
    { view: 'stage-cards', context: { theme: 'light', locale: 'fr-FR' }, result: answered(pictured), input: {} },
    { device: devices['iPhone 13'] },
  );
  await frame.locator('[data-card="M1"]').waitFor();
  const card = frame.locator('.card');
  assert.equal(await card.locator('.hero img').getAttribute('src'), `${photoOrigin}/p1.png`);
  const credit = card.getByRole('link', { name: 'Photo : Jules <b>V.</b>, CC BY-SA 4.0' });
  assert.equal(await credit.getAttribute('href'), 'https://commons.wikimedia.org/wiki/File:Confluences.jpg');
  assert.match(await card.textContent(), /Proposé par Office de tourisme/);
  assert.match(await card.textContent(), /à 3,2 km/);
  assert.deepEqual(await axe(view), []);
  await shot(page, 'stage-cards-picture-phone');
  await context.close();
});

test('the outings of a stage, in English: the visit proposed by a member, passed for the group; a refusal by its rule', async () => {
  const outings = { stage: STAGE, from: '2027-07-05', to: '2027-07-07', source: SOURCE, events: [] };
  const { page, frame, context } = await open({
    view: 'stage-cards',
    context: { theme: 'dark', locale: 'en-GB' },
    result: answered(outings),
    input: { tripId: 'T1', stageId: 'S1' },
    tools: {
      get_trip: answered(proposedTrip),
      pass_trip_suggestion: {
        isError: true,
        content: [{ type: 'text', text: JSON.stringify({ error: 'NotATripMember', message: 'no' }) }],
      },
    },
  });
  await frame.locator('[data-card="P2"]').waitFor();
  const card = frame.locator('.card');
  assert.match(await frame.locator('h1').textContent(), /Outings around Lyon/);
  assert.match(await card.textContent(), /Proposed by Paul M\./);
  assert.match(await card.textContent(), /15:00/);
  assert.equal(await card.locator('.days').count(), 0);
  await frame.getByRole('button', { name: 'Pass “Guignol”' }).click();
  await frame.locator('#status', { hasText: 'NotATripMember' }).waitFor();
  const call = (await page.evaluate(() => window.__log)).filter(message => message.method === 'tools/call').at(-1);
  assert.deepEqual(call.params, { name: 'pass_trip_suggestion', arguments: { tripId: 'T1', suggestionId: 'P2' } });
  // Refused, the card stays.
  assert.equal(await frame.locator('[data-card="P2"]').count(), 1);
  await context.close();
});

/** A kept trip under way, as plan_trip answers it with its « now » (ADR 188), and that « now » alone. */
function underWay() {
  const NOW = {
    trip: { id: 't-1', name: 'Lisbonne en famille', from: '2027-07-13', to: '2027-07-17' },
    today: '2027-07-13',
    localTime: '19:31',
    timeZone: 'Europe/Lisbon',
    phase: 'during',
    stage: {
      id: 's-1',
      place: { name: 'Lisbonne', lat: 38.7223, lng: -9.1393 },
      checkIn: '2027-07-13',
      checkOut: '2027-07-15',
      booking: { id: 'b-1', listingTitle: 'Appartement Alfama', cancelled: false },
    },
    nextStage: {
      id: 's-2',
      place: { name: 'Sintra', lat: 38.8, lng: -9.38 },
      checkIn: '2027-07-15',
      checkOut: '2027-07-17',
      route: 'https://www.google.com/maps/dir/?api=1&origin=38.7223%2C-9.1393&destination=38.8029%2C-9.3817',
    },
    leaving: null,
    visits: [
      {
        id: 'v1',
        kind: 'transport',
        title: 'Tram 28 jusqu’à l’Alfama',
        day: '2027-07-13',
        time: '17:00',
        place: { name: 'Praça Martim Moniz' },
        past: true,
        route: 'https://www.google.com/maps/dir/?api=1&destination=a',
      },
      {
        id: 'v2',
        kind: 'culture',
        title: 'Château São Jorge',
        day: '2027-07-13',
        time: '20:00',
        place: { name: 'Castelo de São Jorge' },
        reservation: 'booked',
        reservationRef: 'CSJ-4471',
        past: false,
        route: 'https://www.google.com/maps/dir/?api=1&destination=b',
      },
      {
        id: 'v3',
        kind: 'meal',
        title: 'Dîner de fado – Clube de Fado',
        day: '2027-07-13',
        time: '21:30',
        place: { name: 'Clube de Fado' },
        reservation: 'needed',
        past: false,
        route: 'https://www.google.com/maps/dir/?api=1&destination=c',
      },
    ],
    dayRoute: 'https://www.google.com/maps/dir/?api=1&origin=x&destination=x&waypoints=b%7Cc',
    weather: {
      place: 'Lisbonne',
      timeZone: 'Europe/Lisbon',
      days: [
        {
          day: '2027-07-13',
          sky: 'partlyCloudy',
          minC: 19,
          maxC: 29,
          rainChance: 10,
          windKmh: 18,
          sunrise: '06:14',
          sunset: '21:03',
        },
      ],
      hours: [19, 20, 21, 22, 23, 0, 1, 2].map((h, i) => ({
        time: `2027-07-${h < 19 ? 14 : 13}T${String(h).padStart(2, '0')}:00`,
        sky: i === 0 ? 'partlyCloudy' : i < 2 ? 'clear' : i === 3 ? 'showers' : 'clear',
        temperatureC: 27 - i,
        rainChance: i === 3 ? 40 : 5,
      })),
    },
    weatherMissing: null,
    stay: {
      bookingId: 'b-1',
      listingTitle: 'Appartement Alfama',
      arrivingToday: true,
      arrivesAt: '2027-07-13T14:00:00.000Z',
      timeZone: 'Europe/Lisbon',
      instructions: 'La boîte à clé est à gauche de la porte, code 2468.',
      localTips: 'Boulangerie sur la place dès 7 h ; le bus 2 pour la plage s’arrête à 200 m ; marché le samedi.',
      confirmable: true,
      missing: null,
    },
    nextStay: null,
    departure: null,
    payments: [
      {
        bookingId: 'b-2',
        listingTitle: 'Quinta de Sintra',
        status: 'due',
        amount: 22000,
        currency: 'EUR',
        dueBy: '2027-07-13T20:30:00.000Z',
      },
    ],
    messages: [{ conversationId: 'c-1', listingId: 'l-1', listingTitle: 'Appartement Alfama', unread: 1 }],
    problems: [
      { kind: 'visitToBook', day: '2027-07-13', visitId: 'v3', title: 'Dîner de fado – Clube de Fado', time: '21:30' },
    ],
  };
  const full = plannedTrip();
  const kept = {
    ...full,
    trip: { id: 't-1', name: 'Lisbonne en famille' },
    today: '2027-07-13',
    start: '2027-07-13',
    end: '2027-07-17',
    nights: 4,
    stages: [
      {
        ...full.stages[0],
        label: 'Lisbonne',
        stageId: 's-1',
        checkIn: '2027-07-13',
        checkOut: '2027-07-15',
        nights: 2,
        options: [],
        booking: { id: 'b-1', status: 'confirmed', cancelled: false, listingTitle: 'Appartement Alfama' },
      },
      {
        ...full.stages[0],
        label: 'Sintra',
        stageId: 's-2',
        checkIn: '2027-07-15',
        checkOut: '2027-07-17',
        nights: 2,
        options: [],
        booking: { id: 'b-2', status: 'confirmed', cancelled: false, listingTitle: 'Quinta de Sintra' },
      },
    ],
    visits: NOW.visits.map(({ past: _past, route: _route, ...visit }) => ({
      duration: 60,
      note: null,
      reservation: 'none',
      reservationRef: null,
      ...visit,
    })),
    now: NOW,
  };
  return { NOW, kept };
}

test('a trip under way shows its « Maintenant » card: the weather and the sun, what is left to settle, tonight’s lodging, the day’s plan; each action is asked in the conversation', async () => {
  const { NOW, kept } = underWay();
  const { page, frame, context, view } = await open({
    view: 'trip',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(kept),
    input: { tripId: 't-1' },
  });
  const card = frame.locator('[data-now-card]');
  await card.waitFor();
  assert.match(await card.locator('h2').textContent(), /Maintenant.*19:31/);
  const sky = await card.locator('[data-weather]').textContent();
  assert.match(sky, /27 °C/);
  assert.match(sky, /Partiellement nuageux/);
  assert.equal((await card.locator('[data-sunrise]').textContent()).trim(), '06:14');
  assert.equal((await card.locator('[data-sunset]').textContent()).trim(), '21:03');
  assert.equal(await card.locator('.hours li').count(), 8);
  // What is left to settle comes first: the payment due (its time in the place's zone), the host's message, the visit to book.
  const settle = card.locator('[data-settle]');
  assert.match(await settle.locator('[data-pay="b-2"]').textContent(), /Quinta de Sintra.*220,00\s€, avant 21:30/);
  assert.match(await settle.locator('[data-unread="c-1"]').textContent(), /1 message non lu/);
  assert.match(await settle.locator('[data-problem="visitToBook"]').textContent(), /Dîner de fado/);
  // Tonight: the arrival time in the lodging's zone, the instructions and the host's tips folded.
  const stay = card.locator('[data-stay="b-1"]');
  assert.match(await stay.textContent(), /Appartement Alfama.*Arrivée à partir de 15:00/);
  assert.equal(await stay.locator('details').count(), 2);
  assert.match(await stay.locator('[data-tips] p').textContent(), /Boulangerie/);
  // The day's plan: the visit gone by is struck through and has no route; the others open theirs.
  assert.equal(await card.locator('[data-now-visit="v1"].past').count(), 1);
  assert.equal(await card.locator('[data-now-visit="v1"] .route-link').count(), 0);
  assert.equal(await card.locator('[data-now-visit="v2"] .route-link').count(), 1);

  await settle.locator('[data-pay="b-2"] button').click();
  await stay.locator('[data-confirm="b-1"]').click();
  await card.locator('[data-now-route]').click();
  await page.waitForFunction(() => window.__log.filter(message => message.method === 'ui/message').length === 2);
  const log = await page.evaluate(() => window.__log);
  assert.deepEqual(
    log.filter(message => message.method === 'ui/message').map(message => message.params.content[0].text),
    [
      'Je veux payer la réservation de «\u00a0Quinta de Sintra\u00a0».',
      'Je suis arrivé : confirme mon arrivée pour la réservation de «\u00a0Appartement Alfama\u00a0».',
    ],
  );
  await page.waitForFunction(() => window.__log.some(message => message.method === 'ui/open-link'));
  assert.equal(
    (await page.evaluate(() => window.__log)).filter(message => message.method === 'ui/open-link').at(-1).params.url,
    NOW.dayRoute,
  );
  // The question is still asked below the card.
  assert.equal(await frame.locator('[data-now]').count(), 1);
  assert.deepEqual(await axe(view), []);
  await shot(page, 'trip-now-card');
  await context.close();

  // Without a « now » (a trip not under way, or one the server could not read), no card.
  const plain = await open({
    view: 'trip',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered({ ...kept, now: null }),
    input: { tripId: 't-1' },
  });
  await plain.frame.locator('[data-now]').waitFor();
  assert.equal(await plain.frame.locator('[data-now-card]').count(), 0);
  await plain.context.close();
});

// ---- The personal calendar, without a trip (ADR 193). ----
const activityAnswer = {
  place: { name: 'La Rochelle', lat: 46.16, lng: -1.15 },
  from: '2027-07-03',
  to: '2027-07-03',
  days: ['2027-07-03'],
  source: SOURCE,
  events: [
    {
      id: 'EV1',
      title: 'Les Francofolies <b>live</b>',
      summary: 'Concerts sur l’esplanade.',
      kind: 'activity',
      place: { name: 'Esplanade Saint-Jean-d’Acre', lat: 46.153, lng: -1.155 },
      distanceKm: 1.2,
      day: '2027-07-03',
      time: '20:30',
      imageUrl: null,
      url: 'https://francofolies.example/',
      publisher: 'Office de tourisme',
    },
  ],
  sights: [
    {
      id: 'SI1',
      title: 'Aquarium',
      summary: 'Les mondes marins.',
      kind: 'culture',
      place: { name: 'La Rochelle', lat: 46.153, lng: -1.15 },
      distanceKm: 0.8,
      hoursKnown: true,
      openDays: [{ day: '2027-07-03', opens: '09:00', closes: '20:00' }],
      day: '2027-07-03',
      imageUrl: 'javascript:alert(1)',
      url: 'javascript:alert(1)',
      publisher: null,
    },
  ],
};
const AGENDA_TRIP = { id: 'T1', name: 'Atlantique', from: '2027-07-03', to: '2027-07-05' };
const agendaItem = overrides => ({
  tripId: null,
  tripName: null,
  kind: 'activity',
  endDay: null,
  time: null,
  duration: null,
  place: null,
  note: null,
  url: null,
  reservation: 'none',
  reservationRef: null,
  booked: false,
  source: null,
  overlaps: [],
  ...overrides,
});
const agendaAnswer = {
  today: '2027-07-01',
  from: '2027-07-03',
  to: null,
  entries: 2,
  trips: [AGENDA_TRIP],
  items: [
    agendaItem({
      id: 'S1',
      origin: 'stage',
      title: 'La Rochelle',
      kind: 'stage',
      day: '2027-07-03',
      endDay: '2027-07-05',
      tripId: 'T1',
      tripName: 'Atlantique',
      place: { name: 'La Rochelle', lat: null, lng: null },
    }),
    agendaItem({
      id: 'E1',
      origin: 'entry',
      title: 'Les Francofolies',
      day: '2027-07-03',
      time: '20:30',
      duration: 120,
      reservation: 'needed',
      overlaps: ['V1'],
      url: 'javascript:alert(1)',
    }),
    agendaItem({
      id: 'V1',
      origin: 'visit',
      title: 'Dîner au port',
      kind: 'meal',
      day: '2027-07-03',
      time: '21:00',
      duration: 90,
      tripId: 'T1',
      tripName: 'Atlantique',
      reservation: 'booked',
      booked: true,
      overlaps: ['E1'],
    }),
    agendaItem({
      id: 'E2',
      origin: 'entry',
      title: 'Marché central',
      kind: 'shopping',
      day: '2027-07-04',
      time: '09:00',
    }),
  ],
};

test('activities without a trip, one card at a time: added to the calendar, attached to a trip covering the day, passed, a duplicate said so', async () => {
  const { page, frame, view, context } = await open({
    view: 'activity-search',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(activityAnswer),
    input: { lat: 46.16, lng: -1.15, name: 'La Rochelle', from: '2027-07-03' },
    tools: {
      get_my_calendar: answered({ ...agendaAnswer, items: [] }),
      add_calendar_entry: answered({ id: 'E9' }),
      attach_calendar_entry_to_trip: answered({ id: 'T1' }),
    },
  });
  await frame.locator('[data-card="EV1"]').waitFor();
  assert.match(await frame.locator('h1').textContent(), /La Rochelle/);
  // One card at a time, the outings first; the place, the day and the hour on it.
  assert.equal(await frame.locator('.card').count(), 1);
  assert.equal(await frame.locator('[data-count]').textContent(), '1 sur 2');
  assert.match(await frame.locator('[data-card="EV1"] .when').textContent(), /20:30/);
  assert.match(await frame.locator('[data-card="EV1"]').textContent(), /Esplanade Saint-Jean-d’Acre/);
  // Text only: a title's markup is shown as text.
  assert.equal(await frame.locator('[data-card="EV1"] b').count(), 0);
  // The trips covering the day are read through the host, and offered.
  await frame.locator('[data-action="attach"][data-trip="T1"]').waitFor();
  assert.deepEqual(await axe(view), []);
  await shot(page, 'activity-search-fr');

  // Added: kept with its source, said added only once Akoste answered, then the next card.
  await frame.locator('[data-action="add"]').click();
  await frame.locator('[data-card="SI1"]').waitFor();
  const calls = () =>
    page.evaluate(() => window.__log.filter(message => message.method === 'tools/call').map(m => m.params));
  const added = (await calls()).find(call => call.name === 'add_calendar_entry');
  assert.deepEqual(added.arguments, {
    title: 'Les Francofolies <b>live</b>',
    kind: 'activity',
    day: '2027-07-03',
    time: '20:30',
    place: { name: 'Esplanade Saint-Jean-d’Acre', lat: 46.153, lng: -1.155 },
    note: 'Concerts sur l’esplanade.',
    url: 'https://francofolies.example/',
    source: { provider: 'DATAtourisme', externalId: 'EV1' },
    window: [{ day: '2027-07-03', opens: '20:30', closes: null }],
  });
  assert.equal((await calls()).filter(call => call.name === 'create_trip').length, 0);
  assert.match(await frame.locator('[data-added]').textContent(), /Les Francofolies/);

  // A place to visit: its hours that day; a link that is not http(s) is neither a picture nor a page.
  assert.match(await frame.locator('[data-card="SI1"] .when').textContent(), /09:00 – 20:00/);
  assert.equal(await frame.locator('[data-card="SI1"] img').count(), 0);
  assert.equal(await frame.locator('a[href^="javascript"]').count(), 0);
  assert.equal(await frame.locator('[data-count]').textContent(), '2 sur 2');

  // Attached to the trip covering its day: added, then attached, then the end of the deck.
  await frame.locator('[data-action="attach"][data-trip="T1"]').click();
  await frame.locator('[data-end]').waitFor();
  const attach = (await calls()).find(call => call.name === 'attach_calendar_entry_to_trip');
  assert.deepEqual(attach.arguments, { entryId: 'E9', tripId: 'T1' });
  assert.match(await frame.locator('[data-added]').textContent(), /Atlantique/);
  assert.match(await frame.locator('[data-end]').textContent(), /2 ajoutées à votre calendrier/);
  await shot(page, 'activity-search-added-fr');

  // A pack chosen: its cards alone; what was decided stays decided.
  await frame.locator('[data-filter="sights"]').click();
  await frame.locator('[data-end]').waitFor();
  assert.equal(await frame.locator('.card').count(), 0);
  await context.close();

  // Passed with the ← key, and a duplicate: the refusal is said by its meaning, the card stays, and nothing is said added.
  const twice = await open(
    {
      view: 'activity-search',
      context: { theme: 'dark', locale: 'fr-FR' },
      result: answered(activityAnswer),
      input: {},
      tools: {
        get_my_calendar: answered({ ...agendaAnswer, items: [], trips: [] }),
        add_calendar_entry: {
          isError: true,
          content: [{ type: 'text', text: JSON.stringify({ error: 'DuplicateAgendaEntry', status: 409 }) }],
        },
      },
    },
    { colorScheme: 'dark' },
  );
  await twice.frame.locator('[data-card="EV1"]').waitFor();
  await twice.frame.locator('.deck').focus();
  await twice.page.keyboard.press('ArrowLeft');
  await twice.frame.locator('[data-card="SI1"]').waitFor();
  assert.equal(
    (await twice.page.evaluate(() => window.__log.filter(m => m.params?.name === 'add_calendar_entry'))).length,
    0,
  );
  await twice.frame.locator('[data-action="add"]').click();
  await twice.frame.locator('#status').filter({ hasText: 'Déjà dans votre calendrier' }).waitFor({ state: 'attached' });
  assert.equal(await twice.frame.locator('[data-card="SI1"]').count(), 1);
  assert.equal(await twice.frame.locator('[data-added]').count(), 0);
  assert.equal(await twice.frame.locator('[data-action="attach"]').count(), 0);
  await shot(twice.page, 'activity-search-dark');
  await twice.context.close();
});

test('what to do today: says where it looked and how it knew, and refreshes around that same place (ADR 233)', async () => {
  const { page, frame, context } = await open({
    view: 'activity-search',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered({
      ...activityAnswer,
      around: { source: 'stage', name: 'La Rochelle', tripId: 'T1', tripName: 'Atlantique' },
    }),
    input: {},
    tools: {
      get_my_calendar: answered({ ...agendaAnswer, items: [] }),
      show_things_to_do_today: answered({ ...activityAnswer, around: { source: 'client', name: 'La Rochelle' } }),
    },
  });
  await frame.locator('[data-card="EV1"]').waitFor();
  assert.equal(await frame.locator('h1').textContent(), 'Que faire aujourd’hui autour de La Rochelle ?');
  assert.match(await frame.locator('[data-around="stage"]').textContent(), /voyage Atlantique/);
  await frame.locator('#refresh').click();
  await frame.locator('[data-around="client"]').waitFor();
  assert.match(await frame.locator('[data-around]').textContent(), /approximative/);
  const refresh = await page.evaluate(() =>
    window.__log.filter(m => m.params?.name === 'show_things_to_do_today').map(m => m.params.arguments),
  );
  assert.deepEqual(refresh, [{ lat: 46.16, lng: -1.15, place: 'La Rochelle' }]);
  await context.close();
});

test('a thing to do whose picture does not load shows its kind, never a broken image', async () => {
  const answer = {
    ...activityAnswer,
    events: [{ ...activityAnswer.events[0], imageUrl: `${photoOrigin}/gone.png` }],
  };
  const { frame, context } = await open({
    view: 'activity-search',
    context: { theme: 'dark', locale: 'fr-FR' },
    result: answered(answer),
    input: {},
    tools: { get_my_calendar: answered({ ...agendaAnswer, items: [], trips: [] }) },
  });
  const hero = frame.locator('[data-card="EV1"] .hero');
  await hero.locator('.art svg').waitFor();
  assert.equal(await hero.locator('img').count(), 0);
  await context.close();
});

test('my calendar: a list by day, booked apart from planned, overlaps flagged; removed, attached and detached through the host', async () => {
  const { page, frame, view, context } = await open({
    view: 'my-calendar',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(agendaAnswer),
    input: { from: '2027-07-03' },
    tools: {
      get_my_calendar: answered(agendaAnswer),
      remove_calendar_entry: answered({ id: 'E1' }),
      attach_calendar_entry_to_trip: answered({ id: 'T1' }),
      detach_calendar_entry_from_trip: answered({ id: 'V1' }),
    },
  });
  await frame.locator('[data-item="E1"]').waitFor();
  assert.equal(await frame.locator('[data-day]').count(), 2);
  // What is booked and what is planned are told apart; the two things at the same time are flagged.
  assert.equal(await frame.locator('[data-item="V1"] [data-booked="yes"]').count(), 1);
  assert.equal(await frame.locator('[data-item="E1"] [data-booked="no"]').count(), 1);
  assert.equal(await frame.locator('[data-item="E1"] [data-overlap]').count(), 1);
  assert.equal(await frame.locator('[data-item="V1"] [data-overlap]').count(), 1);
  assert.equal(await frame.locator('[data-item="E2"] [data-overlap]').count(), 0);
  assert.match(await frame.locator('[data-item="E1"] .time').textContent(), /20:30–22:30/);
  // A trip's stage and visits are read-only: no removal there; a link that is not http(s) is not one.
  assert.equal(await frame.locator('[data-item="S1"] button').count(), 0);
  assert.equal(await frame.locator('[data-item="V1"] [data-action="remove"]').count(), 0);
  assert.equal(await frame.locator('a[href^="javascript"]').count(), 0);
  assert.deepEqual(await axe(view), []);
  await shot(page, 'my-calendar-list-fr');

  const calls = () =>
    page.evaluate(() => window.__log.filter(message => message.method === 'tools/call').map(m => m.params));
  // Removed on a second, confirming gesture.
  const remove = frame.locator('[data-item="E1"] [data-action="remove"]');
  await remove.click();
  assert.equal(await remove.textContent(), 'Confirmer le retrait');
  assert.equal((await calls()).filter(call => call.name === 'remove_calendar_entry').length, 0);
  await remove.click();
  await frame.locator('#status').filter({ hasText: 'Retiré : Les Francofolies.' }).waitFor({ state: 'attached' });
  assert.deepEqual((await calls()).find(call => call.name === 'remove_calendar_entry').arguments, { entryId: 'E1' });
  // Attached to the trip covering its day; a trip's visit detached back into the calendar.
  await frame.locator('[data-item="E2"] [data-action="attach"][data-trip="T1"]').click();
  await frame.locator('#status').filter({ hasText: 'Associé au voyage Atlantique' }).waitFor({ state: 'attached' });
  assert.deepEqual((await calls()).find(call => call.name === 'attach_calendar_entry_to_trip').arguments, {
    entryId: 'E2',
    tripId: 'T1',
  });
  await frame.locator('[data-item="V1"] [data-action="detach"]').click();
  await frame.locator('#status').filter({ hasText: 'Revenu dans votre calendrier' }).waitFor({ state: 'attached' });
  assert.deepEqual((await calls()).find(call => call.name === 'detach_calendar_entry_from_trip').arguments, {
    tripId: 'T1',
    visitId: 'V1',
  });

  // The week, then the month: a day of the month opens it.
  await frame.locator('[data-mode="week"]').click();
  await frame.locator('.week [data-day="2027-06-28"]').waitFor();
  assert.equal(await frame.locator('.week [data-day]').count(), 7);
  assert.deepEqual((await calls()).at(-1), {
    name: 'get_my_calendar',
    arguments: { from: '2027-06-28', to: '2027-07-04' },
  });
  await shot(page, 'my-calendar-week-fr');
  await frame.locator('[data-mode="month"]').click();
  await frame.locator('[data-cell="2027-07-03"]').waitFor();
  assert.equal(await frame.locator('[data-cell="2027-07-03"] .dot').count(), 3);
  assert.equal(await frame.locator('[data-cell="2027-07-04"] .dot').count(), 2);
  await shot(page, 'my-calendar-month-fr');
  await frame.locator('[data-nav="next"]').click();
  await frame.locator('[data-heading]').filter({ hasText: 'août 2027' }).waitFor();
  await frame.locator('[data-nav="previous"]').click();
  await frame.locator('[data-cell="2027-07-04"]').click();
  await frame.locator('[data-mode="day"][aria-pressed="true"]').waitFor();
  await frame.locator('[data-day="2027-07-04"] [data-item="E2"]').waitFor();
  // One link for the calendar application, asked in the conversation: the activities and every trip.
  await frame.locator('[data-subscribe]').click();
  await page.waitForFunction(() => window.__log.some(message => message.method === 'ui/message'));
  const asked = (await page.evaluate(() => window.__log)).find(message => message.method === 'ui/message');
  assert.match(asked.params.content[0].text, /abonner mon agenda .* tout mon calendrier Akoste/);
  await context.close();

  // Empty, on a phone, in the dark.
  const empty = await open(
    {
      view: 'my-calendar',
      context: { theme: 'dark', locale: 'fr-FR' },
      result: answered({ ...agendaAnswer, items: [], trips: [], entries: 0 }),
      input: {},
    },
    { device: devices['iPhone 13'], colorScheme: 'dark' },
  );
  await empty.frame.locator('[data-empty]').waitFor();
  await shot(empty.page, 'my-calendar-empty-phone-dark');
  await empty.context.close();
});

test('the trip view shows the person’s own calendar on the trip’s dates, an entry attached to the trip from there', async () => {
  const { page, frame, context } = await open({
    view: 'trip',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered({
      trip: { id: 'T1', name: 'Atlantique' },
      start: '2027-07-03',
      end: '2027-07-05',
      nights: 2,
      complete: true,
      today: '2027-06-01',
      stages: [{ label: 'La Rochelle', checkIn: '2027-07-03', checkOut: '2027-07-05', nights: 2, results: [] }],
      visits: [{ id: 'V1', title: 'Dîner au port', kind: 'meal', day: '2027-07-03', time: '21:00' }],
    }),
    input: { tripId: 'T1' },
    tools: {
      get_my_calendar: answered(agendaAnswer),
      attach_calendar_entry_to_trip: answered({ id: 'T1' }),
    },
  });
  await frame.locator('[data-agenda] [data-entry="E1"]').waitFor();
  // The trip's own things are not repeated there: only what is outside it.
  assert.equal(await frame.locator('[data-agenda] [data-entry="V1"]').count(), 0);
  assert.equal(await frame.locator('[data-agenda] [data-entry="S1"]').count(), 0);
  await frame.locator('[data-agenda] [data-attach="E1"]').click();
  await page.waitForFunction(() =>
    window.__log.some(message => message.params?.name === 'attach_calendar_entry_to_trip'),
  );
  await frame.locator('[data-agenda] [data-entry="E1"]').waitFor({ state: 'detached' });
  const call = (await page.evaluate(() => window.__log)).find(
    message => message.params?.name === 'attach_calendar_entry_to_trip',
  );
  assert.deepEqual(call.params.arguments, { entryId: 'E1', tripId: 'T1' });
  await shot(page, 'trip-with-my-calendar');
  await context.close();
});

// ---- The views' ergonomics: what the person did kept, the host's messages read in place, the trip compact in its place. ----
test('a trip under way reads the host’s messages in place, without asking the conversation, and offers to answer there', async () => {
  const { kept } = underWay();
  const conversation = {
    id: 'c-1',
    hostId: 'h-1',
    travellerId: 'me',
    listingId: 'l-1',
    messages: [
      {
        id: 'm-1',
        senderId: 'me',
        text: 'Bonjour, nous arrivons vers 18 h.',
        sentAt: '2027-07-13T10:00:00.000Z',
        attachments: [],
      },
      {
        id: 'm-2',
        senderId: 'h-1',
        text: 'Parfait, la clé vous attend.',
        sentAt: '2027-07-13T11:05:00.000Z',
        attachments: [],
      },
    ],
  };
  const { page, frame, context } = await open({
    view: 'trip',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(kept),
    input: { tripId: 't-1' },
    tools: { get_conversation: answered(conversation) },
  });
  const unread = frame.locator('[data-unread="c-1"]');
  await unread.locator('[data-read="c-1"]').click();
  await unread.locator('.messages li').nth(1).waitFor();
  assert.match(await unread.locator('.from-host').textContent(), /L’hôte · 12:05.*la clé vous attend/);
  assert.match(await unread.locator('.from-me').textContent(), /Vous · 11:00.*vers 18 h/);
  let log = await page.evaluate(() => window.__log);
  // Beside the person's own calendar on the trip's dates (ADR 193), read once the view is drawn, only the conversation is read.
  assert.deepEqual(
    log
      .filter(message => message.method === 'tools/call' && message.params.name !== 'get_my_calendar')
      .map(message => message.params),
    [{ name: 'get_conversation', arguments: { conversationId: 'c-1' } }],
  );
  assert.equal(log.filter(message => message.method === 'ui/message').length, 0);
  await shot(page, 'trip-read-in-place');
  // Answering is asked in the conversation, where the person agrees to what is sent.
  await unread.locator('[data-reply="c-1"]').click();
  await page.waitForFunction(() => window.__log.some(message => message.method === 'ui/message'));
  log = await page.evaluate(() => window.__log);
  assert.equal(
    log.find(message => message.method === 'ui/message').params.content[0].text,
    'Aide-moi à répondre à l’hôte de «\u00a0Appartement Alfama\u00a0».',
  );
  assert.deepEqual(log.find(message => message.method === 'ui/update-model-context').params.structuredContent, {
    view: 'akoste-trip',
    conversationId: 'c-1',
  });
  await context.close();

  // A host that does not pass the call on: reading is asked in the conversation instead.
  const refused = await open({
    view: 'trip',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(kept),
    input: { tripId: 't-1' },
    tools: { get_conversation: { isError: true, content: [{ type: 'text', text: '{"error":"Forbidden"}' }] } },
  });
  await refused.frame.locator('[data-read="c-1"]').click();
  await refused.page.waitForFunction(() => window.__log.some(message => message.method === 'ui/message'));
  assert.equal(
    (await refused.page.evaluate(() => window.__log)).find(message => message.method === 'ui/message').params.content[0]
      .text,
    'Montre-moi les messages de l’hôte de «\u00a0Appartement Alfama\u00a0».',
  );
  await refused.context.close();
});

test('a view keeps what the person unfolded with the host, and opens again as it was left', async () => {
  const { kept } = underWay();
  const { page, frame, context } = await open({
    view: 'trip',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(kept),
    input: { tripId: 't-1' },
    capabilities: { viewState: {} },
  });
  await frame.locator('[data-keep="tips-b-1"] summary').click();
  // The view may tell its state more than once (on opening, on each toggle): wait for the one that holds the click.
  await page.waitForFunction(() =>
    window.__log.some(m => m.method === 'ui/set-view-state' && (m.params?.state?.open || []).includes('tips-b-1')),
  );
  assert.deepEqual(
    (await page.evaluate(() => window.__log)).filter(message => message.method === 'ui/set-view-state').at(-1).params,
    { state: { open: ['tips-b-1'] } },
  );
  await context.close();

  // The host gives the state back with the view: the tips are unfolded again, the messages read again in place.
  const again = await open({
    view: 'trip',
    context: { theme: 'light', locale: 'fr-FR', viewState: { open: ['tips-b-1'], reading: ['c-1'] } },
    result: answered(kept),
    input: { tripId: 't-1' },
    capabilities: { viewState: {} },
    tools: {
      get_conversation: answered({
        id: 'c-1',
        hostId: 'h-1',
        messages: [
          { id: 'm-2', senderId: 'h-1', text: 'Bienvenue !', sentAt: '2027-07-13T11:05:00.000Z', attachments: [] },
        ],
      }),
    },
  });
  await again.frame.locator('[data-thread="c-1"] .from-host').waitFor();
  assert.equal(await again.frame.locator('[data-keep="tips-b-1"]').evaluate(details => details.open), true);
  assert.equal(await again.frame.locator('[data-keep="instructions-b-1"]').evaluate(details => details.open), false);
  await again.context.close();

  // In ChatGPT, the state is the widget state's private part, never shown to the model.
  const chatgpt = await open({
    view: 'trip',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(kept),
    input: { tripId: 't-1' },
    openai: { widgetState: { privateContent: { open: ['instructions-b-1'] } } },
  });
  await chatgpt.frame.locator('[data-now-card]').waitFor();
  assert.equal(await chatgpt.frame.locator('[data-keep="instructions-b-1"]').evaluate(details => details.open), true);
  await chatgpt.frame.locator('[data-keep="tips-b-1"] summary').click();
  await chatgpt.page.waitForFunction(() =>
    window.__log.some(
      m => m.method === 'openai/widgetState' && (m.params?.privateContent?.open || []).includes('tips-b-1'),
    ),
  );
  assert.deepEqual(
    (await chatgpt.page.evaluate(() => window.__log)).filter(message => message.method === 'openai/widgetState').at(-1)
      .params,
    { privateContent: { open: ['instructions-b-1', 'tips-b-1'] } },
  );
  await chatgpt.context.close();
});

test('in its place in the conversation, a trip shows « Maintenant », the calendar and the way to the whole trip, read in full screen', async () => {
  const { kept } = underWay();
  const { page, frame, context, view } = await open({
    view: 'trip',
    context: {
      theme: 'light',
      locale: 'fr-FR',
      displayMode: 'inline',
      availableDisplayModes: ['inline', 'fullscreen'],
    },
    result: answered(kept),
    input: { tripId: 't-1' },
  });
  await frame.locator('[data-now-card]').waitFor();
  assert.equal(await frame.locator('.calendar').count(), 1);
  assert.equal(await frame.locator('[data-stage]').count(), 0);
  const all = frame.locator('[data-all]');
  assert.equal(await all.textContent(), 'Voir tout le voyage (2 étapes)');
  assert.deepEqual(await axe(view), []);
  await shot(page, 'trip-compact');
  await all.click();
  await frame.locator('[data-stage="1"]').waitFor();
  assert.deepEqual(
    (await page.evaluate(() => window.__log))
      .filter(message => message.method === 'ui/request-display-mode')
      .map(message => message.params),
    [{ mode: 'fullscreen' }],
  );
  assert.equal(await frame.locator('[data-all]').count(), 0);
  await context.close();
});

test('where the host offers picture in picture, « Maintenant » stays on screen alone', async () => {
  const { kept } = underWay();
  const { page, frame, context } = await open({
    view: 'trip',
    context: {
      theme: 'light',
      locale: 'fr-FR',
      displayMode: 'inline',
      availableDisplayModes: ['inline', 'fullscreen', 'pip'],
    },
    result: answered(kept),
    input: { tripId: 't-1' },
  });
  await frame.locator('[data-pip]').click();
  await page.waitForFunction(() => window.__log.some(message => message.method === 'ui/request-display-mode'));
  await frame.locator('.calendar').waitFor({ state: 'detached' });
  assert.equal(await frame.locator('[data-now-card]').count(), 1);
  assert.equal(await frame.locator('[data-pip]').count(), 0);
  assert.deepEqual(
    (await page.evaluate(() => window.__log)).find(message => message.method === 'ui/request-display-mode').params,
    { mode: 'pip' },
  );
  await context.close();
});

test('on a touch screen every button of a view is at least 44 pixels, and the focus stays on the control the person used', async () => {
  const { kept } = underWay();
  const { page, frame, context } = await open(
    {
      view: 'trip',
      context: { theme: 'light', locale: 'fr-FR' },
      result: answered(kept),
      input: { tripId: 't-1' },
    },
    { device: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
  );
  await frame.locator('[data-now-card]').waitFor();
  const small = await frame
    .locator('button:visible')
    .evaluateAll(
      buttons =>
        buttons.map(button => button.getBoundingClientRect()).filter(box => box.height < 44 || box.width < 44).length,
    );
  assert.equal(small, 0);
  // A refresh draws the view again: the focus is still on the refresh button.
  await frame.locator('#refresh').focus();
  await frame.locator('#refresh').press('Enter');
  await page.waitForFunction(() => window.__log.some(message => message.method === 'tools/call'));
  await frame.locator('#status', { hasText: /./ }).waitFor();
  assert.equal(await frame.locator('#refresh').evaluate(button => button === document.activeElement), true);
  await context.close();
});

// ---- The comparison (show_comparison) and the to-do list (show_my_todo): hardening PR 18 brings every view under the host. ----
const compared = (id, title, overrides = {}) => ({
  ...listing([`${photoOrigin}/p1.png`], { id, title }),
  bookingMode: 'instant',
  stay: { total: 64000, currency: 'EUR' },
  ...overrides,
});

test('the comparison shows the listings side by side, a refused one apart, and asks a quote in the conversation', async () => {
  const data = {
    checkIn: '2027-07-10',
    checkOut: '2027-07-13',
    guests: 2,
    listings: [
      compared('l-1', 'Maison face à la mer', { rating: { overall: 4.8, count: 21 } }),
      compared('l-2', 'Studio du port <b>x</b>', { free: true, stay: { refused: 'NightsNotAvailable' } }),
      { id: 'l-3', refused: 'ListingNotFound' },
    ],
  };
  const { page, frame, view, context } = await open({
    view: 'comparison',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered(data),
    input: { listingIds: ['l-1', 'l-2', 'l-3'], checkIn: '2027-07-10', checkOut: '2027-07-13', guests: 2 },
  });
  await frame.locator('thead th').nth(1).waitFor();
  assert.equal(await frame.locator('thead th').count(), 2);
  assert.match(await frame.locator('main').textContent(), /2027-07-10 to 2027-07-13, 2 guests/);
  assert.match(await frame.locator('tbody').textContent(), /★ 4\.8 \(21\)/);
  assert.match(await frame.locator('tbody').textContent(), /Hosted for free/);
  assert.match(await frame.locator('tbody').textContent(), /Not available \(NightsNotAvailable\)/);
  // Host text is text: a tag in a title is shown, never run.
  assert.equal(await frame.locator('thead b').count(), 0);
  assert.match(await frame.locator('[role=status].warn').textContent(), /Accommodation unavailable/);
  await frame.locator('tbody button').first().click();
  await page.waitForFunction(() => window.__log.some(message => message.method === 'ui/message'));
  const asked = await page.evaluate(() => window.__log.find(message => message.method === 'ui/message').params);
  assert.match(JSON.stringify(asked.content), /Maison face à la mer/);
  await frame.locator('#status', { hasText: 'Request sent.' }).waitFor();
  assert.deepEqual(await axe(view), []);
  await shot(page, 'comparison-desktop-light');
  await context.close();
});

test('the comparison holds each cover to its frame on a phone, and one accommodation fits the screen', async () => {
  // A cover sits in its column's head: a portrait photo, or one larger than the column, keeps the 4:3 frame (seen in ChatGPT, where
  // a rule that held only the cells' images left it at its own size, a narrow column of a picture as high as the screen).
  const data = {
    checkIn: '2027-05-10',
    checkOut: '2027-05-16',
    guests: 2,
    listings: [
      compared('l-1', 'Cabane tout confort à Marseille', { photos: [{ id: 'p', url: `${photoOrigin}/portrait.png` }] }),
    ],
  };
  const { page, frame, view, context } = await open(
    { view: 'comparison', context: { theme: 'dark', locale: 'fr-FR' }, result: answered(data), input: {} },
    { device: devices['iPhone 13'], colorScheme: 'dark' },
  );
  const cover = frame.locator('thead img');
  await cover.waitFor();
  await cover.evaluate(img =>
    img.complete ? null : new Promise(done => img.addEventListener('load', done, { once: true })),
  );
  const box = await cover.boundingBox();
  assert.ok(box.width <= 220.5, `the cover is ${box.width}px wide`);
  assert.ok(Math.abs(box.height - (box.width * 3) / 4) <= 1, `the cover is ${box.width}×${box.height}`);
  const fits = await view.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  assert.ok(fits, 'one accommodation fits the frame without scrolling sideways');
  assert.deepEqual(await axe(view), []);
  await shot(page, 'comparison-phone-dark');
  await context.close();
});

test('the to-do list sorts what waits by side, marks what is urgent, and asks each in the conversation', async () => {
  const data = {
    today: '2027-07-01',
    items: [
      { role: 'traveller', kind: 'pay', title: 'Maison face à la mer', dueBy: '2027-07-02T10:00:00Z' },
      { role: 'traveller', kind: 'review-stay', title: 'Studio du port' },
      { role: 'host', kind: 'answer-request', title: 'Cabane', dueBy: '2027-07-03T00:00:00Z' },
    ],
  };
  const { page, frame, view, context } = await open({
    view: 'my-todo',
    context: { theme: 'dark', locale: 'en-GB' },
    result: answered(data),
    input: {},
  });
  await frame.locator('li.item').nth(2).waitFor();
  assert.deepEqual(await frame.locator('h2').allTextContents(), ['Travelling', 'Hosting']);
  assert.deepEqual(await frame.locator('li.item').evaluateAll(items => items.map(item => item.dataset.urgent)), [
    'true',
    'false',
    'true',
  ]);
  assert.match(await frame.locator('li.item').first().textContent(), /by 2027-07-02/);
  await frame.locator('li.item').first().locator('button').click();
  await page.waitForFunction(() => window.__log.some(message => message.method === 'ui/message'));
  const asked = await page.evaluate(() => window.__log.find(message => message.method === 'ui/message').params);
  assert.match(JSON.stringify(asked.content), /I want to pay my booking “Maison face à la mer”/);
  assert.deepEqual(await axe(view), []);
  await shot(page, 'my-todo-desktop-dark');
  await context.close();
});

test('the to-do list says so when nothing waits', async () => {
  const { frame, context } = await open({
    view: 'my-todo',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered({ today: '2027-07-01', items: [] }),
    input: {},
  });
  await frame.locator('[role=status]').first().waitFor();
  assert.match(await frame.locator('main').textContent(), /Rien ne vous attend : tout est en ordre\./);
  await context.close();
});

// Every view the server declares is loaded by the host at least once: on a phone in both themes, handed a refusal, it shows the
// rule's name, fits the width and passes axe; a view added later and never opened here fails this test (hardening PR 18).
const declared = Object.keys(VIEWS);
const refused = {
  isError: true,
  content: [{ type: 'text', text: JSON.stringify({ error: 'NotFound', message: 'Not found', status: 404 }) }],
};
test('the host opens every view the server declares', () => {
  assert.ok(declared.length >= 17, `only ${declared.length} views`);
  for (const name of ['comparison', 'my-todo']) assert.ok(declared.includes(name), name);
});
for (const theme of ['light', 'dark'])
  for (const name of declared)
    test(`${name} on a phone, ${theme}: shows a refusal by its rule, fits the width, and passes axe`, async () => {
      const { frame, view, context } = await open(
        { view: name, context: { theme, locale: 'fr-FR' }, result: refused, input: {} },
        { device: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } },
      );
      const alert = frame.getByRole('alert');
      await alert.waitFor();
      assert.match(await alert.textContent(), /NotFound/);
      const overflow = await view.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      assert.ok(overflow <= 0, `${name} is ${overflow}px wider than its frame`);
      assert.deepEqual(await axe(view), []);
      await context.close();
    });
