// The experiences' MCP Apps views (ADR 135), show_experiences and show_experience, in a real browser (Chromium, through Playwright),
// inside a host that speaks the standard bridge, as tests/site/mcp-app.browser.mjs holds the listing's: the view is loaded in a frame
// of another origin, under the Content Security Policy a host builds from the resource's `_meta.ui.csp` (images from the photos'
// origin only, no connection, no frame), handed the tool's input and result, and asked for more through `tools/call`. Organiser text
// is text: a hostile title is shown as written and never becomes an element. The booking address is opened by the host
// (`ui/open-link`), never in the frame. Light and dark, French and English, a phone and a desktop, and axe's WCAG 2.2 AA rules.
// `yarn test:site`; SCREENSHOTS=<dir> also writes a screenshot of each.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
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

const png = (r, g, b) =>
  sharp({ create: { width: 600, height: 400, channels: 3, background: { r, g, b } } })
    .png()
    .toBuffer();
const PHOTOS = {
  '/p1.png': await png(20, 120, 110),
  '/p2.png': await png(200, 120, 40),
  '/p3.png': await png(60, 60, 160),
};

let app;
let photos;
let hostOrigin;
let viewOrigin;
let photoOrigin;
let browser;
const cases = new Map();

const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

before(async () => {
  app = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const view = url.pathname.match(/^\/views\/([a-z-]+)\.html$/);
    if (view && VIEWS[view[1]]) {
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: ${photoOrigin}; connect-src 'none'; frame-src 'none'; base-uri 'self'`,
      });
      return res.end(VIEWS[view[1]].html);
    }
    if (url.pathname === '/host.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(host(cases.get(url.searchParams.get('case'))));
    }
    res.writeHead(404).end();
  });
  const port = await listen(app);
  hostOrigin = `http://localhost:${port}`;
  viewOrigin = `http://127.0.0.1:${port}`;
  photos = createServer((req, res) => {
    const body = PHOTOS[new URL(req.url, 'http://x').pathname];
    if (!body) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': 'image/png' });
    res.end(body);
  });
  photoOrigin = `http://127.0.0.1:${await listen(photos)}`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  for (const server of [app, photos]) await new Promise(resolve => server?.close(resolve));
});

/** A value written into the host page's script: `<` escaped, so that a `</script>` in a title stays in the string. */
const inline = value => JSON.stringify(value).replace(/</g, '\\u003c');

/** The host page: a frame for the view, and the bridge's other end, keeping every message on window.__log. */
function host({ view, context, result, refreshed, input = {}, tools = {}, links = true }) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Host</title>
<style>body{margin:0}iframe{border:0;width:100%;height:1600px;display:block}</style></head><body>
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
    post({ id: message.id, result: { protocolVersion: '2026-01-26', hostInfo: { name: 'test-host', version: '1' }, hostCapabilities: {}, hostContext: ${inline(context)} } });
  if (message.method === 'ui/notifications/initialized') {
    post({ method: 'ui/notifications/tool-input', params: { arguments: ${inline(input)} } });
    post({ method: 'ui/notifications/tool-result', params: ${inline(result)} });
  }
  if (message.method === 'tools/call') {
    const others = ${inline(tools)};
    post({ id: message.id, result: others[message.params.name] ?? ${inline(refreshed ?? result)} });
  }
  if (message.method === 'ui/message')
    post(Array.isArray(message.params.content) ? { id: message.id, result: {} } : { id: message.id, error: { code: -32602, message: 'Invalid' } });
  if (message.method === 'ui/open-link')
    post(${links} ? { id: message.id, result: {} } : { id: message.id, error: { code: -32000, message: 'Not allowed' } });
});
</script></body></html>`;
}

const answered = data => ({ content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });
const refusalOf = (error, message, status = 404) => ({
  isError: true,
  content: [{ type: 'text', text: JSON.stringify({ error, message, status }) }],
});

let serial = 0;
async function open(config, { device = { viewport: { width: 1280, height: 900 } }, colorScheme = 'light' } = {}) {
  const id = String(++serial);
  cases.set(id, config);
  const context = await browser.newContext({ ...device, colorScheme });
  const requests = [];
  context.on('request', request => requests.push(request.url()));
  const page = await context.newPage();
  // A script the page ran: a hostile title that became an element would set it.
  await context.addInitScript(() => {
    window.alert = () => {
      window.__alerted = true;
    };
  });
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
  await page.screenshot({ path: join(SHOTS, `experience-app-${name}.png`), fullPage: true });
};

const fits = async view => {
  const overflow = await view.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  assert.ok(overflow <= 0, `the view is ${overflow}px wider than its frame`);
};

const HOSTILE = 'Kayak <img src=x onerror=alert(1)>';
const photo = (url, index) => ({
  id: `photo-${index + 1}`,
  url,
  type: 'image/png',
  size: 1000,
  addedAt: '2026-12-08T10:00:00Z',
});

// ---- The experiences found (show_experiences): cards, what was searched for, an experience asked in the conversation. ----

const card = (id, title, overrides = {}) => ({
  id,
  title,
  language: 'fr',
  categories: ['nature'],
  city: 'Marseille',
  country: 'FR',
  accessMode: 'free',
  price: { free: true, indicative: true },
  schedule: 'none',
  cover: null,
  distanceKm: 1.2,
  ...overrides,
});
const SEARCH = { lat: 43.21, lng: 5.43, radiusKm: 10, from: '2027-07-01', to: '2027-07-08' };
const page = () => ({
  experiences: [
    card('e-1', HOSTILE, {
      categories: ['nature', 'sport'],
      accessMode: 'external',
      price: { free: false, perAdult: 3500, perChild: 2000, currency: 'EUR', indicative: true },
      schedule: 'occurrences',
      cover: photo(`${photoOrigin}/p1.png`, 0),
      distanceKm: 0.8,
    }),
    card('e-2', 'Musée Cantini', {
      categories: ['culture'],
      schedule: 'opening-hours',
      price: { free: false, perAdult: 900, perChild: null, currency: 'EUR', indicative: true },
      cover: photo(`${photoOrigin}/p2.png`, 1),
      distanceKm: 3.4,
    }),
    card('e-3', 'Belvédère de Sugiton', { distanceKm: 7.25 }),
  ],
  nextCursor: 'cursor-2',
});

for (const theme of ['light', 'dark']) {
  test(`the experiences found, ${theme}: each a card with its cover or a placeholder, its price or Free, its access and schedule; a hostile title is text`, async () => {
    const {
      page: host,
      frame,
      view,
      context,
      requests,
    } = await open(
      { view: 'experience-results', context: { theme, locale: 'fr-FR' }, result: answered(page()), input: SEARCH },
      { colorScheme: theme === 'dark' ? 'light' : 'dark' },
    );
    await frame.locator('article.card').nth(2).waitFor();
    assert.match(await frame.locator('main').textContent(), /3 expériences trouvées/);
    assert.deepEqual(await frame.locator('.criteria li').allTextContents(), [
      'dans un rayon de 10 km',
      'du 2027-07-01 au 2027-07-08',
    ]);
    const first = frame.locator('article.card').nth(0);
    // Organiser text is text: the tag in the title is shown, never an element, and nothing ran.
    assert.equal(await first.locator('h3').textContent(), HOSTILE);
    assert.equal(await frame.locator('article.card img[src="x"]').count(), 0);
    assert.equal(await first.locator('img').count(), 1);
    assert.equal(
      await first
        .locator('.categories li')
        .allTextContents()
        .then(texts => texts.join(',')),
      'Nature,Sport',
    );
    assert.match(await first.textContent(), /Réservation chez l’organisateur/);
    assert.match(await first.textContent(), /À des dates programmées/);
    assert.match(
      (await first.locator('.card-price').textContent()).replace(/\s/g, ' '),
      /35,00 € par adulte \(prix indicatif, payé chez l’organisateur\)/,
    );
    assert.equal(await first.locator('.distance').textContent(), '0,8 km');
    await first.locator('img').evaluate(img => img.decode());
    assert.equal(await first.locator('img').evaluate(img => img.naturalWidth), 600);
    const third = frame.locator('article.card').nth(2);
    assert.equal(await third.locator('.card-cover .missing').textContent(), 'Pas encore de photo');
    assert.match(await third.textContent(), /Sans horaires : à toute date/);
    assert.match(await third.textContent(), /Accès libre/);
    assert.equal(await third.locator('.card-price').textContent(), 'Gratuit');
    assert.equal(await view.evaluate(() => Boolean(window.__alerted)), false);
    assert.equal(
      await frame.locator('body').evaluate(body => getComputedStyle(body).backgroundColor),
      theme === 'dark' ? 'rgb(18, 52, 71)' : 'rgb(255, 255, 255)',
    );
    const asked = requests.filter(url => !url.startsWith(`${hostOrigin}/host.html`));
    assert.ok(
      asked.every(url => url.startsWith(`${viewOrigin}/views/`) || url.startsWith(`${photoOrigin}/`)),
      asked.join('\n'),
    );
    await fits(view);
    assert.deepEqual(await axe(view), []);
    await shot(host, `results-desktop-${theme}`);
    await context.close();
  });
}

test('the experiences found ask for one in the conversation, read the next page through the host, and say a refusal by name', async () => {
  const {
    page: host,
    frame,
    context,
  } = await open({
    view: 'experience-results',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered(page()),
    refreshed: answered({ experiences: [card('e-4', 'Calanque de Morgiou', { distanceKm: 9.1 })], nextCursor: null }),
    input: SEARCH,
  });
  await frame.locator('article.card').nth(2).waitFor();
  await frame.locator('article.card').nth(1).getByRole('button', { name: 'See the experience' }).click();
  await frame.locator('#status', { hasText: 'Request sent' }).waitFor();
  const asked = (await host.evaluate(() => window.__log)).find(message => message.method === 'ui/message');
  assert.deepEqual(asked.params, {
    role: 'user',
    content: [{ type: 'text', text: 'Show me the experience “Musée Cantini” (e-2).' }],
  });
  await frame.getByRole('button', { name: 'Next results' }).click();
  await frame.locator('article.card h3', { hasText: 'Calanque de Morgiou' }).waitFor();
  const call = (await host.evaluate(() => window.__log)).find(message => message.method === 'tools/call');
  assert.deepEqual(call.params, { name: 'show_experiences', arguments: { ...SEARCH, cursor: 'cursor-2' } });
  assert.equal(await frame.getByRole('button', { name: 'Next results' }).count(), 0);
  await context.close();

  const refused = await open({
    view: 'experience-results',
    context: { theme: 'light', locale: 'fr-FR' },
    result: refusalOf('InvalidSearchPoint', 'lat and lng are decimal degrees', 400),
    input: { lat: 'north', lng: 5 },
  });
  await refused.frame.getByRole('alert').waitFor();
  assert.match(await refused.frame.getByRole('alert').textContent(), /InvalidSearchPoint/);
  await refused.context.close();

  const empty = await open({
    view: 'experience-results',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered({ experiences: [], nextCursor: null }),
    input: SEARCH,
  });
  await empty.frame.locator('.notice.warn').waitFor();
  assert.match(await empty.frame.locator('.notice.warn').textContent(), /Aucune expérience publiée ne correspond/);
  await empty.context.close();
});

// ---- One experience (show_experience): as travellers will see it; for its organiser, before publishing, what is left. ----

const occurrence = (id, day, status = 'scheduled') => ({
  id,
  experienceId: 'x-1',
  start: `${day}T18:00`,
  end: `${day}T20:00`,
  timeZone: 'Europe/Paris',
  startsAt: `${day}T16:00:00.000Z`,
  endsAt: `${day}T18:00:00.000Z`,
  capacity: 12,
  status,
  cancelledAt: status === 'cancelled' ? '2027-06-01T10:00:00.000Z' : null,
});
const WEEK = {
  mon: [],
  tue: [{ from: '10:00', to: '18:00' }],
  wed: [{ from: '10:00', to: '18:00' }],
  thu: [{ from: '10:00', to: '18:00' }],
  fri: [
    { from: '10:00', to: '12:00' },
    { from: '14:00', to: '22:00' },
  ],
  sat: [{ from: '09:00', to: '19:00' }],
  sun: [],
};
const experience = (overrides = {}) => ({
  id: 'x-1',
  accountId: 'a-1',
  organisationId: null,
  status: 'published',
  defaultLanguage: 'fr',
  language: 'fr',
  title: HOSTILE,
  description: 'Au pied des falaises.\nDépart du port. <b>pas de balise</b>',
  translations: ['en'],
  categories: ['nature', 'sport'],
  location: {
    latitude: 43.21,
    longitude: 5.43,
    address: 'Port de plaisance',
    city: 'Marseille',
    country: 'FR',
    timeZone: 'Europe/Paris',
  },
  access: { mode: 'external', bookingUrl: 'https://kayak.example/book?from=akoste' },
  openingHours: { week: WEEK, closedDates: ['2027-07-14'] },
  bestTimes: [
    { months: [6, 7, 8], from: '08:00', to: '10:00', crowd: 'quiet' },
    { months: null, from: '14:00', to: '17:00', crowd: 'busy' },
  ],
  photos: [`${photoOrigin}/p1.png`, `${photoOrigin}/p2.png`, `${photoOrigin}/p3.png`].map(photo),
  price: { free: false, perAdult: 3500, perChild: 2000, currency: 'EUR', indicative: true },
  draftedAt: '2026-12-01T10:00:00.000Z',
  publishedAt: '2026-12-02T10:00:00.000Z',
  unpublishedAt: null,
  archivedAt: null,
  suspendedAt: null,
  nextOccurrences: [occurrence('o-1', '2027-07-03'), occurrence('o-3', '2027-07-17')],
  ...overrides,
});
const OCCURRENCES = answered({
  items: [
    occurrence('o-0', '2027-06-26'),
    occurrence('o-1', '2027-07-03'),
    occurrence('o-2', '2027-07-10', 'cancelled'),
    occurrence('o-3', '2027-07-17'),
  ],
});
const CHECKLIST = answered({
  experienceId: 'x-1',
  status: 'draft',
  progress: { done: 4, total: 7 },
  steps: [
    { key: 'description', done: true, required: true },
    { key: 'location', done: true, required: true },
    { key: 'access', done: true, required: true },
    { key: 'price', done: false, required: true },
    { key: 'photos', done: true, required: false },
    { key: 'schedule', done: false, required: false },
    { key: 'translations', done: false, required: false },
  ],
  publishBlockers: [{ code: 'ExperiencePriceMissing', message: 'An experience is priced before it is published' }],
});

for (const [name, device] of [
  ['desktop', { viewport: { width: 1280, height: 900 } }],
  ['phone', { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true }],
]) {
  for (const theme of ['light', 'dark']) {
    test(`the experience on a ${name}, ${theme}: photos, place, access, indicative price, hours, best times, next dates with the cancelled one marked`, async () => {
      const {
        page: host,
        frame,
        view,
        context,
        requests,
      } = await open(
        {
          view: 'experience-preview',
          context: { theme, locale: 'fr-FR' },
          result: answered(experience()),
          input: { experienceId: 'x-1' },
          tools: { get_experience_occurrences: OCCURRENCES },
        },
        { device, colorScheme: theme === 'dark' ? 'light' : 'dark' },
      );
      await frame.locator('h1').waitFor();
      await frame.locator('.occurrence[data-status="cancelled"]').waitFor();
      // Organiser text is text: the title's tag and the description's are shown, never elements, and nothing ran.
      assert.equal(await frame.locator('h1').textContent(), HOSTILE);
      assert.equal(await frame.locator('h1').getAttribute('lang'), 'fr');
      assert.equal(await frame.locator('img[src="x"]').count(), 0);
      assert.match(await frame.locator('.description').textContent(), /<b>pas de balise<\/b>/);
      assert.equal(await frame.locator('.description b').count(), 0);
      assert.equal(await view.evaluate(() => Boolean(window.__alerted)), false);
      assert.equal(await frame.locator('.counter').textContent(), 'Photo 1 sur 3');
      await frame.locator('.stage img.photo').evaluate(img => img.decode());
      assert.equal(await frame.locator('.stage img.photo').evaluate(img => img.naturalWidth), 600);
      assert.deepEqual(await frame.locator('.chips li').allTextContents(), ['Nature', 'Sport']);
      const text = (await frame.locator('main').textContent()).replace(/\s/g, ' ');
      assert.match(text, /35,00 € par adulte/);
      assert.match(text, /20,00 € par enfant/);
      assert.match(text, /Prix indicatif, payé chez l’organisateur, jamais sur Akoste\./);
      assert.match(text, /Port de plaisance/);
      assert.match(text, /https:\/\/kayak\.example\/book\?from=akoste/);
      assert.equal(await frame.locator('.notice.warn:visible').count(), 0);
      // The opening hours, a closed day said in words; the best times with the crowd expected.
      assert.deepEqual((await frame.locator('.hours dd').allTextContents()).slice(0, 2), ['Fermé', '10:00–18:00']);
      assert.equal(await frame.locator('.hours dd').nth(4).textContent(), '10:00–12:00, 14:00–22:00');
      assert.match(text, /Fermé aussi les : mer\. 14 juillet 2027/);
      assert.deepEqual(
        await frame.locator('.best-times li').evaluateAll(items => items.map(item => item.dataset.crowd)),
        ['quiet', 'busy'],
      );
      assert.match(
        await frame.locator('.best-times li').nth(0).textContent(),
        /juin, juillet, août · 08:00–10:00 · Peu de monde/,
      );
      assert.match(
        await frame.locator('.best-times li').nth(1).textContent(),
        /Toute l’année · 14:00–17:00 · Très fréquenté/,
      );
      // The next dates: the two scheduled ones the experience answered, and the one called off between them, marked.
      assert.deepEqual(
        await frame
          .locator('.occurrence')
          .evaluateAll(items => items.map(item => [item.dataset.occurrence, item.dataset.status])),
        [
          ['o-1', 'scheduled'],
          ['o-2', 'cancelled'],
          ['o-3', 'scheduled'],
        ],
      );
      assert.match(await frame.locator('.occurrence').nth(1).textContent(), /annulée/);
      assert.match(
        await frame.locator('.occurrence').nth(0).textContent(),
        /sam\. 3 juillet 2027, 18:00–20:00 · 12 places/,
      );
      // A published experience: the checklist is not asked for.
      const calls = (await host.evaluate(() => window.__log)).filter(message => message.method === 'tools/call');
      assert.deepEqual(
        calls.map(message => message.params),
        [{ name: 'get_experience_occurrences', arguments: { experienceId: 'x-1' } }],
      );
      assert.equal(
        await frame.locator('body').evaluate(body => getComputedStyle(body).backgroundColor),
        theme === 'dark' ? 'rgb(18, 52, 71)' : 'rgb(255, 255, 255)',
      );
      const asked = requests.filter(url => !url.startsWith(`${hostOrigin}/host.html`));
      assert.ok(
        asked.every(url => url.startsWith(`${viewOrigin}/views/`) || url.startsWith(`${photoOrigin}/`)),
        asked.join('\n'),
      );
      await fits(view);
      assert.deepEqual(await axe(view), []);
      await shot(host, `preview-${name}-${theme}`);
      await context.close();
    });
  }
}

test('the experience opens its booking address through the host, never in the frame, and says when the host did not', async () => {
  const opened = await open({
    view: 'experience-preview',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered(experience()),
    input: { experienceId: 'x-1' },
  });
  await opened.frame.locator('h1').waitFor();
  await opened.frame.getByRole('button', { name: 'Open the booking page' }).click();
  await opened.frame.locator('#status', { hasText: 'Booking page opened' }).waitFor();
  const asked = (await opened.page.evaluate(() => window.__log)).find(message => message.method === 'ui/open-link');
  assert.deepEqual(asked.params, { url: 'https://kayak.example/book?from=akoste' });
  assert.ok(opened.view.url().startsWith(`${viewOrigin}/views/`));
  assert.ok(!opened.requests.some(url => url.startsWith('https://kayak.example')));
  await opened.context.close();

  const refused = await open({
    view: 'experience-preview',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered(experience()),
    input: { experienceId: 'x-1' },
    links: false,
  });
  await refused.frame.locator('h1').waitFor();
  await refused.frame.getByRole('button', { name: 'Open the booking page' }).click();
  await refused.frame.locator('#status', { hasText: 'did not open the page' }).waitFor();
  await refused.context.close();
});

test('the experience, free and with no schedule, says so: Free, free access, any date', async () => {
  const {
    frame,
    context,
    page: host,
  } = await open({
    view: 'experience-preview',
    context: { theme: 'light', locale: 'en-GB' },
    result: answered(
      experience({
        title: 'Belvédère de Sugiton',
        access: { mode: 'free', bookingUrl: null },
        price: { free: true, indicative: true },
        openingHours: null,
        bestTimes: [],
        nextOccurrences: [],
        photos: [],
      }),
    ),
    input: { experienceId: 'x-1' },
  });
  await frame.locator('h1').waitFor();
  const text = await frame.locator('main').textContent();
  assert.match(text, /Free access, no booking\./);
  assert.match(text, /No hours or dates: it can be visited on any date\./);
  assert.match(text, /No photos yet/);
  assert.equal(await frame.locator('.price').textContent(), 'Free');
  assert.equal(await frame.getByRole('button', { name: 'Open the booking page' }).count(), 0);
  assert.doesNotMatch(text, /null|undefined/);
  assert.equal((await host.evaluate(() => window.__log)).filter(message => message.method === 'tools/call').length, 0);
  await context.close();
});

for (const theme of ['light', 'dark']) {
  test(`the experience, a draft its organiser sees, ${theme}: its status and what publishing would still refuse, read through the host`, async () => {
    const {
      page: host,
      frame,
      view,
      context,
    } = await open({
      view: 'experience-preview',
      context: { theme, locale: 'fr-FR' },
      result: answered(experience({ status: 'draft', publishedAt: null, price: null, nextOccurrences: [] })),
      input: { experienceId: 'x-1' },
      tools: { get_experience_checklist: CHECKLIST },
    });
    await frame.locator('.organiser').waitFor();
    assert.match(await frame.locator('.notice.warn').first().textContent(), /n’est pas publiée/);
    assert.equal(await frame.locator('.badge[data-status="draft"]').textContent(), 'Brouillon');
    assert.match(await frame.locator('.organiser').textContent(), /4 étapes sur 7/);
    assert.equal(await frame.locator('.steps li[data-step="price"]').getAttribute('data-done'), 'false');
    assert.match(await frame.locator('.blockers li').textContent(), /ExperiencePriceMissing : An experience is priced/);
    assert.match(await frame.locator('main').textContent(), /Prix pas encore précisé/);
    const calls = (await host.evaluate(() => window.__log)).filter(message => message.method === 'tools/call');
    assert.deepEqual(
      calls.map(message => message.params),
      [{ name: 'get_experience_checklist', arguments: { experienceId: 'x-1' } }],
    );
    await fits(view);
    assert.deepEqual(await axe(view), []);
    await shot(host, `preview-draft-${theme}`);
    await context.close();
  });
}

test('the experience, read by someone the checklist is refused to, shows no checklist; a refused read by its rule', async () => {
  const { frame, context } = await open({
    view: 'experience-preview',
    context: { theme: 'light', locale: 'fr-FR' },
    result: answered(experience({ status: 'unpublished' })),
    input: { experienceId: 'x-1' },
    tools: {
      get_experience_checklist: refusalOf('NotFound', 'Experience not found'),
      get_experience_occurrences: OCCURRENCES,
    },
  });
  await frame.locator('.occurrence[data-status="cancelled"]').waitFor();
  assert.equal(await frame.locator('.organiser').count(), 0);
  assert.equal(await frame.locator('.badge[data-status="unpublished"]').textContent(), 'Dépubliée');
  await context.close();

  const refused = await open({
    view: 'experience-preview',
    context: { theme: 'light', locale: 'fr-FR' },
    result: refusalOf('NotFound', 'Experience not found'),
    input: { experienceId: 'x-1' },
  });
  await refused.frame.getByRole('alert').waitFor();
  assert.match(await refused.frame.getByRole('alert').textContent(), /NotFound/);
  assert.equal(await refused.frame.getByRole('button', { name: 'Actualiser' }).count(), 1);
  await refused.context.close();
});
