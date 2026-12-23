#!/usr/bin/env node
/**
 * The test accounts and their listings (ADR 212), made through the public API like any account: a test host and a test traveller on
 * two mailboxes of exostic.com, and about a thousand published listings across every département of France, held by the test host.
 * Once an administrator marks both accounts as test accounts (TESTER_EMAILS, or POST /admin/accounts/{id}/mark-as-tester), the
 * listings exist for test accounts only: the test traveller finds them beside the real ones, books them, and pays none of them by
 * card; the test host declares a booking paid directly. Nothing here reaches the database or skips a rule: the codes that verify the
 * emails are read in the mailbox and typed in, and the terms in force are accepted as on the site.
 *
 *   node deployments/test/seed.mjs                 everything, re-runnable: a listing already published is left as it is
 *   node deployments/test/seed.mjs --count 50      only the first 50 listings (a trial run)
 *   node deployments/test/seed.mjs --accounts      only the two accounts, signed in, verified, terms accepted
 *
 * Environment: AKOSTE_API (https://api.akoste.exostic.com/v1), TEST_HOST_EMAIL (akoste-hote@exostic.com), TEST_TRAVELLER_EMAIL
 * (akoste-voyager@exostic.com), TEST_HOST_PASSWORD and
 * TEST_TRAVELLER_PASSWORD (generated and printed when not given; give them on a second run; keep them out of the repository),
 * TEST_REQUESTS_PER_MINUTE (240: under the API's default limit of 600 a minute per account, ADR 158, the polls included).
 *
 * Mark the host before it publishes, or its first listings are everyone's until it is: run with --accounts first, have both
 * accounts marked, then run again.
 */
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline/promises';

import { PLACES } from './places.mjs';

const API = (process.env.AKOSTE_API ?? 'https://api.akoste.exostic.com/v1').replace(/\/$/, '');
const PER_MINUTE = Number(process.env.TEST_REQUESTS_PER_MINUTE ?? 240);

const generated = () => `Test-${randomBytes(9).toString('base64url')}`;
const people = {
  host: { email: process.env.TEST_HOST_EMAIL ?? 'akoste-hote@exostic.com', password: process.env.TEST_HOST_PASSWORD ?? generated(), roles: ['host'] },
  traveller: {
    email: process.env.TEST_TRAVELLER_EMAIL ?? 'akoste-voyager@exostic.com',
    password: process.env.TEST_TRAVELLER_PASSWORD ?? generated(),
    roles: ['traveller'],
  },
};

const argument = name => {
  const at = process.argv.indexOf(name);
  return at === -1 ? undefined : process.argv[at + 1];
};
const COUNT = Number(argument('--count') ?? 1000);
const onlyAccounts = process.argv.includes('--accounts');

/** About twenty photos under a free licence (Unsplash's, served by picsum.photos), reused across the listings. */
const PHOTOS = [10, 11, 15, 16, 28, 29, 43, 49, 57, 101, 112, 116, 122, 128, 142, 164, 188, 193, 1040, 1048].map(
  id => `https://picsum.photos/id/${id}/1600/1067.jpg`,
);

/** The kinds of place, each with what it sleeps and what a night costs around, in cents. */
const KINDS = [
  { name: 'Studio', capacity: [1, 2], bedrooms: 0, price: [4500, 8000] },
  { name: 'Appartement', capacity: [2, 4], bedrooms: 1, price: [6000, 12000] },
  { name: 'Maison', capacity: [4, 8], bedrooms: 3, price: [9000, 22000] },
  { name: 'Chambre d’hôtes', capacity: [1, 2], bedrooms: 1, price: [5000, 9000] },
  { name: 'Gîte', capacity: [4, 10], bedrooms: 3, price: [8000, 20000] },
  { name: 'Cabane', capacity: [2, 4], bedrooms: 1, price: [7000, 14000] },
  { name: 'Roulotte', capacity: [2, 3], bedrooms: 1, price: [5500, 9500] },
  { name: 'Loft', capacity: [2, 4], bedrooms: 2, price: [9000, 16000] },
];
const QUALITIES = ['calme', 'au cœur de la ville', 'avec jardin', 'avec vue', 'cosy', 'tout confort', 'pour la famille', 'au vert'];
const POLICIES = ['flexible', 'moderate', 'strict'];
const AMENITIES = ['wifi', 'kitchen', 'parking', 'washer', 'air-conditioning', 'heating', 'pool', 'garden', 'workspace'];

const ARRIVAL =
  'Annonce de test : la boîte à clés est à gauche de la porte, code 1234. Rien de cela n’existe : ce séjour sert à tester Akoste.';

/** A generator seeded by the listing's number (mulberry32): the same run gives the same listings, so a second run finds them by title. */
function random(seed) {
  let state = (seed * 0x9e3779b9) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The n-th test listing: its département in turn, a kind, a price, a mode; one in twelve is hosted for free. */
function specOf(n) {
  const next = random(n + 1);
  const pick = list => list[Math.floor(next() * list.length)];
  const between = ([low, high]) => low + Math.floor(next() * (high - low + 1));
  const place = PLACES[n % PLACES.length];
  const kind = pick(KINDS);
  const capacity = between(kind.capacity);
  const free = n % 12 === 5;
  const title = `${kind.name} ${pick(QUALITIES)} à ${place.town} — test ${String(n + 1).padStart(4, '0')}`;
  return {
    title,
    place,
    body: {
      title,
      city: place.town,
      country: 'FR',
      currency: 'EUR',
      defaultLanguage: 'fr',
      capacity,
      nightlyPrice: free ? null : Math.round(between(kind.price) / 100) * 100,
      cleaningFee: free ? 0 : pick([0, 0, 2000, 3000, 4000, 5000]),
      cancellationPolicy: pick(POLICIES),
      description: `${kind.name} de test pour ${capacity} personne${capacity > 1 ? 's' : ''}, près de ${place.town} (${place.code}). Annonce de test : visible des comptes de test seulement, jamais payée par carte.`,
      bedrooms: kind.bedrooms,
      beds: Math.max(1, Math.ceil(capacity / 2)),
      bathrooms: capacity > 5 ? 2 : 1,
    },
    // Around the town, up to about 12 km away, so that a search around a point finds several.
    location: {
      latitude: Number((place.latitude + (next() - 0.5) * 0.22).toFixed(5)),
      longitude: Number((place.longitude + (next() - 0.5) * 0.3).toFixed(5)),
      postalCode: place.postalCode,
    },
    amenities: AMENITIES.filter(() => next() < 0.45),
    mode: free || next() < 0.35 ? 'request' : 'instant',
    free: free ? { free: true, maxNights: between([1, 7]) } : null,
    pets: next() < 0.3,
    photo: PHOTOS[n % PHOTOS.length],
  };
}

const say = line => process.stdout.write(`${line}\n`);
const stop = message => {
  process.stderr.write(`\n✗ ${message}\n`);
  process.exit(1);
};

/** Every request waits its turn, so that the run stays under the rate limit; a 429 waits what it says and tries again. */
let nextSlot = 0;
async function call(method, path, body, token) {
  for (let attempt = 0; ; attempt++) {
    const now = Date.now();
    const wait = Math.max(0, nextSlot - now);
    nextSlot = Math.max(now, nextSlot) + 60000 / PER_MINUTE;
    if (wait) await new Promise(resolve => setTimeout(resolve, wait));
    const response = await fetch(`${API}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (response.status === 429 && attempt < 5) {
      const seconds = Number(response.headers.get('retry-after') ?? 30);
      say(`  rate limited: waiting ${seconds} s`);
      await new Promise(resolve => setTimeout(resolve, seconds * 1000));
      continue;
    }
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  }
}

/** A command answered 202, followed to its end; a refusal stops the run with the rule's name, unless it is allowed. */
async function command(method, path, body, token, { allow = [] } = {}) {
  const accepted = await call(method, path, body, token);
  if (accepted.status !== 202) stop(`${method} ${path}: ${accepted.status} ${JSON.stringify(accepted.body)}`);
  for (let attempt = 0; attempt < 120; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 200));
    const { body: record } = await call('GET', `/operations/${accepted.body.operationId}`, undefined, token);
    if (record?.status === 'SUCCESS') return record.result ?? {};
    if (record?.status === 'ERROR') {
      if (allow.includes(record.error)) return undefined;
      stop(`${method} ${path}: ${record.error}`);
    }
  }
  stop(`${method} ${path}: the operation never ended`);
}

const items = body => (Array.isArray(body) ? body : (body?.items ?? []));

async function signIn(person) {
  let login = await call('POST', '/accounts/login', { email: person.email, password: person.password });
  if (login.status !== 200) {
    const signUp = await call('POST', '/accounts', { ...person, language: 'fr' });
    if (signUp.status !== 202) stop(`sign-up of ${person.email}: ${signUp.status} ${JSON.stringify(signUp.body)}`);
    let record;
    for (let attempt = 0; attempt < 120 && !record; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 250));
      const { body } = await call('GET', `/operations/${signUp.body.operationId}`);
      if (body?.status && body.status !== 'PENDING' && body.status !== 'SENT') record = body;
    }
    if (record?.status !== 'SUCCESS')
      stop(
        `${person.email} exists with another password: run again with its password in TEST_${person.roles[0].toUpperCase()}_PASSWORD (${record?.error})`,
      );
    // Said at once: a run stopped before its end (at a code's prompt) must not lose a password it generated.
    say(`  account made: ${person.email}  ${person.password}  (keep it: give it in TEST_${person.roles[0].toUpperCase()}_PASSWORD next time)`);
    login = await call('POST', '/accounts/login', { email: person.email, password: person.password });
  }
  if (login.status !== 200) stop(`sign-in of ${person.email}: ${login.status} ${JSON.stringify(login.body)}`);
  return login.body.token;
}

async function verifyEmail(person, token, ask) {
  const me = await call('GET', '/accounts/me', undefined, token);
  if (me.body?.emailVerified) return;
  await command('POST', '/accounts/me/email/verify-request', undefined, token);
  for (;;) {
    const code = (await ask(`  code sent to ${person.email}: `)).trim();
    const result = await command('POST', '/accounts/me/email/verify', { code }, token, {
      allow: ['MalformedEmailCode', 'WrongEmailCode', 'EmailCodeExpired', 'NoValidEmailCode'],
    });
    if (result) return say('  email verified');
    say('  refused, try again');
  }
}

async function acceptTerms(token) {
  const terms = await call('GET', '/terms');
  if (terms.status === 404)
    stop('no terms are published yet: publish a version (POST /v1/admin/terms) before the test accounts accept them');
  await command('POST', '/accounts/me/terms/accept', { version: terms.body.version }, token);
  return terms.body.version;
}

/** Makes the listing, or finishes the one a run left unpublished; one already published is left as it is. */
async function listing(spec, mine, token) {
  const found = mine.get(spec.title);
  if (found?.status === 'published') return 'kept';
  const id = found?.id ?? (await command('POST', '/listings', spec.body, token)).id;
  await command('PUT', `/listings/${id}/location`, spec.location, token);
  if (spec.place.timeZone !== 'Europe/Paris')
    await command('PUT', `/listings/${id}/time-zone`, { timeZone: spec.place.timeZone }, token);
  if (spec.amenities.length) await command('PUT', `/listings/${id}/amenities`, { amenities: spec.amenities }, token);
  await command(
    'PUT',
    `/listings/${id}/house-rules`,
    { pets: spec.pets, smoking: false, events: false, checkInFrom: '16:00', checkOutBefore: '11:00' },
    token,
  );
  if (spec.free) await command('PUT', `/listings/${id}/free-hosting`, spec.free, token);
  await command('PUT', `/listings/${id}/booking-mode`, { mode: spec.mode }, token);
  await command('PUT', `/listings/${id}/arrival-instructions`, { instructions: ARRIVAL }, token);
  if (!found) {
    const added = await command('POST', `/listings/${id}/photos/from-url`, { url: spec.photo }, token, {
      allow: ['PhotosNotConfigured', 'PhotoUnreachable', 'PhotoUrlNotAllowed', 'PhotoStoreUnavailable'],
    });
    if (!added) say(`  no photo for ${spec.title}`);
  }
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return found ? 'finished' : 'made';
}

const prompt = createInterface({ input: process.stdin, output: process.stdout });
const ask = question => prompt.question(question);

try {
  say(`Akoste test accounts on ${API}\n`);
  const tokens = {};
  for (const [role, person] of Object.entries(people)) {
    say(`${role}: ${person.email}`);
    tokens[role] = await signIn(person);
    await verifyEmail(person, tokens[role], ask);
    say(`  terms ${await acceptTerms(tokens[role])} accepted`);
  }

  if (!onlyAccounts) {
    const me = await call('GET', '/accounts/me', undefined, tokens.host);
    say(`\nlistings of ${me.body?.id ?? 'the test host'}: ${COUNT}, at ${PER_MINUTE} requests a minute`);
    const mine = new Map(
      items((await call('GET', '/listings/mine', undefined, tokens.host)).body)
        .filter(each => each.status !== 'archived')
        .map(each => [each.title, each]),
    );
    const counted = { made: 0, finished: 0, kept: 0 };
    for (let n = 0; n < COUNT; n++) {
      const spec = specOf(n);
      counted[await listing(spec, mine, tokens.host)]++;
      if ((n + 1) % 25 === 0 || n + 1 === COUNT)
        say(`  ${n + 1}/${COUNT}: ${counted.made} made, ${counted.finished} finished, ${counted.kept} kept`);
    }
  }

  say('\nMark both accounts as test accounts if they are not yet (TESTER_EMAILS, or the admin routes).');
  say('For the password manager (keep the passwords out of the repository):');
  for (const person of Object.values(people)) say(`  ${person.email}  ${person.password}`);
} finally {
  prompt.close();
}
