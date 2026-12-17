// The experiences on the site (site/explore/, site/experience/, site/experiences/, site/admin/moderation/), in a real browser
// (Chromium, through Playwright): a traveller explores what to do around a place found on the map, on dates, by category, free
// only or under a price, the nearest first and page after page; an experience's page shows what its organiser declared as the
// assistants' preview does — the gallery, the hours, the best times and how busy, the next dates with a cancelled one marked, the
// external booking page opened in a new tab without an opener — and an organiser's hostile text stays text; an organiser drafts
// one for their organisation, completes its checklist tool by tool, a refusal said in the page's words, publishes it, finds it in
// explore, unpublishes it and no longer finds it; another account reports it; an administrator upholds the report, which
// suspends it, and reinstates it. In both languages, on a phone and a desktop, in the light and the dark scheme, with axe's WCAG
// 2.2 AA rules and no page wider than the screen. The API and the map's finder are fakes answered here, which keep the state a
// command changes, as the other site tests' fakes do: nothing outside is reached.
// `yarn test:site`; SCREENSHOTS=<dir> also writes a screenshot of each page.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';
import sharp from 'sharp';

const require = createRequire(import.meta.url);
const SITE = join(process.cwd(), 'site');
const AXE = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
const SHOTS = process.env.SCREENSHOTS || '';
const API = 'https://api.akoste.exostic.com/v1';
const NOMINATIM = 'https://nominatim.openstreetmap.org/';

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.xml': 'application/xml', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json' }; // prettier-ignore
const png = (r, g, b) =>
  sharp({ create: { width: 600, height: 400, channels: 3, background: { r, g, b } } })
    .png()
    .toBuffer();
const PHOTOS = {
  'p1.png': await png(20, 120, 110),
  'p2.png': await png(200, 120, 40),
  'p3.png': await png(60, 60, 160),
};

let server;
let origin;
let browser;

before(async () => {
  server = createServer(async (req, res) => {
    let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    const photo = /^\/__photos\/([\w.-]+)$/.exec(path);
    if (photo) {
      res.writeHead(200, { 'content-type': 'image/png' });
      return res.end(PHOTOS[photo[1]] || PHOTOS['p1.png']);
    }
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

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const DESKTOP = { viewport: { width: 1280, height: 900 } };
const HOSTILE = '<img src=x onerror="window.__pwned=1">Lac & "montagne"';
const ACCOUNTS = {
  'tok-organiser': { id: 'acc-org', email: 'organiser@example.com' },
  'tok-traveller': { id: 'acc-trav', email: 'traveller@example.com' },
  'tok-admin': { id: 'acc-admin', email: 'admin@example.com', admin: true },
};
const ANNECY = { lat: 45.8992, lng: 6.1294 };
const day = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

/** An experience as the API answers it, from what a test gives. */
function experience(o) {
  return {
    id: o.id,
    accountId: o.accountId || 'acc-org',
    organisationId: o.organisationId || null,
    status: o.status || 'published',
    defaultLanguage: 'fr',
    language: 'fr',
    title: o.title ?? null,
    description: o.description ?? null,
    translations: o.translations || [],
    categories: o.categories || [],
    location: o.location === undefined ? { latitude: ANNECY.lat + (o.km || 0) / 111, longitude: ANNECY.lng, address: '1 quai de la Tournette', city: 'Annecy', country: 'FR', timeZone: 'Europe/Paris' } : o.location, // prettier-ignore
    access: o.access === undefined ? { mode: 'free', bookingUrl: null } : o.access,
    openingHours: o.openingHours || null,
    bestTimes: o.bestTimes || [],
    photos: o.photos || [],
    price: o.price === undefined ? { free: true, indicative: true } : o.price,
    draftedAt: '2026-12-01T10:00:00.000Z',
    publishedAt: o.status === 'draft' ? null : '2026-12-02T10:00:00.000Z',
    unpublishedAt: null,
    archivedAt: null,
    suspendedAt: o.suspendedAt || null,
    i18n: o.i18n || {},
  };
}

const occurrence = (experienceId, id, startDay, status = 'scheduled', capacity = 20) => ({
  id,
  experienceId,
  start: `${startDay}T10:00`,
  end: `${startDay}T12:30`,
  timeZone: 'Europe/Paris',
  startsAt: `${startDay}T09:00:00.000Z`,
  endsAt: `${startDay}T11:30:00.000Z`,
  capacity,
  status,
  cancelledAt: status === 'cancelled' ? '2026-12-10T10:00:00.000Z' : null,
});

/** The fake API's state: the experiences, their dates, the reports, the operations, and what was asked. */
function world() {
  const x = new Map();
  const add = o => x.set(o.id, experience(o));
  add({
    id: 'x-lake',
    title: HOSTILE,
    description: 'Une balade au bord du lac.\nPrévoir des chaussures.',
    categories: ['nature', 'family'],
    access: { mode: 'external', bookingUrl: 'https://booking.example.com/lac?x=1' },
    price: { free: false, perAdult: 1250, perChild: 600, currency: 'EUR', indicative: true },
    photos: ['p1.png', 'p2.png', 'p3.png'].map((p, i) => ({ id: `ph-${i}`, url: `${origin}/__photos/${p}`, type: 'image/png', size: 1000, addedAt: '2026-12-01T10:00:00.000Z' })), // prettier-ignore
    openingHours: { week: { mon: [], tue: [{ from: '09:00', to: '12:00' }, { from: '14:00', to: '18:00' }], wed: [], thu: [], fri: [], sat: [{ from: '10:00', to: '24:00' }], sun: [] }, closedDates: [day(40)] }, // prettier-ignore
    bestTimes: [
      { months: [6, 7, 8], from: '07:00', to: '09:00', crowd: 'quiet' },
      { months: null, from: '14:00', to: '17:00', crowd: 'busy' },
    ],
    i18n: { en: { title: 'Lake walk', description: 'A walk by the lake.' } },
    translations: ['en'],
  });
  add({ id: 'x-museum', title: 'Musée du château', description: 'Le château.', categories: ['heritage'], km: 3, price: { free: false, perAdult: 900, perChild: null, currency: 'EUR', indicative: true } }); // prettier-ignore
  add({
    id: 'x-concert',
    title: 'Concert au port',
    description: 'Un concert.',
    categories: ['shows-and-concerts'],
    km: 1,
  });
  for (let i = 0; i < 11; i++)
    add({ id: `x-trail-${i}`, title: `Sentier ${i + 1}`, description: 'Un sentier.', categories: ['sport'], km: 4 + i }); // prettier-ignore
  add({ id: 'x-far', title: 'Très loin', description: 'Loin.', categories: ['nature'], km: 300 });
  const occurrences = new Map([
    ['x-lake', [occurrence('x-lake', 'o-1', day(5)), occurrence('x-lake', 'o-2', day(12), 'cancelled'), occurrence('x-lake', 'o-3', day(19))]], // prettier-ignore
    ['x-concert', [occurrence('x-concert', 'o-c', day(60), 'scheduled', null)]],
  ]);
  return { x, occurrences, reports: [], operations: new Map(), sent: [], asked: [], next: 1 };
}

const distanceKm = (a, b) => {
  const r = d => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2; // prettier-ignore
  return 2 * 6371 * Math.asin(Math.sqrt(h));
};

/** What an experience's reader reads: in the language asked when it is translated into it, with its next dates. */
function read(w, e, language) {
  const lang = (language || '').slice(0, 2);
  const t = e.i18n[lang] && e.defaultLanguage !== lang ? { ...e.i18n[lang], language: lang } : null;
  const { i18n, ...rest } = e;
  void i18n;
  const next = (w.occurrences.get(e.id) || []).filter(o => o.status === 'scheduled' && o.start.slice(0, 10) >= day(0)).slice(0, 5); // prettier-ignore
  return { ...rest, ...(t || {}), nextOccurrences: next, digest: 'd-' + e.id };
}

function checklist(w, e) {
  const steps = [
    { key: 'description', done: !!(e.title && e.description && e.categories.length), required: true },
    { key: 'location', done: !!e.location, required: true },
    { key: 'access', done: !!e.access, required: true },
    { key: 'price', done: !!e.price, required: true },
    { key: 'photos', done: e.photos.length > 0, required: false },
    { key: 'schedule', done: !!(e.openingHours || e.bestTimes.length || (w.occurrences.get(e.id) || []).length), required: false }, // prettier-ignore
    { key: 'translations', done: e.translations.length > 0, required: false },
  ];
  const CODES = { description: 'ExperienceDescriptionMissing', location: 'ExperienceLocationMissing', access: 'ExperienceAccessMissing', price: 'ExperiencePriceMissing' }; // prettier-ignore
  return {
    experienceId: e.id,
    status: e.status,
    progress: { done: steps.filter(s => s.done).length, total: steps.length },
    steps,
    publishBlockers: steps.filter(s => s.required && !s.done).map(s => ({ code: CODES[s.key], message: `Missing ${s.key}` })), // prettier-ignore
  };
}

function search(w, q) {
  const point = { lat: Number(q.get('lat')), lng: Number(q.get('lng')) };
  const radius = Number(q.get('radiusKm') || 25);
  const limit = Number(q.get('limit') || 20);
  if (q.get('category') === 'nightlife')
    return { status: 400, data: { error: 'InvalidSearchCategory', message: 'No' } };
  const from = q.get('from');
  const to = q.get('to');
  const found = [...w.x.values()]
    .filter(e => e.status === 'published' && !e.suspendedAt && e.location)
    .map(e => ({ e, km: distanceKm(point, { lat: e.location.latitude, lng: e.location.longitude }) }))
    .filter(({ km }) => km <= radius)
    .filter(({ e }) => !q.get('category') || e.categories.includes(q.get('category')))
    .filter(({ e }) => q.get('free') !== 'true' || (e.price && e.price.free))
    .filter(
      ({ e }) =>
        !q.get('maxPrice') ||
        (e.price &&
          (e.price.free || (e.price.currency === q.get('currency') && e.price.perAdult <= Number(q.get('maxPrice'))))),
    ) // prettier-ignore
    .filter(({ e }) => {
      const dates = (w.occurrences.get(e.id) || []).filter(o => o.status === 'scheduled');
      if (!from || !dates.length) return true;
      return dates.some(o => o.start.slice(0, 10) >= from && o.start.slice(0, 10) <= to);
    })
    .sort((a, b) => a.km - b.km);
  const start = Number(q.get('cursor') || 0);
  const page = found.slice(start, start + limit);
  return {
    status: 200,
    data: {
      experiences: page.map(({ e, km }) => ({
        id: e.id,
        title: e.title,
        language: 'fr',
        categories: e.categories,
        city: e.location.city,
        country: e.location.country,
        accessMode: e.access ? e.access.mode : 'free',
        price: e.price,
        schedule: (w.occurrences.get(e.id) || []).length ? 'occurrences' : e.openingHours ? 'opening-hours' : 'none',
        cover: e.photos[0] || null,
        distanceKm: Math.round(km * 10) / 10,
      })),
      nextCursor: start + limit < found.length ? String(start + limit) : null,
    },
  };
}

/** The fake API: answers a request as the API would, and keeps what a command changes. */
function answer(w, method, url, headers, body, raw) {
  const u = new URL(url);
  const path = u.pathname.replace(/^\/v1/, '');
  w.asked.push(`${method} ${path}${u.search}`);
  const me = ACCOUNTS[(headers.authorization || '').replace('Bearer ', '')] || null;
  const json = (status, data) => ({ status, data });
  const op = (result, error) => {
    const id = 'op-' + w.next++;
    w.operations.set(id, error ? { status: 'ERROR', error } : { status: 'SUCCESS', result });
    w.sent.push({ method, path, body, error: error || null });
    return json(202, { operationId: id });
  };
  const operation = /^\/operations\/(.+)$/.exec(path);
  if (operation) return json(200, w.operations.get(operation[1]) || { status: 'PENDING' });
  if (path === '/conversations/unread') return json(200, { total: 0 });
  if (path === '/accounts/me/notifications') return json(200, { unread: 0, items: [] });
  if (path === '/team-conversations') return json(200, []);
  if (path === '/accounts/me/passport') return json(404, { error: 'NotFound' });
  if (path === '/accounts/me')
    return me ? json(200, { ...me, roles: ['traveller'] }) : json(401, { error: 'NotSignedIn' });
  if (path === '/admin/verification-requests')
    return me && me.admin ? json(200, []) : json(403, { error: 'NotAllowed' });
  if (path === '/organisations/mine')
    return json(200, me && me.id === 'acc-org' ? [{ id: 'org-1', name: 'Les Guides du Lac', ownerId: 'acc-org', listingIds: [], members: [] }] : []); // prettier-ignore
  if (method === 'GET' && path === '/experiences') return search(w, u.searchParams);
  const organises = e => me && (e.accountId === me.id || (e.organisationId === 'org-1' && me.id === 'acc-org'));
  if (method === 'GET' && path === '/my/experiences') {
    if (!me) return json(401, { error: 'NotSignedIn' });
    return json(
      200,
      [...w.x.values()].filter(organises).map(e => read(w, e)),
    );
  }
  if (method === 'POST' && path === '/experiences') {
    if (!me) return json(401, { error: 'NotSignedIn' });
    const id = 'x-new-' + w.next;
    w.x.set(id, { ...experience({ id, status: 'draft', accountId: me.id, organisationId: body && body.organisationId, location: null, access: null, price: null }), defaultLanguage: null, language: null }); // prettier-ignore
    return op({ id });
  }
  const occurrenceCancel = /^\/occurrences\/([^/]+)\/cancel$/.exec(path);
  if (occurrenceCancel) {
    for (const list of w.occurrences.values())
      for (const o of list)
        if (o.id === occurrenceCancel[1]) {
          if (o.status === 'cancelled') return op(null, 'OccurrenceAlreadyCancelled');
          o.status = 'cancelled';
          return op({ id: o.id });
        }
    return json(404, { error: 'NotFound' });
  }
  const report = /^\/admin\/reports\/([^/]+)\/(uphold|dismiss)$/.exec(path);
  if (report) {
    if (!me || !me.admin) return json(403, { error: 'NotAnAdministrator' });
    const r = w.reports.find(each => each.id === report[1]);
    if (!r || r.status !== 'open') return json(409, { error: 'ReportAlreadyClosed' });
    if (!body || !String(body.note || '').trim()) return json(422, { error: 'InvalidClosingNote' });
    r.status = report[2] === 'uphold' ? 'upheld' : 'dismissed';
    if (r.status === 'upheld' && r.kind === 'experience') w.x.get(r.subjectId).suspendedAt = '2026-12-17T10:00:00.000Z';
    w.sent.push({ method, path, body });
    return json(200, { id: r.id, status: r.status });
  }
  if (method === 'GET' && path === '/admin/reports') {
    if (!me || !me.admin) return json(403, { error: 'NotAnAdministrator' });
    return json(200, w.reports.filter(r => r.status === 'open').map(({ status, ...r }) => (void status, { ...r, digest: 'd' }))); // prettier-ignore
  }
  const reinstate = /^\/admin\/experiences\/([^/]+)\/reinstate$/.exec(path);
  if (reinstate) {
    const e = w.x.get(reinstate[1]);
    if (!e) return json(404, { error: 'NotFound' });
    if (!String((body && body.note) || '').trim()) return op(null, 'InvalidReinstatementNote');
    if (!e.suspendedAt) return op(null, 'ExperienceNotSuspendedByModeration');
    e.suspendedAt = null;
    return op({ id: e.id, status: e.status });
  }
  const m = /^\/experiences\/([^/]+)(\/.*)?$/.exec(path);
  if (!m) return json(404, { error: 'NotFound' });
  const e = w.x.get(m[1]);
  const rest = m[2] || '';
  if (!e) return json(404, { error: 'NotFound' });
  const visible = (e.status === 'published' && !e.suspendedAt) || organises(e) || (me && me.admin);
  if (method === 'GET' && rest === '') return visible ? json(200, read(w, e, headers['accept-language'])) : json(404, { error: 'NotFound' }); // prettier-ignore
  if (method === 'GET' && rest === '/occurrences') return visible ? json(200, w.occurrences.get(e.id) || []) : json(404, { error: 'NotFound' }); // prettier-ignore
  if (method === 'GET' && rest === '/checklist') return organises(e) ? json(200, checklist(w, e)) : json(404, { error: 'NotFound' }); // prettier-ignore
  if (method === 'POST' && rest === '/report') {
    if (!me) return json(401, { error: 'NotSignedIn' });
    if (organises(e)) return json(422, { error: 'CannotReportThisExperience' });
    const r = { id: 'r-' + w.next++, kind: 'experience', subjectId: e.id, reporterId: me.id, reason: body.reason, details: body.details || null, createdAt: '2026-12-17T09:00:00.000Z', status: 'open' }; // prettier-ignore
    w.reports.push(r);
    w.sent.push({ method, path, body });
    return json(201, { id: r.id });
  }
  if (!me) return json(401, { error: 'NotSignedIn' });
  if (!organises(e)) return op(null, 'NotAnExperienceOrganiser');
  if (method === 'PUT' && rest === '') {
    if (!(body.categories.length >= 1 && body.categories.length <= 3)) return op(null, 'InvalidCategories');
    if (!body.title.trim()) return op(null, 'InvalidTitle');
    Object.assign(e, { defaultLanguage: body.defaultLanguage, language: body.defaultLanguage, title: body.title, description: body.description, categories: body.categories }); // prettier-ignore
    return op({ id: e.id });
  }
  const translation = /^\/translations\/([\w-]+)$/.exec(rest);
  if (method === 'PUT' && translation) {
    if (translation[1] === e.defaultLanguage) return op(null, 'TranslationInDefaultLanguage');
    e.i18n[translation[1]] = { title: body.title, description: body.description };
    if (!e.translations.includes(translation[1])) e.translations.push(translation[1]);
    return op({ id: e.id });
  }
  if (method === 'PUT' && rest === '/location') {
    if (!['FR', 'CH', 'IT'].includes(body.country)) return op(null, 'InvalidCountry');
    if (body.timeZone !== 'Europe/Paris') return op(null, 'InvalidTimeZone');
    e.location = { ...body };
    return op({ id: e.id });
  }
  if (method === 'PUT' && rest === '/access') {
    if (body.mode === 'external' && !body.bookingUrl) return op(null, 'BookingAddressMissing');
    if (body.mode === 'external' && !/^https:\/\//.test(body.bookingUrl)) return op(null, 'InvalidBookingAddress');
    e.access = { mode: body.mode, bookingUrl: body.mode === 'external' ? body.bookingUrl : null };
    return op({ id: e.id });
  }
  if (method === 'PUT' && rest === '/price') {
    if (!body.free && !(body.perAdult > 0)) return op(null, 'InvalidPrice');
    e.price = body.free ? { free: true, indicative: true } : { free: false, perAdult: body.perAdult, perChild: body.perChild, currency: body.currency, indicative: true }; // prettier-ignore
    return op({ id: e.id });
  }
  if (method === 'PUT' && rest === '/opening-hours') {
    const days = Object.keys(body.week);
    if (!days.length && !(body.closedDates || []).length) e.openingHours = null;
    else e.openingHours = { week: Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map(d => [d, body.week[d] || []])), closedDates: body.closedDates || [] }; // prettier-ignore
    return op({ id: e.id });
  }
  if (method === 'PUT' && rest === '/best-times') {
    if (body.times.some(t => !/^\d\d:\d\d$/.test(t.from) || !/^\d\d:\d\d$/.test(t.to)))
      return op(null, 'InvalidBestTimes');
    e.bestTimes = body.times.map(t => ({ ...t, months: t.months || null }));
    return op({ id: e.id });
  }
  if (method === 'POST' && rest === '/occurrences') {
    if (!body.start || !body.end) return op(null, 'InvalidOccurrenceTime');
    const list = w.occurrences.get(e.id) || [];
    const ids = [];
    const until = body.repeatWeeklyUntil || body.start.slice(0, 10);
    for (
      let d = new Date(body.start.slice(0, 10));
      d.toISOString().slice(0, 10) <= until;
      d = new Date(d.getTime() + 7 * 86400000)
    ) {
      // prettier-ignore
      const o = occurrence(e.id, 'o-' + w.next++, d.toISOString().slice(0, 10), 'scheduled', body.capacity);
      list.push(o);
      ids.push(o.id);
    }
    w.occurrences.set(e.id, list);
    return op({ ids });
  }
  if (method === 'POST' && rest === '/publish') {
    const blockers = checklist(w, e).publishBlockers;
    if (blockers.length) return op(null, blockers[0].code);
    e.status = 'published';
    return op({ id: e.id });
  }
  if (method === 'POST' && rest === '/unpublish') {
    if (e.status !== 'published') return op(null, 'ExperienceNotPublished');
    e.status = 'unpublished';
    return op({ id: e.id });
  }
  if (method === 'POST' && rest === '/archive') {
    e.status = 'archived';
    return op({ id: e.id });
  }
  if (method === 'POST' && rest === '/photos' && u.searchParams.get('name')) {
    if (!raw || !raw.length) return op(null, 'InvalidPhotoSize');
    const photo = { id: 'ph-' + w.next++, url: `${origin}/__photos/p2.png`, type: 'image/png', size: raw.length, addedAt: '2026-12-17T10:00:00.000Z' }; // prettier-ignore
    e.photos.push(photo);
    return op(photo);
  }
  if (method === 'PUT' && rest === '/photos/order') {
    e.photos = body.photoIds.map(id => e.photos.find(p => p.id === id));
    return op({ photos: e.photos });
  }
  const removal = /^\/photos\/([^/]+)\/remove$/.exec(rest);
  if (method === 'POST' && removal) {
    e.photos = e.photos.filter(p => p.id !== removal[1]);
    return op({ photos: e.photos });
  }
  return json(404, { error: 'NotFound' });
}

/** The map's finder: Annecy and an address there; anything else is nowhere. */
function nominatim(url) {
  const q = new URL(url).searchParams.get('q') || '';
  if (/annecy/i.test(q))
    return [{ lat: String(ANNECY.lat), lon: String(ANNECY.lng), display_name: 'Annecy, Haute-Savoie, France', address: { house_number: '3', road: 'Quai de la Tournette', city: 'Annecy', country_code: 'fr' } }]; // prettier-ignore
  return [];
}

async function open(w, path, { device = DESKTOP, colorScheme = 'light', token = null } = {}) {
  const context = await browser.newContext({ ...device, colorScheme, reducedMotion: 'reduce' });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const request = route.request();
    const url = request.url();
    if (url.startsWith(API)) {
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204 });
      const raw = request.postDataBuffer();
      const isJson = (request.headers()['content-type'] || '').includes('json');
      const body = raw && isJson ? JSON.parse(raw.toString('utf8')) : null;
      const { status, data } = answer(w, request.method(), url, request.headers(), body, isJson ? null : raw);
      return route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(data) }); // prettier-ignore
    }
    if (url.startsWith(NOMINATIM)) {
      w.asked.push('nominatim ' + new URL(url).searchParams.get('q'));
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(nominatim(url)) }); // prettier-ignore
    }
    return route.abort();
  });
  if (token) await context.addInitScript(t => localStorage.setItem('akoste.token', t), token);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', dialog => {
    w.dialogs = [...(w.dialogs || []), dialog.message()];
    dialog.accept();
  });
  await page.goto(`${origin}${path}`);
  return { page, context, errors };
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

async function fits(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `the page is ${overflow}px wider than the screen`);
}

async function shot(page, name) {
  if (!SHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
}

const LANGS = [
  { lang: 'fr', base: '', h1: 'Explorer', found: n => `${n} expériences autour de Annecy`, title: 'Mes expériences', perAdult: /12,50\s€ par adulte/, free: 'Gratuit', none: /Aucune expérience publiée autour de Nowhere-ville|introuvable/, notFound: 'Le lieu « Nowhere-ville » est introuvable sur la carte ; essayez une ville ou une adresse.', refusedCategory: 'Choisissez une catégorie de la liste.', categoryLabel: 'Vie nocturne', more: 'Résultats suivants', cancelled: 'annulée', tuesday: 'mardi', crowdQuiet: 'Peu de monde', categoriesRefused: 'Choisissez de 1 à 3 catégories de la liste.', hoursSaved: 'Horaires enregistrés.', bestSaved: 'Meilleurs moments enregistrés.', reportSent: 'Signalement envoyé. L’équipe de modération le lit.' }, // prettier-ignore
  { lang: 'en', base: '/en', h1: 'Explore', found: n => `${n} experiences around Annecy`, title: 'My experiences', perAdult: /€12\.50 per adult/, free: 'Free', none: /No published experience around/, notFound: 'The place “Nowhere-ville” cannot be found on the map; try a town or an address.', refusedCategory: 'Choose a category from the list.', categoryLabel: 'Nightlife', more: 'Next results', cancelled: 'cancelled', tuesday: 'Tuesday', crowdQuiet: 'Quiet', categoriesRefused: 'Choose 1 to 3 categories from the list.', hoursSaved: 'Opening hours saved.', bestSaved: 'Best times saved.', reportSent: 'Report sent. The moderation team reads it.' }, // prettier-ignore
];

for (const t of LANGS) {
  for (const [deviceName, device] of [
    ['phone', PHONE],
    ['desktop', DESKTOP],
  ]) {
    for (const colorScheme of ['light', 'dark']) {
      test(`${t.base}/explore/ finds the published experiences around a place, the nearest first, as cards (${t.lang}, ${deviceName}, ${colorScheme})`, async () => {
        const w = world();
        const { page, context, errors } = await open(w, `${t.base}/explore/?place=Annecy`, { device, colorScheme });
        try {
          assert.equal((await page.locator('h1').textContent()).trim(), t.h1);
          await page.waitForFunction(() => document.querySelectorAll('#results li').length === 12);
          assert.equal((await page.locator('#results-title').textContent()).trim(), t.found(12));
          const first = page.locator('#results li').first();
          assert.equal(await first.getAttribute('data-experience'), 'x-lake', 'the nearest first');
          assert.equal((await first.locator('h3').textContent()).trim(), HOSTILE, 'an organiser’s title stays text');
          assert.equal(await page.evaluate(() => window.__pwned), undefined);
          assert.match(await first.textContent(), t.perAdult);
          assert.match(await first.locator('a').getAttribute('href'), /\/experience\/#x-lake$/);
          const search = w.asked.find(a => a.startsWith('GET /experiences?'));
          assert.match(search, /lat=45\.8992/);
          assert.equal(
            new URL(page.url()).searchParams.get('lat'),
            '45.89920',
            'the point found is kept in the address',
          );
          await fits(page);
          assert.deepEqual(await axe(page), []);
          assert.deepEqual(errors, []);
          await shot(page, `explore-${t.lang}-${deviceName}-${colorScheme}`);
        } finally {
          await context.close();
        }
      });
    }
  }

  test(`${t.base}/explore/ reads the next results, filters on dates, category, free only and a price, and says an empty or refused search in its words`, async () => {
    const w = world();
    const { page, context, errors } = await open(w, `${t.base}/explore/?place=Annecy`);
    try {
      await page.waitForFunction(() => document.querySelectorAll('#results li').length === 12);
      await page.getByRole('button', { name: t.more }).click();
      await page.waitForFunction(() => document.querySelectorAll('#results li').length === 14);
      assert.ok(w.asked.some(a => a.includes('cursor=12')));
      assert.equal(await page.locator('#more').isHidden(), true, 'no more results, no more button');
      // On dates: the lake's next date is in five days, the concert's in sixty.
      await page.fill('#from', day(4));
      await page.fill('#to', day(6));
      await page.locator('.search-fields button[type="submit"]').click();
      await page.waitForFunction(() => document.querySelectorAll('#results li').length === 12);
      await page.getByRole('button', { name: t.more }).click();
      await page.waitForFunction(() => document.querySelectorAll('#results li').length === 13);
      assert.equal(await page.locator('#results li[data-experience="x-concert"]').count(), 0);
      assert.ok(w.asked.some(a => a.includes(`from=${day(4)}`) && a.includes(`to=${day(6)}`)));
      assert.equal(w.asked.filter(a => a.startsWith('nominatim')).length, 1, 'the same place is not found again');
      // Free only, and a highest price in euros, in the minor unit.
      await page.fill('#from', '');
      await page.fill('#to', '');
      await page.locator('.search-filters summary').click();
      await page.locator('label.chip-pick', { has: page.locator('input[value="heritage"]') }).click();
      await page.fill('#maxPrice', '10');
      await page.locator('.filters-body button[type="submit"]').click();
      await page.waitForFunction(() => document.querySelectorAll('#results li').length === 1);
      assert.ok(w.asked.some(a => a.includes('category=heritage') && a.includes('maxPrice=1000') && a.includes('currency=EUR'))); // prettier-ignore
      assert.equal(new URL(page.url()).searchParams.get('category'), 'heritage');
      // A refusal of the API, by the rule's name.
      await page.locator('.search-filters summary').click();
      await page.locator('label.chip-pick', { has: page.locator('input[value="nightlife"]') }).click();
      await page.locator('.filters-body button[type="submit"]').click();
      await page.waitForFunction(() => document.getElementById('explore-status').classList.contains('error'));
      assert.equal((await page.locator('#explore-status').textContent()).trim(), t.refusedCategory);
      // A place the map does not know.
      await page.fill('#place', 'Nowhere-ville');
      await page.locator('.search-fields button[type="submit"]').click();
      await page.waitForFunction(text => document.getElementById('explore-status').textContent.trim() === text, t.notFound); // prettier-ignore
      // Free only, near Annecy: none of the free ones is heritage.
      await page.fill('#place', 'Annecy');
      await page.locator('.search-filters summary').click();
      await page.locator('label.chip-pick', { has: page.locator('input[value="heritage"]') }).click();
      await page.fill('#maxPrice', '');
      await page.locator('label.chip-pick', { has: page.locator('input[name="free"]') }).click();
      await page.locator('.filters-body button[type="submit"]').click();
      await page.waitForFunction(() => document.getElementById('explore-status').classList.contains('notice'));
      assert.equal(await page.locator('#results li').count(), 0);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  for (const [deviceName, device, colorScheme] of [
    ['desktop', DESKTOP, 'dark'],
    ['phone', PHONE, 'light'],
  ]) {
    test(`${t.base}/experience/ shows an experience as the assistants' preview does, its hostile text as text and its booking page without an opener (${t.lang}, ${deviceName}, ${colorScheme})`, async () => {
      const w = world();
      const { page, context, errors } = await open(w, `${t.base}/experience/#x-lake`, { device, colorScheme });
      try {
        await page.waitForSelector('#experience h1');
        const h1 = (await page.locator('#experience h1').textContent()).trim();
        assert.equal(h1, t.lang === 'en' ? 'Lake walk' : HOSTILE, 'in the reader’s language, as text');
        assert.equal(await page.locator('#experience h1 img').count(), 0);
        assert.equal(await page.evaluate(() => window.__pwned), undefined);
        assert.equal(await page.locator('.gallery a').count(), 3);
        const link = page.locator('a.booking-link');
        assert.equal(await link.getAttribute('href'), 'https://booking.example.com/lac?x=1');
        assert.equal(await link.getAttribute('target'), '_blank');
        assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
        assert.match(await page.locator('.experience-side').textContent(), t.perAdult);
        assert.match(await page.locator('.hours').textContent(), new RegExp(`${t.tuesday}09:00–12:00, 14:00–18:00`, 'i')); // prettier-ignore
        assert.match(await page.locator('.best-times li').first().textContent(), new RegExp(t.crowdQuiet));
        assert.equal(await page.locator('.dates li').count(), 3, 'the cancelled date among the next ones');
        const cancelled = page.locator('.dates li[data-status="cancelled"]');
        assert.equal((await cancelled.locator('.pill').textContent()).trim(), t.cancelled);
        assert.equal(await cancelled.locator('.when').evaluate(e => getComputedStyle(e).textDecorationLine), 'line-through'); // prettier-ignore
        assert.ok(w.asked.some(a => a === 'GET /experiences/x-lake/occurrences'));
        assert.equal(await page.locator('#report').count(), 0, 'nobody signed in: no report');
        // The gallery opens full screen, as a listing's does.
        await page.locator('.gallery-main').click();
        await page.waitForSelector('.lightbox');
        await page.keyboard.press('Escape');
        await fits(page);
        assert.deepEqual(await axe(page), []);
        assert.deepEqual(errors, []);
        await shot(page, `experience-${t.lang}-${deviceName}-${colorScheme}`);
      } finally {
        await context.close();
      }
    });
  }

  test(`${t.base}/experiences/: an organiser drafts for their organisation, completes the checklist, publishes, finds it in explore, unpublishes it (${t.lang})`, async () => {
    const w = world();
    const { page, context, errors } = await open(w, `${t.base}/experiences/`, { device: PHONE, token: 'tok-organiser' }); // prettier-ignore
    try {
      assert.equal((await page.locator('h1').textContent()).trim(), t.title);
      await page.waitForSelector('#create-for');
      await page.selectOption('#create-for', 'org-1');
      await page.locator('#create-form button').click();
      await page.waitForFunction(() => /^#x-new-/.test(location.hash) && document.querySelector('.listing-card.named .x-life .x-steps')); // prettier-ignore
      const sentDraft = w.sent.find(s => s.path === '/experiences');
      assert.deepEqual(sentDraft.body, { organisationId: 'org-1' });
      const id = decodeURIComponent((await page.evaluate(() => location.hash)).slice(1));
      const card = page.locator('.listing-card.named');
      assert.equal(await card.locator('.x-blockers li').count(), 4, 'what publishing would still refuse');
      assert.equal(await page.locator('.listing-card:not(.named)').first().isVisible(), false);
      // What it is: four categories are refused by their rule, in the page's words; then two.
      await card.locator('.x-tool[data-key="description"] > summary').click();
      const describe = card.locator('.x-tool[data-key="description"] form');
      await describe.locator('input[name="title"]').fill('Kayak au lever du soleil');
      await describe.locator('textarea[name="description"]').fill('Une heure de kayak sur le lac, encadrée.');
      for (const c of ['nature', 'sport', 'family', 'relaxation'])
        await describe.locator('label.chip-pick', { has: page.locator(`input[value="${c}"]`) }).click();
      await describe.locator('button[type="submit"]').click();
      await page.waitForFunction(text => document.getElementById('alert').textContent.trim() === text, t.categoriesRefused); // prettier-ignore
      await describe.locator('label.chip-pick', { has: page.locator('input[value="relaxation"]') }).click();
      await describe.locator('label.chip-pick', { has: page.locator('input[value="family"]') }).click();
      await describe.locator('button[type="submit"]').click();
      await page.waitForFunction(() => document.querySelectorAll('.listing-card.named .x-blockers li').length === 3);
      assert.deepEqual(w.x.get(id).categories, ['nature', 'sport']);
      assert.equal(await card.locator('.x-tool[data-key="description"]').evaluate(d => d.open), true, 'the tool stays open'); // prettier-ignore
      // Its place: the address found on the map, the town, the country and the country's zone proposed.
      await card.locator('.x-tool[data-key="location"] > summary').click();
      const placeForm = card.locator('.x-tool[data-key="location"] form');
      await placeForm.locator('input[name="query"]').fill('3 quai de la Tournette, Annecy');
      await placeForm.locator('[data-find]').click();
      await page.waitForFunction(() => document.querySelector('.listing-card.named input[name="timeZone"]').value === 'Europe/Paris'); // prettier-ignore
      assert.equal(await placeForm.locator('input[name="city"]').inputValue(), 'Annecy');
      assert.equal(await placeForm.locator('select[name="country"]').inputValue(), 'FR');
      assert.equal(await placeForm.locator('input[name="address"]').inputValue(), '3 Quai de la Tournette');
      await placeForm.locator('button[type="submit"]').click();
      await page.waitForFunction(() => document.querySelectorAll('.listing-card.named .x-blockers li').length === 2);
      assert.deepEqual(w.x.get(id).location, { latitude: 45.8992, longitude: 6.1294, address: '3 Quai de la Tournette', city: 'Annecy', country: 'FR', timeZone: 'Europe/Paris' }); // prettier-ignore
      // How it is attended: at the organiser's, an address that is not https is refused by its rule.
      await card.locator('.x-tool[data-key="access"] > summary').click();
      const accessForm = card.locator('.x-tool[data-key="access"] form');
      await accessForm.locator('input[value="external"]').check();
      await accessForm.locator('input[name="bookingUrl"]').fill('http://kayak.example.com');
      await accessForm.locator('button[type="submit"]').click();
      await page.waitForFunction(() => document.getElementById('alert').classList.contains('error'));
      await accessForm.locator('input[name="bookingUrl"]').fill('https://kayak.example.com/book');
      await accessForm.locator('button[type="submit"]').click();
      await page.waitForFunction(() => document.querySelectorAll('.listing-card.named .x-blockers li').length === 1);
      // Its indicative price, in euros, sent in cents.
      await card.locator('.x-tool[data-key="price"] > summary').click();
      const priceForm = card.locator('.x-tool[data-key="price"] form');
      await priceForm.locator('input[value="false"]').check();
      await priceForm.locator('input[name="perAdult"]').fill('12,50');
      await priceForm.locator('button[type="submit"]').click();
      await page.waitForFunction(() => !document.querySelector('.listing-card.named .x-blockers'));
      assert.deepEqual(w.x.get(id).price, { free: false, perAdult: 1250, perChild: null, currency: 'EUR', indicative: true }); // prettier-ignore
      // Opening hours: Tuesday from nine to noon, and a closed day.
      await card.locator('.x-tool[data-key="hours"] > summary').click();
      const hoursForm = card.locator('.x-tool[data-key="hours"] form');
      await hoursForm.locator('.x-day[data-day="tue"] [data-add-range]').click();
      await hoursForm.locator('.x-day[data-day="tue"] input[name="from"]').fill('09:00');
      await hoursForm.locator('.x-day[data-day="tue"] input[name="to"]').fill('12:00');
      await hoursForm.locator('[data-add-date]').click();
      await hoursForm.locator('input[name="closed"]').fill(day(30));
      await hoursForm.locator('button[type="submit"]').click();
      await page.waitForFunction(text => document.getElementById('alert').textContent.trim() === text, t.hoursSaved); // prettier-ignore
      const sentHours = w.sent.findLast(s => s.path.endsWith('/opening-hours'));
      assert.deepEqual(sentHours.body, { week: { tue: [{ from: '09:00', to: '12:00' }] }, closedDates: [day(30)] });
      // Best times: summer mornings, quiet.
      await card.locator('.x-tool[data-key="best"] > summary').click();
      const bestForm = card.locator('.x-tool[data-key="best"] form');
      await bestForm.locator('[data-add]').click();
      await bestForm.locator('label.chip-pick', { has: page.locator('input[name="month"][value="7"]') }).click();
      await bestForm.locator('input[name="from"]').fill('06:30');
      await bestForm.locator('input[name="to"]').fill('08:00');
      await bestForm.locator('button[type="submit"]').click();
      await page.waitForFunction(text => document.getElementById('alert').textContent.trim() === text, t.bestSaved); // prettier-ignore
      assert.deepEqual(w.x.get(id).bestTimes, [{ months: [7], from: '06:30', to: '08:00', crowd: 'quiet' }]);
      // Its dates: one every week for three weeks, then one cancelled, confirmed.
      await card.locator('.x-tool[data-key="dates"] > summary').click();
      const datesTool = card.locator('.x-tool[data-key="dates"]');
      await datesTool.locator('input[name="start"]').fill(`${day(5)}T07:00`);
      await datesTool.locator('input[name="end"]').fill(`${day(5)}T08:00`);
      await datesTool.locator('input[name="capacity"]').fill('8');
      await datesTool.locator('input[name="until"]').fill(day(19));
      await datesTool.locator('form button').click();
      await page.waitForFunction(() => document.querySelectorAll('.listing-card.named .x-occurrences li').length === 3);
      assert.deepEqual(w.sent.findLast(s => s.path.endsWith('/occurrences')).body, { start: `${day(5)}T07:00`, end: `${day(5)}T08:00`, capacity: 8, repeatWeeklyUntil: day(19) }); // prettier-ignore
      await datesTool.locator('[data-cancel]').nth(1).click();
      await page.waitForFunction(() => document.querySelectorAll('.listing-card.named .x-occurrences li[data-status="cancelled"]').length === 1); // prettier-ignore
      // Its photos, from the device.
      await card.locator('.x-tool[data-key="photos"] > summary').click();
      await card.locator('.x-tool[data-key="photos"] input[type="file"]').setInputFiles([{ name: 'kayak.png', mimeType: 'image/png', buffer: PHOTOS['p1.png'] }]); // prettier-ignore
      await card.locator('.x-tool[data-key="photos"] form[data-add="file"] button').click();
      await page.waitForFunction(() => document.querySelectorAll('.listing-card.named .photo-grid li').length === 1);
      // A translation.
      await card.locator('.x-tool[data-key="translations"] > summary').click();
      const tr = card.locator('.x-tool[data-key="translations"] form');
      await tr.locator('select[name="lang"]').selectOption(t.lang === 'fr' ? 'en' : 'fr');
      await tr.locator('input[name="title"]').fill('Sunrise kayak');
      await tr.locator('textarea[name="description"]').fill('An hour of kayaking on the lake.');
      await tr.locator('button[type="submit"]').click();
      await page.waitForFunction(() => /anglais|French/.test(document.querySelector('.listing-card.named .x-tool[data-key="translations"] > summary').textContent)); // prettier-ignore
      await fits(page);
      assert.deepEqual(await axe(page), []);
      await shot(page, `experiences-editor-${t.lang}-phone-light`);
      // Published, after the confirmation.
      await card.locator('.x-life button.primary').click();
      await page.waitForFunction(() => document.querySelector('.listing-card.named .summary-pills .pill.published'));
      assert.equal(w.x.get(id).status, 'published');
      assert.equal(w.dialogs.length, 2, 'the cancellation and the publication were each confirmed');
      const explore = await context.newPage();
      await explore.goto(`${origin}${t.base}/explore/?place=Annecy&from=${day(4)}&to=${day(6)}`);
      await explore.waitForSelector(`#results li[data-experience="${id}"]`);
      // Unpublished: no longer found.
      await card.locator('.x-life button', { hasText: t.lang === 'fr' ? 'Dépublier' : 'Unpublish' }).click();
      await page.waitForFunction(() => document.querySelector('.listing-card.named .summary-pills .pill.unpublished'));
      await explore.reload();
      await explore.waitForFunction(() => document.querySelectorAll('#results li').length > 0);
      assert.equal(await explore.locator(`#results li[data-experience="${id}"]`).count(), 0);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`${t.base}/experience/ lets another signed-in account report it, never its organiser, and an administrator upholds the report and reinstates it (${t.lang})`, async () => {
    const w = world();
    const organiser = await open(w, `${t.base}/experience/#x-museum`, { token: 'tok-organiser' });
    try {
      await organiser.page.waitForSelector('#experience h1');
      await organiser.page.waitForTimeout(300);
      assert.equal(await organiser.page.locator('#report').count(), 0, 'its organiser does not report it');
    } finally {
      await organiser.context.close();
    }
    const traveller = await open(w, `${t.base}/experience/#x-museum`, { token: 'tok-traveller' });
    try {
      await traveller.page.waitForSelector('#report-box summary');
      await traveller.page.locator('#report-box summary').click();
      await traveller.page.selectOption('#report-reason', 'inaccurate');
      await traveller.page.fill('#report-details', 'Fermé depuis un an.');
      await traveller.page.locator('#report button').click();
      await traveller.page.waitForFunction(text => document.getElementById('alert').textContent.trim() === text, t.reportSent); // prettier-ignore
      assert.deepEqual(w.reports[0].reason, 'inaccurate');
      assert.deepEqual(traveller.errors, []);
    } finally {
      await traveller.context.close();
    }
    const admin = await open(w, `${t.base}/admin/moderation/`, { token: 'tok-admin', colorScheme: 'dark' });
    try {
      const { page } = admin;
      await page.waitForSelector('.report-card[data-kind="experience"]');
      assert.match(await page.locator('.report-card').textContent(), /Fermé depuis un an\./);
      assert.match(await page.locator('.report-card a').getAttribute('href'), /\/experience\/#x-museum$/);
      await page.locator('.report-card details').first().locator('summary').click();
      await page.locator('.report-card form[data-act="uphold"] textarea').fill('Lieu fermé, confirmé.');
      await page.locator('.report-card form[data-act="uphold"] button').click();
      await page.waitForFunction(() => document.querySelectorAll('.report-card').length === 0);
      assert.ok(w.x.get('x-museum').suspendedAt, 'upholding suspends it');
      assert.deepEqual(await axe(page), []);
      await fits(page);
      await shot(page, `moderation-${t.lang}-desktop-dark`);
      // From its page, the administrator's way to reinstate it.
      await page.goto(`${origin}${t.base}/experience/#x-museum`);
      await page.waitForSelector(`#reinstate a`);
      await page.locator(`#reinstate a`).click();
      await page.waitForFunction(() => document.getElementById('ri-id')?.value === 'x-museum');
      await page.waitForFunction(() => document.getElementById('ri-what')?.textContent.includes('Musée'));
      await page.locator('#reinstate-form button').click();
      await page.waitForFunction(() => document.getElementById('alert').classList.contains('error'));
      await page.fill('#ri-note', 'Rouvert, vérifié.');
      await page.locator('#reinstate-form button').click();
      await page.waitForFunction(() => document.getElementById('alert').classList.contains('ok'));
      assert.equal(w.x.get('x-museum').suspendedAt, null);
      assert.deepEqual(admin.errors, []);
    } finally {
      await admin.context.close();
    }
    const visitor = await open(w, `${t.base}/explore/?place=Annecy`);
    try {
      await visitor.page.waitForSelector('#results li[data-experience="x-museum"]');
    } finally {
      await visitor.context.close();
    }
  });
}

test('/admin/moderation/ tells an account that is not an administrator so', async () => {
  const w = world();
  const { page, context } = await open(w, '/admin/moderation/', { token: 'tok-traveller' });
  try {
    await page.waitForFunction(() => /administrateur/.test(document.getElementById('queue').textContent));
    assert.equal(await page.locator('#reinstate').isHidden(), true);
  } finally {
    await context.close();
  }
});
