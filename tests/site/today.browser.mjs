// The traveller's dashboard, « Mon voyage » (today/), in a real browser (Chromium, through Playwright): the trip under way or the
// next one as the API answers it — the countdown, the stages and where each sleeps, the payment due first, the arrival with the
// host's instructions, the things to do added on their day in one gesture, a link found elsewhere kept as it is, what is left to
// do, the unread messages, the budget and the passport; on a phone, four tabs and the finder in a sheet behind a magnifier, each
// part a screen or two; with no trip, a new one; signed out, the login and back — in both languages and both colour schemes, with
// axe's WCAG 2.2 AA rules. The API is a fake answered here. `yarn test:web`.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';
import { jpegWithExif } from './exif.mjs';

const require = createRequire(import.meta.url);
// The web client as `yarn web:build` writes it (web/dist); SITE_ROOT, another build of it.
const SITE = join(process.cwd(), process.env.SITE_ROOT || 'web/dist');
const AXE = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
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

const SOURCE = { name: 'DATAtourisme', licence: 'Licence Ouverte 2.0', url: 'https://www.datatourisme.fr' };

/** A trip leaving tomorrow (Akoste's day, 9 July 2027): Nîmes booked and to pay tonight, Arles with nowhere yet, Marseille elsewhere. */
function world({ trips = true, signedOut = false, conversations = true } = {}) {
  const w = {
    sent: [],
    operations: {},
    today: '2027-07-09',
    conversations,
    trip: {
      id: 'T1',
      name: 'Provence en famille',
      from: '2027-07-10',
      to: '2027-07-17',
      ownerId: 'me',
      invitation: 'INV123',
      members: [
        { accountId: 'me', name: 'Camille', owner: true, endPlace: { name: 'Lyon', lat: 45.76, lng: 4.84 }, endMode: 'train', endTime: '18:00' }, // prettier-ignore
        { accountId: 'm2', name: 'Noé', owner: false },
      ],
      stages: [
        {
          id: 'S1',
          place: { name: 'Nîmes', lat: 43.836, lng: 4.36 },
          checkIn: '2027-07-10',
          checkOut: '2027-07-13',
          nights: 3,
          booking: {
            id: 'B1',
            status: 'confirmed',
            cancelled: false,
            listingId: 'L1',
            listingTitle: 'Mas des Oliviers',
          },
          bookedElsewhere: null,
        },
        {
          id: 'S2',
          place: { name: 'Arles', lat: 43.677, lng: 4.63 },
          checkIn: '2027-07-13',
          checkOut: '2027-07-15',
          nights: 2,
          booking: null,
          bookedElsewhere: null,
        },
        {
          id: 'S3',
          place: { name: 'Marseille', lat: 43.296, lng: 5.37 },
          checkIn: '2027-07-15',
          checkOut: '2027-07-17',
          nights: 2,
          booking: null,
          bookedElsewhere: { name: 'Hôtel du Vieux-Port', address: '12 quai du Port, Marseille', reference: 'HVP-881' },
        },
      ],
      visits: [
        { id: 'V1', title: 'Arènes de Nîmes', kind: 'culture', day: '2027-07-11', time: '10:00', addedBy: 'me', place: { name: 'Nîmes', lat: 43.835, lng: 4.36 } }, // prettier-ignore
        { id: 'V2', title: 'Marché des Halles', kind: 'shopping', day: '2027-07-11', time: null, addedBy: 'me' },
        { id: 'V3', title: 'Musée Réattu', kind: 'culture', day: '2027-07-14', time: '15:00', addedBy: 'me', place: { name: 'Arles', lat: 43.678, lng: 4.627 } }, // prettier-ignore
      ],
    },
  };
  const now = () => ({
    trip: { id: 'T1' },
    today: w.today,
    localTime: w.localTime ?? '18:20',
    timeZone: 'Europe/Paris',
    phase: w.phase || 'before',
    stage: w.phase === 'during' ? { id: 'S1' } : null,
    nextStage: { id: w.nextStageId ?? 'S1' },
    leaving: null,
    visits: [],
    weather: w.weather || null,
    weatherMissing: w.weather ? null : 'TourismNotConfigured',
    problems: w.problems ?? [{ kind: 'stageNotBooked', stageId: 'S2', place: 'Arles', day: '2027-07-13' }],
  });
  w.answer = (method, url, body) => {
    const u = new URL(url);
    const path = u.pathname.slice(new URL(API).pathname.length);
    const query = u.searchParams;
    const json = (status, data) => ({ status, data });
    const accept = (result = {}) => {
      const id = 'op-' + Object.keys(w.operations).length;
      w.operations[id] = { status: 'SUCCESS', result };
      return json(202, { operationId: id });
    };
    let m;
    if (signedOut) return json(401, { error: 'Unauthorized', message: 'sign in' });
    if (method === 'GET' && (m = path.match(/^\/operations\/(.+)$/)))
      return json(200, w.operations[m[1]] || { status: 'PENDING' });
    if (path === '/accounts/me') return json(200, { id: 'me', email: 'me@example.com', roles: ['traveller'] });
    if (path === '/conversations/unread') return json(200, { total: 2 });
    if (path === '/accounts/me/notifications') return json(200, { unread: 0, notifications: [] });
    if (path === '/trips/mine')
      return json(
        200,
        trips
          ? [
              { id: 'T0', name: 'Bretagne', from: '2027-04-01', to: '2027-04-05', stages: 1, visits: 0, members: 1 },
              { id: 'T1', name: w.trip.name, from: w.trip.from, to: w.trip.to, stages: 3, visits: 1, members: 2 },
              { id: 'T2', name: 'Lisbonne', from: '2027-10-01', to: '2027-10-06', stages: 1, visits: 0, members: 1 },
            ]
          : w.made
            ? [{ id: 'T1', name: w.trip.name, from: w.trip.from, to: w.trip.to, stages: 3, visits: 1, members: 2 }]
            : [],
      );
    if (method === 'GET' && path === '/agenda') {
      // A read, not something sent: kept apart, so that « nothing sent » still says nothing was changed.
      w.agendaAsked = query.toString();
      return json(200, { items: w.entries ?? [], trips: [] });
    }
    if (method === 'GET' && path === '/activities') {
      w.sent.push({ path, query: query.toString() });
      return json(200, {
        source: SOURCE,
        events: [
          { id: 'A1', title: 'Concert sur le port', summary: 'Un concert de jazz au coucher du soleil, sur le quai, avec les musiciens du conservatoire. '.repeat(6).trim(), kind: 'activity', day: query.get('from'), time: '19:00', distanceKm: 0.6, place: { name: 'Vieux-Port', lat: 46.155, lng: -1.152 } }, // prettier-ignore
        ],
        sights: [
          { id: 'A2', title: 'Aquarium', kind: 'culture', day: query.get('from'), openDays: [{ day: query.get('from'), opens: '09:00', closes: '20:00' }], distanceKm: 0.8 }, // prettier-ignore
        ],
      });
    }
    if (method === 'POST' && path === '/agenda/entries') {
      w.sent.push({ path, body });
      return accept({ id: 'AE1' });
    }
    if (method === 'POST' && path.startsWith('/agenda/activities/')) {
      w.sent.push({ path });
      return accept({ id: 'A2' });
    }
    if (method === 'POST' && path === '/trips') {
      w.sent.push({ path, body });
      w.made = true;
      return accept({ id: 'T1' });
    }
    if (path === '/trips/T1') return json(200, w.trip);
    // The guide of an entry of one's own calendar (ADR 243), read and walked as a visit's.
    const entryGuide = /^\/agenda\/entries\/([^/]+)\/guide(?:\/(start|complete-step|reset))?$/.exec(path);
    if (entryGuide) {
      const guide = w.entryGuides?.[entryGuide[1]];
      if (method === 'GET') return guide ? json(200, guide) : json(404, { error: 'NotFound' });
      w.sent.push({ path, body });
      if (entryGuide[2] === 'complete-step') {
        const done = [...guide.progress.completedStepIds, body.stepId];
        guide.progress = { currentStepId: null, completedStepIds: done, completedSteps: done.length };
      }
      return accept({ id: entryGuide[1] });
    }
    // A visit's guide, all of it, read when its bubble opens (ADR 238).
    const guided = /^\/trips\/T1\/visits\/([^/]+)\/guide$/.exec(path);
    if (guided && method === 'GET') {
      const guide = w.guides?.[guided[1]];
      return guide ? json(200, guide) : json(404, { error: 'NotFound' });
    }
    // The reader's own progress in it (ADR 239): started at the first step not finished; a step finished moves them to the next.
    const started = /^\/trips\/T1\/visits\/([^/]+)\/guide\/start$/.exec(path);
    if (started && method === 'POST') {
      w.sent.push({ path, body });
      const guide = w.guides[started[1]];
      const next = guide.steps.find(s => !guide.progress.completedStepIds.includes(s.id));
      guide.progress = { ...guide.progress, currentStepId: next ? next.id : null };
      return accept({ id: started[1] });
    }
    const walked = /^\/trips\/T1\/visits\/([^/]+)\/guide\/complete-step$/.exec(path);
    if (walked && method === 'POST') {
      w.sent.push({ path, body });
      const guide = w.guides[walked[1]];
      const done = [...guide.progress.completedStepIds, body.stepId];
      const next = guide.steps.find(s => !done.includes(s.id));
      guide.progress = { currentStepId: next ? next.id : null, completedStepIds: done, completedSteps: done.length };
      return accept({ id: walked[1] });
    }
    // The guides others shared of the card a visit was kept from (ADR 242), taken, rated and left.
    const offered = /^\/trips\/T1\/visits\/([^/]+)\/shared-guides$/.exec(path);
    if (offered && method === 'GET') return json(200, w.shared?.[offered[1]] ?? []);
    const shared = /^\/trips\/T1\/visits\/([^/]+)\/guide\/(take|rate|leave|share|unshare)$/.exec(path);
    if (shared && method === 'POST') {
      w.sent.push({ path, body });
      const [, visitId, what] = shared;
      const visit = w.trip.visits.find(v => v.id === visitId);
      if (what === 'take') {
        const card = w.shared[visitId].find(g => g.guideId === body.guideId);
        visit.guide = { guideId: card.guideId, language: card.language, title: card.title, steps: card.steps, minutes: card.minutes, version: 1 }; // prettier-ignore
        w.guides = { ...w.guides, [visitId]: w.sharedGuide(card) };
      }
      if (what === 'rate') {
        const guide = w.guides[visitId];
        guide.myStars = body.stars;
        guide.rating = { average: body.stars, count: 1 };
      }
      if (what === 'leave') {
        visit.guide = null;
        delete w.guides[visitId];
      }
      return accept({ id: visitId });
    }
    if (path.match(/^\/trips\/T[02]$/))
      return json(200, { ...w.trip, id: path.slice(7), name: path.endsWith('2') ? 'Lisbonne' : 'Bretagne', stages: [], visits: [] }); // prettier-ignore
    if (path.match(/^\/trips\/T[012]\/now$/)) return json(200, { ...now(), trip: { id: path.split('/')[2] } });
    if (path === '/trips/T1/calendar-link') return json(200, { url: '/v1/trips/T1/calendar.ics?key=k' });
    if (method === 'POST' && path === '/trips/T1/visits') {
      w.sent.push({ path, body });
      w.trip.visits.push(...body.visits.map((v, i) => ({ ...v, id: `VN${i}`, addedBy: 'me' })));
      return accept({ ids: ['VN0'] });
    }
    if (path === '/trips/T1/stages/S1/events')
      return json(200, {
        source: SOURCE,
        events: [
          {
            id: 'E1',
            title: 'Marché nocturne des Halles',
            summary: 'Producteurs et musique.',
            kind: 'shopping',
            day: '2027-07-12',
            time: '19:00',
            endTime: '23:00',
            days: ['2027-07-12'],
            place: { name: 'Nîmes', lat: 43.84, lng: 4.36 },
            distanceKm: 0.6,
            url: 'https://halles.example/marche',
          },
          {
            id: 'E2',
            title: 'Arènes de Nîmes',
            summary: 'Visite guidée.',
            kind: 'culture',
            day: '2027-07-11',
            time: '10:00',
            endTime: null,
            days: ['2027-07-11'],
            place: { name: 'Nîmes', lat: 43.835, lng: 4.36 },
            distanceKm: 0.3,
            url: null,
          },
        ],
      });
    if (path === '/trips/T1/stages/S1/sights')
      return json(200, {
        source: SOURCE,
        sights: [
          {
            id: 'M1',
            title: 'Maison Carrée',
            summary: w.longSummary ?? 'Un temple romain.',
            kind: 'culture',
            place: { name: 'Nîmes', lat: 43.838, lng: 4.356 },
            distanceKm: 0.4,
            hoursKnown: true,
            openDays: [{ day: '2027-07-10', opens: '09:30', closes: '18:30' }],
            day: '2027-07-10',
            url: null,
          },
          {
            id: 'R1',
            title: 'Le Bistrot du Jardin',
            summary: 'Cuisine du marché.',
            kind: 'meal',
            place: { name: 'Nîmes', lat: 43.84, lng: 4.35 },
            distanceKm: 1.2,
            hoursKnown: false,
            openDays: [],
            day: '2027-07-10',
            url: null,
          },
        ],
      });
    if (path.match(/^\/trips\/T1\/stages\/S[23]\/(events|sights)$/))
      return json(200, { source: SOURCE, events: [], sights: [] });
    if (path === '/travel-legs')
      return json(200, {
        legs: [{ distanceKm: 31.4, minutes: 34, mode: 'driving', source: 'osrm', estimated: false }],
      });
    if (path === '/bookings/mine')
      return json(200, [
        {
          id: 'B1',
          listingId: 'L1',
          travellerId: 'me',
          hostId: 'h1',
          checkIn: '2027-07-10',
          checkOut: '2027-07-13',
          guests: 2,
          total: 42000,
          currency: 'EUR',
          status: 'confirmed',
          stay: 'upcoming',
          paidAt: null,
          payment: { status: 'due', amount: 42000, dueBy: '2027-07-09T20:00:00.000Z' },
          houseRules: { pets: false, smoking: false, events: false, checkInFrom: '16:00', checkOutBefore: '11:00' },
        },
      ]);
    if (path === '/bookings/B1/arrival-instructions')
      return json(200, {
        arrivesAt: '2027-07-10T14:00:00.000Z',
        timeZone: 'Europe/Paris',
        instructions: 'La boîte à clés est à gauche du portail.\nCode : 4821.',
        localTips: 'Le boulanger ouvre à 7 h.',
        confirmable: false,
      });
    if (path === '/conversations/mine' && !w.conversations) return json(200, []);
    if (path === '/conversations/mine')
      return json(200, [
        { id: 'C1', listingId: 'L1', travellerId: 'me', hostId: 'h1', lastMessageAt: '2027-07-09T09:00:00.000Z', unread: 2 }, // prettier-ignore
        { id: 'C2', listingId: 'L9', travellerId: 'me', hostId: 'h9', lastMessageAt: '2027-06-01T09:00:00.000Z', unread: 0 }, // prettier-ignore
      ]);
    if (path === '/listings/L1')
      return json(200, {
        id: 'L1',
        title: 'Mas des Oliviers',
        city: 'Nîmes',
        location: { latitude: 43.83, longitude: 4.37, withinMetres: 100 },
      });
    if (path === '/accounts/me/passport') return json(200, { stamps: [{ id: 'x' }, { id: 'y' }, { id: 'z' }] });
    if (method === 'PUT' && (m = /^\/trips\/T1\/visits\/([^/]+)\/done$/.exec(path))) {
      w.sent.push({ path, body });
      const visit = w.trip.visits.find(v => v.id === m[1]);
      if (visit) visit.done = body.done;
      return accept({ id: m[1] });
    }
    if (method === 'PUT' && (m = /^\/trips\/T1\/visits\/([^/]+)\/reminder$/.exec(path))) {
      w.sent.push({ path, body });
      const visit = w.trip.visits.find(v => v.id === m[1]);
      if (visit) visit.reminder = body.minutes;
      return accept({ id: m[1], minutes: body.minutes });
    }
    if ((method === 'DELETE' || method === 'PATCH') && (m = /^\/trips\/T1\/visits\/([^/]+)$/.exec(path))) {
      w.sent.push({ method, path, body });
      if (method === 'DELETE') w.trip.visits = w.trip.visits.filter(v => v.id !== m[1]);
      else Object.assign(w.trip.visits.find(v => v.id === m[1]) ?? {}, body);
      return accept({ id: m[1] });
    }
    return json(404, { message: 'Not found' });
  };
  return w;
}

/** Holds a step's round down long enough to mark it done, or not done again. */
async function holdDown(page, selector) {
  const box = await page.locator(selector).boundingBox();
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
}

const PHONE = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 };
const DESKTOP = { viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 };

/** The voice's pieces told to the end, one after the other: each ends, and the next comes after its pause, until none does. */
async function tell(page) {
  for (;;) {
    const before = await page.evaluate(() => window.__said.length);
    await page.evaluate(() => window.__last.onend());
    try {
      await page.waitForFunction(n => window.__said.length > n, before, { timeout: 1500 });
    } catch {
      return;
    }
  }
}

/** The first request the page sent that matches, once it has reached the mocked server (within 3 seconds). */
async function sentOnce(w, matches) {
  for (let waited = 0; waited < 3000; waited += 50) {
    const found = w.sent.find(matches);
    if (found) return found;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('the request was never sent');
}

async function open(path, { w = world(), colorScheme = 'light', device = DESKTOP, signedIn = true } = {}) {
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
      const { status, data } = w.answer(request.method(), url, body);
      return route.fulfill({
        status,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(data),
      });
    }
    if (/fonts\.(googleapis|gstatic)\.com/.test(url))
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<title>mocked</title>' });
  });
  await context.addInitScript(signedIn => {
    if (signedIn && location.protocol === 'http:') localStorage.setItem('akoste.token', 'a-token');
  }, signedIn);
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

const text = async (page, selector) => (await page.textContent(selector)).replace(/\s+/g, ' ').trim();

const LANGS = [
  {
    prefix: '',
    lang: 'fr',
    t: {
      h1: 'Mon voyage',
      countdown: 'Demain, on part !', // as text() reads it: its narrow space a space
      toPay: 'À payer avant le',
      none: 'Pas encore de logement',
      elsewhere: 'Réservé ailleurs',
      due: 'Payer Mas des Oliviers',
      amount: '420,00',
      lapse: 'la réservation tombe',
      instructions: 'Code : 4821.',
      arrive: 'à partir de 16:00',
      leg: 'jusqu’à Nîmes',
      km: '31 km',
      kept: 'Dans le voyage',
      add: '+ Ajouter au voyage',
      todo: 'Avant de partir',
      unread: '2 messages non lus',
      total: '420,00',
      commission: 'Akoste ne prend aucune commission',
      stamps: '3 tampons',
      tabs: ['Aujourd’hui · 3 à faire', 'Voyage', 'Souvenirs', 'Messages · 2'],
      memories: { kept: 'Gardés sur ce téléphone', removeOf: 'Retirer ce souvenir (une photo, Arènes de Nîmes)' },
      noTrip: 'Aucun voyage en cours ni à venir',
      sightsAround: 'À visiter autour de vous',
      planOutings: 'Trouver quoi faire à Nîmes',
      noMatch: 'Ajouter « Pique-nique au Pont du Gard » vous-même',
      stays: 'Voir les logements',
      linkHint: 'Akoste n’ouvre jamais cette page',
      added: 'Ajouté au voyage',
    },
  },
  {
    prefix: '/en',
    lang: 'en',
    t: {
      h1: 'My trip',
      countdown: 'Tomorrow we’re off!',
      toPay: 'To pay before',
      none: 'Nowhere to sleep yet',
      elsewhere: 'Booked elsewhere',
      due: 'Pay for Mas des Oliviers',
      amount: '420.00',
      lapse: 'the booking lapses',
      instructions: 'Code : 4821.',
      arrive: 'from 16:00',
      leg: 'to Nîmes',
      km: '31 km',
      kept: 'In the trip',
      add: '+ Add to the trip',
      todo: 'Before you leave',
      unread: '2 unread messages',
      total: '420.00',
      commission: 'Akoste takes no commission',
      stamps: '3 stamps',
      tabs: ['Today · 3 to do', 'Trip', 'Memories', 'Messages · 2'],
      memories: { kept: 'Kept on this phone', removeOf: 'Remove this memory (a photo, Arènes de Nîmes)' },
      noTrip: 'No trip under way or to come',
      sightsAround: 'To visit around you',
      planOutings: 'Find things to do in Nîmes',
      noMatch: 'Add “Pique-nique au Pont du Gard” yourself',
      stays: 'See the places',
      linkHint: 'Akoste never opens that page',
      added: 'Added to the trip',
    },
  },
];

for (const { prefix, lang, t } of LANGS) {
  for (const colorScheme of ['light', 'dark']) {
    test(`today (${lang}, ${colorScheme}): the next trip, what is due first, the arrival, the things to do, the side`, async () => {
      const { page, context, errors, w } = await open(`${prefix}/today/`, { colorScheme });
      try {
        await page.waitForSelector('#hero .tt-stage');
        await page.waitForSelector('#outings .tt-thing');
        await page.waitForSelector('#arrival[data-booking="B1"] [data-instructions="read"]');
        assert.equal(await page.getAttribute('html', 'lang'), lang);
        assert.equal(await page.textContent('h1'), t.h1);
        // One trip, the next one, its countdown on Akoste's day; the others a discreet icon away, in the corner of its card.
        assert.equal(await page.locator('#trip-switch').count(), 0);
        // The gear in the card's corner opens the trip's own page, to change it.
        assert.equal(await page.getAttribute('#hero .tt-others', 'href'), '../trips/#T1');
        // Its dates, each touched, open their calendar.
        assert.deepEqual(await page.locator('#hero [data-action^="pick-"]').count(), 2);
        // The ≡ centred on the eyebrow's first line.
        const [icon, eyebrowTop, lineHeight] = await page.evaluate(() => {
          const r = document.querySelector('#hero .tt-others').getBoundingClientRect();
          const e = document.querySelector('#hero .tt-eyebrow');
          return [r.top + r.height / 2, e.getBoundingClientRect().top, parseFloat(getComputedStyle(e).lineHeight)];
        });
        assert.ok(Math.abs(icon - (eyebrowTop + lineHeight / 2)) <= 2, `${icon} vs ${eyebrowTop + lineHeight / 2}`);
        // At the end of the day's part: the trip after this one, to prepare.
        assert.ok((await text(page, '#next-trip')).includes('Lisbonne'));
        assert.equal(await page.getAttribute('a#next-trip', 'href'), '../trips/#T2');
        assert.ok((await text(page, '.tt-eyebrow')).startsWith(t.countdown));
        // A trip still to come is prepared from its card.
        assert.match(await text(page, '#hero .tt-open'), /^(Préparer le voyage|Plan the trip)$/);
        assert.equal(await page.textContent('#hero-name'), 'Provence en famille');
        const stages = await page.$$eval('#hero .tt-stage', lis => lis.map(li => [li.dataset.stage, li.dataset.state, li.textContent])); // prettier-ignore
        assert.deepEqual(
          stages.map(([id, state]) => `${id}:${state}`),
          ['S1:toPay', 'S2:none', 'S3:elsewhere'],
        );
        assert.ok(stages[0][2].includes(t.toPay), stages[0][2]);
        assert.ok(stages[1][2].includes(t.none));
        assert.ok(stages[2][2].includes(t.elsewhere) && stages[2][2].includes('Hôtel du Vieux-Port'));
        assert.equal(
          await page.getAttribute('#hero .tt-stage[data-stage="S2"] .tt-stage-find', 'href'),
          '../search/?city=Arles&checkIn=2027-07-13&checkOut=2027-07-15',
        );
        // Before the trip, the next journey is the one to its first stage, from wherever the traveller is.
        const leg = await text(page, '[data-leg="first"]');
        assert.ok(leg.includes(t.leg), leg);
        const route = await page.getAttribute('[data-leg="first"] a', 'href');
        assert.ok(route.includes('destination=') && !route.includes('origin='), route);
        // What is due first: the payment of the stay, its amount and its deadline, paid on the booking's page.
        const due = await text(page, '#due');
        assert.ok(due.includes(t.due) && due.includes(t.amount) && due.includes(t.lapse), due);
        assert.equal(await page.getAttribute('#due a', 'href'), '../bookings/#B1');
        // The arrival: the hours, the host's instructions (the day before), a word to the host, the house rules.
        const arrival = await text(page, '#arrival');
        assert.ok(arrival.includes(t.instructions) && arrival.includes(t.arrive), arrival);
        assert.equal(
          await page.getAttribute('#arrival a.pill-btn.primary', 'href'),
          '../messages/?listing=L1&booking=B1',
        );
        assert.ok(await page.$('#arrival details.tt-rules'));
        // The things to do at Nîmes: one already in the trip, the others added on their day in one gesture.
        assert.ok((await text(page, '#outings [data-thing="E2"]')).includes(t.kept));
        assert.ok(w.sent.length === 0);
        await page.click('#outings [data-thing="E1"] .tt-add');
        await page.waitForSelector('#outings [data-thing="E1"] .tt-kept');
        const sent = w.sent.find(x => x.path === '/trips/T1/visits');
        assert.equal(sent.body.visits[0].title, 'Marché nocturne des Halles');
        assert.equal(sent.body.visits[0].day, '2027-07-12');
        assert.equal(sent.body.visits[0].time, '19:00');
        assert.equal(sent.body.visits[0].kind, 'shopping');
        assert.equal(sent.body.visits[0].url, 'https://halles.example/marche');
        // No source line under the cards, no scroll bar under them: DATAtourisme is credited in the legal notice.
        assert.equal(await page.locator('#outings .tt-credit').count(), 0);
        assert.equal(await page.$eval('#outings .tt-things', el => getComputedStyle(el).scrollbarWidth), 'none');
        // The side: what is left to do, the unread conversations, the budget, the passport.
        assert.ok((await text(page, '#todo h2')).includes(t.todo));
        assert.deepEqual(await page.$$eval('#todo li', lis => lis.map(li => li.dataset.todo)), [
          'pay',
          'sleep',
          'messages',
        ]);
        assert.deepEqual(await page.$$eval('#messages li', lis => lis.map(li => li.dataset.conversation)), ['C1']);
        assert.ok((await text(page, '#messages li')).includes('Mas des Oliviers'));
        assert.ok((await text(page, '#messages li')).includes(t.unread));
        const budget = await text(page, '#budget');
        assert.ok(budget.includes(t.total) && budget.includes(t.commission), budget);
        assert.ok((await text(page, '#passport')).includes(t.stamps));
        // The page is the traveller's first entry of the account menu, marked as the page.
        assert.equal(await page.getAttribute('#account-menu a[aria-current="page"]', 'href'), '../today/');
        assert.deepEqual(await axe(page), []);
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    });
  }

  test(`today (${lang}): « Ajouter au voyage » opens what Akoste found as cards, sends to the search for a stay, keeps a link`, async () => {
    const { page, context, errors, w } = await open(`${prefix}/today/`);
    try {
      await page.waitForSelector('#add .tt-tiles');
      // No field and no list: the stage, what to look for, and « Chercher ».
      assert.equal(await page.locator('#finder-q, #finder-results').count(), 0);
      // No « Chercher »: each round button acts at once; « Logements » is the search page at the stage's town and dates.
      assert.equal(await page.locator('#add .tt-search, #add [data-scope="all"]').count(), 0);
      assert.equal(
        await page.getAttribute('#add a.tt-tile[data-scope="stays"]', 'href'),
        '../search/?city=N%C3%AEmes&checkIn=2027-07-10&checkOut=2027-07-13',
      );
      // « Visites » opens the places to see, one card at a time, without the tables; « Restos », the tables only.
      for (const [scope, card, not] of [
        ['sights', 'M1', 'R1'],
        ['meals', 'R1', 'M1'],
      ]) {
        await page.click(`[data-scope="${scope}"]`);
        await page.waitForSelector(`.trip-deck-sheet[open] [data-card="${card}"]`);
        assert.equal(await page.locator(`.trip-deck-sheet[open] [data-card="${not}"]`).count(), 0, scope);
        await page.click('[data-action="deck-close"]');
        await page.waitForSelector('.trip-deck-sheet:not([open])', { state: 'attached' });
      }
      // A link found elsewhere, after « Lien »: kept with the name, the day and the time the traveller gives it, never opened.
      // No choice of stage: the one under way or the next; the « + » form still takes any day of the trip.
      assert.equal(await page.locator('#finder-stage').count(), 0);
      await page.click('[data-scope="link"]');
      await page.waitForSelector('#finder-write');
      assert.ok((await text(page, '#finder-write')).includes(t.linkHint));
      await page.fill('#finder-url', 'https://www.restaurant.example/la-table');
      await page.fill('#finder-name', 'La Table');
      assert.equal(await page.inputValue('#finder-day'), '2027-07-10');
      await page.selectOption('#finder-day', '2027-07-13');
      await page.fill('#finder-time', '12:30');
      await page.click('#finder-write button[type="submit"]');
      await page.waitForSelector('.tt-said:not(:empty)');
      assert.ok((await page.textContent('.tt-said')).includes(t.added));
      const sent = w.sent.filter(x => x.path === '/trips/T1/visits').at(-1);
      assert.equal(sent.body.visits[0].url, 'https://www.restaurant.example/la-table');
      assert.equal(sent.body.visits[0].title, 'La Table');
      assert.equal(sent.body.visits[0].day, '2027-07-13');
      assert.equal(sent.body.visits[0].time, '12:30');
      assert.deepEqual(await axe(page), []);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}, phone): a tab chosen below the fold, or a trip chosen by the address, starts at the top`, async () => {
    const { page, context, errors } = await open(`${prefix}/today/`, { device: PHONE });
    try {
      // The day's stops opened, so the page is taller than the phone.
      await page.click('#panel-today [data-stop="stay"]  .tt-step-head');
      await page.waitForSelector('#panel-today #arrival');
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      const row = page.locator('[role="tablist"]').first();
      assert.ok((await row.boundingBox()).y < 0, 'the tabs are scrolled out of sight');
      // A tab chosen while its row is out of sight (as a screen reader or a keyboard can): the row comes back under the bar.
      await page.locator('[role="tab"]').nth(2).dispatchEvent('click');
      await page.waitForFunction(() => {
        const top = document.querySelector('[role="tablist"]').getBoundingClientRect().top;
        const bar = document.querySelector('.bar').getBoundingClientRect().bottom;
        return top >= bar - 1 && top < innerHeight / 2;
      });
      // Another view named by the address (no element bears its name): the page's top.
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.evaluate(() => (location.hash = 'another-trip'));
      await page.waitForFunction(() => window.scrollY === 0);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}, phone): the calendar's two ways, one under the other across the card, each on one line`, async () => {
    const { page, context, errors } = await open(`${prefix}/today/`, { device: PHONE, colorScheme: 'dark' });
    try {
      await page.click('[data-tab="trip"]');
      await page.click('#panel-trip [data-action="calendar"]');
      await page.waitForSelector('#panel-trip [data-calendar="google"]');
      const boxes = await page.$$eval('#panel-trip [data-calendar-links] .pill-btn', els =>
        els.map(e => {
          const box = e.getBoundingClientRect();
          return {
            top: Math.round(box.top),
            left: Math.round(box.left),
            width: Math.round(box.width),
            height: Math.round(box.height),
          };
        }),
      );
      assert.equal(boxes.length, 2);
      const [webcal, google] = boxes;
      assert.ok(google.top >= webcal.top + webcal.height, JSON.stringify(boxes));
      assert.equal(webcal.left, google.left);
      assert.equal(webcal.width, google.width);
      for (const b of boxes) assert.ok(b.height <= 56, `one line, not ${b.height}px`);
      if (process.env.SCREENSHOTS)
        await page
          .locator('#panel-trip .tt-hero-actions')
          .screenshot({ path: `${process.env.SCREENSHOTS}/today-${lang}-calendar-links.png` });
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}, phone): four tabs, each short; the magnifier opens the finder in a sheet`, async () => {
    const { page, context, errors } = await open(`${prefix}/today/`, { device: PHONE });
    try {
      // Before the trip, the traveller is not at the stage yet: not « Flâner à … » but what to find there for the trip to come, a
      // yellow stop (the owner, 1 January 2027); touched, the search of what to do at the stage, in its sheet.
      const stop = page.locator('#panel-today [data-stop="outings"]');
      assert.ok((await stop.locator('.tt-step-head').textContent()).includes(t.planOutings), await stop.textContent());
      assert.equal(
        await stop.locator('.tt-step-dot').evaluate(d => getComputedStyle(d).backgroundColor),
        'rgb(255, 211, 77)',
      );
      // It comes right after what is to prepare (where to sleep), before anything of the day (the owner, 1 January 2027).
      const order = await page.locator('#panel-today [data-stop]').evaluateAll(all => all.map(e => e.dataset.stop));
      const outings = order.indexOf('outings');
      const tasks = order.filter(id => id === 'due' || id.startsWith('task:'));
      assert.ok(tasks.length > 0, order.join(' '));
      assert.equal(outings, Math.max(...tasks.map(id => order.indexOf(id))) + 1, order.join(' '));
      await page.click('#panel-today [data-stop="outings"] .tt-step-head');
      await page.waitForSelector('#finder-sheet[open] .tt-tiles');
      assert.equal(await page.getAttribute('#finder-sheet .tt-tiles', 'data-stage'), 'S1');
      assert.equal(await page.locator('#panel-today #outings').count(), 0);
      await page.click('#finder-sheet .tt-sheet-close');
      await page.waitForSelector('#finder-sheet:not([open])', { state: 'attached' });
      // Each tab an icon named by its whole label; only the one shown says its name beside it, a count a badge.
      assert.deepEqual(await page.$$eval('[role="tab"]', tabs => tabs.map(b => b.getAttribute('aria-label'))), t.tabs);
      assert.deepEqual(await page.$$eval('[role="tab"] .tt-tab-name', names => names.map(n => n.checkVisibility())), [
        true,
        false,
        false,
        false,
      ]);
      assert.deepEqual(await page.$$eval('[role="tab"] .tt-tab-count', counts => counts.map(c => c.textContent)), [
        '3',
        '2',
      ]);
      assert.equal(await page.$('#add'), null, 'no open finder on a phone');
      // How far down the part shown ends, the page's header, title and tabs counted (the site's footer is the site's).
      const height = async () =>
        page.evaluate(() =>
          Math.round(document.querySelector('.tt-panel:not([hidden])').getBoundingClientRect().bottom + scrollY),
        );
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(width <= 375, `nothing wider than the phone (${width}px)`);
      // Each part a screen or two (812px each): the first holds what is due, the arrival and the things to do.
      assert.ok((await height()) <= 812 * 2, `today: ${await height()}px`);
      // The trip card's stages fade at the card's edge, as the things to do do; the gear opens the trip's own page.
      const fade = await page.$eval(
        '#panel-today .tt-chips',
        e => getComputedStyle(e).maskImage || getComputedStyle(e).webkitMaskImage,
      );
      assert.match(fade, /gradient/);
      assert.equal(await page.getAttribute('#panel-today .tt-others', 'href'), '../trips/#T1');
      for (const [tab, panel] of [
        ['trip', '#panel-trip #hero .tt-stage'],
        ['memories', '#panel-memories #memories'],
        ['messages', '#panel-messages #messages li'],
      ]) {
        await page.click(`[data-tab="${tab}"]`);
        if (tab === 'trip') {
          // As an app: the page ends with its last card, just above the shortcuts, with no margin left below it.
          await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
          const gap = await page.evaluate(() => {
            const cards = [...document.querySelectorAll('#panel-trip > *')].filter(
              e => e.getBoundingClientRect().height,
            );
            return (
              document.querySelector('.tabbar').getBoundingClientRect().top -
              cards.at(-1).getBoundingClientRect().bottom
            );
          });
          assert.ok(gap < 110, `the room left under the last card (${Math.round(gap)}px)`);
          await page.evaluate(() => window.scrollTo(0, 0));
        }
        await page.waitForSelector(panel);
        assert.equal(await page.getAttribute(`[data-tab="${tab}"]`, 'aria-selected'), 'true');
        assert.ok((await height()) <= 812 * 2, `${tab}: ${await height()}px`);
      }
      // ← → move between the tabs.
      await page.focus('[data-tab="messages"]');
      await page.keyboard.press('ArrowRight');
      assert.equal(await page.getAttribute('[data-tab="today"]', 'aria-selected'), 'true');
      // The magnifier, above the shortcuts, opens the sheet.
      const fab = await page.locator('.tt-fab').boundingBox();
      const bar = await page.locator('.tabbar').boundingBox();
      assert.ok(fab.y + fab.height <= bar.y, 'the magnifier is above the shortcuts');
      assert.ok(fab.width >= 44 && fab.height >= 44);
      await page.click('.tt-fab');
      await page.waitForSelector('#finder-sheet[open] .tt-tiles');
      // No two names of the round buttons overlap.
      const boxes = await page.$$eval('#finder-sheet .tt-tile', els =>
        els.map(e => e.getBoundingClientRect()).map(r => [r.left, r.right]),
      );
      for (let k = 1; k < boxes.length; k++) assert.ok(boxes[k][0] >= boxes[k - 1][1] - 0.5, JSON.stringify(boxes));
      // The sheet takes the focus: a phone's keyboard stays down.
      await page.waitForFunction(() => document.activeElement?.id === 'finder-sheet', null, { timeout: 2000 });
      assert.deepEqual(await axe(page), []);
      await page.keyboard.press('Escape');
      await page.waitForSelector('#finder-sheet:not([open])', { state: 'attached' });
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}, phone): « Souvenirs » keeps the trip's photos and notes on the phone, sorted by day and visit`, async () => {
    // The French run in the dark scheme, the English one in the light: the note's fields are drawn in both.
    const colorScheme = lang === 'fr' ? 'dark' : 'light';
    const { page, context, errors, w } = await open(`${prefix}/today/`, { device: PHONE, colorScheme });
    try {
      // No « À faire » tab any more: the tasks are the head of the day's thread (ADR 244).
      assert.equal(await page.locator('[data-tab="todo"]').count(), 0);
      await page.click('[data-tab="memories"]');
      await page.waitForSelector('#panel-memories #memories');
      assert.ok((await text(page, '#memories')).includes(t.memories.kept));
      // Two photos from the gallery: one taken at the arena (its point), one in Arles far from any point, at the museum's hour.
      const arena = await jpegWithExif({ when: '2027:07:11 10:40:00', lat: 43.8349, lng: 4.3598 });
      const museum = await jpegWithExif(
        { when: '2027:07:14 15:20:00', lat: 48.85, lng: 2.35 },
        { r: 200, g: 90, b: 40 },
      );
      await page.setInputFiles('[data-action="memory-photos"]', [
        { name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer: arena },
        { name: 'IMG_0002.jpg', mimeType: 'image/jpeg', buffer: museum },
      ]);
      await page.waitForSelector('#memories .tm-photo >> nth=1');
      const sorted = () =>
        page.$$eval('#memories .tm-day', days =>
          days.map(d => [
            d.dataset.day,
            [...d.querySelectorAll('.tm-item')].map(
              i => `${i.className.includes('tm-photo') ? 'photo' : 'note'}:${i.dataset.visit}`,
            ),
          ]),
        );
      assert.deepEqual(await sorted(), [
        ['2027-07-11', ['photo:V1']],
        ['2027-07-14', ['photo:V3']],
      ]);
      assert.ok((await text(page, '#memories [data-visit="V1"] .tm-where')).includes('Arènes de Nîmes'));
      // The picture is drawn from the phone's own copy.
      await page.waitForFunction(() =>
        [...document.querySelectorAll('#memories .tm-photo img')].every(i => i.complete && i.naturalWidth > 0),
      );
      // A note of the 14th, at the museum.
      await page.click('[data-action="memory-note"]');
      await page.fill('.tm-note-form textarea', 'Les Alyscamps au soleil couchant.');
      // Any day can be chosen, even one out of the trip, from the calendar: it then stands as a chip of its own, chosen.
      await page.click('[data-action="memory-other-day"]');
      await page.fill('.tm-note-form input[name="otherDay"]', '2027-08-02');
      assert.equal(await page.isChecked('.tm-note-form input[name="day"][value="2027-08-02"]'), true);
      await page.check('.tm-note-form input[name="day"][value="2027-07-14"]');
      await page.check('.tm-note-form input[name="visit"][value="V3"]');
      // Its field takes the page's colours and corners, not the browser's grey box; the day and the visit are chips in the page,
      // the chosen ones filled, one line high, no menu the phone would draw.
      const pageBackground = colorScheme === 'dark' ? 'rgb(11, 36, 51)' : 'rgb(243, 239, 230)';
      assert.deepEqual(
        await page.$eval('.tm-note-form textarea', e => [
          getComputedStyle(e).borderTopLeftRadius,
          getComputedStyle(e).backgroundColor,
        ]),
        ['12px', pageBackground],
      );
      assert.equal(await page.locator('.tm-note-form select').count(), 0);
      const chips = await page.$$eval('.tm-chip input:checked + span', els =>
        els.map(e => [getComputedStyle(e).backgroundColor, Math.round(e.getBoundingClientRect().height)]),
      );
      assert.equal(chips.length, 2);
      for (const [background, height] of chips) {
        assert.notEqual(background, pageBackground);
        assert.ok(height <= 44, `a chip one line high, not ${height}px`);
      }
      if (process.env.SCREENSHOTS)
        await page.locator('.tm-note-form').screenshot({
          path: `${process.env.SCREENSHOTS}/today-${lang}-memory-note-${colorScheme}.png`,
        });
      await page.click('[data-action="memory-save"]');
      await page.waitForSelector('#memories .tm-note');
      assert.deepEqual((await sorted())[1], ['2027-07-14', ['photo:V3', 'note:V3']]);
      // Sorted by stage (Nîmes, then Arles, whose nights hold the 14th), then by visit, each visit titled with its day.
      const groups = () =>
        page.$$eval('#memories .tm-day', all => all.map(g => [g.dataset.group, g.querySelectorAll('.tm-item').length]));
      await page.click('#memories [data-by="stage"]');
      assert.deepEqual(await groups(), [
        ['S1', 1],
        ['S2', 2],
      ]);
      assert.equal(await page.textContent('#memories [data-group="S2"] h3'), 'Arles');
      await page.click('#memories [data-by="visit"]');
      assert.deepEqual(await groups(), [
        ['V1', 1],
        ['V3', 2],
      ]);
      assert.ok((await page.textContent('#memories [data-group="V3"] h3')).startsWith('Musée Réattu'));
      await page.click('#memories [data-by="day"]');
      // Nothing was sent: the memories stay on the phone.
      assert.equal(w.sent.filter(x => /memor/.test(x.path)).length, 0);
      assert.ok(
        await page
          .locator('#memories .tm-photo')
          .first()
          .evaluate(e => e.getBoundingClientRect().right <= 375),
      );
      if (process.env.SCREENSHOTS)
        await page.screenshot({ path: `${process.env.SCREENSHOTS}/today-memories-${lang}.png` });
      // Still there once the page is opened again; one removed is gone.
      await page.reload();
      await page.click('[data-tab="memories"]');
      await page.waitForSelector('#memories .tm-note');
      assert.equal(await page.locator('#memories .tm-item').count(), 3);
      await page.click(`#memories [aria-label="${t.memories.removeOf}"]`);
      await page.waitForFunction(() => document.querySelectorAll('#memories .tm-item').length === 2);
      assert.deepEqual(await sorted(), [['2027-07-14', ['photo:V3', 'note:V3']]]);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): on the trip's last day, what to do in town comes before the way back`, async () => {
    const w = world();
    w.today = '2027-07-17';
    w.phase = 'during';
    w.localTime = '09:00';
    const { page, context, errors } = await open(`${prefix}/today/`, { w, device: PHONE });
    try {
      await page.waitForSelector('#panel-today [data-stop="journey:back"]');
      await page.waitForSelector('#panel-today [data-stop="outings"]');
      const stops = await page.$$eval('#panel-today #program [data-stop]', lis => lis.map(li => li.dataset.stop));
      assert.ok(stops.indexOf('outings') < stops.indexOf('journey:back'), stops.join(', '));
      // The trip's review ends the line on its last day (the storm trip-review): touched, the stars to give.
      assert.equal(stops.at(-1), 'review', stops.join(', '));
      await page.click('#panel-today [data-stop="review"] .tt-step-head');
      await page.waitForSelector('#panel-today #trip-review [data-star="5"]');
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}, phone): « Ajouter au voyage » opens the stage's outings one card at a time, and a card kept is a visit`, async () => {
    const { page, context, errors, w } = await open(`${prefix}/today/`, { device: PHONE });
    try {
      await page.waitForSelector('#panel-today [data-stop="outings"]');
      await page.click('.tt-fab');
      // « Sorties » opens the outings, one card at a time.
      await page.click('#finder-sheet [data-scope="events"]');
      // The finder's sheet gives way to the cards' window, on its first card.
      await page.waitForSelector('.trip-deck-sheet[open] .deck-card');
      assert.equal(await page.locator('#finder-sheet[open]').count(), 0);
      // Its cross is at the top right of the card, and the card's chips keep clear of it.
      const cross = await page.locator('.trip-deck-sheet[open] [data-action="deck-close"]').boundingBox();
      const chips = await page.locator('.trip-deck-sheet[open] .deck-card .deck-top').boundingBox();
      assert.ok(cross.x + cross.width > 330 && chips.x + chips.width <= cross.x, JSON.stringify([cross, chips]));
      await page.click('[data-action="deck-keep"]');
      await page.waitForFunction(
        () => document.querySelector('[data-deck-count]') || document.querySelector('[data-deck-end]'),
      );
      const kept = w.sent.filter(x => x.path === '/trips/T1/visits').at(-1);
      assert.ok(kept, 'the card kept was sent as a visit');
      await page.click('[data-action="deck-close"]');
      await page.waitForSelector('.trip-deck-sheet:not([open])', { state: 'attached' });
      // With no card to show, what the window says starts under the round back button, not beneath it: the window as it is once
      // the last card is decided, its text in the card's place.
      await page.click('.tt-fab');
      await page.click('#finder-sheet [data-scope="sights"]');
      await page.waitForSelector('.trip-deck-sheet[open] .deck-card');
      await page.evaluate(() => {
        const deck = document.querySelector('.trip-deck-sheet[open] .trip-deck');
        for (const el of deck.querySelectorAll(':scope > :not(.deck-head)')) el.remove();
        deck.insertAdjacentHTML(
          'beforeend',
          '<p class="muted" data-deck-end>Rien de prévu autour de Nîmes ces jours-là.</p>',
        );
      });
      const back = await page.locator('.trip-deck-sheet[open] .deck-back').boundingBox();
      const said = await page.locator('.trip-deck-sheet[open] [data-deck-end]').boundingBox();
      assert.ok(said.y >= back.y + back.height, `the text (${said.y}) under the back button (${back.y + back.height})`);
      await page.click('[data-action="deck-close"]');
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): before the trip, the first journey starts from the traveller's own starting city`, async () => {
    const w = world();
    w.trip.members[0].startPlace = { name: 'Rennes', lat: 48.11, lng: -1.68 };
    w.trip.members[0].startMode = 'train';
    w.trip.members[0].startTime = '07:45';
    const { page, context, errors } = await open(`${prefix}/today/`, { w });
    try {
      await page.waitForSelector('[data-leg="first"]');
      assert.match(
        await text(page, '[data-leg="first"]'),
        lang === 'fr' ? /de Rennes à Nîmes/ : /from Rennes to Nîmes/,
      );
      assert.match(await text(page, '[data-leg="first"]'), /Train · (départ à|leaving at) 07:45/);
      assert.match(await page.getAttribute('[data-leg="first"] a', 'href'), /origin=48\.11%2C-1\.68&destination=/);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): an arrival still to come is something to prepare, yellow, with its day`, async () => {
    const w = world();
    w.today = '2027-07-14';
    w.phase = 'during';
    w.localTime = '10:02';
    w.nextStageId = 'S3';
    const { page, context, errors } = await open(`${prefix}/today/`, { w, device: PHONE });
    try {
      await page.waitForSelector('#panel-today [data-stop="stay"]');
      assert.match(await page.getAttribute('#panel-today [data-stop="stay"]', 'class'), /\bk-due\b/);
      assert.match(
        await text(page, '#panel-today [data-stop="stay"] .tt-step-text'),
        lang === 'fr'
          ? /^Demain\s*Préparer votre arrivée à Marseille/
          : /^Tomorrow\s*Prepare your arrival in Marseille/,
      );
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): a stage whose booking was cancelled, or lapsed, or with none, has no arrival to prepare; a stay lost and nothing in its place is a warning`, async () => {
    const cases = [
      [null, false],
      [{ id: 'B9', status: 'cancelled', cancelled: true, listingTitle: 'Gîte calme à Arles' }, true],
      [{ id: 'B9', status: 'lapsed', cancelled: false, listingTitle: 'Gîte calme à Arles' }, true],
    ];
    for (const [booking, lost] of cases) {
      const w = world();
      w.today = '2027-07-12';
      w.phase = 'during';
      w.localTime = '10:02';
      w.nextStageId = 'S2';
      w.trip.stages[1].booking = booking;
      if (lost)
        w.problems = [{ kind: 'bookingCancelled', stageId: 'S2', place: 'Arles', day: '2027-07-13', bookingId: 'B9' }];
      const { page, context, errors } = await open(`${prefix}/today/`, { w, device: PHONE });
      try {
        await page.waitForSelector('#panel-today [data-stop="due"]');
        assert.equal(await page.locator('#panel-today [data-stop="stay"]').count(), 0);
        assert.doesNotMatch(await text(page, '#panel-today'), /Gîte calme à Arles/);
        const sleep = '#panel-today [data-stop="task:sleep:S2"]';
        assert.equal(/\bwarn\b/.test(await page.getAttribute(sleep, 'class')), lost);
        assert.equal((await page.getAttribute(`${sleep} .tt-step-dot svg path`, 'd')).startsWith('M12 9v4'), lost);
        // One thing to do: touched, the step does it at once, with no round button to open first (the owner, 1 January 2027):
        // the search of a place to stay at Arles, those nights.
        await Promise.all([page.waitForURL(/\/search\//), page.click(`${sleep} .tt-step-head`)]);
        const searched = new URL(page.url());
        assert.deepEqual(
          [
            searched.searchParams.get('city'),
            searched.searchParams.get('checkIn'),
            searched.searchParams.get('checkOut'),
          ],
          ['Arles', '2027-07-13', '2027-07-15'],
        );
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    }
  });

  test(`today (${lang}): a visit of yesterday not marked done comes back today, to mark done, remove or move`, async () => {
    const w = world();
    w.today = '2027-07-12';
    w.phase = 'during';
    w.localTime = '09:00';
    // V1 and V2 were planned yesterday at Nîmes, still the stage; V2 was open yesterday only: it is not proposed again.
    w.trip.visits[1].window = [{ day: '2027-07-11', opens: '08:00', closes: '13:00' }];
    const { page, context, errors } = await open(`${prefix}/today/`, { w, device: PHONE });
    try {
      const head = '#panel-today [data-stop="missed:V1"] .tt-step-head';
      await page.waitForSelector(`${head}[data-late]`);
      assert.match(await text(page, head), lang === 'fr' ? /Arènes de Nîmes.*Prévu dim\. 11 juil\. · pas encore fait/s : /Arènes de Nîmes.*Planned Sun 11 Jul · not done yet/s); // prettier-ignore
      assert.equal(await page.locator('#panel-today [data-stop="missed:V2"]').count(), 0);
      // Opened: mark it done, remove it, or move it to another moment.
      await page.click(head);
      const acts = '#panel-today [data-stop="missed:V1"] .tt-acts .tt-act';
      await page.waitForSelector(acts);
      assert.deepEqual(
        await page.$$eval(acts, xs => xs.map(x => x.getAttribute('aria-label'))),
        lang === 'fr' ? ['Fait', 'Retirer du voyage'] : ['Done', 'Remove from the trip'],
      );
      const note = '#panel-today [data-stop="missed:V1"] .tt-step-note';
      assert.match(await text(page, note), /Déjà fait|Done already/);
      await page.click(`${note} .move-visit summary`);
      await page.click(`${note} [data-action="move-visit"]`);
      await page.waitForTimeout(400);
      const moved = w.sent.find(x => x.method === 'PATCH');
      assert.equal(moved.path, '/trips/T1/visits/V1');
      assert.ok(moved.body.day >= '2027-07-12', JSON.stringify(moved.body));
      // Moved to today or later, it is no longer missed.
      await page.waitForSelector('#panel-today [data-stop="missed:V1"]', { state: 'detached' });
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): a visit a short walk from the one before says about how long on foot, and its way there is on foot`, async () => {
    const w = world();
    w.today = '2027-07-11';
    w.phase = 'during';
    w.localTime = '09:00';
    // The Maison Carrée, some 500 m from the arena: a walk; the Pont du Gard, 20 km away: not one.
    Object.assign(w.trip.visits.find(v => v.id === 'V2'), { time: '12:00', place: { name: 'Maison Carrée', lat: 43.8384, lng: 4.3561 } }); // prettier-ignore
    w.trip.visits.push({ id: 'V9', title: 'Pont du Gard', kind: 'culture', day: '2027-07-11', time: '15:00', addedBy: 'me', place: { name: 'Vers-Pont-du-Gard', lat: 43.9475, lng: 4.5354 } }); // prettier-ignore
    const { page, context, errors } = await open(`${prefix}/today/`, { w, device: PHONE });
    try {
      const head = id => `#panel-today [data-stop="visit:${id}"] .tt-step-head`;
      await page.waitForSelector(head('V2'));
      assert.match(
        await text(page, head('V2')),
        lang === 'fr' ? /Maison Carrée · ≈ \d+ min à pied/ : /Maison Carrée · ≈ \d+ min walk/,
      );
      const minutes = Number((await text(page, head('V2'))).match(/≈ (\d+) min/)[1]);
      assert.ok(minutes >= 5 && minutes <= 12, String(minutes));
      // The first visit of the day and the one too far say no walk, and keep the usual way there.
      assert.doesNotMatch(await text(page, head('V1')), /min (à pied|walk)/);
      assert.doesNotMatch(await text(page, head('V9')), /min (à pied|walk)/);
      await page.click(head('V2'));
      const route = page.locator('#panel-today [data-stop="visit:V2"] [data-route]');
      await route.waitFor();
      assert.equal(await route.getAttribute('data-route'), 'walking');
      assert.match(await route.getAttribute('href'), /travelmode=walking/);
      assert.equal(await route.getAttribute('aria-label'), lang === 'fr' ? 'Itinéraire à pied' : 'Walking directions');
      await page.click(head('V9'));
      const far = page.locator('#panel-today [data-stop="visit:V9"] [data-route]');
      await far.waitFor();
      assert.doesNotMatch(await far.getAttribute('href'), /travelmode/);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): a visit of a day to come says in one line that its guide is ready, and opens it`, async () => {
    const w = world();
    w.today = '2027-07-11';
    w.phase = 'during';
    w.localTime = '09:00';
    w.trip.visits.find(v => v.id === 'V3').guide = { guideId: 'G3', language: 'fr', title: 'Musée Réattu', steps: 6, minutes: 40, version: 1 }; // prettier-ignore
    w.guides = {
      V3: {
        id: 'G3',
        version: 1,
        title: 'Musée Réattu',
        introduction: null,
        minutes: 40,
        steps: [{ id: 'r1', title: 'Le grand prieuré', history: 'Un ancien prieuré de l’ordre de Malte.', whatToSee: [], whatToKnow: [], narration: null, sourceIds: ['s1'] }], // prettier-ignore
        progress: { currentStepId: null, completedStepIds: [], completedSteps: 0 },
        sources: [
          {
            id: 's1',
            title: 'Musée Réattu',
            publisher: null,
            url: 'https://www.museereattu.arles.fr/',
            type: 'museum',
          },
        ],
      },
    };
    const { page, context, errors } = await open(`${prefix}/today/`, { w, device: PHONE });
    try {
      while (!(await page.locator('#panel-today [data-stop="later-visit:V3"]').count()))
        await page.click('#panel-today [data-action="more-days"]');
      await page.click('#panel-today [data-stop="later-visit:V3"] .tt-step-head');
      const line = page.locator('#panel-today [data-stop="later-visit:V3"] [data-guide-ahead]');
      await line.waitFor();
      assert.match(
        await line.textContent(),
        lang === 'fr' ? /Guide prêt · 6 étapes · 40 min/ : /Guide ready · 6 steps · 40 min/,
      );
      // One line, not the player: the day stays short; the guide is read only once touched.
      assert.equal(await page.locator('#panel-today [data-stop="later-visit:V3"] [data-guide-player]').count(), 0);
      assert.equal(w.sent.filter(x => x.path?.includes('/guide')).length, 0);
      await line.click();
      const full = page.locator('dialog[data-guide-full]');
      await full.waitFor();
      assert.equal(await full.locator('.visit-guide-step-title').first().textContent(), 'Le grand prieuré');
      await full.locator('[data-action="guide-close"]').click();
      await page.waitForSelector('dialog[data-guide-full]', { state: 'detached' });
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): a visit kept from a card is offered the guides others shared of it, takes one, rates it and leaves it`, async () => {
    const w = world();
    w.today = '2027-07-11';
    w.phase = 'during';
    w.localTime = '09:00';
    w.trip.visits.find(v => v.id === 'V1').sourceId = 'card-arenes';
    w.shared = {
      V1: [
        { guideId: 'GS1', language: 'fr', title: 'Les Arènes en 6 étapes', steps: 6, minutes: 45, voiced: true, author: 'Camille D.', rating: { average: 4.5, count: 12 } }, // prettier-ignore
        { guideId: 'GS2', language: 'fr', title: 'Arènes express', steps: 4, minutes: 20, voiced: false, author: null, rating: { average: null, count: 0 } }, // prettier-ignore
      ],
    };
    w.sharedGuide = card => ({
      id: card.guideId,
      version: 1,
      title: card.title,
      introduction: null,
      minutes: card.minutes,
      steps: [{ id: 'gs-1', title: 'La façade', history: 'Un amphithéâtre romain.', whatToSee: [], whatToKnow: [], narration: null, sourceIds: ['s1'] }], // prettier-ignore
      progress: { currentStepId: null, completedStepIds: [], completedSteps: 0 },
      sources: [{ id: 's1', title: 'Arènes', publisher: null, url: 'https://www.arenes-nimes.com/', type: 'monument' }],
      shared: true,
      taken: true,
      mayShare: false,
      author: card.author,
      rating: card.rating,
      myStars: null,
    });
    const { page, context, errors } = await open(`${prefix}/today/`, { w, device: PHONE });
    try {
      await page.click('#panel-today [data-stop="visit:V1"] .tt-step-head');
      await page.click('#panel-today [data-stop="visit:V1"] .tt-acts [data-action="visit-guide"]');
      const sheet = page.locator('dialog.visit-guide-sheet[open]');
      // The guides others shared come first, the best rated first, with who wrote them; asking an assistant stays below.
      const offers = sheet.locator('[data-shared-guide]');
      await offers.first().waitFor();
      assert.equal(await offers.count(), 2);
      assert.match(await offers.first().textContent(), lang === 'fr' ? /Les Arènes en 6 étapes.*par Camille D\..*6 étapes · 45 min.*4[,.]5 · 12 avis/s : /Les Arènes en 6 étapes.*by Camille D\..*6 steps · 45 min.*4\.5 · 12 ratings/s); // prettier-ignore
      assert.match(await offers.nth(1).textContent(), lang === 'fr' ? /Pas encore noté/ : /Not rated yet/);
      assert.equal(await sheet.locator('[data-assistant]').count(), 2);
      // On a phone the list fits the width.
      const width = await sheet.locator('[data-shared-guides]').evaluate(el => el.scrollWidth <= el.clientWidth + 1);
      assert.ok(width);
      // Taken: the window closes on the visit's player, the guide's author and rating below it.
      await offers.first().locator('[data-action="take-shared-guide"]').click();
      await page.waitForSelector('dialog.visit-guide-sheet', { state: 'detached' });
      assert.deepEqual(w.sent.find(x => x.path.endsWith('/guide/take')).body, { guideId: 'GS1' });
      const bar = page.locator('#panel-today [data-stop="visit:V1"] [data-guide-taken]');
      await bar.waitFor();
      assert.match(await bar.textContent(), lang === 'fr' ? /par Camille D\./ : /by Camille D\./);
      // Rated: four stars lit.
      await bar.locator('[data-stars="4"]').click();
      await page.waitForSelector('#panel-today [data-guide-taken] [data-stars="4"].on');
      assert.equal(await bar.locator('.visit-guide-star.on').count(), 4);
      assert.deepEqual(w.sent.find(x => x.path.endsWith('/guide/rate')).body, { stars: 4 });
      // Left: the visit has no guide again.
      await bar.locator('[data-action="guide-leave"]').click();
      await page.waitForSelector('#panel-today [data-stop="visit:V1"] [data-guide-player]', { state: 'detached' });
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): a visit's guide is asked of an assistant, then read step by step and listened to`, async () => {
    const w = world();
    w.today = '2027-07-11';
    w.phase = 'during';
    w.localTime = '09:00';
    const { page, context, errors } = await open(`${prefix}/today/`, { w, device: PHONE });
    try {
      // The browser's voice, as a test hears it: what it was asked to say.
      await page.evaluate(() => {
        window.__said = [];
        window.SpeechSynthesisUtterance = class {
          constructor(text) {
            this.text = text;
          }
        };
        window.speechSynthesis.speak = u => {
          window.__said.push([u.text, u.lang, u.voice ? u.voice.name : null]);
          window.__pitch = [...(window.__pitch || []), u.pitch];
          window.__last = u;
        };
        window.speechSynthesis.cancel = () => {};
        // Two voices of the page's language, the device's plain one first: the richer is the one chosen.
        const code = document.documentElement.lang.startsWith('en') ? 'en-GB' : 'fr-FR';
        window.speechSynthesis.getVoices = () => [
          { name: 'Plain', lang: code, localService: true },
          { name: 'Google Natural', lang: code, localService: false },
        ];
        // The maps drawn, as a test sees them: where each was asked to point.
      });
      await page.click('#panel-today [data-stop="visit:V1"] .tt-step-head');
      // Its first round button asks for its guide; it is validated by holding its round, not by a button.
      const step = page.locator('#panel-today [data-stop="visit:V1"]');
      const button = step.locator('.tt-acts [data-action="visit-guide"]');
      await button.waitFor();
      assert.equal(await step.locator('.tt-acts .tt-act').first().getAttribute('data-action'), 'visit-guide');
      assert.equal(await step.locator('[data-action="visit-done"]').count(), 0);
      assert.equal(
        await button.getAttribute('aria-label'),
        lang === 'en' ? 'Create the guide to the visit' : 'Créer le guide de la visite',
      );
      await button.click();
      const sheet = page.locator('dialog.visit-guide-sheet[open]');
      await sheet.waitFor();
      // The request opened in each assistant names the trip and the visit, for its tools to save the guide on it.
      const links = await sheet
        .locator('[data-assistant]')
        .evaluateAll(list => list.map(a => [a.dataset.assistant, a.href]));
      assert.deepEqual(
        links.map(([name, href]) => [name, new URL(href).origin]),
        [
          ['Claude', 'https://claude.ai'],
          ['ChatGPT', 'https://chatgpt.com'],
        ],
      );
      const asked = new URL(links[0][1]).searchParams.get('q');
      assert.match(asked, /tripId T1, visitId V1/);
      assert.match(asked, /Arènes de Nîmes/);
      assert.match(asked, /trip-guide/);
      // The assistant saved it; back on the page, the trip is read again: the window closes on the visit's bubble, now its player.
      // The trip says only that there is a guide; the guide itself is read when the bubble shows it.
      w.trip.visits.find(v => v.id === 'V1').note =
        'Dominant la ville, les arènes témoignent de la grandeur de Nîmes, de la colonie romaine aux corridas d’aujourd’hui, en passant par le quartier fortifié du Moyen Âge qui occupa leur enceinte pendant des siècles.\nUn second paragraphe.';
      w.trip.visits.find(v => v.id === 'V1').guide = {
        guideId: 'G1',
        language: 'fr',
        title: 'Arènes de Nîmes',
        steps: 2,
        minutes: 20,
        version: 1,
      };
      w.guides = {
        V1: {
          id: 'G1',
          version: 1,
          title: 'Arènes de Nîmes',
          introduction: null,
          minutes: 20,
          steps: [
            {
              id: 'st1',
              title: 'La façade',
              history: 'Un amphithéâtre romain de la fin du Ier siècle.',
              whatToSee: ['Les arcades du premier niveau'],
              whatToKnow: [],
              narration: 'Vous êtes devant la façade.\nVoyez-vous les arcades ?\nAttendez… levez les yeux.',
              photo: {
                url: 'https://upload.wikimedia.org/wikipedia/commons/a/a1/Arenes_de_Nimes.jpg',
                credit: 'Jean Dupont, CC BY-SA 4.0',
                page: 'https://commons.wikimedia.org/wiki/File:Arenes_de_Nimes.jpg',
              },
              sourceIds: ['s1'],
            },
            {
              id: 'st2',
              title: 'Les gradins',
              history: 'Ils pouvaient accueillir environ 24 000 spectateurs.',
              whatToSee: [],
              whatToKnow: [],
              narration: 'Ils accueillaient environ 24 000 spectateurs.',
              sourceIds: ['s1'],
              location: { lat: 43.835, lng: 4.36 },
            },
          ],
          progress: { currentStepId: null, completedStepIds: [], completedSteps: 0 },
          sources: [
            {
              id: 's1',
              title: 'Arènes de Nîmes',
              publisher: 'Ville de Nîmes',
              url: 'https://www.arenes-nimes.com/',
              type: 'monument',
            },
          ],
        },
      };
      await sheet.locator('[data-action="guide-refresh"]').click();
      await page.waitForSelector('dialog.visit-guide-sheet', { state: 'detached' });
      const player = page.locator('#panel-today [data-stop="visit:V1"] [data-guide-player]');
      await player.waitFor();
      // Its description, lighter than the page's text, three lines at first; a longer one opens in place.
      const description = page.locator('#panel-today [data-stop="visit:V1"] [data-note-text]');
      const shut = await description.evaluate(el => [el.clientHeight, parseFloat(getComputedStyle(el).fontSize)]);
      assert.ok(shut[1] < 16, `a smaller text (${shut[1]}px)`);
      assert.ok(shut[0] <= shut[1] * 1.5 * 3 + 2, `three lines at most (${shut[0]}px)`);
      await page.locator('#panel-today [data-stop="visit:V1"] [data-action="note-more"]').click();
      assert.ok((await description.evaluate(el => el.clientHeight)) > shut[0], 'opened, the whole description');
      assert.equal(await description.locator('p').count(), 2);
      assert.equal(
        await button.getAttribute('aria-label'),
        lang === 'en' ? 'Make the guide to the visit again' : 'Refaire le guide de la visite',
      );
      // The mini player, like a music app's: the step, where it stands in the guide, how far the reader went.
      assert.equal(await player.locator('.visit-guide-step-title').textContent(), 'La façade');
      assert.equal(
        await player.locator('.guide-mini-meta small').textContent(),
        lang === 'en' ? 'Step 1/2 · 0 done' : 'Étape 1/2 · 0 terminée',
      );
      // Listened to: the step shown, in the page's language, with the richest voice of the device.
      await player.locator('[data-action="guide-listen"]').click();
      assert.equal(await player.locator('[data-action="guide-listen"]').getAttribute('aria-pressed'), 'true');
      // Read in the pieces its writing asks for: the title first, alone.
      assert.deepEqual(await page.evaluate(() => window.__said), [
        ['La façade.', lang === 'en' ? 'en-GB' : 'fr-FR', 'Google Natural'],
      ]);
      // A pause after each piece: the next one is not said at once.
      await page.evaluate(() => window.__last.onend());
      assert.equal(await page.evaluate(() => window.__said.length), 1);
      await page.waitForFunction(() => window.__said.length === 2);
      // Then each paragraph, cut after an ellipsis; a question said a little higher.
      await tell(page);
      assert.deepEqual(await page.evaluate(() => window.__said.map(([text]) => text)), [
        'La façade.',
        'Vous êtes devant la façade.',
        'Voyez-vous les arcades ?',
        'Attendez…',
        'levez les yeux.',
      ]);
      assert.deepEqual(await page.evaluate(() => window.__pitch), [1, 1, 1.1, 1, 1]);
      // The step told, the voice stops there: the next step is never read on its own.
      assert.equal(await player.locator('[data-action="guide-listen"]').getAttribute('aria-pressed'), 'false');
      assert.equal(await player.locator('.visit-guide-step-title').textContent(), 'La façade');
      assert.equal(await page.evaluate(() => window.__said.length), 5);
      const box = await player.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= 375, `within the screen (${box.x}, ${box.width})`);
      // Touched, the guide starts on the whole page, at the first step: the server keeps where the reader is.
      // OpenStreetMap's tiles, answered here by an empty picture: the test reaches no outside server.
      await page.route('https://tile.openstreetmap.org/**', route =>
        route.fulfill({
          contentType: 'image/png',
          body: Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
            'base64',
          ),
        }),
      );
      await player.locator('[data-action="guide-start"]').click();
      const full = page.locator('dialog[data-guide-full]');
      await full.waitFor();
      assert.deepEqual(w.sent.at(-1), { path: '/trips/T1/visits/V1/guide/start', body: {} });
      assert.match(await full.locator('.guide-artist').textContent(), /Arènes de Nîmes/);
      assert.equal(await full.locator('.guide-queue li').count(), 2);
      assert.equal(await full.locator('.visit-guide-step-title').textContent(), 'La façade');
      // Its photo, from Wikimedia Commons, is the artwork, credited; its map comes below the story.
      assert.equal(
        await full.locator('[data-guide-photo]').getAttribute('src'),
        'https://upload.wikimedia.org/wikipedia/commons/a/a1/Arenes_de_Nimes.jpg',
      );
      assert.equal(await full.locator('.guide-art figcaption').textContent(), 'Jean Dupont, CC BY-SA 4.0');
      // Its map is the photo turned over (the owner, 31 December 2026): one touch on its icon, one more back to the photo.
      assert.equal(await full.locator('[data-guide-map]').count(), 0);
      const flip = full.locator('[data-action="guide-flip"]');
      assert.equal(await flip.getAttribute('aria-label'), lang === 'en' ? 'Show the map' : 'Voir la carte');
      await flip.click();
      const turned = full.locator('.guide-art [data-guide-map]');
      await turned.waitFor();
      assert.equal(await full.locator('[data-guide-photo]').count(), 0);
      // Close on the building, since a phone draws it smaller; « + » and « − » bring it closer or show the streets around.
      const zoomOf = async () =>
        (await turned.locator('img.tile').first().getAttribute('src')).match(/\.org\/(\d+)\//)[1];
      assert.equal(await zoomOf(), '18');
      await turned.locator('[data-action="map-zoom-in"]').click();
      assert.equal(await zoomOf(), '19');
      assert.equal(await turned.locator('[data-action="map-zoom-in"]').isDisabled(), true);
      await turned.locator('[data-action="map-zoom-out"]').click();
      await turned.locator('[data-action="map-zoom-out"]').click();
      assert.equal(await zoomOf(), '17');
      await full.locator('[data-action="guide-flip"]').click();
      await full.locator('[data-guide-photo]').waitFor();
      assert.equal(await full.locator('[data-guide-map]').count(), 0);
      // Two taps on the photo turn it over too, as a phone sends them: two clicks, no double click; two more turn it back.
      await full.locator('[data-guide-photo]').click();
      await full.locator('[data-guide-photo]').click({ delay: 20 });
      await full.locator('.guide-art [data-guide-map]').waitFor();
      const ground = full.locator('.guide-art [data-guide-map]');
      await ground.click({ position: { x: 120, y: 40 } });
      await ground.click({ position: { x: 120, y: 40 } });
      await full.locator('[data-guide-photo]').waitFor();
      const whole = await full.boundingBox();
      assert.ok(whole.width >= 370 && whole.height >= 600, `on the whole page (${whole.width}×${whole.height})`);
      // The story of the step, what to see, the sources with their publisher.
      assert.equal(await full.locator('.visit-guide-points li').first().textContent(), 'Les arcades du premier niveau');
      assert.match(await full.locator('.visit-guide-sources li').first().textContent(), /Ville de Nîmes/);
      assert.equal(await full.locator('.visit-guide-sources a').getAttribute('href'), 'https://www.arenes-nimes.com/');
      // One step after the other, like the tracks of a player; each its map, at its own point when a page gave it. Moving
      // on finishes the step: the server keeps it, the count says it.
      assert.equal(await full.locator('[data-action="guide-prev"]').isDisabled(), true);
      assert.equal(await full.locator('[data-action="guide-step-done"]').count(), 0);
      await full.locator('[data-action="guide-next"]').click();
      assert.equal(await full.locator('.visit-guide-step-title').textContent(), 'Les gradins');
      await full.locator('[data-guide-done]', { hasText: lang === 'en' ? '1 of 2' : '1 sur 2' }).waitFor();
      assert.deepEqual((await sentOnce(w, x => x.path.endsWith('/complete-step'))).body, { stepId: 'st1' });
      // On the last step, the same button finishes it: a check, no step after.
      assert.equal(
        await full.locator('[data-action="guide-next"]').getAttribute('aria-label'),
        lang === 'en' ? 'Step done' : 'Étape terminée',
      );
      assert.match(await full.locator('.guide-times span').last().textContent(), /^\d+:\d\d$/);
      // Its map, at its own point, drawn from OpenStreetMap's tiles with the step's number over them: no library to load.
      const map = full.locator('.guide-art [data-guide-map]');
      assert.deepEqual([await map.getAttribute('data-lat'), await map.getAttribute('data-lng')], ['43.835', '4.36']);
      assert.match(
        await map.locator('img.tile').first().getAttribute('src'),
        /^https:\/\/tile\.openstreetmap\.org\/18\//,
      );
      assert.equal(await map.locator('.pin').textContent(), '2');
      // A step with no photo has its map in its place, and nothing to turn over.
      assert.equal(await full.locator('[data-action="guide-flip"]').count(), 0);
      await full.locator('.guide-queue li button').first().click();
      assert.equal(await full.locator('.visit-guide-step-title').textContent(), 'La façade');
      // Autoplay, off by default; on, the step told leads to the next after a pause, and the choice is kept on the device.
      const auto = full.locator('[data-action="guide-auto"]');
      assert.equal(await auto.getAttribute('aria-pressed'), 'false');
      await auto.click();
      assert.equal(await auto.getAttribute('aria-pressed'), 'true');
      assert.equal(await page.evaluate(() => localStorage.getItem('akoste.guide.auto')), 'on');
      await full.locator('[data-action="guide-listen"]').click();
      // While the voice reads, the point moves along the line, even on a device whose voice never says where it is.
      await page.waitForTimeout(800);
      const told = await full.locator('.guide-scrub i').evaluate(i => parseFloat(i.style.width));
      assert.ok(told > 0 && told < 100, `the line moves as the step is told (${told}%)`);
      await tell(page);
      await full.locator('.visit-guide-step-title', { hasText: 'Les gradins' }).waitFor({ timeout: 5000 });
      await page.waitForFunction(() => window.__said.at(-1)[0] === 'Les gradins.');
      await tell(page);
      assert.equal(await page.evaluate(() => window.__said.at(-1)[0]), 'Ils accueillaient environ 24 000 spectateurs.');
      assert.equal(await full.locator('[data-action="guide-listen"]').getAttribute('aria-pressed'), 'false');
      await auto.click();
      assert.equal(await page.evaluate(() => localStorage.getItem('akoste.guide.auto')), 'off');
      await full.locator('.guide-queue li button').first().click();
      // The voice, chosen among the device's and kept on it.
      const voice = full.locator('[data-guide-voice]');
      assert.equal(await voice.inputValue(), 'Google Natural');
      await voice.selectOption('Plain');
      assert.equal(await page.evaluate(() => localStorage.getItem('akoste.guide.voice')), 'Plain');
      assert.equal(await full.locator('.guide-queue button[data-done]').count(), 1);
      await full.locator('.guide-queue li button').last().click();
      assert.equal(await full.locator('.visit-guide-step-title').textContent(), 'Les gradins');
      // Closed, back to the visit, the mini player is at the next step and says how far the reader went.
      await full.locator('[data-action="guide-close"]').click();
      await full.waitFor({ state: 'detached' });
      assert.match(await player.locator('[data-guide-done]').textContent(), lang === 'en' ? /1 done/ : /1 terminée/);
      assert.equal(await player.locator('.visit-guide-step-title').textContent(), 'Les gradins');
      // Finished from the mini player too: on the last step, its round button is a check.
      await player.locator('[data-action="guide-next"]').click();
      await player.locator('[data-guide-done]', { hasText: lang === 'en' ? '2 done' : '2 terminées' }).waitFor();
      assert.equal(await player.locator('.guide-mini-check.done').count(), 1);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): a step Akoste's voice told is played with its sound, the device's voice still to choose`, async () => {
    const w = world();
    w.today = '2027-07-11';
    w.phase = 'during';
    w.localTime = '09:00';
    const visit = w.trip.visits.find(v => v.id === 'V1');
    visit.guide = { guideId: 'G1', language: 'fr', title: 'Arènes de Nîmes', steps: 2, minutes: 20, version: 1 };
    const SOUND = 'https://storage.googleapis.com/akoste-photos/guides/G1/st1-0123456789abcdef.mp3';
    w.guides = {
      V1: {
        id: 'G1',
        version: 1,
        title: 'Arènes de Nîmes',
        introduction: null,
        minutes: 20,
        steps: [
          {
            id: 'st1',
            title: 'La façade',
            history: 'Un amphithéâtre romain.',
            whatToSee: [],
            whatToKnow: [],
            narration: 'Vous êtes devant la façade.',
            sourceIds: ['s1'],
            sound: { url: SOUND, seconds: 74 },
          },
          {
            id: 'st2',
            title: 'Les gradins',
            history: 'Ils accueillaient 24 000 spectateurs.',
            whatToSee: [],
            whatToKnow: [],
            narration: null,
            sourceIds: ['s1'],
            sound: null,
          },
        ],
        progress: { currentStepId: null, completedStepIds: [], completedSteps: 0 },
        sources: [
          { id: 's1', title: 'Arènes', publisher: null, url: 'https://www.arenes-nimes.com/', type: 'monument' },
        ],
      },
    };
    const { page, context, errors } = await open(`${prefix}/today/`, { w, device: PHONE });
    try {
      // The sound, as a test hears it: what was played, never fetched; the device's voice, what it was asked to say.
      await page.evaluate(() => {
        window.__played = [];
        window.__said = [];
        Object.defineProperty(HTMLMediaElement.prototype, 'src', {
          configurable: true,
          get() {
            return this.dataset.src || '';
          },
          set(url) {
            this.dataset.src = url;
          },
        });
        HTMLMediaElement.prototype.play = function () {
          window.__played.push(this.src);
          window.__audio = this;
          return Promise.resolve();
        };
        HTMLMediaElement.prototype.pause = () => {};
        window.SpeechSynthesisUtterance = class {
          constructor(text) {
            this.text = text;
          }
        };
        window.speechSynthesis.speak = u => {
          window.__said.push(u.text);
          window.__last = u;
        };
        window.speechSynthesis.cancel = () => {};
        const code = document.documentElement.lang.startsWith('en') ? 'en-GB' : 'fr-FR';
        window.speechSynthesis.getVoices = () => [{ name: 'Plain', lang: code, localService: true }];
        // The phone's media controls, as the lock screen presses them.
        window.__media = {};
        navigator.mediaSession.setActionHandler = (action, act) => (window.__media[action] = act);
      });
      await page.click('#panel-today [data-stop="visit:V1"] .tt-step-head');
      const player = page.locator('#panel-today [data-stop="visit:V1"] [data-guide-player]');
      await player.waitFor();
      // Listened to: Akoste's voice, the step's sound, and nothing asked of the device's.
      await player.locator('[data-action="guide-listen"]').click();
      assert.deepEqual(await page.evaluate(() => window.__played), [SOUND]);
      assert.deepEqual(await page.evaluate(() => window.__said), []);
      // On the lock screen: the step and its guide, and the buttons to pause, play, go back and move on.
      await page.waitForFunction(() => navigator.mediaSession.playbackState === 'playing');
      assert.deepEqual(
        await page.evaluate(() => {
          const m = navigator.mediaSession.metadata;
          return [m.title, m.artist, Object.keys(window.__media).sort()];
        }),
        ['La façade', 'Arènes de Nîmes', ['nexttrack', 'pause', 'play', 'previoustrack']],
      );
      await page.evaluate(() => window.__media.pause());
      await player.locator('[data-action="guide-listen"][aria-pressed="false"]').waitFor();
      assert.equal(await page.evaluate(() => navigator.mediaSession.playbackState), 'paused');
      await page.evaluate(() => window.__media.play());
      await player.locator('[data-action="guide-listen"][aria-pressed="true"]').waitFor();
      assert.deepEqual(await page.evaluate(() => window.__played), [SOUND, SOUND]);
      // Played to its end, the step is told and the voice stops there.
      await page.evaluate(() => window.__audio.onended());
      await player.locator('[data-action="guide-listen"][aria-pressed="false"]').waitFor();
      // On the whole page, the step lasts what its sound lasts, and the voice to choose is Akoste's first, then the device's.
      await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({ status: 204 }));
      await player.locator('[data-action="guide-start"]').click();
      const full = page.locator('dialog[data-guide-full]');
      await full.waitFor();
      assert.equal(await full.locator('.guide-times span').last().textContent(), '1:14');
      // Its cross is at the top right, beside the title and over nothing; scrolled, it stays there, above the page.
      const cross = full.locator('[data-action="guide-close"]');
      const title = await full.locator('.guide-stage-head strong').boundingBox();
      const atRest = await cross.boundingBox();
      assert.ok(atRest.x >= title.x + title.width && atRest.x + atRest.width > 330, JSON.stringify([atRest, title]));
      await full.evaluate(e => e.scrollTo(0, 300));
      assert.deepEqual(await cross.boundingBox(), atRest);
      assert.ok(
        await cross.evaluate(b => {
          const r = b.getBoundingClientRect();
          return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }),
        'the cross is above the page scrolled under it',
      );
      await full.evaluate(e => e.scrollTo(0, 0));
      const voice = full.locator('[data-guide-voice]');
      assert.equal(await voice.inputValue(), '');
      assert.deepEqual(await voice.locator('option').allTextContents(), [
        lang === 'en' ? 'Akoste’s voice' : 'Voix d’Akoste',
        'Plain',
      ]);
      // A step it has not told yet is read by the device's voice.
      await full.locator('.guide-queue li button').last().click();
      await full.locator('[data-action="guide-listen"]').click();
      assert.deepEqual(await page.evaluate(() => window.__said), ['Les gradins.']);
      await full.locator('[data-action="guide-listen"]').click();
      // The device's voice chosen, kept on the device: it reads every step, the one Akoste's voice told too.
      await voice.selectOption('Plain');
      assert.equal(await page.evaluate(() => localStorage.getItem('akoste.guide.voice')), 'Plain');
      await full.locator('.guide-queue li button').first().click();
      await full.locator('[data-action="guide-listen"]').click();
      assert.equal(await page.evaluate(() => window.__said.at(-1)), 'La façade.');
      assert.deepEqual(await page.evaluate(() => window.__played), [SOUND, SOUND]);
      // Akoste's voice chosen again: the choice of the device is forgotten.
      await full.locator('[data-action="guide-listen"]').click();
      await voice.selectOption('');
      assert.equal(await page.evaluate(() => localStorage.getItem('akoste.guide.voice')), null);
      await full.locator('[data-action="guide-listen"]').click();
      assert.deepEqual(await page.evaluate(() => window.__played), [SOUND, SOUND, SOUND]);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): a guide whose sounds are being made offers Akoste's voice once they are, the page not loaded again`, async () => {
    const w = world();
    w.today = '2027-07-11';
    w.phase = 'during';
    w.localTime = '09:00';
    const visit = w.trip.visits.find(v => v.id === 'V1');
    visit.guide = { guideId: 'G1', language: 'fr', title: 'Arènes de Nîmes', steps: 1, minutes: 10, version: 1 };
    const step = {
      id: 'st1',
      title: 'La façade',
      history: 'Un amphithéâtre romain.',
      whatToSee: [],
      whatToKnow: [],
      narration: null,
      sourceIds: ['s1'],
      sound: null,
    };
    const guide = sound => ({
      id: 'G1',
      version: 1,
      title: 'Arènes de Nîmes',
      introduction: null,
      minutes: 10,
      steps: [{ ...step, sound }],
      voicing: !sound,
      progress: { currentStepId: null, completedStepIds: [], completedSteps: 0 },
      sources: [{ id: 's1', title: 'Arènes', publisher: null, url: 'https://www.arenes-nimes.com/', type: 'monument' }],
    });
    w.guides = { V1: guide(null) };
    const { page, context, errors } = await open(`${prefix}/today/`, { w, device: PHONE });
    try {
      await page.evaluate(() => {
        window.SpeechSynthesisUtterance = class {
          constructor(text) {
            this.text = text;
          }
        };
        window.speechSynthesis.speak = () => {};
        window.speechSynthesis.cancel = () => {};
        const code = document.documentElement.lang.startsWith('en') ? 'en-GB' : 'fr-FR';
        window.speechSynthesis.getVoices = () => [{ name: 'Plain', lang: code, localService: true }];
      });
      await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({ status: 204 }));
      await page.click('#panel-today [data-stop="visit:V1"] .tt-step-head');
      const player = page.locator('#panel-today [data-stop="visit:V1"] [data-guide-player]');
      await player.waitFor();
      await player.locator('[data-action="guide-start"]').click();
      await page.locator('dialog[data-guide-full]').waitFor();
      const voice = page.locator('dialog[data-guide-full] [data-guide-voice]');
      // Still being made: the device's one voice, nothing to choose.
      assert.equal(await voice.count(), 0);
      // Made: the player asks again (here, as the page comes back to the front) and offers Akoste's voice first.
      w.guides = { V1: guide({ url: 'https://storage.googleapis.com/akoste-photos/guides/G1/st1.mp3', seconds: 30 }) };
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await page.waitForFunction(
        () => document.querySelectorAll('dialog[data-guide-full] [data-guide-voice] option').length === 2,
      );
      assert.deepEqual(await voice.locator('option').allTextContents(), [
        lang === 'en' ? 'Akoste’s voice' : 'Voix d’Akoste',
        'Plain',
      ]);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): the guide of the stage under way, under the trip, folded`, async () => {
    const w = world();
    w.today = '2027-07-11';
    w.phase = 'during';
    w.trip.stages[0].guide = 'Les Arènes au matin, avant la chaleur.';
    const { page, context, errors } = await open(`${prefix}/today/`, { w, device: PHONE });
    try {
      const guide = page.locator('#panel-today .stage-guide');
      await guide.waitFor();
      assert.equal(await guide.locator('summary').textContent(), lang === 'en' ? 'Guide to Nîmes' : 'Guide de Nîmes');
      assert.equal(await guide.evaluate(el => el.open), false);
      await guide.locator('summary').click();
      assert.equal(await guide.locator('.stage-guide-body').textContent(), 'Les Arènes au matin, avant la chaleur.');
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): a confirmation floats in front of everything, at the top, and goes after four seconds`, async () => {
    const w = world();
    w.today = '2027-07-11';
    w.phase = 'during';
    w.localTime = '09:00';
    const { page, context, errors } = await open(`${prefix}/today/`, { w, device: PHONE });
    try {
      await page.click('.tt-fab');
      await page.click('#finder-sheet [data-scope="sights"]');
      await page.waitForSelector('.trip-deck-sheet[open] .deck-card');
      await page.click('[data-action="deck-keep"]');
      const toast = page.locator('#alert.ok.toast:not([hidden])');
      await toast.waitFor();
      const shownAt = Date.now();
      // In the top layer, at the top of the screen whatever is open, and letting the taps through.
      assert.equal(await toast.evaluate(el => el.matches(':popover-open')), true);
      // Once it has slid into place.
      await toast.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
      const at = await toast.boundingBox();
      assert.ok(at.y >= 0 && at.y < 40, `the toast is at the top (${at.y})`);
      assert.equal(await toast.evaluate(el => getComputedStyle(el).pointerEvents), 'none');
      await page.waitForSelector('#alert[hidden]', { state: 'attached', timeout: 6000 });
      const gone = Date.now() - shownAt;
      assert.ok(gone >= 3500 && gone < 5500, `gone after ${gone}ms`);
      assert.equal(await page.locator('#alert').evaluate(el => el.matches(':popover-open')), false);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): on a phone, a card swiped with a finger, from its picture or from its text, is kept`, async () => {
    const w = world();
    w.today = '2027-07-11';
    w.phase = 'during';
    w.localTime = '09:00';
    // Its text says a great deal, and scrolls inside the card.
    w.longSummary = 'Un temple romain, très bien conservé, '.repeat(40);
    const { page, context, errors } = await open(`${prefix}/today/`, { w, device: PHONE });
    try {
      const cdp = await context.newCDPSession(page);
      const swipe = async (x, y, dx) => {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        for (let i = 1; i <= 10; i++) {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (dx * i) / 10, y }] });
          await page.waitForTimeout(16);
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      };
      for (const from of ['.deck-hero', '.deck-card-summary']) {
        await page.click('.tt-fab');
        await page.click('#finder-sheet [data-scope="sights"]');
        await page.waitForSelector('.trip-deck-sheet[open] .deck-card');
        await page.waitForTimeout(300);
        const sent = w.sent.length;
        const at = await page.locator(`.trip-deck-sheet[open] .deck-card ${from}`).boundingBox();
        await swipe(at.x + at.width / 2 - 70, at.y + Math.min(at.height / 2, 60), 200);
        await page.waitForTimeout(600);
        assert.ok(
          w.sent.slice(sent).some(s => s.path === '/trips/T1/visits'),
          `swiped from ${from}, the card is kept`,
        );
        await page.keyboard.press('Escape');
        await page.waitForSelector('.trip-deck-sheet[open]', { state: 'detached' }).catch(() => {});
        w.trip.visits = w.trip.visits.filter(v => !String(v.id).startsWith('VN'));
      }
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): while the cards are looked for, a card to come stands in their place, what is looked for said on it`, async () => {
    const w = world();
    w.today = '2027-07-11';
    w.phase = 'during';
    w.localTime = '09:00';
    const { page, context, errors } = await open(`${prefix}/today/`, { w, device: PHONE, colorScheme: 'dark' });
    try {
      let release;
      const held = new Promise(resolve => (release = resolve));
      await page.route(/\/trips\/T1\/stages\/S1\/events/, async route => {
        await held;
        await route.fallback();
      });
      await page.click('.tt-fab');
      await page.click('#finder-sheet [data-scope="events"]');
      const loading = page.locator('.trip-deck-sheet[open] .deck-loading');
      await loading.waitFor();
      assert.equal(await loading.getAttribute('aria-busy'), 'true');
      assert.ok((await loading.locator('[role="status"]').textContent()).trim().length > 0);
      // The card to come fills the window as a card would, under the back button, which keeps its disc.
      const skeleton = await loading.locator('.deck-skeleton').boundingBox();
      assert.ok(skeleton.height > 500, `the card to come is ${skeleton.height}px high`);
      const back = await page.locator('.trip-deck-sheet[open] .deck-back').boundingBox();
      assert.ok(
        back.y >= skeleton.y && back.y + back.height <= skeleton.y + skeleton.height,
        'the back button is on the card',
      );
      if (process.env.SCREENSHOTS)
        await page.screenshot({ path: `${process.env.SCREENSHOTS}/today-deck-loading-${lang}.png` });
      release();
      await page.waitForSelector('.trip-deck-sheet[open] .deck-card');
      assert.equal(await page.locator('.deck-loading').count(), 0);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): on a phone, every card is the same size, between the top and its buttons, whatever it says`, async () => {
    const w = world();
    w.today = '2027-07-11';
    w.phase = 'during';
    w.localTime = '09:00';
    // A place to see says a great deal: its text scrolls inside the card, never under the buttons.
    w.longSummary = 'Un temple romain, très bien conservé, '.repeat(40);
    // A small phone, where what a card says does not fit under its picture.
    const device = { ...PHONE, viewport: { width: 375, height: 480 } };
    const { page, context, errors } = await open(`${prefix}/today/`, { w, device });
    try {
      const sizes = [];
      for (const scope of ['events', 'sights']) {
        await page.click('.tt-fab');
        await page.click(`#finder-sheet [data-scope="${scope}"]`);
        await page.waitForSelector('.trip-deck-sheet[open] .deck-card');
        await page.waitForTimeout(300);
        const card = await page.locator('.trip-deck-sheet[open] .deck-card').first().boundingBox();
        const actions = await page.locator('.trip-deck-sheet[open] .deck-actions').boundingBox();
        assert.ok(
          card.y + card.height <= actions.y + 1,
          `${scope}: the card (${card.y + card.height}) above its buttons (${actions.y})`,
        );
        sizes.push(Math.round(card.height));
        await page.click('[data-action="deck-close"]');
        await page.waitForSelector('.trip-deck-sheet:not([open])', { state: 'attached' });
      }
      assert.ok(Math.abs(sizes[0] - sizes[1]) <= 1, sizes.join(' vs '));
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): a visit missed is moved only to a moment still to come`, async () => {
    const w = world();
    w.today = '2027-07-12';
    w.phase = 'during';
    w.localTime = '15:16';
    // V2 opens 08:00–13:00: today's hours are past, it can only go to tomorrow.
    w.trip.visits[1].window = [
      { day: '2027-07-12', opens: '08:00', closes: '13:00' },
      { day: '2027-07-13', opens: '08:00', closes: '13:00' },
    ];
    const { page, context, errors } = await open(`${prefix}/today/`, { w, device: PHONE });
    try {
      const form = id => `#panel-today [data-stop="missed:${id}"] .tt-step-note`;
      await page.click('#panel-today [data-stop="missed:V1"] .tt-step-head');
      await page.click(`${form('V1')} .move-visit summary`);
      // Any day: from today, and today from now on, rounded to the next five minutes.
      assert.equal(await page.$eval(`${form('V1')} [name="day"]`, s => s.options[0].value), '2027-07-12');
      assert.equal(await page.getAttribute(`${form('V1')} [data-time-choice] input`, 'min'), '15:20');
      // A time already past is refused on the spot: nothing is sent.
      await page.fill(`${form('V1')} [data-time-choice] input`, '10:50');
      await page.click(`${form('V1')} [data-action="move-visit"]`);
      await page.waitForTimeout(400);
      assert.equal(w.sent.filter(x => x.method === 'PATCH').length, 0);
      await page.fill(`${form('V1')} [data-time-choice] input`, '16:00');
      await page.click(`${form('V1')} [data-action="move-visit"]`);
      await page.waitForSelector('#panel-today [data-stop="missed:V1"]', { state: 'detached' });
      assert.deepEqual(w.sent.find(x => x.method === 'PATCH').body, { day: '2027-07-12', time: '16:00' });
      // V2: only tomorrow is offered.
      await page.click('#panel-today [data-stop="missed:V2"] .tt-step-head');
      await page.click(`${form('V2')} .move-visit summary`);
      assert.deepEqual(await page.$eval(`${form('V2')} [name="day"]`, s => [...s.options].map(o => o.value)), [
        '2027-07-13',
      ]);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): a visit of yesterday, marked done or removed from today, leaves the path`, async () => {
    const w = world();
    w.today = '2027-07-12';
    w.phase = 'during';
    w.localTime = '09:00';
    const { page, context, errors } = await open(`${prefix}/today/`, { w, device: PHONE });
    try {
      const step = id => `#panel-today [data-stop="missed:${id}"]`;
      await page.waitForSelector(step('V2'));
      await page.click(`${step('V1')} .tt-step-head`);
      await page.click(`${step('V1')} [data-action="visit-done"]`);
      await page.waitForSelector(step('V1'), { state: 'detached' });
      // The page takes the visit off the path before its request has reached the server: the test waits for the request.
      assert.deepEqual((await sentOnce(w, x => x.path.endsWith('/done'))).body, { done: true });
      await page.click(`${step('V2')} .tt-step-head`);
      // Saved far down the page, the page stays where it stands: the confirmation does not take it back to the top.
      await page.evaluate(() => {
        document.body.style.minHeight = '3000px';
        window.scrollTo(0, 400);
      });
      const before = await page.evaluate(() => window.scrollY);
      await page.click(`${step('V2')} [data-action="remove-visit"]`);
      await page.waitForSelector(step('V2'), { state: 'detached' });
      await page.waitForSelector('#alert:not([hidden])');
      await page.waitForTimeout(300);
      assert.ok(before > 0 && Math.abs((await page.evaluate(() => window.scrollY)) - before) < 120, String(before));
      assert.equal((await sentOnce(w, x => x.method === 'DELETE')).path, '/trips/T1/visits/V2');
      // Past the stage it was planned at, a visit missed is not proposed again.
      w.today = '2027-07-14';
      w.trip.visits.push({ id: 'V9', title: 'Jardins de la Fontaine', day: '2027-07-12', time: null, addedBy: 'me' });
      await page.reload();
      await page.waitForSelector('#panel-today .tt-step');
      assert.equal(await page.locator('#panel-today [data-stop^="missed:"]').count(), 0);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): a visit whose time has passed, not marked done, says so on its round until it is`, async () => {
    const w = world();
    w.today = '2027-07-11';
    w.phase = 'during';
    w.localTime = '12:00';
    const { page, context, errors } = await open(`${prefix}/today/`, { w, device: PHONE });
    try {
      const head = '#panel-today [data-stop="visit:V1"] .tt-step-head';
      await page.waitForSelector(`${head}[data-late]`);
      assert.match(await text(page, `${head} .tt-step-late`), /pas encore marqué|not marked done/);
      await holdDown(page, head);
      await page.waitForSelector(`${head}[data-done="true"]`);
      assert.equal(await page.locator(`${head}[data-late]`).count(), 0);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): a visit at a time has a reminder pill under its buttons, the member's own in the trip's calendar`, async () => {
    const w = world();
    w.today = '2027-07-11';
    w.phase = 'during';
    w.localTime = '09:00';
    const { page, context, errors } = await open(`${prefix}/today/`, { w, device: PHONE });
    try {
      await page.click('#panel-today [data-stop="visit:V1"] .tt-step-head');
      const bell = page.locator('#panel-today [data-stop="visit:V1"] [data-action="visit-reminder"]');
      await bell.waitFor();
      const choice = bell.locator('select');
      assert.equal(await choice.inputValue(), '');
      assert.deepEqual(
        await choice.locator('option').allTextContents(),
        lang === 'fr'
          ? ['Aucun rappel', '15 min avant', '30 min avant', '1 h avant']
          : ['No reminder', '15 min before', '30 min before', '1 h before'],
      );
      assert.equal(await bell.locator('span').textContent(), lang === 'fr' ? 'Rappel' : 'Reminder');
      assert.equal(await page.locator('#panel-today [data-stop="visit:V1"] .tt-step-bell').count(), 0);
      // Chosen: sent to Akoste, the pill is lit with what it is, and a bell is beside the hour.
      await choice.selectOption('30');
      await page.waitForSelector('#panel-today [data-stop="visit:V1"] [data-action="visit-reminder"].on');
      assert.deepEqual(
        w.sent.filter(x => x.path.endsWith('/reminder')).map(x => [x.path, x.body]),
        [['/trips/T1/visits/V1/reminder', { minutes: 30 }]],
      );
      assert.equal(
        await page.getAttribute(
          '#panel-today [data-stop="visit:V1"] [data-action="visit-reminder"] select',
          'aria-label',
        ),
        lang === 'fr' ? 'Rappel 30 min avant' : 'Reminder 30 min before',
      );
      assert.equal(
        await page.getAttribute('#panel-today [data-stop="visit:V1"] .tt-step-head .tt-step-bell', 'data-reminder'),
        '30',
      );
      // A visit of the whole day has no reminder: nothing rings for it.
      await page.click('#panel-today [data-stop="visit:V2"] .tt-step-head');
      await page.locator('#panel-today [data-stop="visit:V2"] .tt-acts').waitFor();
      assert.equal(await page.locator('#panel-today [data-stop="visit:V2"] [data-action="visit-reminder"]').count(), 0);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): a visit held down is marked done, and held down again is not`, async () => {
    const w = world();
    w.today = '2027-07-11';
    w.phase = 'during';
    w.localTime = '09:00';
    const { page, context, errors } = await open(`${prefix}/today/`, { w, device: PHONE });
    try {
      const head = '#panel-today [data-stop="visit:V1"] .tt-step-head';
      await page.waitForSelector(head);
      assert.equal(await page.getAttribute(head, 'data-done'), 'false');
      // Held down half a second: marked done at once, sent to Akoste, and the step does not open.
      const box = await page.locator(head).boundingBox();
      await page.mouse.move(box.x + 20, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(700);
      await page.mouse.up();
      await page.waitForSelector(`${head}[data-done="true"]`);
      assert.equal(await page.getAttribute(head, 'aria-expanded'), 'false');
      await page.waitForTimeout(300);
      assert.deepEqual(
        w.sent.filter(x => x.path.endsWith('/done')).map(x => [x.path, x.body]),
        [['/trips/T1/visits/V1/done', { done: true }]],
      );
      // The round shows the check; held down again, the mark is taken back and the round shows the visit's own icon.
      const dot = `${head} .tt-step-dot svg path`;
      const check = 'm5 12.5 4.5 4.5L19 7.5';
      assert.equal(await page.getAttribute(dot, 'd'), check);
      await holdDown(page, head);
      await page.waitForSelector(`${head}[data-done="false"]`);
      assert.notEqual(await page.getAttribute(dot, 'd'), check);
      assert.deepEqual(w.sent.filter(x => x.path.endsWith('/done')).at(-1).body, { done: false });
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): a stage or a free day ahead, touched, opens the search for what to do at the stage slept at`, async () => {
    const w = world();
    // A day past the last stage's nights, free: it opens what to do at the stage last begun.
    w.trip.to = '2027-07-18';
    w.today = '2027-07-11';
    w.phase = 'during';
    w.localTime = '09:00';
    const { page, context, errors } = await open(`${prefix}/today/`, { w, device: PHONE });
    try {
      for (const [stop, stage, town] of [
        ['day:2027-07-12', 'S1', 'Nîmes'],
        ['stage:S2', 'S2', 'Arles'],
        ['day:2027-07-17', 'S3', 'Marseille'],
      ]) {
        while (!(await page.locator(`#panel-today [data-stop="${stop}"]`).count()))
          await page.click('#panel-today [data-action="more-days"]');
        await page.click(`#panel-today [data-stop="${stop}"] .tt-step-head`);
        await page.waitForSelector('#finder-sheet[open] .tt-tiles');
        assert.equal(await page.getAttribute('#finder-sheet .tt-tiles', 'data-stage'), stage);
        // The sheet is named for the stage things are added to, not the trip.
        assert.equal(
          (await page.textContent('#finder-title')).trim(),
          lang === 'fr' ? `Ajouter à ${town}` : `Add to ${town}`,
        );
        assert.equal(
          await page.getAttribute(`#panel-today [data-stop="${stop}"] .tt-step-head`, 'aria-expanded'),
          'false',
        );
        await page.click('#finder-sheet .tt-sheet-close');
        await page.waitForSelector('#finder-sheet:not([open])', { state: 'attached' });
      }
      // The round button opens it at the stage under way again.
      await page.click('[data-action="open-finder"]');
      await page.waitForSelector('#finder-sheet[open] .tt-tiles');
      assert.equal(await page.getAttribute('#finder-sheet .tt-tiles', 'data-stage'), 'S1');
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): arriving at a place ahead says its name, and opens on the way to it`, async () => {
    const w = world();
    w.today = '2027-07-11';
    w.phase = 'during';
    w.localTime = '09:00';
    w.trip.stages[1].booking = { ...w.trip.stages[0].booking };
    const { page, context, errors } = await open(`${prefix}/today/`, { w, device: PHONE });
    try {
      const stop = '#panel-today [data-stop="stay:arrive:S2"]';
      await page.waitForSelector('#panel-today [data-action="more-days"]');
      while (!(await page.locator(stop).count())) await page.click('#panel-today [data-action="more-days"]');
      assert.match(
        await text(page, `${stop} .tt-step-text`),
        /Arrivée au logement.*Mas des Oliviers|Arriving at your place.*Mas des Oliviers/s,
      );
      // The name is seen, not only there: the line under the title shows on a place to sleep.
      assert.equal(await page.locator(`${stop} .tt-step-text > span`).isVisible(), true);
      await page.click(`${stop} .tt-step-head`);
      const to = new URL(await page.getAttribute(`${stop} a[data-route]`, 'href')).searchParams;
      assert.deepEqual([to.get('origin'), to.get('destination')], [null, '43.83,4.37']);
      // Its actions are round buttons beside its round, on the free side, an icon each, named for a reader; no card.
      assert.deepEqual(
        await page.$$eval(`${stop} .tt-acts .tt-act`, acts => acts.map(x => x.getAttribute('aria-label'))),
        lang === 'fr' ? ['Itinéraire', 'Modifier dans le voyage'] : ['Directions', 'Change in the trip'],
      );
      assert.match(await page.getAttribute(`${stop} .tt-act:last-child`, 'href'), /at=stage%3AS2#T1$/);
      assert.equal(await page.locator(`${stop} .tt-step-body`).count(), 0);
      const [act, dot] = await Promise.all([
        page.locator(`${stop} .tt-act`).first().boundingBox(),
        page.locator(`${stop} .tt-step-dot`).boundingBox(),
      ]);
      assert.ok(act.x + act.width <= dot.x, 'on the left of the round, where its words are not');
      // Touched again, they fold back into the round, then are gone.
      await page.click(`${stop} .tt-step-head`);
      await page.waitForSelector(`${stop} .tt-acts.leaving`);
      await page.waitForSelector(`${stop} .tt-acts`, { state: 'detached' });
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): on a day of the trip, what is planned today, by its time, each with the way there`, async () => {
    const w = world();
    w.today = '2027-07-11';
    w.phase = 'during';
    w.weather = {
      place: 'Nîmes',
      timeZone: 'Europe/Paris',
      days: [
        {
          day: '2027-07-11',
          sky: 'clear',
          minC: 14.2,
          maxC: 27.4,
          rainChance: 10,
          windKmh: 12,
          sunrise: '06:05',
          sunset: '21:20',
        },
      ],
      hours: [{ time: '10:00', sky: 'clear', temperatureC: 21.3, rainChance: 5 }],
      // Where the next stage is, on its own days: snow at Arles, where Nîmes' clear sky must not stand in.
      stages: [{ stageId: 'S2', place: 'Arles', days: [{ day: '2027-07-13', sky: 'snow', minC: -1, maxC: 2.6, rainChance: 80, windKmh: 9, sunrise: '06:06', sunset: '21:19' }] }], // prettier-ignore
    };
    const { page, context, errors } = await open(`${prefix}/today/`, { w, device: PHONE });
    try {
      // The day's weather where the trip is, as a scene: a clear, mild day before sunset, and when the sun sets.
      // On a phone, the day's sky is a small stop on the day's thread, its ribbon one touch away.
      await page.waitForSelector('#panel-today [data-stop="sky"]');
      assert.match(await text(page, '#panel-today [data-stop="sky"]'), /21°\s*(Ciel dégagé|Clear sky)/);
      await page.click('#panel-today [data-stop="sky"]');
      await page.waitForSelector('#panel-today #weather');
      assert.match(await text(page, '#panel-today #weather'), /(Ciel dégagé|Clear sky).*21°/s);
      assert.match(await text(page, '#panel-today #weather'), /14°\s\/\s27°/);
      assert.match(await text(page, '#panel-today #weather'), /↓ 21:20/);
      assert.deepEqual(await page.$eval('#weather', el => [el.dataset.mood, el.dataset.time, el.dataset.feel]), [
        'sun',
        'day',
        'warm',
      ]);
      assert.equal(await page.locator('#weather .rb-sun').count(), 1);
      // The day's visits pinned on its ribbon at their time.
      assert.equal(await page.locator('#weather [data-pin="V1"]').count(), 1);
      // At night where the trip is, the moon and the stars, a starry night, and the next sunrise is not today's.
      w.localTime = '22:40';
      w.weather.hours = [{ time: '22:00', sky: 'clear', temperatureC: -2, rainChance: 0 }];
      await page.reload();
      await page.click('#panel-today [data-stop="sky"]');
      await page.waitForSelector('#panel-today #weather.is-night');
      assert.deepEqual(await page.$eval('#weather', el => [el.dataset.mood, el.dataset.time, el.dataset.feel]), [
        'sun',
        'night',
        'freezing',
      ]);
      assert.equal(await page.locator('#weather .rb-moon').count(), 1);
      assert.equal(await page.locator('#weather .wx-stars i').count(), 7);
      // The trip's card takes the same sky: a freezing starry night, its temperature beside the sky's name.
      assert.ok((await page.getAttribute('#hero-short', 'class')).includes('feel-freezing'));
      assert.match(await text(page, '#hero-short .tt-hero-sky'), /-2°\s*(Nuit étoilée|Starry night)/);
      assert.equal(await page.locator('#hero-short .wx-moon').count(), 1);
      assert.match(await text(page, '#panel-today #weather'), /Nuit étoilée|Starry night/);
      assert.match(await text(page, '#panel-today #weather'), /↑ 06:05/);
      // Rain: drops fall; the sun's course still runs behind them.
      w.localTime = '10:00';
      w.weather.hours = [{ time: '2027-07-11T10:00', sky: 'rain', temperatureC: 12, rainChance: 90 }];
      await page.reload();
      await page.click('#panel-today [data-stop="sky"]');
      await page.waitForSelector('#panel-today #weather.sky-rain');
      assert.equal(await page.locator('#weather .wx-drops i').count(), 9);
      // A trip under way is changed from its card.
      assert.match(await page.locator('#hero .tt-open').textContent(), /^(Modifier le voyage|Edit the trip)$/);
      // The pill says the time it is there, scrolled or not; only the sky behind follows the hour scrolled to.
      assert.equal(await text(page, '.tt-sky-clock'), '10:00');
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(300);
      assert.equal(await text(page, '.tt-sky-clock'), '10:00');
      await page.evaluate(() => window.scrollTo(0, 0));
      assert.equal(await page.locator('#weather .rb-sun').count(), 1);
      // The day's steps on the winding path, in the order of the day: the day's own first, then by their time; at 10:00 the
      // visit of 10:00 is under way. A step touched opens on the visit, with « Jour par jour »'s actions.
      await page.waitForSelector('#panel-today #program [data-stop^="visit:"]');
      assert.deepEqual(
        await page.$$eval('#panel-today #program [data-stop^="visit:"]', lis => lis.map(li => li.dataset.stop)),
        ['visit:V2', 'visit:V1'],
      );
      assert.equal(await page.getAttribute('#panel-today [data-stop="visit:V1"]', 'data-when'), 'now');
      assert.equal(await page.getAttribute('#panel-today [data-stop="visit:V2"]', 'data-when'), 'day');
      // After today, the trip one day at a time: each touch brings the next day, or the next stage when one starts that day,
      // with the visits planned on it, reached by a dotted line; past the trip's last day, the next trip.
      assert.equal(await page.locator('#panel-today #program [data-stop^="stage:"]').count(), 0);
      assert.equal(await page.locator('#panel-today [data-stop="next-trip"]').count(), 0);
      const labels = [];
      while (await page.locator('#panel-today [data-action="more-days"]').count()) {
        labels.push(await text(page, '#panel-today [data-action="more-days"]'));
        await page.click('#panel-today [data-action="more-days"]');
      }
      const [day, stage, trip] =
        lang === 'fr'
          ? ['Voir le prochain jour', 'Voir la prochaine étape', 'Voir le prochain voyage']
          : ['See the next day', 'See the next stage', 'See the next trip'];
      assert.deepEqual(labels, [day, stage, day, stage, day, day, trip]);
      assert.deepEqual(await page.$$eval('#panel-today #program [data-day]', lis => lis.map(li => li.dataset.stop)), [
        'day:2027-07-12',
        'stay:leave:S1',
        'journey:move:S2',
        'stage:S2',
        'day:2027-07-14',
        'later-visit:V3',
        'stay:leave:S2',
        'journey:move:S3',
        'stage:S3',
        'day:2027-07-16',
        'stay:leave:S3',
        'day:2027-07-17',
        'journey:back',
        'next-trip',
      ]);
      // Each change of city is a step of its own, with the icon of the way there; the way back, the traveller's own: by train to
      // Lyon at 18:00.
      assert.match(await text(page, '#panel-today [data-stop="journey:move:S2"] .tt-step-text'), /Nîmes → Arles/);
      assert.match(
        await text(page, '#panel-today [data-stop="journey:back"] .tt-step-text'),
        /18:00.*(Retour à Lyon|Back to Lyon).*Arles|18:00.*(Retour à Lyon|Back to Lyon)/s,
      );
      assert.match(
        await page.getAttribute('#panel-today [data-stop="journey:back"] .tt-step-dot path', 'd'),
        /^M6 3h12/,
      );
      // Each journey opens on its route: from the place left to the place reached, by the way the traveller travels.
      const routeOf = async stop => {
        await page.click(`#panel-today [data-stop="${stop}"] .tt-step-head`);
        return new URL(await page.getAttribute(`#panel-today [data-stop="${stop}"] a[data-route]`, 'href'))
          .searchParams;
      };
      const move = await routeOf('journey:move:S2');
      assert.deepEqual(
        [move.get('origin'), move.get('destination'), move.get('travelmode')],
        ['43.836,4.36', '43.677,4.63', 'driving'],
      );
      const back = await routeOf('journey:back');
      assert.deepEqual(
        [back.get('origin'), back.get('destination'), back.get('travelmode')],
        ['43.296,5.37', '45.76,4.84', 'transit'],
      );
      // Leaving a place says by when, as its house rules give it, with the day it opens: before 11:00 on the 13th at Nîmes.
      assert.match(
        await text(page, '#panel-today [data-stop="stay:leave:S1"] .tt-step-text'),
        /13 juil\. · 11:00.*Départ du logement.*Mas des Oliviers|13 Jul · 11:00.*Leaving your place.*Mas des Oliviers/s,
      );
      // A later stage's weather is its own place's: snow and 3° at Arles on the 13th.
      assert.equal(await page.getAttribute('#panel-today [data-stop="stage:S2"] .tt-step-wx', 'data-sky'), 'snow');
      assert.match(await text(page, '#panel-today [data-stop="stage:S2"] .tt-step-wx'), /^3°$/);
      assert.match(
        await text(page, '#panel-today [data-stop="stage:S2"] .tt-step-text'),
        /Arles.*2 nuits|Arles.*2 nights/s,
      );
      assert.equal(await page.locator('#panel-today .tt-trail-later').count(), 1);
      // The path opens on « C’est parti ! », not on a departure.
      assert.equal(
        (await text(page, '#panel-today .tt-step-start')).trim(),
        lang === 'fr' ? 'C’est parti !' : 'Let’s go!',
      );
      // Each step with its hour says it, with the weather forecast for that hour: rain and 12° at 10:00.
      assert.match(await text(page, '#panel-today [data-stop="visit:V1"] .tt-step-text small'), /^10:00\s*12°$/);
      assert.equal(await page.getAttribute('#panel-today [data-stop="visit:V1"] .tt-step-wx', 'data-sky'), 'rain');
      // Touched, a visit opens on three round buttons: its guide asked of an assistant, the way to it, the trip where it is changed
      // or removed (it is validated by holding its round); a reminder before its time is a small pill under them.
      await page.click('#panel-today [data-stop="visit:V1"] .tt-step-head');
      const acts = '#panel-today [data-stop="visit:V1"] .tt-acts .tt-act';
      await page.waitForSelector(acts);
      assert.deepEqual(
        await page.$$eval(acts, xs => xs.map(x => x.getAttribute('aria-label'))),
        lang === 'fr'
          ? ['Créer le guide de la visite', 'Itinéraire', 'Modifier dans le voyage']
          : ['Create the guide to the visit', 'Directions', 'Change in the trip'],
      );
      // A gear opens the trip where the visit is, to change it there.
      assert.match(await page.getAttribute(`${acts}:last-child`, 'href'), /^\.\.\/trips\/\?(.*&)?at=visit%3AV1#T1$/);
      assert.equal(
        new URL(await page.getAttribute(`${acts}[data-route]`, 'href')).searchParams.get('destination'),
        '43.835,4.36',
      );
      // A visit with no place has no way to it.
      await page.click('#panel-today [data-stop="visit:V2"] .tt-step-head');
      await page.waitForSelector('#panel-today [data-stop="visit:V2"] .tt-acts');
      assert.equal(await page.locator('#panel-today [data-stop="visit:V2"] .tt-act[data-route]').count(), 0);
      // Nothing planned on a day: said, with what to do around one touch away.
      w.trip.visits = [];
      await page.reload();
      await page.waitForSelector('#panel-today [data-action="program-find"]');
      // Before the trip, no such card.
      w.phase = 'before';
      w.today = '2027-07-09';
      await page.reload();
      await page.waitForSelector('#panel-today .tt-hero');
      assert.equal(await page.locator('#program').count(), 0);
      assert.equal(await page.locator('#weather').count(), 0);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): the messages name the hosts of the trip's stays, to write to with no conversation yet`, async () => {
    const { page, context, errors } = await open(`${prefix}/today/`, { w: world({ conversations: false }) });
    try {
      await page.waitForSelector('#messages li[data-host="L1"]');
      assert.ok((await text(page, '#messages li[data-host="L1"]')).includes('Mas des Oliviers'));
      const href = await page.getAttribute('#messages li[data-host="L1"] a', 'href');
      assert.ok(href.startsWith('../messages/?') && href.includes('listing=L1') && href.includes('booking=B1'), href);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): with no trip, a new one, which the page then shows`, async () => {
    const none = world({ trips: false });
    // With no trip, what is planned today in one's own calendar (the device's day), each line opening the calendar.
    const d = new Date();
    const mine = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    none.entries = [{ id: 'AE1', origin: 'entry', title: 'Aquarium', kind: 'culture', day: mine, time: '15:00', place: { name: 'La Rochelle', lat: 46.15, lng: -1.15 }, note: 'Billets au guichet' }]; // prettier-ignore
    const { page, context, errors, w } = await open(`${prefix}/today/`, { w: none });
    try {
      await page.waitForSelector('#no-trip');
      await page.waitForSelector('#today-entries [data-entry="AE1"]');
      assert.ok((await text(page, '#today-entries')).includes('15:00'));
      // Touched, it opens in place as a trip's visit does: its note, the way there, the calendar to change it (the owner).
      await page.click('#today-entries .tt-entry-head');
      await page.waitForSelector('#today-entries [data-route]');
      assert.ok((await text(page, '#today-entries')).includes('Billets au guichet'));
      assert.equal(await page.getAttribute('#today-entries [data-edit-entry="AE1"]', 'href'), '../calendar/?at=AE1');
      // Its guide, with no trip (the owner, 1 January 2027): asked of the traveller's assistant, the request naming the entry.
      await page.click('#today-entries [data-action="entry-guide"]');
      const sheet = page.locator('dialog.visit-guide-sheet[open]');
      await sheet.waitFor();
      assert.equal(await sheet.locator('[data-assistant]').count(), 2);
      assert.equal(await sheet.locator('[data-shared-guides]').count(), 0);
      const request = decodeURIComponent(await sheet.locator('[data-assistant]').first().getAttribute('href'));
      assert.ok(request.includes('entryId AE1') && request.includes('save_calendar_entry_guide'), request);
      await sheet.locator('.visit-guide-icon-btn').click();
      await page.waitForSelector('dialog.visit-guide-sheet', { state: 'detached' });
      assert.ok((await text(page, '#no-trip')).includes(t.noTrip));
      assert.equal(await page.getAttribute('#no-trip a.pill-btn.primary', 'href'), '../search/');
      // With no trip, wandering where the traveller is: the device's position opens the cards of things to do around it, today,
      // over the page — not the calendar (the owner, 1 January 2027). Kept, one goes to their calendar; passed, it is not proposed again.
      await context.grantPermissions(['geolocation']);
      await context.setGeolocation({ latitude: 46.16031, longitude: -1.15112 });
      // Opened from a page already scrolled down, the window is on the screen, not at the page's top (the owner, 1 January 2027).
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.click('#wander-here [data-action="wander-here"]');
      // As « Flâner à … » at a stage, a menu first: the outings, the places to see, where to sleep, a link of one's own — the
      // tables only when some were found (the owner, 1 January 2027).
      await page.waitForSelector('#near-menu[open] [data-scope="events"]');
      // Opened from a page scrolled down, the menu is on the screen, not where the page's flow puts it (the owner, 1 January 2027).
      const menuBox = await page.$eval('#near-menu', d => {
        const box = d.getBoundingClientRect();
        return [getComputedStyle(d).position, box.top >= 0 && box.bottom <= innerHeight + 1, box.top, box.bottom];
      });
      assert.equal(menuBox[0], 'fixed');
      assert.ok(menuBox[1], menuBox.join(' '));
      assert.deepEqual(
        await page.locator('#near-menu [data-scope]').evaluateAll(all => all.map(e => e.dataset.scope)),
        ['events', 'sights', 'stays', 'walk', 'link'],
      );
      assert.match(await page.getAttribute('#near-menu [data-scope="stays"]', 'href'), /^\.\.\/search\/\?south=46\.07/);
      assert.equal(await page.getAttribute('#near-menu [data-scope="walk"]', 'href'), '../walk/');
      assert.deepEqual(await axe(page), []);
      await page.click('#near-menu [data-scope="events"]');
      await page.waitForSelector('[data-near-deck][open] .deck-card');
      const held = await page.$eval('[data-near-deck]', d => [
        getComputedStyle(d).position,
        d.getBoundingClientRect().top,
      ]);
      assert.equal(held[0], 'fixed');
      assert.ok(held[1] >= 0 && held[1] < 100, String(held[1]));
      assert.match(page.url(), /\/today\//);
      const asked = w.sent.find(x => x.path === '/activities').query;
      assert.ok(asked.startsWith('lat=46.1603&lng=-1.1511&from='), asked);
      assert.ok((await text(page, '[data-near-deck] .deck-card')).includes('Concert sur le port'));
      // Its distance opens the place on Google Maps, in a new tab (the owner, 1 January 2027).
      const map = page.locator('[data-near-deck] .deck-card [data-map]');
      assert.equal(await map.getAttribute('href'), 'https://www.google.com/maps/search/?api=1&query=46.155,-1.152');
      assert.equal(await map.getAttribute('target'), '_blank');
      // A description cut short fades under « Voir plus »; opened, it is read whole and the picture shrinks to a band.
      await page.setViewportSize({ width: 375, height: 812 });
      const card = page.locator('[data-near-deck] .deck-card');
      await card.locator('[data-action="deck-more"]').click();
      assert.ok(await card.evaluate(c => c.classList.contains('reading')));
      const whole = await card.locator('.deck-card-summary').evaluate(p => p.scrollHeight <= p.clientHeight + 1);
      assert.ok(whole, 'the description read whole');
      const band = await card.locator('.deck-hero').evaluate(h => Math.round(h.getBoundingClientRect().height));
      assert.ok(band < 160, String(band));
      await card.locator('[data-action="deck-more"]').click();
      assert.ok(!(await card.evaluate(c => c.classList.contains('reading'))));
      await page.setViewportSize(DESKTOP.viewport);
      await page.click('[data-near-deck] [data-action="deck-keep"]');
      await page.waitForSelector('[data-near-deck] [data-deck-end]');
      const kept = w.sent.find(x => x.path === '/agenda/entries').body;
      assert.equal(kept.title, 'Concert sur le port');
      assert.deepEqual(kept.source, { provider: 'DATAtourisme', externalId: 'A1' });
      // At the end of the outings, as at a stage: the places to see, what was passed seen again, farther around, or back.
      const lastAsked = () => w.sent.filter(x => x.path === '/activities').at(-1).query;
      const endOf = async () => {
        await page.waitForSelector('[data-near-deck] [data-deck-end]');
        return page
          .locator('[data-near-deck] .deck-empty-actions [data-action]')
          .evaluateAll(all => all.map(e => e.dataset.action));
      };
      assert.deepEqual(await endOf(), ['deck-other', 'deck-again', 'deck-wider', 'deck-done']);
      await page.click('[data-near-deck] [data-action="deck-other"]');
      await page.waitForFunction(() =>
        document.querySelector('[data-near-deck] .deck-card')?.textContent.includes('Aquarium'),
      );
      assert.equal(await text(page, '#near-deck-title'), t.sightsAround);
      await page.click('[data-near-deck] [data-action="deck-pass"]');
      await endOf();
      assert.ok(w.sent.some(x => x.path === '/agenda/activities/A2/pass'));
      await page.click('[data-near-deck] [data-action="deck-again"]');
      await page.waitForFunction(() =>
        document.querySelector('[data-near-deck] .deck-card')?.textContent.includes('Aquarium'),
      );
      assert.ok(lastAsked().endsWith('&again=true'), lastAsked());
      await page.click('[data-near-deck] [data-action="deck-pass"]');
      assert.deepEqual(await endOf(), ['deck-other', 'deck-wider', 'deck-done']);
      await page.click('[data-near-deck] [data-action="deck-wider"]');
      await page.waitForFunction(() =>
        document.querySelector('[data-near-deck] .deck-card')?.textContent.includes('Aquarium'),
      );
      assert.ok(lastAsked().endsWith('&again=true&wider=true'), lastAsked());
      await page.click('[data-near-deck] [data-action="deck-pass"]');
      assert.deepEqual(await endOf(), ['deck-other', 'deck-done']);
      await page.click('[data-near-deck] [data-action="deck-done"]');
      await page.waitForSelector('[data-near-deck]:not([open])', { state: 'attached' });
      // A link of one's own, kept in the calendar today with the name and the time given.
      await page.click('#wander-here [data-action="wander-here"]');
      await page.click('#near-menu [data-scope="link"]');
      await page.fill('#near-url', 'https://fete.example/');
      await page.fill('#near-name', 'Fête du port');
      await page.fill('#near-time', '21:00');
      await page.click('#near-write button[type="submit"]');
      await page.waitForSelector('#near-menu:not([open])', { state: 'attached' });
      const link = w.sent.filter(x => x.path === '/agenda/entries').at(-1).body;
      assert.deepEqual(
        [link.title, link.url, link.time, link.day],
        ['Fête du port', 'https://fete.example/', '21:00', mine],
      );
      await page.waitForSelector('[data-near-deck]:not([open])', { state: 'attached' });
      await page.fill('#trip-name', 'Provence en famille');
      await page.fill('#trip-from', '2027-07-10');
      await page.fill('#trip-to', '2027-07-17');
      await page.click('#new-trip button[type="submit"]');
      await page.waitForSelector('#hero .tt-stage');
      assert.equal(w.sent.find(x => x.path === '/trips').body.name, 'Provence en famille');
      assert.deepEqual(await axe(page), []);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): what was kept in one's own calendar today is on the day's path, and opens the calendar`, async () => {
    const w = world();
    w.entries = [
      { id: 'AE1', origin: 'entry', title: 'Aquarium', kind: 'culture', day: w.today, time: '15:00', place: { name: 'La Rochelle', lat: 46.15, lng: -1.15 }, note: 'Billets au guichet', url: 'https://aquarium.example/', guide: { guideId: 'GE1', language: 'fr', title: 'L’aquarium', steps: 1, minutes: 20, version: 1 } }, // prettier-ignore
      { id: 'AE2', origin: 'entry', title: 'Demain', kind: 'meal', day: '2027-07-10', time: '12:00' },
    ];
    w.entryGuides = {
      AE1: {
        id: 'GE1',
        tripId: null,
        visitId: 'AE1',
        version: 1,
        language: 'fr',
        title: 'L’aquarium',
        introduction: null,
        minutes: 20,
        steps: [{ id: 'e1', title: 'Le bassin des requins', history: 'Le plus grand bassin de l’aquarium.', whatToSee: [], whatToKnow: [], narration: null, sourceIds: ['s1'] }], // prettier-ignore
        progress: { currentStepId: null, completedStepIds: [], completedSteps: 0 },
        sources: [{ id: 's1', title: 'Aquarium', publisher: null, url: 'https://aquarium.example/', type: 'other' }],
      },
    };
    const { page, context, errors } = await open(`${prefix}/today/`, { w, device: PHONE });
    try {
      const stop = '#panel-today [data-stop="entry:AE1"]';
      await page.waitForSelector(stop);
      assert.ok((await text(page, stop)).includes('Aquarium'));
      assert.ok((await text(page, stop)).includes('15:00'));
      assert.equal(await page.locator('#panel-today [data-stop="entry:AE2"]').count(), 0);
      assert.equal(w.agendaAsked, `from=${w.today}&to=${w.today}`);
      // Touched, it opens as a trip's visit does: its note, the way there, its page, and a gear to the calendar (the owner).
      await page.click(`${stop} .tt-step-head`);
      await page.waitForSelector(`${stop} [data-route]`);
      assert.ok((await text(page, stop)).includes('Billets au guichet'));
      assert.equal(await page.getAttribute(`${stop} [data-entry-page]`, 'href'), 'https://aquarium.example/');
      // Its four rounds (its guide, the way, its page, the calendar) stay beside its round, none over it (the owner, 1 January 2027).
      await page.waitForTimeout(500);
      const dot = await page.locator(`${stop} .tt-step-dot`).boundingBox();
      for (const act of await page.locator(`${stop} .tt-act`).all()) {
        const b = await act.boundingBox();
        assert.ok(b.x + b.width <= dot.x + 1 || b.x >= dot.x + dot.width - 1, JSON.stringify({ b, dot }));
      }
      if (process.env.SCREENSHOTS)
        await page.screenshot({ path: `${process.env.SCREENSHOTS}/today-entry-acts-${lang}.png` });
      // Its guide played as a visit's (ADR 243): read from the entry, a step finished on the entry's own route.
      const player = page.locator(`${stop} [data-guide-player]`);
      await player.waitFor();
      assert.ok((await player.textContent()).includes('Le bassin des requins'));
      assert.equal(await page.locator(`${stop} [data-action="entry-guide"]`).count(), 1);
      await Promise.all([page.waitForURL(/\/calendar\/\?at=AE1/), page.click(`${stop} [data-entry="AE1"]`)]);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`today (${lang}): signed out, the login, and back here`, async () => {
    const { page, context } = await open(`${prefix}/today/`, { signedIn: false });
    try {
      await page.waitForURL(/\/login\//);
      assert.ok(decodeURIComponent(page.url()).includes('/today/'), page.url());
    } finally {
      await context.close();
    }
  });
}
