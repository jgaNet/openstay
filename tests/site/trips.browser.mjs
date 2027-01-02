// My trips (ADR 179), in a real browser (Chromium, through Playwright): the list and a new trip; one trip day by day with its
// stages, the booking each has and the places to visit, a visit added and removed; the group and the invitation link; the
// member's calendar link; and the join page, before and after signing in. Both languages, a phone and a desktop, the light and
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
const FOUND = { 'Halles de Lyon': { lat: '45.7631', lon: '4.8506' }, Chamonix: { lat: '45.9237', lon: '6.8694' } };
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

/** The homes GET /listings answers: four, one free, one with a photo and its rating (a title is text, never markup). */
const HOMES = [
  { id: 'L7', title: 'Chalet <b>du lac</b>', city: 'Annecy', capacity: 4, nightlyPrice: 9000, currency: 'EUR', photos: [{ url: 'https://photos.example/chalet.png' }], rating: { overall: 4.8, count: 12 } },
  { id: 'L8', title: 'Studio du port', city: 'Annecy', capacity: 2, nightlyPrice: 6000, currency: 'EUR', photos: [], rating: null },
  { id: 'L9', title: 'Chambre chez Lise', city: 'Annecy', capacity: 2, nightlyPrice: 0, free: true, currency: 'EUR', photos: [] },
  { id: 'L10', title: 'Un quatrième', city: 'Annecy', capacity: 2, nightlyPrice: 5000, currency: 'EUR', photos: [] },
]; // prettier-ignore

/** The fake API's state: one trip of two stages, the first booked, two visits; what the page sent. */
function world() {
  return {
    sent: [],
    operations: {},
    trip: {
      id: 'T1',
      name: 'Les Alpes <b>en famille</b>',
      from: '2027-07-05',
      to: '2027-07-09',
      ownerId: 'me',
      invitation: 'inv-secret',
      invitationUrl: 'https://akoste.exostic.com/trips/join/#inv-secret',
      suggestions: [],
      createdAt: '2027-01-01T00:00:00.000Z',
      members: [
        { accountId: 'me', name: 'Jeanne D.', owner: true, joinedAt: '2027-01-01T00:00:00.000Z' },
        { accountId: 'p2', name: 'Paul M.', owner: false, joinedAt: '2027-01-02T00:00:00.000Z' },
      ],
      stages: [
        {
          id: 'S1',
          place: { name: 'Lyon', lat: 45.76, lng: 4.84 },
          checkIn: '2027-07-05',
          checkOut: '2027-07-07',
          nights: 2,
          addedBy: 'me',
          booking: {
            id: 'B1',
            status: 'confirmed',
            cancelled: false,
            listingId: 'L1',
            listingTitle: 'Loft des Pentes',
          },
        },
        {
          id: 'S2',
          place: { name: 'Annecy', lat: null, lng: null },
          checkIn: '2027-07-07',
          checkOut: '2027-07-09',
          nights: 2,
          addedBy: 'p2',
          booking: null,
        },
      ],
      visits: [
        {
          id: 'V2',
          title: 'Le lac',
          day: '2027-07-08',
          time: '10:00',
          duration: 90,
          place: { name: 'Annecy', lat: 45.9, lng: 6.13 },
          note: 'Pique-nique <i>au bord</i>',
          url: 'javascript:alert(1)',
          window: [
            { day: '2027-07-08', opens: '09:00', closes: '18:00' },
            { day: '2027-07-09', opens: '09:00', closes: '12:00' },
            { day: '2027-07-12', opens: null, closes: null },
          ],
          addedBy: 'p2',
        },
        {
          id: 'V1',
          title: 'Fourvière',
          day: '2027-07-05',
          time: null,
          duration: null,
          place: null,
          note: null,
          url: 'https://fourviere.example/',
          addedBy: 'me',
        },
      ],
    },
  };
}

function answer(w, method, url, body) {
  const path = url.slice(API.length).split('?')[0];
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
  if (method === 'GET' && path === '/trips/mine')
    return json(200, [
      {
        id: 'T1',
        name: w.trip.name,
        from: w.trip.from,
        to: w.trip.to,
        ownerId: 'me',
        stages: 2,
        visits: w.trip.visits.length,
        members: 2,
      },
    ]);
  if (method === 'POST' && path === '/trips') {
    w.sent.push({ path, body });
    return accept({ id: 'T1' });
  }
  if (method === 'GET' && path === '/trips/T1') return json(200, w.trip);
  // The storm trip-review: Akoste's today, a member's review, the trip's public link and its page.
  if (method === 'GET' && path === '/trips/T1/now') return json(200, { today: w.today ?? '2027-07-01' });
  if (method === 'PUT' && path === '/trips/T1/review') {
    w.sent.push({ path, method, body });
    const mine = { accountId: 'me', rating: body.rating, comment: body.comment, at: '2027-07-09T20:00:00.000Z' };
    w.trip.reviews = [...(w.trip.reviews ?? []).filter(r => r.accountId !== 'me'), mine];
    return accept({ id: 'T1', ...mine });
  }
  if (method === 'PUT' && path === '/trips/T1/share') {
    w.sent.push({ path, method });
    w.trip.share = { key: 'k-shared' };
    return accept({ id: 'T1', key: 'k-shared' });
  }
  if (method === 'DELETE' && path === '/trips/T1/share') {
    w.sent.push({ path, method });
    w.trip.share = null;
    return accept({ id: 'T1' });
  }
  if (method === 'GET' && path === '/trips/shared/k-shared' && w.trip.share)
    return json(200, {
      name: w.trip.name,
      from: w.trip.from,
      to: w.trip.to,
      stages: w.trip.stages.map(s => ({
        place: s.place.name,
        checkIn: s.checkIn,
        checkOut: s.checkOut,
        nights: s.nights,
      })),
      visits: w.trip.visits.map(v => ({ day: v.day, time: v.time, title: v.title, kind: v.kind ?? null, place: v.place?.name ?? null, done: !!v.done })), // prettier-ignore
      members: w.trip.members.length,
      reviews: (w.trip.reviews ?? []).map(r => ({ rating: r.rating, comment: r.comment, at: r.at, author: r.accountId === 'me' ? 'Jeanne D.' : 'Paul M.' })), // prettier-ignore
      rating: w.trip.reviews?.length
        ? {
            average: w.trip.reviews.reduce((n, r) => n + r.rating, 0) / w.trip.reviews.length,
            count: w.trip.reviews.length,
          }
        : null,
    });
  if (method === 'GET' && path.startsWith('/trips/shared/')) return json(404, { error: 'NotFound', message: 'no' });
  if (method === 'POST' && path === '/trips/T1/invitation/send') {
    w.sent.push({ path, body });
    if (body.email !== 'too-many@example.com') return accept({ id: 'I1' });
    const id = 'op-' + Object.keys(w.operations).length;
    w.operations[id] = { status: 'ERROR', error: 'TooManyInvitations' };
    return json(202, { operationId: id });
  }
  if (method === 'GET' && path === '/listings') {
    // Kept apart from what the page sent: a search reads, and the homes of a stage are looked for as soon as it is shown.
    (w.searched ??= []).push(url.split('?')[1] || '');
    return json(200, w.listings ?? HOMES);
  }
  if (method === 'GET' && path === '/trips/T9') return json(403, { error: 'NotATripMember', message: 'no' });
  if (method === 'POST' && path === '/trips/T1/visits') {
    w.sent.push({ path, body });
    if (body.visits[0].day > w.trip.to) return accept(); // never reached: the day is chosen among the trip's
    const ids = body.visits.map(() => 'VN' + (w.added = (w.added ?? -1) + 1));
    w.trip.visits.push(...body.visits.map((v, i) => ({ ...v, id: ids[i], addedBy: 'me' })));
    return accept({ ids });
  }
  if (method === 'DELETE' && (m = path.match(/^\/trips\/T1\/visits\/(.+)$/))) {
    w.sent.push({ path, method });
    w.trip.visits = w.trip.visits.filter(v => v.id !== m[1]);
    return accept({ id: 'T1' });
  }
  if (method === 'POST' && path === '/trips/T1/stages') {
    w.sent.push({ path, body });
    const id = 'op-' + Object.keys(w.operations).length;
    w.operations[id] = { status: 'ERROR', error: 'StagesOverlap' };
    return json(202, { operationId: id });
  }
  if (method === 'GET' && path === '/accounts/me/passport')
    return json(200, { city: w.passportCity ?? '', stamps: [] });
  if (method === 'PATCH' && path === '/trips/T1') {
    w.sent.push({ path, method, body });
    // As the trip decides: its stages must still fall within its days.
    const { from = w.trip.from, to = w.trip.to } = body;
    if (w.trip.stages.some(st => st.checkIn < from || st.checkOut > to)) {
      const id = 'op-' + Object.keys(w.operations).length;
      w.operations[id] = { status: 'ERROR', error: 'StageOutsideTrip' };
      return json(202, { operationId: id });
    }
    Object.assign(w.trip, { from, to });
    return accept({ id: 'T1' });
  }
  if (method === 'PATCH' && path === '/trips/T1/members/me') {
    w.sent.push({ path, method, body });
    w.trip.members = w.trip.members.map(mb => (mb.accountId === 'me' ? { ...mb, ...body } : mb));
    return accept({ id: 'T1' });
  }
  if (method === 'PATCH' && (m = path.match(/^\/trips\/T1\/stages\/(.+)$/))) {
    w.sent.push({ path, method, body });
    w.trip.stages = w.trip.stages.map(st => (st.id === m[1] ? { ...st, ...body } : st));
    return accept({ id: m[1] });
  }
  if (method === 'PATCH' && (m = path.match(/^\/trips\/T1\/visits\/(.+)$/))) {
    w.sent.push({ path, method, body });
    w.trip.visits = w.trip.visits.map(v => (v.id === m[1] ? { ...v, ...body } : v));
    return accept({ id: m[1] });
  }
  if (method === 'GET' && path === '/trips/T1/stages/S1/events') {
    w.sent.push({ path, query: url.split('?')[1] || '' });
    if (w.eventsRefused) return json(400, { error: w.eventsRefused, message: 'no' });
    if (w.noEvents)
      return json(200, {
        stage: { id: 'S1', place: 'Lyon', checkIn: '2027-07-05', checkOut: '2027-07-07' },
        from: '2027-07-05',
        to: '2027-07-07',
        source: { name: 'DATAtourisme', licence: 'Licence Ouverte 2.0', url: 'https://www.datatourisme.fr' },
        events: [],
      });
    return json(200, {
      stage: { id: 'S1', place: 'Lyon', checkIn: '2027-07-05', checkOut: '2027-07-07' },
      from: '2027-07-05',
      to: '2027-07-07',
      source: { name: 'DATAtourisme', licence: 'Licence Ouverte 2.0', url: 'https://www.datatourisme.fr' },
      events: [
        {
          id: 'E1',
          title: 'Marché <b>de nuit</b>',
          summary: 'Producteurs et musique.',
          kind: 'shopping',
          firstDay: '2027-07-01',
          lastDay: '2027-07-20',
          day: '2027-07-05',
          time: null,
          endTime: null,
          place: { name: 'Lyon', lat: 45.76, lng: 4.83 },
          distanceKm: 0.8,
          imageUrl: 'javascript:alert(1)',
          url: 'javascript:alert(2)',
          publisher: null,
          underway: true,
          weather: { sky: 'clear', minC: 18.4, maxC: 27.2, rainChance: 5 },
          wet: false,
        },
        {
          id: 'E2',
          title: 'Concert aux Nuits de Fourvière',
          summary: 'Un quatuor sous les étoiles.',
          kind: 'culture',
          firstDay: '2027-07-06',
          lastDay: '2027-07-06',
          day: '2027-07-06',
          time: '21:00',
          endTime: '23:00',
          place: { name: 'Lyon', lat: 45.762, lng: 4.822 },
          distanceKm: 1.4,
          imageUrl: 'https://photos.example/concert.png',
          imageCredit: {
            author: 'Jules <b>V.</b>',
            licence: 'CC BY-SA 4.0',
            page: 'https://commons.wikimedia.org/wiki/File:Nuits.jpg',
          },
          url: 'https://nuits.example/concert',
          publisher: 'Office de tourisme',
          underway: false,
          weather: { sky: 'thunderstorm', minC: 14, maxC: 21, rainChance: 80 },
          wet: true,
        },
      ],
    });
  }
  if (method === 'GET' && path === '/trips/T1/stages/S1/sights') {
    w.sent.push({ path, query: url.split('?')[1] || '' });
    return json(200, {
      stage: { id: 'S1', place: 'Lyon', checkIn: '2027-07-05', checkOut: '2027-07-07' },
      from: '2027-07-05',
      to: '2027-07-07',
      days: ['2027-07-05', '2027-07-06', '2027-07-07'],
      source: { name: 'DATAtourisme', licence: 'Licence Ouverte 2.0', url: 'https://www.datatourisme.fr' },
      sights: [
        {
          id: 'M1',
          title: 'Musée des Confluences',
          summary: 'Sciences et sociétés.',
          kind: 'culture',
          place: { name: 'Lyon', lat: 45.733, lng: 4.818 },
          distanceKm: 3.2,
          hoursKnown: true,
          openDays: [{ day: '2027-07-06', opens: '10:30', closes: '18:30' }],
          day: '2027-07-06',
          imageUrl: null,
          url: 'https://museedesconfluences.example/',
          publisher: null,
        },
        {
          id: 'G1',
          title: 'Parc de la Tête d’Or',
          summary: null,
          kind: 'nature',
          place: { name: 'Lyon', lat: 45.777, lng: 4.855 },
          distanceKm: 2.1,
          hoursKnown: false,
          openDays: [
            { day: '2027-07-05', opens: null, closes: null },
            { day: '2027-07-06', opens: null, closes: null },
            { day: '2027-07-07', opens: null, closes: null },
          ],
          day: '2027-07-06',
          imageUrl: null,
          url: null,
          publisher: null,
        },
      ],
    });
  }
  if (method === 'POST' && (m = path.match(/^\/trips\/T1\/stages\/([^/]+)\/proposals\/([^/]+)\/pass$/))) {
    w.sent.push({ path, body });
    return accept({ id: decodeURIComponent(m[2]) });
  }
  if (method === 'POST' && (m = path.match(/^\/trips\/T1\/suggestions\/(.+)\/(keep|pass)$/))) {
    w.sent.push({ path, body });
    const suggestion = w.trip.suggestions.find(x => x.id === m[1]);
    w.trip.suggestions = w.trip.suggestions.filter(x => x.id !== m[1]);
    if (m[2] === 'keep')
      w.trip.visits.push({ ...suggestion, day: (body && body.day) || suggestion.day, id: 'VK' + m[1], addedBy: 'me' });
    return accept({ id: m[1] });
  }
  if (method === 'GET' && path === '/trips/T1/calendar-link')
    // The API answers the address whole (ADR 227).
    return json(200, { url: 'https://api.akoste.exostic.com/v1/trip-calendars/cal-secret.ics' });
  if (method === 'GET' && path === '/trip-invitations/inv-secret')
    return json(200, { id: 'T1', name: w.trip.name, from: w.trip.from, to: w.trip.to, members: 2 });
  if (method === 'GET' && path.startsWith('/trip-invitations/')) return json(404, { message: 'Not found' });
  if (method === 'POST' && path === '/trip-invitations/inv-secret/join') {
    w.sent.push({ path });
    return json(200, { id: 'T1' });
  }
  return json(404, { message: 'Not found' });
}

/** A page of a new context, signed in, the API answered by the fake; every number given to the app's icon is kept. */

/** One of the trip's three parts shown: its stages (route), its days, its maps. */
const tab = async (page, name) => {
  await page.click(`[data-tab="${name}"]`);
  await page.waitForSelector(`#panel-${name}:not([hidden])`);
};
/** The sheet of what to add, opened on a stage (or by the round + that stays at hand), at its choices. */
const sheetOn = async (page, stage) => {
  await page.click(stage ? `[data-stage="${stage}"] [data-action="add-to-stage"]` : '[data-action="add"]');
  await page.waitForSelector('.trip-sheet[open]');
};
/** A stage's deck of outings or places to visit, opened from the sheet of what to add. */
const deckOf = async (page, stage, pack) => {
  await sheetOn(page, stage);
  await page.click(`.trip-sheet [data-action="deck"][data-pack="${pack}"]`);
};
/** A visit's line opened, for its gestures. */
const unfold = async (page, visit) => {
  const box = page.locator(`[data-visit="${visit}"] > details`);
  if ((await box.getAttribute('open')) === null) await page.click(`[data-visit="${visit}"] > details > summary`);
};

/** The visit unfolded, and its « ⋯ » menu open: its route, its link, its move, its removal. */
const more = async (page, visit) => {
  await unfold(page, visit);
  const menu = page.locator(`[data-visit="${visit}"] .trip-visit-more`);
  if ((await menu.getAttribute('open')) === null) await menu.locator('> summary').click();
};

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

for (const { root, lang, h1, program } of [
  { root: '/trips/', lang: 'fr', h1: 'Préparer un voyage', program: 'Le programme, jour par jour' },
  { root: '/en/trips/', lang: 'en', h1: 'Plan a trip', program: 'The plan, day by day' },
]) {
  for (const [deviceName, device] of [
    ['phone', PHONE],
    ['desktop', DESKTOP],
  ]) {
    for (const colorScheme of ['light', 'dark']) {
      test(`${root} on a ${deviceName}, ${colorScheme}: the list, one trip day by day, fits, and passes axe`, async () => {
        const { page, context, response, errors } = await open(root, { device, colorScheme, wait: '.trip-card' });
        try {
          assert.equal(response.status(), 200);
          assert.equal(await page.getAttribute('html', 'lang'), lang);
          assert.equal((await page.textContent('#list h1')).trim(), h1);
          assert.match(await page.textContent('.trip-card'), /Les Alpes <b>en famille<\/b>/);
          assert.deepEqual(await axe(page), []);
          if (SHOTS) {
            await mkdir(SHOTS, { recursive: true });
            await page.screenshot({
              path: join(SHOTS, `trips-${lang}-${deviceName}-${colorScheme}.png`),
              fullPage: true,
            });
          }
          await page.click('.trip-card');
          await page.waitForSelector('.trip-stage');
          assert.match(await page.textContent('#one h1'), /Les Alpes <b>en famille<\/b>/);
          assert.equal(await page.locator('#one h1 b').count(), 0);
          assert.equal(await page.textContent('#program-title'), program);
          assert.equal(await page.locator('.trip-day').count(), 5);
          // Each of the trip's three parts fits the screen and passes axe, and so does the sheet of what to add.
          for (const part of ['route', 'days', 'map']) {
            await tab(page, part);
            const overflow = await page.evaluate(
              () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
            );
            assert.ok(overflow <= 0, `the ${part} tab is ${overflow}px wider than the screen`);
            assert.deepEqual(await axe(page), []);
            if (SHOTS)
              await page.screenshot({
                path: join(SHOTS, `trip-${part}-${lang}-${deviceName}-${colorScheme}.png`),
                fullPage: true,
              });
          }
          await sheetOn(page);
          assert.deepEqual(await axe(page), []);
          if (SHOTS)
            await page.screenshot({ path: join(SHOTS, `trip-sheet-${lang}-${deviceName}-${colorScheme}.png`) });
          await page.keyboard.press('Escape');
          await page.waitForSelector('.trip-sheet:not([open])', { state: 'attached' });
          assert.deepEqual(errors, []);
        } finally {
          await context.close();
        }
      });
    }
  }
}

test('sent from « Aujourd’hui » to change a stage or a visit, the trip opens there, and the address forgets it', async () => {
  const { page, context, errors } = await open('/trips/?at=visit%3AV2#T1', { wait: '.trip-tabs', device: PHONE });
  try {
    // A visit: « Jour par jour », the visit opened, lit a moment.
    await page.waitForSelector('.trip-visit[data-visit="V2"] details.trip-visit-fold[open]');
    assert.equal(await page.getAttribute('.trip-tabs [data-tab="days"]', 'aria-selected'), 'true');
    assert.equal(await page.locator('.trip-visit[data-visit="V2"].trip-focus').count(), 1);
    assert.ok(!page.url().includes('at='), page.url());
    assert.ok(page.url().endsWith('#T1'), page.url());
    // A stage: « Itinéraire », the stage scrolled to and lit.
    await page.goto(page.url().replace('/trips/#', '/trips/?at=stage%3AS2#'));
    await page.waitForSelector('.trip-stage[data-stage="S2"].trip-focus');
    assert.equal(await page.getAttribute('.trip-tabs [data-tab="route"]', 'aria-selected'), 'true');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('a stage’s guide, written by a member or their assistant, is folded under its title and unfolds to read', async () => {
  const w = world();
  w.trip.stages[0].guide = 'Le Vieux Lyon et ses traboules.\n\n- Goûter une praline\n- Monter à Fourvière';
  const { page, context, errors } = await open('/trips/#T1', { w, wait: '.trip-stage', device: PHONE });
  try {
    const guide = page.locator('.trip-stage[data-stage="S1"] .stage-guide');
    assert.equal(await guide.locator('summary').textContent(), 'Guide de Lyon');
    assert.equal(await guide.evaluate(el => el.open), false);
    // The other stages have no guide, and say nothing of one.
    assert.equal(await page.locator('.trip-stage[data-stage]:not([data-stage="S1"]) .stage-guide').count(), 0);
    await guide.locator('summary').click();
    assert.equal(await guide.locator('.stage-guide-body p').textContent(), 'Le Vieux Lyon et ses traboules.');
    assert.deepEqual(await guide.locator('.stage-guide-body li').allTextContents(), [
      'Goûter une praline',
      'Monter à Fourvière',
    ]);
    // Within the phone's width.
    const box = await guide.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 375, `within the screen (${box.x}, ${box.width})`);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('a map scrolled under the bottom navigation stays under it, whatever the z-index of its layers (Leaflet’s go up to 1000)', async () => {
  const { page, context, errors } = await open('/trips/#T1', { wait: '.trip-stage', device: PHONE });
  try {
    // Each tab's name on one line, even in a large font.
    await page.evaluate(() => (document.documentElement.style.fontSize = '20px'));
    const tabs = await page.$$eval('.trip-tabs [role="tab"]', list =>
      list.map(t => [t.textContent, t.getBoundingClientRect().height]),
    );
    for (const [name, height] of tabs) assert.ok(height < 48, `${name} on one line (${height}px)`);
    await page.evaluate(() => document.documentElement.style.removeProperty('font-size'));
    const hidden = await page.evaluate(() => {
      // A map as Leaflet draws one: its container, and inside it a pane and a control with Leaflet's own z-indexes.
      const map = document.createElement('div');
      map.className = 'trip-day-map leaflet-container';
      map.style.position = 'relative';
      map.style.height = '1600px'; // tall enough to lie under the bar whatever the page's length
      for (const z of [400, 1000]) {
        const layer = document.createElement('div');
        layer.style.cssText = `position:absolute;inset:0;z-index:${z};background:#0a0`;
        map.append(layer);
      }
      document.querySelector('.trip-stage').append(map);
      const bar = document.querySelector('.tabbar').getBoundingClientRect();
      window.scrollBy(0, map.getBoundingClientRect().top - bar.top + 400);
      const at = document.elementFromPoint(bar.left + bar.width / 2, bar.top + bar.height / 2);
      return at && at.closest('.tabbar') ? true : `${at && at.tagName}.${at && at.className}`;
    });
    assert.equal(hidden, true, 'the map is drawn above the bottom navigation');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('one trip: each visit on its day, a link only when it is http(s), the booking of a stage, the invitation link of the page’s language', async () => {
  const { page, context, errors } = await open('/en/trips/#T1', { wait: '.trip-stage' });
  try {
    // The whole trip's route (ADR 191): through every stage in order, by its point where it is known, else by its name.
    const journey = page.locator('[data-journey-route]');
    assert.equal(await journey.textContent(), 'The whole trip’s route · 2 stages');
    assert.equal(
      await journey.getAttribute('href'),
      'https://www.google.com/maps/dir/?api=1&origin=45.76%2C4.84&destination=Annecy',
    );
    const first = page.locator('.trip-day[data-day="2027-07-05"]');
    assert.match(await first.textContent(), /Arrive in Lyon/);
    assert.match(await first.textContent(), /Booked: Loft des Pentes/);
    assert.equal(await first.locator('a[href="../bookings/#B1"]').count(), 1);
    assert.match(await first.locator('[data-visit="V1"]').textContent(), /Fourvière/);
    assert.equal(await first.locator('[data-visit="V1"] a').getAttribute('href'), 'https://fourviere.example/');
    // A visit is one line: its time, its title, its length and its place; touched, its note, its link, its route.
    const lake = page.locator('[data-visit="V2"]');
    assert.match(
      (await lake.locator('> details > summary').textContent()).replace(/\s+/g, ' '),
      /10:00 Le lac ?1 h 30 · Annecy/,
    );
    assert.match(await lake.textContent(), /Pique-nique <i>au bord<\/i>/);
    // A link that is not http(s) is not one; the route to the visit's place is.
    assert.equal(await lake.locator('a:not(.trip-route)').count(), 0);
    assert.equal(
      await lake.locator('a.trip-route').getAttribute('href'),
      'https://www.google.com/maps/dir/?api=1&destination=45.9%2C6.13',
    );
    assert.equal(await lake.locator('a.trip-route').getAttribute('aria-label'), 'Route to Annecy');
    // Nothing to book: the route is the visit's button, beside its « ⋯ » menu, not in it.
    assert.equal(await lake.locator('.trip-visit-actions > a.trip-route').count(), 1);
    assert.equal(await lake.locator('.trip-visit-menu a.trip-route').count(), 0);
    // The maps have a tab of their own: each day with visits in places, its route (from the stage, through the visits in
    // order, back) and its map; the others neither.
    await tab(page, 'map');
    const lakeDay = page.locator('[data-day-maps="2027-07-08"]');
    assert.equal(
      await lakeDay.locator('[data-day-route]').getAttribute('href'),
      'https://www.google.com/maps/dir/?api=1&origin=Annecy&destination=Annecy&waypoints=45.9%2C6.13',
    );
    assert.equal(await lakeDay.locator('[data-day-route]').textContent(), 'The day’s route');
    assert.equal(await lakeDay.locator('[data-day-map]').getAttribute('aria-label'), 'The day’s map: 1. Le lac');
    assert.equal(await page.locator('[data-day-maps="2027-07-05"]').count(), 0);
    await page.waitForFunction(() => (window.__maps || []).some(m => m.el === '2027-07-08' && m.markers.length));
    const drawn = await page.evaluate(() => window.__maps.find(m => m.el === '2027-07-08'));
    assert.deepEqual(
      drawn.markers.map(m => [m.at, m.html, m.className]),
      [[[45.9, 6.13], '<span>1</span>', 'day-pin k-other']],
    );
    assert.equal(await first.locator('[data-visit="V1"] a.trip-route').count(), 0);
    // The route to each stage: the first from where the person is, the next from the stage before, by its point when known.
    assert.equal(await page.locator('[data-stage="S1"] a.trip-route').textContent(), 'Route');
    assert.equal(
      await page.locator('[data-stage="S1"] a.trip-route').getAttribute('href'),
      'https://www.google.com/maps/dir/?api=1&destination=45.76%2C4.84',
    );
    assert.equal(await page.locator('[data-stage="S2"] a.trip-route').textContent(), 'Route from Lyon');
    assert.equal(
      await page.locator('[data-stage="S2"] a.trip-route').getAttribute('href'),
      'https://www.google.com/maps/dir/?api=1&origin=45.76%2C4.84&destination=Annecy',
    );
    assert.equal(await page.locator('[data-stage="S2"] a.trip-route').getAttribute('target'), '_blank');
    assert.equal(await lake.locator('i').count(), 0);
    assert.match(await page.locator('[data-stage="S2"]').textContent(), /Where to sleep\?/);
    assert.match(
      await page.locator('[data-stage="S2"] [data-stays-all]').getAttribute('href'),
      /search\/\?city=Annecy&checkIn=2027-07-07&checkOut=2027-07-09/,
    );
    assert.match(await page.inputValue('#invitation'), /\/en\/trips\/join\/#inv-secret$/);
    assert.match(await page.textContent('.trip-members'), /Jeanne D\. Organiser \(you\)/);
    assert.equal(await page.locator('[data-action="remove-member"]').count(), 1);
    assert.equal(await page.locator('[data-action="delete"]').count(), 1);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('a member invites a companion by email from the group; the eleventh of a day is said in the page’s words (ADR 237)', async () => {
  const { page, context, errors, w } = await open('/trips/#T1', { wait: '.trip-stage' });
  try {
    // The group opens from the faces of the header.
    await page.click('button[data-action="invite"]');
    const form = page.locator('form.trip-invite');
    assert.match(await form.textContent(), /Inviter par e-mail/);
    await page.fill('#invite-email', 'ami@example.com');
    await form.locator('button[type="submit"]').click();
    await page.locator('#alert', { hasText: 'Invitation envoyée à ami@example.com.' }).waitFor();
    assert.equal(await page.inputValue('#invite-email'), '');
    assert.deepEqual(
      w.sent.filter(x => x.path.endsWith('/invitation/send')).map(x => x.body),
      [{ email: 'ami@example.com' }],
    );
    await page.fill('#invite-email', 'too-many@example.com');
    await form.locator('button[type="submit"]').click();
    await page.locator('#alert', { hasText: /dix invitations aujourd’hui/ }).waitFor();
    assert.equal(await page.inputValue('#invite-email'), 'too-many@example.com');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('a visit is added in one call, shown on its day, and removed; a refused stage says the rule in the page’s words', async () => {
  const w = world();
  const { page, context, errors } = await open('/trips/#T1', { w, wait: '.trip-stage' });
  try {
    // A visit written by hand is one of the choices of the sheet of what to add: its title first, focused, the rest folded.
    assert.equal(await page.isVisible('#visit-title'), false);
    await sheetOn(page);
    await page.click('.trip-sheet [data-action="write"]');
    await page.waitForFunction(() => document.activeElement?.id === 'visit-title');
    assert.equal(await page.isVisible('#visit-kind'), false);
    await page.fill('#visit-title', 'Marché couvert');
    await page.click('.trip-form-more summary');
    assert.equal(await page.inputValue('#visit-kind'), 'other');
    await page.selectOption('#visit-kind', 'shopping');
    await page.selectOption('#visit-day', '2027-07-06');
    await page.fill('#visit-time', '09:30');
    await page.fill('#visit-duration', '45');
    await page.fill('#visit-url', 'https://marche.example/');
    await page.fill('#visit-place', 'Halles de Lyon');
    await page.click('#add-visit button[type=submit]');
    await page.waitForSelector('.trip-day[data-day="2027-07-06"] [data-visit="VN0"]', { state: 'attached' });
    // Added, the sheet closes.
    await page.waitForSelector('.trip-sheet:not([open])', { state: 'attached' });
    assert.deepEqual(w.sent.at(-1), {
      path: '/trips/T1/visits',
      body: {
        visits: [
          {
            title: 'Marché couvert',
            kind: 'shopping',
            day: '2027-07-06',
            time: '09:30',
            duration: 45,
            // The place's point, found by its name, for its route and the day's map.
            place: { name: 'Halles de Lyon', lat: 45.7631, lng: 4.8506 },
            note: null,
            url: 'https://marche.example/',
            reservation: 'none',
            reservationRef: null,
          },
        ],
      },
    });
    assert.match(await page.textContent('#alert'), /Visite ajoutée au programme/);
    // Its day now has a route, from Lyon (the stage, at its point) through the market and back, and a map: the house, then 1.
    await tab(page, 'map');
    const day = page.locator('[data-day-maps="2027-07-06"]');
    assert.equal(
      await day.locator('[data-day-route]').getAttribute('href'),
      'https://www.google.com/maps/dir/?api=1&origin=45.76%2C4.84&destination=45.76%2C4.84&waypoints=45.7631%2C4.8506',
    );
    assert.equal(
      await day.locator('[data-day-map]').getAttribute('aria-label'),
      'Carte du jour\u00a0: Lyon, 1. Marché couvert',
    );
    await page.waitForFunction(() => (window.__maps || []).some(m => m.el === '2027-07-06' && m.line));
    const drawn = await page.evaluate(() => window.__maps.filter(m => m.el === '2027-07-06').at(-1));
    assert.deepEqual(
      drawn.markers.map(m => m.className),
      ['day-pin stage', 'day-pin k-shopping'],
    );
    assert.deepEqual(drawn.line, [
      [45.76, 4.84],
      [45.7631, 4.8506],
      [45.76, 4.84],
    ]);
    // The visit shows its kind, as an icon and a colour, named for a screen reader.
    assert.equal(await page.getAttribute('[data-visit="VN0"]', 'data-kind'), 'shopping');
    assert.equal(await page.getAttribute('[data-visit="VN0"] .trip-visit-kind', 'aria-label'), 'Marché et boutiques');
    await tab(page, 'days');
    await more(page, 'VN0');
    await page.click('[data-visit="VN0"] [data-action="remove-visit"]');
    await page.waitForSelector('[data-visit="VN0"]', { state: 'detached' });
    assert.equal(w.sent.at(-1).method, 'DELETE');

    // A stage, from the same sheet: its place focused.
    await sheetOn(page);
    await page.click('.trip-sheet [data-action="new-stage"]');
    await page.waitForFunction(() => document.activeElement?.id === 'stage-place');
    await page.fill('#stage-place', 'Chamonix');
    await page.click('#add-stage button[type=submit]');
    await page.waitForSelector('#alert:not([hidden])');
    assert.match(await page.textContent('#alert'), /Cette étape chevauche une autre étape/);
    assert.deepEqual(w.sent.at(-1).body.place, { name: 'Chamonix', lat: 45.9237, lng: 6.8694 });
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('each traveller says where they set out from and go after: the itinerary, the first route and the day maps start and end there', async () => {
  const w = world();
  const { page, context, errors } = await open('/trips/#T1', { w, wait: '.trip-stage' });
  try {
    // Asked while unsaid, at the head of the thread and at its end.
    assert.match(await page.textContent('[data-end="start"]'), /D’où partez-vous/);
    assert.match(await page.textContent('[data-end="end"]'), /Où allez-vous après/);
    const lis = await page.$$eval('.trip-rail > li', all => all.map(li => li.dataset.end || li.dataset.stage || 'gap'));
    assert.deepEqual(lis, ['start', 'S1', 'S2', 'gap', 'end']);
    // Said: found on the map by its name, sent as the caller's own.
    await page.click('[data-action="end-start"]');
    await page.fill('#end-start', 'Chamonix');
    await page.click('[data-end="start"] button[type=submit]');
    await page.waitForSelector('[data-end="start"].set');
    assert.deepEqual(w.sent.at(-1), {
      path: '/trips/T1/members/me',
      method: 'PATCH',
      body: { startPlace: { name: 'Chamonix', lat: 45.9237, lng: 6.8694 }, startMode: null, startTime: null },
    });
    assert.match(await page.textContent('[data-end="start"]'), /Départ de Chamonix/);
    assert.equal(
      await page.getAttribute('[data-end="start"] [data-end-route]', 'href'),
      'https://www.google.com/maps/dir/?api=1&origin=45.9237%2C6.8694&destination=45.76%2C4.84',
    );
    // The first stage is reached from there.
    assert.match(await page.getAttribute('[data-stage="S1"] a.trip-route', 'href'), /origin=45\.9237%2C6\.8694/);
    await page.click('[data-action="end-end"]');
    await page.fill('#end-end', 'Halles de Lyon');
    // How they travel back, and at what time they set off.
    await page.selectOption('#end-end-mode', 'train');
    await page.fill('#end-end-time', '18:30');
    await page.click('[data-end="end"] button[type=submit]');
    await page.waitForSelector('[data-end="end"].set');
    assert.deepEqual(w.sent.at(-1).body, {
      endPlace: { name: 'Halles de Lyon', lat: 45.7631, lng: 4.8506 },
      endMode: 'train',
      endTime: '18:30',
    });
    assert.match(await page.textContent('[data-end="end"]'), /Retour à Halles de Lyon/);
    assert.equal(await page.textContent('[data-end="end"] [data-end-how]'), 'Train · départ à 18:30');
    assert.match(
      await page.getAttribute('[data-journey-route]', 'href'),
      /origin=45\.9237%2C6\.8694.*destination=45\.7631%2C4\.8506/,
    );
    // The first day's map starts there, the last's ends there, even with no visit.
    await tab(page, 'map');
    await page.waitForFunction(() => (window.__maps || []).some(m => m.el === '2027-07-05' && m.markers.length));
    const first = await page.evaluate(() => window.__maps.find(m => m.el === '2027-07-05'));
    assert.deepEqual(
      first.markers.map(m => m.className),
      ['day-pin start', 'day-pin stage'],
    );
    await page.waitForFunction(() => (window.__maps || []).some(m => m.el === '2027-07-09' && m.markers.length));
    const last = await page.evaluate(() => window.__maps.find(m => m.el === '2027-07-09'));
    assert.equal(last.markers.at(-1).className, 'day-pin end');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('until a traveller says where they set out from and go back to, their passport’s city stands in, said as such', async () => {
  const w = world();
  w.passportCity = 'Chamonix';
  const { page, context, errors } = await open('/trips/#T1', { w, wait: '.trip-stage' });
  try {
    await page.waitForSelector('[data-end="start"].set');
    assert.match(await page.textContent('[data-end="start"]'), /Départ de Chamonix\s*\(votre passeport\)/);
    assert.match(await page.textContent('[data-end="end"]'), /Retour à Chamonix\s*\(votre passeport\)/);
    // Nothing is stored until they say it; the form starts from it.
    assert.equal(w.sent.filter(x => x.path === '/trips/T1/members/me').length, 0);
    await page.click('[data-action="end-start"]');
    assert.equal(await page.inputValue('#end-start'), 'Chamonix');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('a stage is said booked elsewhere, and no longer; a visit to book is said booked, with its reference', async () => {
  const w = world();
  w.trip.visits[0] = { ...w.trip.visits[0], reservation: 'needed', reservationRef: null };
  w.trip.visits[1] = { ...w.trip.visits[1], reservation: 'booked', reservationRef: 'F-<1>' };
  const { page, context, errors } = await open('/trips/#T1', { w, wait: '.trip-stage' });
  try {
    // A stage with an Akoste booking is not offered it; the one without is.
    assert.equal(await page.locator('[data-stage="S1"] .trip-elsewhere').count(), 0);
    const annecy = page.locator('[data-stage="S2"]');
    // The nights booked elsewhere wait under the stage's « ⋯ », with its other rare gestures.
    assert.equal(await annecy.locator('.trip-elsewhere').isVisible(), false);
    await annecy.locator('.trip-more > summary').click();
    await annecy.locator('.trip-elsewhere summary').click();
    await annecy.locator('input[name=name]').fill('Camping des Dunes');
    await annecy.locator('input[name=reference]').fill('CD-3');
    await annecy.locator('form[data-elsewhere-form] button[type=submit]').click();
    await page.waitForSelector('[data-stage="S2"] [data-elsewhere]');
    assert.deepEqual(w.sent.at(-1), {
      path: '/trips/T1/stages/S2',
      method: 'PATCH',
      body: { bookedElsewhere: { name: 'Camping des Dunes', address: null, reference: 'CD-3' } },
    });
    await page.waitForSelector('#alert:not([hidden])');
    assert.match(await page.textContent('#alert'), /Étape marquée réservée/);
    assert.equal(
      await annecy.locator('[data-elsewhere]').first().textContent(),
      'Réservé ailleurs\u00a0: Camping des Dunes',
    );
    assert.match(await annecy.textContent(), /CD-3/);
    // Its arrival in the programme says so too, and it no longer offers to find a place to stay.
    assert.match(
      await page.locator('.trip-day[data-day="2027-07-07"] .trip-move', { hasText: 'Arrivée' }).textContent(),
      /Réservé ailleurs/,
    );
    assert.equal(await annecy.locator('[data-action="stays"]').count(), 0);
    if ((await annecy.locator('.trip-more').getAttribute('open')) === null)
      await annecy.locator('.trip-more > summary').click();
    await annecy.locator('[data-action="not-elsewhere"]').click();
    await page.waitForSelector('[data-stage="S2"] [data-elsewhere]', { state: 'detached' });
    assert.deepEqual(w.sent.at(-1).body, { bookedElsewhere: null });

    // A visit to book says so, and is said booked with the reference asked; one booked shows its reference, escaped.
    const lake = page.locator('[data-visit="V2"]');
    assert.equal(await lake.locator('[data-resa="needed"]').textContent(), 'À réserver');
    assert.equal(await page.locator('[data-visit="V1"] [data-resa="booked"]').textContent(), 'Réservé');
    assert.match(await page.locator('[data-visit="V1"] .trip-resa').textContent(), /F-<1>/);
    // On its line, a visit to book says so before it is touched.
    assert.equal(await lake.locator('summary [data-resa-badge]').textContent(), 'À réserver');
    await tab(page, 'days');
    await unfold(page, 'V2');
    page.once('dialog', dialog => dialog.accept(' LAC-9 '));
    await lake.locator('[data-action="visit-booked"]').click();
    await page.waitForSelector('[data-visit="V2"] [data-resa="booked"]', { state: 'attached' });
    assert.deepEqual(w.sent.at(-1), {
      path: '/trips/T1/visits/V2',
      method: 'PATCH',
      body: { reservation: 'booked', reservationRef: 'LAC-9' },
    });

    // A visit kept with when it can be done moves within it: its days in the trip, a time within its hours that day (the storm
    // fresh-proposals); one written by hand moves to any day of the trip.
    const move = lake.locator('.move-visit');
    await more(page, 'V2');
    await move.locator('summary').click();
    // « Quel jour ? » on one line, never broken letter by letter beside the list of days.
    const dayName = await move.locator('.move-visit-form label > span').first().boundingBox();
    assert.ok(dayName.height < 32, `the day's name on one line (${dayName.height}px)`);
    const days = move.locator('select[name="day"] option');
    assert.deepEqual(await days.evaluateAll(list => list.map(o => o.value)), ['2027-07-08', '2027-07-09']);
    await move.locator('select[name="day"]').selectOption('2027-07-09');
    const time = move.locator('[data-time-choice] input');
    assert.deepEqual([await time.getAttribute('min'), await time.getAttribute('max')], ['09:00', '12:00']);
    await time.fill('11:15');
    await move.locator('[data-action="move-visit"]').click();
    await page.waitForSelector('.trip-day[data-day="2027-07-09"] [data-visit="V2"]', { state: 'attached' });
    await unfold(page, 'V2');
    assert.deepEqual(w.sent.at(-1), {
      path: '/trips/T1/visits/V2',
      method: 'PATCH',
      body: { day: '2027-07-09', time: '11:15' },
    });
    const free = page.locator('[data-visit="V1"] .move-visit');
    await more(page, 'V1');
    // Escape closes the menu; it opens again from « ⋯ ».
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-visit="V1"] .trip-visit-more').getAttribute('open'), null);
    await more(page, 'V1');
    await free.locator('summary').click();
    assert.equal(await free.locator('select[name="day"] option').count(), 5);
    assert.equal(await free.locator('[data-time-choice] input').getAttribute('min'), null);
    assert.deepEqual(await axe(page), []);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('the calendar link is the member’s own, absolute, with a webcal subscription', async () => {
  const { page, context } = await open('/trips/#T1', { wait: '.trip-stage' });
  try {
    // The member's calendar waits with the group, under the faces of the trip's header.
    await page.click('[data-action="group"]');
    await page.click('[data-action="calendar"]');
    await page.waitForSelector('#calendar-url');
    assert.equal(
      await page.inputValue('#calendar-url'),
      'https://api.akoste.exostic.com/v1/trip-calendars/cal-secret.ics',
    );
    assert.equal(
      await page.getAttribute('#calendar-link a.pill-btn', 'href'),
      'webcal://api.akoste.exostic.com/v1/trip-calendars/cal-secret.ics',
    );
    assert.equal(
      await page.getAttribute('[data-calendar="google"]', 'href'),
      'https://calendar.google.com/calendar/render?cid=' +
        encodeURIComponent('webcal://api.akoste.exostic.com/v1/trip-calendars/cal-secret.ics'),
    );
    assert.equal(await page.textContent('[data-calendar="google"]'), 'Ajouter à Google Agenda');
    assert.match(await page.getAttribute('[data-calendar="webcal"]', 'class'), /primary/);
  } finally {
    await context.close();
  }
});

test('on Android, Google Calendar comes first: its calendar opens no webcal link', async () => {
  const android = {
    ...PHONE,
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
  };
  const { page, context, errors } = await open('/trips/#T1', { wait: '.trip-stage', device: android });
  try {
    // The member's calendar waits with the group, under the faces of the trip's header.
    await page.click('[data-action="group"]');
    await page.click('[data-action="calendar"]');
    await page.waitForSelector('#calendar-url');
    assert.deepEqual(
      await page.$$eval('#calendar-link .calendar-subscribe a', links =>
        links.map(a => [a.dataset.calendar, a.classList.contains('primary')]),
      ),
      [
        ['google', true],
        ['webcal', false],
      ],
    );
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('a trip says how ready it is and its next gesture: a stage, a stay at each, what to do there, the group', async () => {
  const w = world();
  // A trip just made: no stage, no visit, the organiser alone.
  w.trip.stages = [];
  w.trip.visits = [];
  w.trip.members = w.trip.members.slice(0, 1);
  const { page, context, errors } = await open('/trips/#T1', { w, wait: '.trip-first' });
  try {
    // A trip with no stage asks for its first one at once, its dates already said.
    assert.match(await page.textContent('#stages-title'), /Par où commence le voyage/);
    assert.equal(await page.locator('.trip-progress').count(), 0);
    assert.equal(await page.inputValue('#stage-in'), '05/07/2027');
    assert.equal(await page.inputValue('#stage-out'), '09/07/2027');
    // The « Ajouter » at hand is a round + alone, named for a screen reader.
    assert.equal((await page.textContent('.trip-fab[data-action="add"]')).trim(), '');
    assert.equal(await page.getAttribute('.trip-fab[data-action="add"]', 'aria-label'), 'Ajouter');
    const fab = await page.locator('.trip-fab[data-action="add"]').boundingBox();
    assert.ok(Math.abs(fab.width - fab.height) < 1, 'round');
    // The « + Ajouter » at hand opens the sheet at the stage too.
    await sheetOn(page);
    assert.equal(await page.textContent('#sheet-title'), 'Ajouter l’étape');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }

  // Two stages, a night of four between them uncovered, Annecy with nowhere to stay, Lyon with nothing planned.
  const v = world();
  v.trip.stages[0] = { ...v.trip.stages[0], checkOut: '2027-07-06', nights: 1 };
  v.trip.stages[1] = { ...v.trip.stages[1], checkIn: '2027-07-08', checkOut: '2027-07-09', nights: 1 };
  v.trip.visits = [v.trip.visits[0]]; // on 2027-07-08, at Annecy: Lyon has nothing planned
  v.trip.members = v.trip.members.slice(0, 1);
  const second = await open('/trips/#T1', { w: v, wait: '.trip-progress' });
  try {
    const { page } = second;
    assert.equal(await page.getAttribute('.trip-progress', 'data-progress'), '0');
    assert.equal(await page.textContent('.trip-progress [data-go]'), 'Ajouter une étape');
    // The night no stage covers is said at the end of the thread, and its stage comes with those nights.
    assert.match(await page.textContent('[data-action="add-stage"]'), /2 nuits n’ont pas encore d’étape/);
    await page.click('.trip-progress [data-go="stages"]');
    await page.waitForFunction(() => document.activeElement?.id === 'stage-place');
    assert.equal(await page.inputValue('#stage-in'), '06/07/2027');
    assert.equal(await page.inputValue('#stage-out'), '08/07/2027');
    await page.click('[data-action="close-sheet"]');
    // Annecy has no stay: its homes are proposed on its card, at once; what is missing is said in yellow.
    await page.waitForSelector('[data-stays="S2"] [data-home]');
    assert.equal(await page.getAttribute('[data-stage="S2"] [data-line="stay"]', 'class'), 'trip-line todo');
    assert.equal(await page.getAttribute('[data-stage="S1"] [data-line="stay"]', 'class'), 'trip-line done');
    assert.match(await page.textContent('[data-stage="S1"] [data-line="visits"]'), /Rien de prévu/);
    assert.match(await page.textContent('[data-stage="S2"] [data-line="visits"]'), /1 visite.*Le lac/);
    // Two round icons beside its visits: a pencil to change them, a + to add one.
    assert.equal(await page.getAttribute('[data-stage="S2"] [data-action="edit-visits"]', 'title'), 'Modifier');
    assert.equal((await page.textContent('[data-stage="S2"] [data-action="add-to-stage"]')).trim(), '');
    assert.match(
      await page.getAttribute('[data-stage="S2"] [data-action="add-to-stage"]', 'aria-label'),
      /Ajouter à Annecy/,
    );
    assert.equal(await page.locator('[data-stage="S1"] [data-action="edit-visits"]').count(), 0);
    // Its visits are changed on their day: the pencil opens « Jour par jour » there, and back.
    await page.click('[data-stage="S2"] [data-action="edit-visits"]');
    await page.waitForSelector('.trip-tabs [aria-selected="true"]:has-text("Jour par jour")');
    await page.waitForSelector('.trip-day [data-visit]');
    await page.click('.trip-tabs [role="tab"]:has-text("Itinéraire")');
    await page.waitForSelector('[data-stage="S2"]');
    // The group, from the faces of the header: the invitation link, focused.
    await page.click('[data-action="invite"]');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'invitation');
    // What to do at Lyon, from its card: the sheet, then its deck opens on the stage.
    await deckOf(page, 'S1', 'events');
    await page.waitForSelector('[data-deck="S1"] .deck-card');
    assert.ok(second.w.sent.some(x => x.path === '/trips/T1/stages/S1/events'));
    // Its window closes with Escape, as a dialog does.
    await page.keyboard.press('Escape');
    await page.waitForSelector('.trip-deck-sheet:not([open])', { state: 'attached' });
    assert.equal(await page.locator('[data-deck="S1"]').count(), 0);
    // A day with nothing planned offers to add to it, on its stage; the sheet says which day.
    await tab(page, 'days');
    assert.match(await page.textContent('[data-day="2027-07-05"] [data-action="day-add"]'), /Rien de prévu à Lyon/);
    assert.doesNotMatch(await page.textContent('[data-day="2027-07-08"] [data-action="day-add"]'), /Rien de prévu/);
    await page.click('[data-day="2027-07-05"] [data-action="day-add"]');
    await page.waitForSelector('.trip-sheet[open]');
    assert.equal(await page.textContent('#sheet-title'), 'Ajouter au lundi 5 juillet');
    await page.click('.trip-sheet [data-action="write"]');
    assert.equal(await page.inputValue('#visit-day'), '2027-07-05');
    assert.deepEqual(await axe(page), []);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.trip-sheet:not([open])', { state: 'attached' });
    // ← and → move between the tabs, as tabs do.
    await page.focus('[data-tab="days"]');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.getAttribute('[data-tab="map"]', 'aria-selected'), 'true');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.tab), 'map');
    assert.deepEqual(second.errors, []);
  } finally {
    await second.context.close();
  }
});

test('the homes of a stage with nowhere to sleep are proposed in the trip: free on its nights, for the group, each to book', async () => {
  const w = world();
  const { page, context, errors } = await open('/trips/#T1', { w, wait: '[data-stays="S2"] [data-home]' });
  try {
    // The first stage with nowhere to sleep shows its homes at once; the stage booked shows none.
    assert.equal(await page.locator('[data-stays="S1"]').count(), 0);
    assert.equal(w.searched[0], 'city=Annecy&checkIn=2027-07-07&checkOut=2027-07-09&guests=2');
    // Three homes, not four; a title is text; the price is the stay's, with the night's beside it.
    const homes = page.locator('[data-stays="S2"] [data-home]');
    assert.equal(await homes.count(), 3);
    assert.match(await homes.first().textContent(), /Chalet <b>du lac<\/b>/);
    assert.equal(await page.locator('[data-stays="S2"] b b').count(), 0);
    assert.match(await homes.first().textContent(), /180,00\s€.*90,00\s€ la nuit/);
    assert.match(await homes.first().textContent(), /★ 4,8 \(12\)/);
    assert.match(await homes.nth(2).textContent(), /Hébergé gratuitement/);
    // A photo that does not load leaves the house drawn in its place.
    await page.waitForSelector('[data-home="L7"] .trip-stay-cover svg');
    assert.equal(
      await homes.first().getAttribute('href'),
      '../listing/?checkIn=2027-07-07&checkOut=2027-07-09&guests=2#L7',
    );
    assert.equal(
      await page.getAttribute('[data-stays="S2"] [data-stays-all]', 'href'),
      '../search/?city=Annecy&checkIn=2027-07-07&checkOut=2027-07-09',
    );
    assert.match(await page.textContent('[data-stage="S2"] [data-line="stay"]'), /pour 2 voyageurs · 2 nuits/);
    assert.deepEqual(await axe(page), []);
    if (SHOTS) await page.locator('[data-stage="S2"]').screenshot({ path: join(SHOTS, 'trips-stays.png') });
    // Hidden, and shown again from the stage.
    await page.click('[data-stage="S2"] [data-action="stays"]');
    assert.equal(await page.locator('[data-stays="S2"]').count(), 0);
    assert.equal(await page.getAttribute('[data-stage="S2"] [data-action="stays"]', 'aria-expanded'), 'false');
    await page.click('[data-stage="S2"] [data-action="stays"]');
    await page.waitForSelector('[data-stays="S2"] [data-home]');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }

  // A stage on the map is searched around its point; none free says so.
  const v = world();
  v.listings = [];
  v.trip.stages[1] = { ...v.trip.stages[1], place: { name: 'Annecy', lat: 45.9, lng: 6.13 } };
  const second = await open('/en/trips/#T1', { w: v, wait: '[data-stays="S2"] [data-stays-none]' });
  try {
    const query = new URLSearchParams(v.searched[0]);
    assert.equal(query.get('city'), null);
    assert.ok(Number(query.get('south')) < 45.9 && Number(query.get('north')) > 45.9);
    assert.ok(Number(query.get('west')) < 6.13 && Number(query.get('east')) > 6.13);
    assert.match(await second.page.textContent('[data-stays="S2"]'), /No home free in Annecy those nights/);
  } finally {
    await second.context.close();
  }
});

test('the trip is made longer or shorter by touching its dates: each opens its calendar, a day chosen is sent at once', async () => {
  const w = world();
  const { page, context } = await open('/trips/#T1', { w, device: PHONE, wait: '.trip-stage' });
  try {
    const head = page.locator('.trip-head');
    assert.match(
      (await head.locator('.trip-meta').textContent()).replace(/\s+/gu, ' '),
      /5 juil\. · Changer le début du voyage → 9 juil\. · Changer la fin du voyage · 4 nuits/,
    );
    // Each date opens the browser's own calendar, kept to the days the stages and visits take (the 5th to the 9th).
    const field = end => head.locator(`[data-date="${end}"]`);
    assert.equal(await field('from').getAttribute('max'), '2027-07-05');
    assert.equal(await field('to').getAttribute('min'), '2027-07-09');
    assert.equal(await field('from').getAttribute('type'), 'date', 'the French page writes no figures over it');
    await page.evaluate(() => {
      window.__picked = [];
      HTMLInputElement.prototype.showPicker = function () {
        window.__picked.push(this.dataset.date);
      };
    });
    await head.locator('[data-action="pick-to"]').click();
    assert.deepEqual(await page.evaluate(() => window.__picked), ['to']);
    if (SHOTS) await head.screenshot({ path: `${SHOTS}/trip-dates.png` });
    assert.deepEqual(await axe(page), []);
    const choose = (end, day) =>
      field(end).evaluate((input, d) => {
        input.value = d;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }, day);
    // Three days longer at its end: sent at once.
    await choose('to', '2027-07-12');
    await page.waitForSelector('#alert:not([hidden])');
    assert.match(await page.textContent('#alert'), /Dates du voyage changées/);
    assert.deepEqual(w.sent.at(-1), { path: '/trips/T1', method: 'PATCH', body: { to: '2027-07-12' } });
    await page.waitForFunction(() => /12 juil\./.test(document.querySelector('.trip-meta')?.textContent || ''));
    assert.match(
      (await head.locator('.trip-meta').textContent()).replace(/\s+/gu, ' '),
      /→ 12 juil\. · Changer la fin du voyage · 7 nuits/,
    );
    // A start after Lyon's arrival: the trip refuses it, said in the page's words; the dates stay.
    await choose('from', '2027-07-06');
    await page.waitForFunction(() => /dates du voyage/.test(document.querySelector('#alert')?.textContent || ''));
    assert.match(await page.textContent('#alert'), /L’étape doit tenir dans les dates du voyage/);
    assert.equal(w.trip.from, '2027-07-05');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
  } finally {
    await context.close();
  }
});

test('free days in a row are a dotted line, so two days far apart look far apart', async () => {
  const w = world();
  // Annecy kept four days longer: from the 8th to the 13th, nothing planned but on the 8th.
  w.trip.to = '2027-07-13';
  w.trip.stages[1] = { ...w.trip.stages[1], checkOut: '2027-07-13', nights: 6 };
  const { page, context } = await open('/trips/#T1', { w, device: PHONE, wait: '.trip-stage' });
  try {
    await tab(page, 'days');
    // The four free days are one dotted line, said to a screen reader; the day it ends on stands alone, with its departure.
    const quiet = page.locator('.trip-quiet[data-quiet="2027-07-09"]');
    assert.match(
      (await quiet.textContent()).replace(/\s+/gu, ' '),
      /4 jours libres du ven\. 9 juil\. au lun\. 12 juil\. · Annecy/,
    );
    for (const d of ['2027-07-09', '2027-07-10', '2027-07-11', '2027-07-12'])
      assert.equal(await page.locator(`.trip-day[data-day="${d}"]`).count(), 0);
    assert.equal(await page.locator('.trip-days > .trip-day[data-day="2027-07-13"]').count(), 1);
    // Two free days in a row are not folded: Lyon's 5th and 6th stand as they are.
    assert.equal(await page.locator('.trip-days > .trip-day[data-day="2027-07-05"]').count(), 1);
    if (SHOTS)
      await page
        .locator('.trip-days')
        .first()
        .screenshot({ path: `${SHOTS}/trip-quiet-days.png` });
    assert.deepEqual(await axe(page), []);
  } finally {
    await context.close();
  }
});

test('a trip ready says so, and a new trip opens on its first stage', async () => {
  const w = world();
  w.trip.stages[1] = {
    ...w.trip.stages[1],
    bookedElsewhere: { name: 'Camping du lac', address: null, reference: null },
  };
  const { page, context } = await open('/en/trips/#T1', { w, wait: '.trip-progress' });
  try {
    assert.equal(await page.getAttribute('.trip-progress', 'data-progress'), '100');
    assert.match(await page.textContent('.trip-ready'), /All set/);
    assert.equal(await page.locator('.trip-progress [data-go]').count(), 0);
  } finally {
    await context.close();
  }
  const fresh = world();
  fresh.trip.stages = [];
  fresh.trip.visits = [];
  const made = await open('/trips/#', { w: fresh, wait: '.trip-card' });
  try {
    await made.page.click('[data-action="new-trip"]');
    await made.page.fill('#trip-name', 'Été');
    await made.page.fill('#trip-from', '2027-07-05');
    await made.page.fill('#trip-to', '2027-07-09');
    await made.page.click('#new-trip button[type=submit]');
    await made.page.waitForSelector('#stage-place');
    await made.page.waitForFunction(() => document.activeElement?.id === 'stage-place');
  } finally {
    await made.context.close();
  }
});

test('a trip that is not the member’s says so, and the list makes a new trip and opens it', async () => {
  const w = world();
  const { page, context } = await open('/trips/#T9', { w, wait: '#one .alert' });
  try {
    assert.match(await page.textContent('#one .alert'), /n’est pas le vôtre/);
    await page.goto(page.url().replace('#T9', '#'));
    await page.waitForSelector('.trip-card');
    // The list's « + », at the bottom right, opens the new trip in a sheet.
    await page.click('[data-action="new-trip"]');
    assert.ok(await page.locator('dialog.trip-sheet[open] #new-trip').isVisible());
    assert.equal(await page.locator('#list > #new-trip, #list > form').count(), 0);
    await page.fill('#trip-name', 'Été');
    await page.fill('#trip-from', '2027-08-01');
    await page.fill('#trip-to', '2027-08-10');
    await page.click('#new-trip button[type=submit]');
    await page.waitForSelector('.trip-tabs');
    assert.deepEqual(w.sent.at(-1), { path: '/trips', body: { name: 'Été', from: '2027-08-01', to: '2027-08-10' } });
    assert.ok(page.url().endsWith('#T1'));
  } finally {
    await context.close();
  }
});

test('a French date field puts its slashes in by itself as the day is typed, and doubles none', async () => {
  const { page, context, errors } = await open('/trips/', { wait: '.trip-card' });
  try {
    await page.click('[data-action="new-trip"]');
    const typeIn = async (keys, field = '#trip-from') => {
      await page.fill(field, '');
      await page.click(field);
      await page.keyboard.type(keys);
      return page.inputValue(field);
    };
    assert.equal(await typeIn('12'), '12/');
    assert.equal(await typeIn('1208'), '12/08/');
    assert.equal(await typeIn('12082027'), '12/08/2027');
    assert.equal(await page.locator('#trip-from').evaluate(input => input.value), '2027-08-12');
    // A slash typed where one was put is not doubled; a day written with its own slashes stays as written.
    assert.equal(await typeIn('12/08/2027'), '12/08/2027');
    assert.equal(await typeIn('1/8/2027'), '1/8/2027');
    // Deleting takes the slash away and puts none back.
    await typeIn('12');
    await page.keyboard.press('Backspace');
    assert.equal(await page.inputValue('#trip-from'), '12');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('a trip said on the home page comes filled in, its button focused, and is created on a gesture (ADR 236)', async () => {
  const w = world();
  const { page, context } = await open('/trips/?name=Tour%20de%20Bretagne&from=2027-08-01&to=2027-08-08', {
    w,
    wait: '.trip-card',
  });
  try {
    // The sheet opens by itself, filled in.
    assert.ok(await page.locator('dialog.trip-sheet[open] #new-trip').isVisible());
    assert.equal(await page.inputValue('#trip-name'), 'Tour de Bretagne');
    // A French date field is written in figures (api.js).
    assert.equal(await page.inputValue('#trip-from'), '01/08/2027');
    assert.equal(await page.inputValue('#trip-to'), '08/08/2027');
    assert.equal(
      await page.evaluate(() => document.activeElement?.closest('#new-trip') && document.activeElement.type),
      'submit',
    );
    assert.equal(new URL(page.url()).search, '', 'the address no longer carries the trip');
    await page.click('#new-trip button[type=submit]');
    await page.waitForSelector('.trip-tabs');
    assert.deepEqual(w.sent.at(-1), {
      path: '/trips',
      body: { name: 'Tour de Bretagne', from: '2027-08-01', to: '2027-08-08' },
    });
  } finally {
    await context.close();
  }
});

test('a trip said on the home page, signed out: sent to sign in, and back with the trip', async () => {
  const { page, context } = await open('/trips/?name=Été&from=2027-08-01&to=2027-08-08', { signedIn: false });
  try {
    await page.waitForURL(/\/login\//);
    assert.equal(
      new URL(page.url()).searchParams.get('next'),
      '/trips/?name=%C3%89t%C3%A9&from=2027-08-01&to=2027-08-08',
    );
  } finally {
    await context.close();
  }
});

for (const colorScheme of ['light', 'dark']) {
  test(`the join page, ${colorScheme}: what the trip is, then joined and opened`, async () => {
    const w = world();
    const { page, context, errors } = await open('/trips/join/#inv-secret', { w, colorScheme, wait: '#join' });
    try {
      assert.match(await page.textContent('#join-body h1'), /Les Alpes <b>en famille<\/b>/);
      assert.match(await page.textContent('#join-body'), /2 membres/);
      assert.deepEqual(await axe(page), []);
      if (SHOTS) await page.screenshot({ path: join(SHOTS, `trip-join-${colorScheme}.png`), fullPage: true });
      await page.click('#join');
      await page.waitForURL(/\/trips\/#T1$/);
      await page.waitForSelector('.trip-tabs');
      assert.deepEqual(w.sent.at(-1), { path: '/trip-invitations/inv-secret/join' });
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}

test('the join page signed out sends to sign in and back; a link that no longer works says so', async () => {
  const { page, context } = await open('/en/trips/join/#inv-secret', {
    signedIn: false,
    wait: '#join-body a.pill-btn',
  });
  try {
    const href = await page.getAttribute('#join-body a.pill-btn.primary', 'href');
    assert.equal(href, '../../login/?next=' + encodeURIComponent('/en/trips/join/#inv-secret'));
    assert.deepEqual(await axe(page), []);
    await page.goto(page.url().replace('#inv-secret', '#old-one'));
    await page.reload();
    await page.waitForSelector('#join-body .alert');
    assert.match(await page.textContent('#join-body'), /no longer works/);
  } finally {
    await context.close();
  }
});

test('the outings around a stage, one card at a time: passed with ←, kept with a swipe, added to the plan on their day', async () => {
  const w = world();
  const { page, context, errors } = await open('/trips/#T1', { w, wait: '.trip-stage', device: PHONE });
  try {
    // Only a stage whose place is on the map, or with visits proposed, has its packs in the sheet of what to add.
    await sheetOn(page, 'S2');
    assert.equal(await page.locator('.trip-sheet [data-action="deck"]').count(), 0);
    assert.equal(await page.locator('.trip-sheet [data-action="write"]').count(), 1);
    await page.click('[data-action="close-sheet"]');
    await deckOf(page, 'S1', 'events');
    await page.waitForSelector('.deck-card');
    // The cards read, the deck has the focus: ← and → decide at once.
    await page.waitForFunction(() => document.activeElement?.classList.contains('deck'));
    assert.match(w.sent.at(-1).query, /lang=fr/);
    const deck = page.locator('[data-deck="S1"]');
    assert.match(await deck.locator('.deck-card h3').textContent(), /Marché <b>de nuit<\/b>/);
    assert.equal(await deck.locator('.deck-card h3 b').count(), 0);
    // Neither the picture nor the link of an event is used unless it is http(s); its distance is a link to the map.
    assert.equal(await deck.locator('.deck-card img').count(), 0);
    assert.equal(await deck.locator('.deck-card a:not([data-map])').count(), 0);
    assert.equal(await deck.locator('[data-deck-count]').textContent(), '1 sur 2');
    // How it works and where the cards come from wait behind a small « i », said when it is touched.
    assert.equal(await page.isVisible('#deck-how'), false);
    await page.click('[data-action="deck-how"]');
    assert.equal(await page.getAttribute('[data-action="deck-how"]', 'aria-expanded'), 'true');
    assert.equal(await page.isVisible('#deck-how'), true);
    assert.match(await page.textContent('#deck-how'), /Glissez la carte à droite pour la garder/);
    assert.match(await page.textContent('#deck-how'), /Événements\s:\sDATAtourisme, Licence Ouverte 2\.0/);
    await page.click('[data-action="deck-how"]');
    assert.equal(await page.isVisible('#deck-how'), false);
    assert.match(await deck.textContent(), /à\s0,8\skm/);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    assert.ok(overflow <= 0, `the page is ${overflow}px wider than the screen`);
    assert.deepEqual(await axe(page), []);
    // The deck opens in a window of its own, the whole screen: its two buttons are on it, and nothing covers them.
    assert.equal(await page.locator('.trip-deck-sheet[open] [data-deck="S1"]').count(), 1);
    for (const button of ['deck-pass', 'deck-keep']) {
      const at = await page.locator(`[data-action="${button}"]`).boundingBox();
      assert.ok(at && at.y >= 0 && at.y + at.height <= 812, `${button} is off the screen`);
      const covered = await page.evaluate(name => {
        const b = document.querySelector(`[data-action="${name}"]`).getBoundingClientRect();
        return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.closest(`[data-action="${name}"]`)
          ? null
          : 'covered';
      }, button);
      assert.equal(covered, null, `${button} is covered`);
    }
    if (SHOTS) await page.screenshot({ path: join(SHOTS, 'trip-deck-fr-phone.png') });

    // Under way, and the day's weather where the stage is (the storm fresh-proposals).
    assert.equal(await deck.locator('.deck-card .proposal-underway').textContent(), 'En cours');
    assert.match(
      await deck.locator('.deck-card .proposal-weather').textContent(),
      /^Ciel dégagé · 18–27\s°C · pluie 5\s%$/,
    );
    assert.equal(await deck.locator('.deck-card .proposal-wet').count(), 0);

    // ← passes it for the person alone, on this stage: it is not proposed to them again.
    await deck.locator('.deck').focus();
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction(() => /2 sur 2/.test(document.querySelector('[data-deck-count]')?.textContent || ''));
    assert.deepEqual(w.sent.at(-1), { path: '/trips/T1/stages/S1/proposals/E1/pass', body: undefined });
    const card = deck.locator('.deck-card');
    assert.match(await card.locator('.proposal-weather').textContent(), /^Orage · 14–21\s°C · pluie 80\s%$/);
    assert.match(await card.locator('.proposal-wet').textContent(), /sous la pluie/);
    assert.match(await card.textContent(), /Concert aux Nuits de Fourvière/);
    assert.match(await card.textContent(), /21:00 – 23:00/);
    assert.match(await card.textContent(), /Proposé par Office de tourisme/);
    assert.equal(await card.locator('img').getAttribute('src'), 'https://photos.example/concert.png');
    const credit = card.getByRole('link', { name: 'Photo : Jules <b>V.</b>, CC BY-SA 4.0' });
    assert.equal(await credit.getAttribute('href'), 'https://commons.wikimedia.org/wiki/File:Nuits.jpg');
    assert.equal(await card.locator('a.deck-open').getAttribute('href'), 'https://nuits.example/concert');

    // Swiped right, it is kept: one visit on its day, then the plan shows it and the deck closes.
    const box = await card.boundingBox();
    const y = box.y + box.height / 3;
    await page.mouse.move(box.x + box.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 80, y, { steps: 4 });
    assert.equal(await card.getAttribute('data-lean'), 'keep');
    await page.mouse.move(box.x + box.width / 2 + 200, y, { steps: 4 });
    await page.mouse.up();
    await page.waitForSelector('[data-visit="VN0"]', { state: 'attached' });
    const sent = w.sent.find(x => x.path === '/trips/T1/visits');
    assert.deepEqual(sent.body, {
      visits: [
        {
          title: 'Concert aux Nuits de Fourvière',
          kind: 'culture',
          day: '2027-07-06',
          time: '21:00',
          place: { name: 'Lyon', lat: 45.762, lng: 4.822 },
          note: 'Un quatuor sous les étoiles.',
          url: 'https://nuits.example/concert',
          window: [{ day: '2027-07-06', opens: '21:00', closes: '23:00' }],
          // The card it was kept from (ADR 242): the guides others shared of it are offered to the visit.
          sourceId: 'E2',
        },
      ],
    });
    assert.match(
      await page.locator('.trip-day[data-day="2027-07-06"]').textContent(),
      /Concert aux Nuits de Fourvière/,
    );
    assert.equal(await page.locator('[data-deck="S1"]').isHidden(), true);
    assert.match(await page.textContent('#alert'), /1\svisite gardée au programme/);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('a stage with no outing says so in the middle of the window, with the places to visit to see instead, or back', async () => {
  const w = world();
  w.noEvents = true;
  const { page, context, errors } = await open('/trips/#T1', { w, device: PHONE, wait: '.trip-stage' });
  try {
    await deckOf(page, 'S1', 'events');
    await page.waitForSelector('.deck-empty [data-deck-end]');
    assert.match(await page.textContent('[data-deck-end]'), /Rien de prévu autour de Lyon/);
    const other = page.locator('.deck-empty [data-action="deck-other"]');
    assert.equal(await other.textContent(), 'À visiter à Lyon');
    // The words in the middle of the window, the source small under them.
    const [said, sheet] = await page.evaluate(() =>
      [
        document.querySelector('[data-deck-end]').getBoundingClientRect(),
        document.querySelector('.trip-deck-sheet[open]').getBoundingClientRect(),
      ].map(r => r.left + r.width / 2),
    );
    assert.ok(Math.abs(said - sheet) < 2, 'centred');
    // As « Flâner là où vous êtes »: what was passed here seen again, then farther around the stage (the owner, 1 January 2027).
    const actions = () =>
      page.locator('.deck-empty-actions [data-action]').evaluateAll(all => all.map(e => e.dataset.action));
    assert.deepEqual(await actions(), ['deck-other', 'deck-again', 'deck-wider', 'deck-done']);
    await page.click('.deck-empty [data-action="deck-again"]');
    await page.waitForFunction(() => !document.querySelector('.deck-empty [data-action="deck-again"]'));
    await page.waitForSelector('.deck-empty [data-deck-end]');
    assert.ok(
      w.sent
        .filter(x => x.path === '/trips/T1/stages/S1/events')
        .at(-1)
        .query.endsWith('&again=true'),
    );
    await page.click('.deck-empty [data-action="deck-wider"]');
    await page.waitForFunction(() => !document.querySelector('.deck-empty [data-action="deck-wider"]'));
    await page.waitForSelector('.deck-empty [data-deck-end]');
    assert.ok(
      w.sent
        .filter(x => x.path === '/trips/T1/stages/S1/events')
        .at(-1)
        .query.endsWith('&again=true&wider=true'),
    );
    assert.deepEqual(await actions(), ['deck-other', 'deck-done']);
    // The places to visit instead: the same window, on the stage's sights.
    await other.click();
    await page.waitForSelector('.trip-deck-sheet[open] .deck-card');
    assert.ok(w.sent.some(x => x.path === '/trips/T1/stages/S1/sights'));
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('the outings, in English: kept with the button; a server with no source of events says so in the page’s words', async () => {
  const w = world();
  const { page, context, errors } = await open('/en/trips/#T1', { w, wait: '.trip-stage' });
  try {
    await deckOf(page, 'S1', 'events');
    await page.waitForSelector('.deck-card');
    assert.match(w.sent.at(-1).query, /lang=en/);
    assert.equal(
      await page.getAttribute('[data-action="deck-keep"]', 'aria-label'),
      'Keep “Marché <b>de nuit</b>” in the plan',
    );
    await page.click('[data-action="deck-keep"]');
    await page.waitForFunction(() => /2 of 2/.test(document.querySelector('[data-deck-count]')?.textContent || ''));
    assert.equal(w.sent.find(x => x.path === '/trips/T1/visits').body.visits[0].url, null);
    await page.click('[data-action="deck-pass"]');
    await page.waitForSelector('[data-visit="VN0"]', { state: 'attached' });
    assert.match(await page.textContent('#alert'), /1 visit kept in the plan/);

    w.eventsRefused = 'TourismNotConfigured';
    await deckOf(page, 'S1', 'events');
    await page.waitForSelector('[data-deck="S1"] .alert');
    assert.equal(
      await page.textContent('[data-deck="S1"] .alert'),
      'Suggestions of outings and places are not open on Akoste yet.',
    );
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('the places to visit and the visits proposed: who proposed them and why, on a day chosen, kept or passed for the group', async () => {
  const w = world();
  const proposal = { time: null, duration: null, place: null, note: null, url: null };
  w.trip.suggestions = [
    {
      ...proposal,
      id: 'P1',
      stageId: 'S1',
      title: 'Bouchon <i>lyonnais</i>',
      kind: 'meal',
      day: null,
      reason: 'Une spécialité à ne pas manquer',
      suggestedBy: 'me',
      assistant: 'ChatGPT',
    },
    {
      ...proposal,
      id: 'P2',
      stageId: 'S1',
      title: 'Guignol',
      kind: 'culture',
      day: '2027-07-06',
      reason: 'Pour les enfants',
      suggestedBy: 'p2',
      assistant: null,
    },
  ];
  const { page, context, errors } = await open('/trips/#T1', { w, wait: '.trip-stage' });
  try {
    const outings = page.locator('.trip-sheet [data-action="deck"][data-pack="events"]');
    const sights = page.locator('.trip-sheet [data-action="deck"][data-pack="sights"]');
    // The stage's card says that visits are proposed; its sheet, in which pack.
    assert.match(await page.textContent('[data-stage="S1"] [data-line="visits"]'), /2\sproposées/);
    await sheetOn(page, 'S1');
    assert.match(await outings.textContent(), /Sorties à Lyon.*1\sproposée/);
    assert.match(await sights.textContent(), /À visiter à Lyon.*1\sproposée/);

    // The places to visit: the visit proposed first, named for the assistant, on the first day with nothing planned.
    await sights.click();
    await page.waitForSelector('.deck-card');
    const deck = page.locator('[data-deck="S1"]');
    let card = deck.locator('.deck-card');
    assert.match(await card.locator('h3').textContent(), /Bouchon <i>lyonnais<\/i>/);
    assert.match(await card.textContent(), /Proposé par l’assistant \(ChatGPT\)/);
    assert.match(await card.textContent(), /Une spécialité à ne pas manquer/);
    assert.equal(await card.locator('.deck-days input:checked').inputValue(), '2027-07-06');
    assert.equal(await deck.locator('[data-deck-count]').textContent(), '1 sur 3');
    assert.match(await deck.textContent(), /Lieux\s:\sDATAtourisme/);
    assert.deepEqual(await axe(page), []);
    // The next card lies under it, out of reach, and shows as the top one is moved away; let go near where it was, it stays.
    const next = deck.locator('.deck-card-next');
    assert.match(await next.locator('h3').textContent(), /Musée des Confluences/);
    assert.equal(await next.getAttribute('aria-hidden'), 'true');
    const box = await card.boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + 80];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y, { steps: 4 });
    await page.mouse.move(x + 140, y, { steps: 4 });
    const moved = await card.boundingBox();
    assert.ok(moved.x > box.x + 100, `the top card follows the pointer (${moved.x} from ${box.x})`);
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.deck-card-next')).opacity === '1');
    await page.mouse.move(x, y, { steps: 4 });
    await page.mouse.up();
    assert.equal(await deck.locator('[data-deck-count]').textContent(), '1 sur 3');
    await card.locator('.deck-days input[value="2027-07-07"]').check();
    await page.click('[data-action="deck-keep"]');
    await page.waitForFunction(() => /2 sur 3/.test(document.querySelector('[data-deck-count]')?.textContent || ''));
    assert.deepEqual(w.sent.at(-1), { path: '/trips/T1/suggestions/P1/keep', body: { day: '2027-07-07' } });

    // A place open on one day of the stay, with its hours; kept on that day.
    card = deck.locator('.deck-card');
    assert.match(await card.textContent(), /Musée des Confluences/);
    // One day it is open: no day to choose, only the time, within its hours (the storm fresh-proposals).
    assert.equal(await card.locator('.deck-days').count(), 0);
    assert.match(await card.locator('.deck-card-when').textContent(), /10:30–18:30/);
    const time = card.locator('[data-time-choice] input');
    assert.deepEqual(
      [await time.getAttribute('min'), await time.getAttribute('max'), await time.inputValue()],
      ['10:30', '18:30', ''],
    );
    await page.click('[data-action="deck-keep"]');
    await page.waitForFunction(() => /3 sur 3/.test(document.querySelector('[data-deck-count]')?.textContent || ''));
    assert.deepEqual(w.sent.at(-1).body.visits[0], {
      title: 'Musée des Confluences',
      kind: 'culture',
      day: '2027-07-06',
      time: null,
      place: { name: 'Lyon', lat: 45.733, lng: 4.818 },
      note: 'Sciences et sociétés.',
      url: 'https://museedesconfluences.example/',
      window: [{ day: '2027-07-06', opens: '10:30', closes: '18:30' }],
      sourceId: 'M1',
    });

    // A place whose hours are not known says so; passed, it is passed for the person alone on this stage (the storm
    // fresh-proposals); the plan is read again.
    card = deck.locator('.deck-card');
    assert.match(await card.textContent(), /Horaires inconnus/);
    await page.click('[data-action="deck-pass"]');
    await page.waitForSelector('[data-visit="VKP1"]', { state: 'attached' });
    assert.ok(w.sent.some(x => x.path === '/trips/T1/stages/S1/proposals/G1/pass'));
    assert.match(await page.textContent('#alert'), /2\svisites gardées au programme/);
    assert.match(await page.locator('.trip-day[data-day="2027-07-07"]').textContent(), /Bouchon/);
    await sheetOn(page, 'S1');
    assert.doesNotMatch(await sights.textContent(), /proposée/);

    // The outings: the visit proposed by a member first; passed, it is passed for the whole group.
    await outings.click();
    await page.waitForSelector('.deck-card');
    card = deck.locator('.deck-card');
    assert.match(await card.textContent(), /Guignol/);
    assert.match(await card.textContent(), /Proposé par Paul M\./);
    assert.equal(await card.locator('.deck-days').count(), 0);
    await page.click('[data-action="deck-pass"]');
    await page.waitForFunction(() => /2 sur 3/.test(document.querySelector('[data-deck-count]')?.textContent || ''));
    assert.deepEqual(w.sent.at(-1), { path: '/trips/T1/suggestions/P2/pass', body: undefined });
    await page.click('[data-action="deck-close"]');
    await page.waitForFunction(
      () =>
        !/proposée/.test(document.querySelector('[data-stage="S1"] [data-line="visits"]')?.textContent || 'proposée'),
    );
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

// The storm trip-review: from a trip's last day on, each member rates it and says a word, and any member shares its public link.
for (const colorScheme of ['light', 'dark']) {
  test(`a trip over (${colorScheme}, phone): rated, a word said, shared, the link taken back`, async () => {
    const w = world();
    w.today = '2027-07-09';
    w.trip.reviews = [
      { accountId: 'p2', rating: 4, comment: 'Le lac au matin, inoubliable.', at: '2027-07-09T18:00:00.000Z' },
    ];
    const { page, context, errors } = await open('/trips/#T1', { w, colorScheme, device: PHONE, wait: '#trip-review' });
    try {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      // The group's reviews so far, and the member's own to say.
      assert.match(await page.textContent('#trip-review'), /Paul M\..*Le lac au matin/s);
      assert.match(await page.textContent('#trip-review [data-average]'), /4\/5 · 1 avis/);
      await page.click('#trip-review [data-star="5"]');
      await page.fill('#trip-review textarea', '  Un voyage parfait.  ');
      if (SHOTS) await page.screenshot({ path: join(SHOTS, `trip-review-form-${colorScheme}.png`), fullPage: true });
      await page.click('[data-action="save-review"]');
      await page.waitForSelector('[data-action="edit-review"]');
      assert.deepEqual(w.sent.at(-1), {
        path: '/trips/T1/review',
        method: 'PUT',
        body: { rating: 5, comment: 'Un voyage parfait.' },
      });
      assert.match(await page.textContent('#trip-review'), /Votre note : 5\/5/);
      assert.match(await page.textContent('#trip-review [data-average]'), /4,5\/5 · 2 avis/);
      // Shared: the link is made, then handed to the phone's sharing or copied; then taken back.
      await page.evaluate(() => Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }));
      await page.click('[data-action="share-trip"]');
      await page.waitForSelector('[data-action="unshare-trip"]');
      assert.deepEqual(w.sent.at(-1), { path: '/trips/T1/share', method: 'PUT' });
      assert.equal(
        await page.evaluate(() => navigator.clipboard.readText()),
        `${new URL(page.url()).origin}/trips/shared/#k-shared`,
      );
      assert.deepEqual(await axe(page), []);
      if (SHOTS) await page.screenshot({ path: join(SHOTS, `trip-review-done-${colorScheme}.png`), fullPage: true });
      await page.click('[data-action="unshare-trip"]');
      await page.waitForFunction(() => !document.querySelector('[data-action="unshare-trip"]'));
      assert.deepEqual(w.sent.at(-1), { path: '/trips/T1/share', method: 'DELETE' });
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}

test("before a trip's last day, no review to give", async () => {
  const w = world();
  w.today = '2027-07-06';
  const { page, context } = await open('/trips/#T1', { w, device: PHONE, wait: '.trip-tabs' });
  try {
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#trip-review').count(), 0);
  } finally {
    await context.close();
  }
});

for (const colorScheme of ['light', 'dark']) {
  test(`a shared trip's public page (${colorScheme}): read without signing in, nothing private; a link taken back says so`, async () => {
    const w = world();
    w.trip.share = { key: 'k-shared' };
    w.trip.reviews = [
      { accountId: 'me', rating: 5, comment: 'Un voyage parfait.', at: '2027-07-09T20:00:00.000Z' },
      { accountId: 'p2', rating: 4, comment: null, at: '2027-07-09T18:00:00.000Z' },
    ];
    const { page, context, errors } = await open('/trips/shared/#k-shared', { w, colorScheme, device: PHONE, signedIn: false, wait: '.trip-shared h1' }); // prettier-ignore
    try {
      assert.match(await page.textContent('.trip-shared h1'), /Les Alpes <b>en famille<\/b>/);
      assert.match(await page.textContent('.trip-shared'), /groupe de 2 voyageurs/);
      assert.match(await page.textContent('.trip-shared [data-rating]'), /4,5\/5 · 2 avis/);
      assert.match(await page.textContent('.trip-shared'), /Lyon.*Annecy/s);
      assert.match(await page.textContent('.trip-shared-reviews'), /Jeanne D\..*Un voyage parfait.*Paul M\./s);
      assert.doesNotMatch(await page.textContent('.trip-shared'), /Loft des Pentes|B1|me@example/);
      assert.deepEqual(await axe(page), []);
      if (SHOTS) await page.screenshot({ path: join(SHOTS, `trip-shared-${colorScheme}.png`), fullPage: true });
      w.trip.share = null;
      await page.reload();
      await page.waitForSelector('.trip-shared .alert');
      assert.match(await page.textContent('.trip-shared'), /n’est plus partagé/);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}
