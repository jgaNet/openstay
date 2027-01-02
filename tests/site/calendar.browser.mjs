// My calendar (ADR 193), in a real browser (Chromium, through Playwright): the person's own entries beside the stages and visits of
// their trips, by list, week and month, booked told apart from planned and overlaps flagged; an entry removed, attached to a trip,
// a trip's visit detached; things to do found around a place and added, without any trip; something of one's own added by hand;
// and the one calendar link that gathers it all for a calendar application. Both languages, a phone and a desktop, the light and
// the dark scheme, and axe's WCAG 2.2 AA rules. The site is served from site/ by a static server in this process and the API is
// a fake answered here: nothing outside is reached. `yarn test:web`; SCREENSHOTS=<dir> also writes a screenshot of each page.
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

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.xml': 'application/xml', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' }; // prettier-ignore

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
const COVER = Buffer.from('iVBORw0KGgo=', 'base64');
/** The places Nominatim finds, by name: the page asks it for a place's point when a visit or a stage is added. */
const FOUND = { 'La Rochelle': { lat: '46.16', lon: '-1.15' } };
/**
 * Leaflet, as cdnjs would serve it, stood in for by what a day's map uses of it: each map keeps on window.__maps its markers
 * (their point, their number or a house, their class) and its line, so the page's drawing is read without a network.
 */
const FAKE_LEAFLET = `window.L = (() => {
  window.__maps = [];
    return {
    map(el) {
      const m = { el: el.dataset.dayMap, markers: [], line: null };
      window.__maps.push(m);
      return { setView() { return this; }, fitBounds() { m.fitted = true; }, invalidateSize() {}, remove() {}, _m: m };
    },
    tileLayer() { return { addTo() {} }; },
    divIcon(o) { return o; },
    marker(at, o) { return { addTo(map) { map._m.markers.push({ at, html: o.icon.html, className: o.icon.className }); return this; }, bindPopup() { return this; } }; },
    polyline(points) { return { addTo(map) { map._m.line = points; } }; },
  };
})();`;

/** A note as long as the descriptions DATAtourisme gives: the page shows its first lines and opens the rest on a gesture. */
const LONG_NOTE =
  'Le marché couvert du centre, sous sa halle du XIXe siècle : poissons de la criée, huîtres de l’île de Ré, fromages et ' +
  'légumes des maraîchers du pays, avec des bancs où l’on goûte sur place. Les étals ouvrent tôt, venez avant dix heures ' +
  'pour la fraîcheur, et passez par les rues voisines où les terrasses servent le café au soleil.';

const item = overrides => ({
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

/** The fake API's state: two entries of the person's own, a trip with a stage and a booked visit; what the page sent. */
function world() {
  return {
    sent: [],
    operations: {},
    link: null,
    items: [
      item({
        id: 'S1',
        origin: 'stage',
        title: 'La Rochelle',
        kind: 'stage',
        day: '2027-07-03',
        endDay: '2027-07-05',
        tripId: 'T1',
        tripName: 'Atlantique',
      }),
      item({
        id: 'E1',
        origin: 'entry',
        title: 'Les Francofolies <b>live</b>',
        day: '2027-07-03',
        time: '20:30',
        duration: 120,
        reservation: 'needed',
        overlaps: ['V1'],
        url: 'javascript:alert(1)',
      }),
      item({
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
      item({
        id: 'E2',
        origin: 'entry',
        title: 'Marché central',
        kind: 'shopping',
        day: '2027-07-04',
        time: '09:00',
        note: LONG_NOTE,
        window: [
          { day: '2027-07-04', opens: '08:00', closes: '13:00' },
          { day: '2027-07-05', opens: '08:00', closes: '13:00' },
        ],
      }),
    ],
    trips: [{ id: 'T1', name: 'Atlantique', from: '2027-07-03', to: '2027-07-05' }],
  };
}

function answer(w, method, url, body) {
  const path = url.slice(API.length).split('?')[0];
  const query = new URL(url).searchParams;
  const json = (status, data) => ({ status, data });
  const accept = (result = {}) => {
    const id = 'op-' + Object.keys(w.operations).length;
    w.operations[id] = { status: 'SUCCESS', result };
    return json(202, { operationId: id });
  };
  let m;
  if (method === 'GET' && path === '/accounts/me')
    return json(200, { id: 'me', email: 'me@example.com', roles: ['traveller'] });
  if (method === 'GET' && path === '/conversations/unread') return json(200, { total: 0 });
  if (method === 'GET' && path === '/accounts/me/notifications') return json(200, { unread: 0, notifications: [] });
  if (method === 'GET' && (m = path.match(/^\/operations\/(.+)$/)))
    return json(200, w.operations[m[1]] || { status: 'PENDING' });
  if (method === 'GET' && path === '/agenda') {
    if (w.notYet) return json(404, { message: `Route GET:/v1/agenda not found`, error: 'Not Found', statusCode: 404 });
    w.sent.push({ path, query: query.toString() });
    const from = query.get('from');
    const to = query.get('to');
    const items = w.items.filter(i => (i.endDay || i.day) >= from && (!to || i.day <= to));
    return json(200, {
      today: '2027-07-01',
      from,
      to,
      items,
      trips: w.trips,
      entries: items.filter(i => i.origin === 'entry').length,
    });
  }
  if (method === 'POST' && path === '/agenda/entries') {
    w.sent.push({ path, body });
    if (w.items.some(i => i.origin === 'entry' && i.title === body.title && i.day === body.day)) {
      const id = 'op-' + Object.keys(w.operations).length;
      w.operations[id] = { status: 'ERROR', error: 'DuplicateAgendaEntry' };
      return json(202, { operationId: id });
    }
    const id = 'EN' + w.sent.length;
    w.items.push(item({ ...body, id, origin: 'entry' }));
    return accept({ id });
  }
  if ((m = path.match(/^\/agenda\/entries\/([^/]+)$/))) {
    w.sent.push({ path, method, body });
    if (method === 'DELETE') w.items = w.items.filter(i => i.id !== m[1]);
    if (method === 'PATCH')
      w.items = w.items.map(i =>
        i.id === m[1] ? { ...i, ...body, booked: body.reservation ? body.reservation === 'booked' : i.booked } : i,
      );
    return accept({ id: m[1] });
  }
  if (method === 'POST' && (m = path.match(/^\/agenda\/activities\/([^/]+)\/pass$/))) {
    w.sent.push({ path, body });
    return accept({ id: decodeURIComponent(m[1]) });
  }
  if (method === 'POST' && (m = path.match(/^\/agenda\/entries\/([^/]+)\/attach$/))) {
    w.sent.push({ path, body });
    w.items = w.items.map(i => (i.id === m[1] ? { ...i, origin: 'visit', tripId: 'T1', tripName: 'Atlantique' } : i));
    return accept({ id: body.tripId });
  }
  if (method === 'POST' && (m = path.match(/^\/trips\/T1\/visits\/([^/]+)\/detach$/))) {
    w.sent.push({ path });
    w.items = w.items.map(i => (i.id === m[1] ? { ...i, origin: 'entry', tripId: null, tripName: null } : i));
    return accept({ id: m[1] });
  }
  if (method === 'GET' && path === '/activities') {
    w.sent.push({ path, query: query.toString() });
    return json(200, {
      place: { name: query.get('place'), lat: Number(query.get('lat')), lng: Number(query.get('lng')) },
      from: query.get('from'),
      to: query.get('to'),
      days: [query.get('from')],
      source: { name: 'DATAtourisme', licence: 'Licence Ouverte 2.0', url: 'https://www.datatourisme.fr' },
      events: [
        {
          id: 'EV1',
          title: 'Concert sur le port',
          summary: 'Jazz au coucher du soleil.',
          kind: 'activity',
          place: { name: 'Vieux-Port', lat: 46.155, lng: -1.152 },
          distanceKm: 0.6,
          day: query.get('from'),
          time: '19:00',
          imageUrl: null,
          url: 'https://concert.example/',
          publisher: null,
        },
      ],
      sights: [
        {
          id: 'SI1',
          title: 'Aquarium',
          summary: null,
          kind: 'culture',
          place: { name: 'La Rochelle', lat: 46.153, lng: -1.15 },
          distanceKm: 0.8,
          hoursKnown: true,
          openDays: [{ day: query.get('from'), opens: '09:00', closes: '20:00' }],
          day: query.get('from'),
          imageUrl: null,
          url: 'javascript:alert(1)',
          publisher: null,
        },
      ],
    });
  }
  if (method === 'GET' && path === '/agenda/calendar-link') return json(200, { url: w.link });
  if (method === 'POST' && path === '/agenda/calendar-link/renew') {
    w.sent.push({ path });
    // The API answers the address whole (ADR 227).
    w.link = `https://api.akoste.exostic.com/v1/agenda-calendars/secret-${w.sent.length}.ics`;
    return json(200, { url: w.link });
  }
  return json(404, { message: 'Not found' });
}

/** A page of a new context, signed in, the API answered by the fake; every number given to the app's icon is kept. */
async function open(path, { device = DESKTOP, colorScheme = 'light', w = world(), wait, signedIn = true } = {}) {
  const context = await browser.newContext({ ...device, colorScheme });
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
    if (url.startsWith('https://cdnjs.cloudflare.com/') && url.endsWith('leaflet.min.js'))
      return route.fulfill({ status: 200, contentType: 'text/javascript', body: FAKE_LEAFLET });
    if (url.startsWith('https://cdnjs.cloudflare.com/') && url.endsWith('leaflet.min.css'))
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    if (url.startsWith('https://nominatim.openstreetmap.org/search')) {
      const found = FOUND[new URL(url).searchParams.get('q')];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(found ? [found] : []),
      });
    }
    // A listing's cover: a small picture of its own.
    if (url.startsWith('https://photos.example/'))
      return route.fulfill({ status: 200, contentType: 'image/png', body: COVER });
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<title>mocked</title>' });
  });
  await context.addInitScript(signedIn => {
    if (signedIn) localStorage.setItem('akoste.token', 'a-token');
    window.__badges = [];
    navigator.setAppBadge = async n => window.__badges.push(n);
    navigator.clearAppBadge = async () => window.__badges.push(0);
    window.confirm = () => true;
  }, signedIn);
  await context.clock.setFixedTime(new Date('2027-07-01T10:00:00'));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const response = await page.goto(`${origin}${path}`);
  if (wait) await page.waitForSelector(wait);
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

const sent = (w, path) => w.sent.filter(s => s.path === path);

for (const { root, lang, h1 } of [
  { root: '/calendar/', lang: 'fr', h1: 'Mon calendrier' },
  { root: '/en/calendar/', lang: 'en', h1: 'My calendar' },
]) {
  for (const [deviceName, device] of [
    ['phone', PHONE],
    ['desktop', DESKTOP],
  ]) {
    for (const colorScheme of ['light', 'dark']) {
      test(`${root} on a ${deviceName}, ${colorScheme}: the calendar by list and by month, fits, and passes axe`, async () => {
        const { page, context, response, errors } = await open(root, { device, colorScheme, wait: '[data-item="E1"]' });
        try {
          assert.equal(response.status(), 200);
          assert.equal(await page.getAttribute('html', 'lang'), lang);
          assert.equal((await page.textContent('#agenda h1')).trim(), h1);
          assert.equal(await page.locator('[data-day]').count(), 2);
          assert.equal(await page.locator('[data-item="E1"] b').count(), 0);
          assert.equal(await page.locator('a[href^="javascript"]').count(), 0);
          assert.deepEqual(await axe(page), []);
          assert.ok(
            (await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <=
              1,
          );
          if (SHOTS) await mkdir(SHOTS, { recursive: true });
          if (SHOTS)
            await page.screenshot({
              path: join(SHOTS, `calendar-${lang}-${deviceName}-${colorScheme}.png`),
              fullPage: true,
            });
          await page.click('[data-mode="month"]');
          await page.waitForSelector('[data-cell="2027-07-03"]');
          assert.deepEqual(await axe(page), []);
          assert.ok(
            (await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <=
              1,
          );
          if (SHOTS)
            await page.screenshot({
              path: join(SHOTS, `calendar-month-${lang}-${deviceName}-${colorScheme}.png`),
              fullPage: true,
            });
          assert.deepEqual(errors, []);
        } finally {
          await context.close();
        }
      });
    }
  }
}

test('the calendar from the person’s own today: booked apart from planned, overlaps flagged, a trip’s things read-only', async () => {
  const { page, context, w } = await open('/calendar/', { wait: '[data-item="E1"]' });
  try {
    // Today is the device's own day, never a day in UTC; the list starts there.
    assert.equal(sent(w, '/agenda')[0].query, 'from=2027-07-01');
    assert.equal(await page.locator('[data-item="V1"] [data-booked="yes"]').count(), 1);
    assert.equal(await page.locator('[data-item="E1"] [data-booked="no"]').count(), 1);
    assert.equal(await page.locator('[data-item="E1"] [data-overlap]').count(), 1);
    assert.equal(await page.locator('[data-item="V1"] [data-overlap]').count(), 1);
    assert.equal(await page.locator('[data-item="E2"] [data-overlap]').count(), 0);
    assert.match(await page.textContent('[data-item="E1"] .agenda-time'), /20:30–22:30/);
    assert.equal(await page.locator('[data-item="S1"] button').count(), 0);
    assert.equal(await page.locator('[data-item="V1"] [data-action="remove"]').count(), 0);
    // The week, its seven days asked for at once; its three free days in a row, before today, one dotted line.
    await page.click('[data-mode="week"]');
    await page.waitForSelector('[data-gap="2027-06-28"]');
    assert.equal(sent(w, '/agenda').at(-1).query, 'from=2027-06-28&to=2027-07-04');
    assert.deepEqual(await page.locator('#agenda-body [data-day]').evaluateAll(days => days.map(d => d.dataset.day)), [
      '2027-07-01',
      '2027-07-02',
      '2027-07-03',
      '2027-07-04',
    ]);
    assert.match(await page.textContent('[data-gap="2027-06-28"]'), /3 jours libres du lun\. 28 juin au mer\. 30 juin/);
    // « Today » shows under the period only once the period shown no longer holds it, and brings it back (the owner).
    const back = await page.locator('[data-nav="today"]').count();
    await page.click('[data-nav="next"]');
    await page.waitForSelector('[data-day="2027-07-05"], [data-gap="2027-07-05"]');
    await page.waitForSelector('.agenda-when [data-nav="today"]');
    await page.click('[data-nav="today"]');
    await page.waitForFunction(n => document.querySelectorAll('[data-nav="today"]').length === n, back);
  } finally {
    await context.close();
  }
});

test('opened on one entry (?at=…, the gear of « Aujourd’hui »), the calendar shows it and makes it stand out', async () => {
  const w = world();
  w.items.push(item({ id: 'E9', origin: 'entry', title: 'Pique-nique', kind: 'nature', day: '2027-07-12' }));
  const { page, context, errors } = await open('/calendar/?at=E9', { w, device: PHONE, wait: '[data-item="E9"]' });
  try {
    await page.waitForSelector('[data-item="E9"].agenda-focus');
    assert.equal(await page.locator('.agenda-focus').count(), 1);
    await page.waitForFunction(() => {
      const box = document.querySelector('[data-item="E9"]').getBoundingClientRect();
      return box.top >= 0 && box.bottom <= innerHeight;
    });
    assert.deepEqual(await axe(page), []);
    assert.deepEqual(errors ?? [], []);
  } finally {
    await context.close();
  }
});

test('two dates far apart in the list have a dotted line between them, as the trip’s days do', async () => {
  const w = world();
  // A picnic a week after the stay at La Rochelle, which runs to the 4th: seven free days between them.
  w.items.push(item({ id: 'E9', origin: 'entry', title: 'Pique-nique', kind: 'nature', day: '2027-07-12' }));
  const { page, context } = await open('/calendar/', { w, device: PHONE, wait: '[data-item="E9"]' });
  try {
    assert.deepEqual(await page.locator('#agenda-body [data-gap]').evaluateAll(gaps => gaps.map(g => g.dataset.gap)), [
      '2027-07-05',
    ]);
    assert.match(
      await page.textContent('[data-gap="2027-07-05"]'),
      /7 jours libres du lun\. 5 juil\. au dim\. 11 juil\./,
    );
    // The gap stands between the two dates, in their order; the 3rd and the 4th, a day apart, have none between them.
    assert.deepEqual(
      await page
        .locator('#agenda-body > [data-day], #agenda-body > [data-gap]')
        .evaluateAll(all => all.map(e => e.dataset.day || 'gap')),
      ['2027-07-03', '2027-07-04', 'gap', '2027-07-12'],
    );
    if (SHOTS) await page.locator('#agenda-body').screenshot({ path: `${SHOTS}/calendar-gap.png` });
    assert.deepEqual(await axe(page), []);
  } finally {
    await context.close();
  }
});

test('the calendar comes first on a phone: adding, finding things to do and the link are folded under their titles', async () => {
  const { page, context, errors } = await open('/calendar/', { wait: '[data-item="E1"]', device: PHONE });
  try {
    for (const fold of ['add', 'find', 'link']) {
      assert.equal(await page.getAttribute(`[data-fold="${fold}"]`, 'open'), null, fold);
    }
    assert.equal(await page.isVisible('#entry-title'), false);
    assert.equal(await page.isVisible('#find-place'), false);
    assert.deepEqual(await page.$$eval('.fold > summary h2', hs => hs.map(h => h.textContent.trim())), [
      'Ajouter quelque chose',
      'Trouver des activités',
      'Tout mon calendrier dans mon agenda',
    ]);
    await page.click('[data-fold="add"] > summary');
    assert.equal(await page.isVisible('#entry-title'), true);
    // Four screens when the three forms were open under the calendar; about two now, and the footer (a screen of its own).
    await page.click('[data-fold="add"] > summary');
    const screens = (await page.evaluate(() => document.documentElement.scrollHeight)) / page.viewportSize().height;
    assert.ok(screens < 3.5, `${screens.toFixed(1)} screens`);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('an API that does not answer the calendar yet says so, not that the connection is lost', async () => {
  const w = { ...world(), notYet: true };
  const { page, context } = await open('/calendar/', { w, wait: '#agenda-body .alert.error' });
  try {
    const text = await page.textContent('#agenda-body .alert.error');
    assert.match(text, /pas encore disponible/);
    assert.doesNotMatch(text, /connexion/);
  } finally {
    await context.close();
  }
});

test('a long note shows its first lines and opens the rest on a gesture, then closes again', async () => {
  const { page, context } = await open('/calendar/', { wait: '[data-item="E2"]' });
  try {
    const note = page.locator('[data-item="E2"] .clamp');
    const more = page.locator('[data-item="E2"] [data-more]');
    assert.equal(await note.count(), 1);
    assert.equal(await more.getAttribute('aria-expanded'), 'false');
    assert.equal(await more.textContent(), 'Lire la suite');
    const closed = (await note.boundingBox()).height;
    await more.click();
    assert.equal(await more.getAttribute('aria-expanded'), 'true');
    assert.equal(await more.textContent(), 'Réduire');
    assert.equal(await page.locator('[data-item="E2"] .clamp').count(), 0);
    const opened = (await page.locator('[data-item="E2"] p.muted').last().boundingBox()).height;
    assert.ok(opened > closed, `the whole note (${opened}px) is taller than its first lines (${closed}px)`);
    await more.click();
    assert.equal(await page.locator('[data-item="E2"] .clamp').count(), 1);
    // A short note is shown whole, without a button.
    assert.equal(await page.locator('[data-item="E1"] [data-more]').count(), 0);
  } finally {
    await context.close();
  }
});

/** The « ⋯ » menu of a thing of the calendar opened, when it is not. */
async function menu(page, id) {
  const more = page.locator(`[data-item="${id}"] details.agenda-more`);
  if (!(await more.evaluate(d => d.open))) await more.locator(':scope > summary').click();
}

test('an entry removed on a second gesture, marked booked, attached to the trip covering its day; a trip’s visit detached', async () => {
  const { page, context, w } = await open('/calendar/', { wait: '[data-item="E1"]' });
  try {
    // What is done to an entry waits behind « ⋯ » on its title's line, as a trip's visit has it (the owner, 1 January 2027).
    assert.equal(await page.locator('[data-item="E1"] [data-action="remove"]').isVisible(), false);
    const title = await page.locator('[data-item="E1"] .agenda-line').boundingBox();
    const more = await page.locator('[data-item="E1"] [data-action="agenda-more"]').boundingBox();
    assert.ok(more.y < title.y + title.height && more.x > title.x + title.width - 1, JSON.stringify({ title, more }));
    await menu(page, 'E1');
    if (SHOTS) await page.screenshot({ path: join(SHOTS, 'calendar-entry-menu.png') });
    await page.click('[data-item="E1"] [data-action="remove"]');
    assert.equal((await page.textContent('[data-item="E1"] [data-action="remove"]')).trim(), 'Confirmer le retrait');
    assert.equal(sent(w, '/agenda/entries/E1').length, 0);
    await page.click('[data-item="E1"] [data-action="remove"]');
    await page.waitForSelector('#alert.ok');
    assert.match(await page.textContent('#alert'), /Retiré\s:\sLes Francofolies/);
    assert.equal(sent(w, '/agenda/entries/E1')[0].method, 'DELETE');
    assert.equal(await page.locator('[data-item="E1"]').count(), 0);

    await menu(page, 'E2');
    await page.click('[data-item="E2"] [data-action="booked"]');
    await page.waitForSelector('[data-item="E2"] [data-booked="yes"]');
    assert.deepEqual(sent(w, '/agenda/entries/E2')[0].body, { reservation: 'booked' });

    // Moved within the days and hours its source gave (the storm fresh-proposals).
    await menu(page, 'E2');
    const move = page.locator('[data-item="E2"] .move-visit');
    await move.locator('summary').click();
    assert.deepEqual(await move.locator('select[name="day"] option').evaluateAll(list => list.map(o => o.value)), [
      '2027-07-04',
      '2027-07-05',
    ]);
    await move.locator('select[name="day"]').selectOption('2027-07-05');
    await move.locator('[data-time-choice] input').fill('10:00');
    await move.locator('[data-action="move-visit"]').click();
    await page.waitForFunction(() =>
      /Déplacé\s:\sMarché central/.test(document.querySelector('#alert')?.textContent || ''),
    );
    assert.deepEqual(sent(w, '/agenda/entries/E2')[1].body, { day: '2027-07-05', time: '10:00' });

    await menu(page, 'E2');
    await page.click('[data-item="E2"] [data-action="attach"][data-trip="T1"]');
    await page.waitForSelector('[data-item="E2"][data-origin="visit"]');
    assert.deepEqual(sent(w, '/agenda/entries/E2/attach')[0].body, { tripId: 'T1' });
    assert.match(await page.textContent('#alert'), /Associé au voyage Atlantique\s:\sMarché central/);

    await menu(page, 'V1');
    await page.click('[data-item="V1"] [data-action="detach"]');
    await page.waitForSelector('[data-item="V1"][data-origin="entry"]');
    assert.equal(sent(w, '/trips/T1/visits/V1/detach').length, 1);
  } finally {
    await context.close();
  }
});

test('things to do found around a place on a day, added to the calendar without any trip; one’s own added by hand', async () => {
  const { page, context, w } = await open('/calendar/', { wait: '[data-item="E1"]' });
  try {
    // Finding things to do and adding by hand are folded under their titles: a gesture opens each.
    await page.click('[data-fold="find"] > summary');
    await page.fill('#find-place', 'La Rochelle');
    await page.fill('#find-day', '2027-07-10');
    await page.click('#find-activities button[type=submit]');
    await page.waitForSelector('[data-activity="EV1"]');
    assert.equal(
      sent(w, '/activities')[0].query,
      'lat=46.16&lng=-1.15&place=La+Rochelle&from=2027-07-10&to=2027-07-10&lang=fr',
    );
    assert.equal(await page.locator('#found a[href^="javascript"]').count(), 0);
    await page.click('[data-activity="SI1"] [data-pass]');
    await page.waitForSelector('[data-activity="SI1"]', { state: 'detached' });
    // Passed, it is kept passed: the person's searches no longer propose it (the storm fresh-proposals).
    assert.deepEqual(sent(w, '/agenda/activities/SI1/pass')[0], {
      path: '/agenda/activities/SI1/pass',
      body: undefined,
    });
    await page.click('[data-activity="EV1"] [data-keep]');
    await page.waitForSelector('[data-activity="EV1"] [data-added]');
    assert.deepEqual(sent(w, '/agenda/entries')[0].body, {
      title: 'Concert sur le port',
      kind: 'activity',
      day: '2027-07-10',
      time: '19:00',
      place: { name: 'Vieux-Port', lat: 46.155, lng: -1.152 },
      note: 'Jazz au coucher du soleil.',
      url: 'https://concert.example/',
      source: { provider: 'DATAtourisme', externalId: 'EV1' },
      window: [{ day: '2027-07-10', opens: '19:00', closes: null }],
    });
    assert.equal(w.sent.filter(s => s.path === '/trips').length, 0);

    // By hand; the same thing twice the same day is refused by the API, said in the page's words.
    await page.click('[data-fold="add"] > summary');
    for (let n = 0; n < 2; n++) {
      await page.fill('#entry-title', 'Pique-nique');
      await page.selectOption('#entry-kind', 'nature');
      await page.fill('#entry-day', '2027-07-12');
      await page.fill('#entry-time', '12:30');
      await page.fill('#entry-place', 'Parc Charruyer');
      await page.click('#add-entry button[type=submit]');
      await page.waitForSelector(n ? '#alert.error' : '#alert.ok >> text=Pique-nique');
    }
    assert.deepEqual(sent(w, '/agenda/entries')[1].body, {
      title: 'Pique-nique',
      kind: 'nature',
      day: '2027-07-12',
      time: '12:30',
      place: { name: 'Parc Charruyer' },
      note: null,
      url: null,
    });
    assert.match(await page.textContent('#alert'), /déjà dans votre calendrier ce jour-là/);
  } finally {
    await context.close();
  }
});

test('things to do asked on the home page: the finder filled in looks at once, its cards shimmering until they come (ADR 236)', async () => {
  const w = world();
  let release;
  const held = new Promise(r => (release = r));
  const { page, context, errors } = await open('/calendar/?place=La%20Rochelle&day=2027-07-10', { w });
  try {
    await context.route(/\/activities\?/, async route => {
      await held;
      await route.fallback();
    });
    await page.reload();
    await page.waitForSelector('.activities-loading');
    // Asked from the home page, the finder is open, not folded under its title.
    assert.equal(await page.getAttribute('[data-fold="find"]', 'open'), '');
    assert.equal(await page.inputValue('#find-place'), 'La Rochelle');
    assert.equal(await page.getAttribute('#found', 'aria-busy'), 'true');
    assert.equal(await page.locator('.activities-loading .skeleton-card').count(), 3);
    assert.match(
      await page.textContent('.activities-loading [role="status"], .activities-loading'),
      /Recherche des activités/,
    );
    release();
    await page.waitForSelector('[data-activity="EV1"]');
    assert.equal(await page.locator('.activities-loading').count(), 0);
    assert.equal(
      sent(w, '/activities').at(-1).query,
      'lat=46.16&lng=-1.15&place=La+Rochelle&from=2027-07-10&to=2027-07-10&lang=fr',
    );
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('things to do around me (« Flâner autour de moi »): the point the device gave, today, said « Autour de moi »', async () => {
  const w = world();
  const { page, context, errors } = await open('/calendar/?near=46.1603,-1.1511', { w });
  try {
    await page.waitForSelector('[data-activity="EV1"]');
    assert.equal(await page.inputValue('#find-place'), 'Autour de moi');
    assert.equal(sent(w, '/activities').at(-1).query, 'lat=46.1603&lng=-1.1511&from=2027-07-01&to=2027-07-01&lang=fr');
    // What was asked for comes first, above the calendar, and stays on the screen once the calendar has loaded.
    await page.waitForSelector('[data-item="E1"]');
    const finder = await page.locator('[data-fold="find"]').boundingBox();
    const agenda = await page.locator('#agenda').boundingBox();
    assert.ok(finder.y < agenda.y, 'the finder above the calendar');
    const viewport = page.viewportSize();
    const first = await page.locator('[data-activity="EV1"]').boundingBox();
    assert.ok(first.y < viewport.height && first.y + first.height > 0, 'the first thing to do on the screen');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('things to do asked on the home page, signed out: sent to sign in, and back to the same search', async () => {
  const { page, context } = await open('/calendar/?place=Arles&day=2027-07-10', { signedIn: false });
  try {
    await page.waitForURL(/\/login\//);
    assert.equal(new URL(page.url()).searchParams.get('next'), '/calendar/?place=Arles&day=2027-07-10');
  } finally {
    await context.close();
  }
});

test('one calendar link for a calendar application, made on the first gesture, gathers the entries and every trip; renewed', async () => {
  const { page, context, w } = await open('/en/calendar/', { wait: '[data-item="E1"]' });
  try {
    assert.match(await page.textContent('#sub-title'), /whole calendar/);
    await page.click('[data-fold="link"] > summary');
    await page.click('#calendar-link [data-action="show"]');
    await page.waitForSelector('#calendar-url');
    assert.equal(sent(w, '/agenda/calendar-link/renew').length, 1);
    const url = await page.inputValue('#calendar-url');
    assert.equal(url, 'https://api.akoste.exostic.com/v1/agenda-calendars/secret-2.ics');
    assert.equal(
      await page.getAttribute('[data-subscribe]', 'href'),
      'webcal://api.akoste.exostic.com/v1/agenda-calendars/secret-2.ics',
    );
    await page.click('#calendar-link [data-action="renew"]');
    await page.waitForFunction(old => document.getElementById('calendar-url')?.value !== old, url);
    assert.equal(sent(w, '/agenda/calendar-link/renew').length, 2);
    assert.deepEqual(await axe(page), []);
  } finally {
    await context.close();
  }
});
