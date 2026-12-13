#!/usr/bin/env node
/**
 * The demo accounts a reviewer signs in with (ChatGPT App, Claude plugin), made through the public API like any
 * account: a host and a traveller on two aliases of one mailbox, two published Lisbon listings, one booking made and
 * one request waiting for the host. Nothing here reaches the database or skips a rule: the codes that verify the
 * emails are read in the mailbox and typed in, and the terms in force are accepted as on the site.
 *
 *   node deployments/demo/seed.mjs              everything, idempotent: what already exists is kept
 *   node deployments/demo/seed.mjs --request    only a new pending request (one waits BOOKING_REQUEST_TTL_SECONDS, 24 h)
 *
 * Environment: OPENSTAY_API (https://api.portouvert.exostic.com/v1), DEMO_MAILBOX (openstay@exostic.com),
 * DEMO_HOST_PASSWORD and DEMO_TRAVELLER_PASSWORD (generated and printed when not given; give them on a second run).
 */
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline/promises';

const API = (process.env.OPENSTAY_API ?? 'https://api.portouvert.exostic.com/v1').replace(/\/$/, '');
const [user, domain] = (process.env.DEMO_MAILBOX ?? 'openstay@exostic.com').split('@');
const alias = tag => `${user}+${tag}@${domain}`;

const generated = () => `Demo-${randomBytes(9).toString('base64url')}`;
const people = {
  host: { email: alias('demo-hote'), password: process.env.DEMO_HOST_PASSWORD ?? generated(), roles: ['host'] },
  traveller: {
    email: alias('demo-voyageur'),
    password: process.env.DEMO_TRAVELLER_PASSWORD ?? generated(),
    roles: ['traveller'],
  },
};

/** The two homes the review cases speak of: under 120 € a night in Lisbon, one booked at once, one on request. */
const LISTINGS = [
  {
    key: 'alfama',
    body: {
      title: 'The Alfama flat',
      city: 'Lisbon',
      country: 'PT',
      currency: 'EUR',
      defaultLanguage: 'en',
      capacity: 3,
      nightlyPrice: 9500,
      cleaningFee: 3000,
      cancellationPolicy: 'moderate',
      description:
        'A bright two-room flat on a quiet stepped street of Alfama, five minutes on foot from the Sé cathedral. Demo listing for app review.',
      bedrooms: 1,
      beds: 2,
      bathrooms: 1,
    },
    location: { latitude: 38.7115, longitude: -9.1304 },
    amenities: ['wifi', 'kitchen', 'washer', 'heating'],
    mode: 'request',
    photo: 'https://picsum.photos/id/164/1600/1067.jpg',
  },
  {
    key: 'baixa',
    body: {
      title: 'Baixa studio',
      city: 'Lisbon',
      country: 'PT',
      currency: 'EUR',
      defaultLanguage: 'en',
      capacity: 2,
      nightlyPrice: 7800,
      cleaningFee: 2000,
      cancellationPolicy: 'flexible',
      description: 'A studio with a balcony above Rua dos Fanqueiros, by the Baixa-Chiado metro. Demo listing for app review.',
      bedrooms: 0,
      beds: 1,
      bathrooms: 1,
    },
    location: { latitude: 38.7105, longitude: -9.1366 },
    amenities: ['wifi', 'kitchen', 'air-conditioning'],
    mode: 'instant',
    photo: 'https://picsum.photos/id/1048/1600/1067.jpg',
  },
];

const ARRIVAL =
  'Demo instructions: the key box is left of the front door, code 2468. The flat is on the second floor, door B.';

/** Dates outside the review cases' 12–16 May 2027, so the search there still finds both listings free. */
const BOOKED = { checkIn: '2027-06-07', checkOut: '2027-06-10', guests: 2 };
const REQUESTED = { checkIn: '2027-06-14', checkOut: '2027-06-17', guests: 2 };

/** What the run tells the person running it. */
const say = line => process.stdout.write(`${line}\n`);

const stop = message => {
  process.stderr.write(`\n✗ ${message}\n`);
  process.exit(1);
};

async function call(method, path, body, token) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : undefined };
}

/** A command answered 202, followed to its end; a refusal stops the run with the rule's name. */
async function command(method, path, body, token, { allow = [] } = {}) {
  const accepted = await call(method, path, body, token);
  if (accepted.status !== 202) stop(`${method} ${path}: ${accepted.status} ${JSON.stringify(accepted.body)}`);
  for (let attempt = 0; attempt < 120; attempt++) {
    const { body: record } = await call('GET', `/operations/${accepted.body.operationId}`, undefined, token);
    if (record?.status === 'SUCCESS') return record.result;
    if (record?.status === 'ERROR') {
      if (allow.includes(record.error)) return undefined;
      stop(`${method} ${path}: ${record.error}`);
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  stop(`${method} ${path}: the operation never ended`);
}

const items = body => (Array.isArray(body) ? body : (body?.items ?? []));

async function signIn(person) {
  let login = await call('POST', '/accounts/login', { email: person.email, password: person.password });
  if (login.status !== 200) {
    const signUp = await call('POST', '/accounts', { ...person, language: 'en' });
    if (signUp.status !== 202) stop(`sign-up of ${person.email}: ${signUp.status} ${JSON.stringify(signUp.body)}`);
    const record = await (async () => {
      for (let attempt = 0; attempt < 120; attempt++) {
        const { body } = await call('GET', `/operations/${signUp.body.operationId}`);
        if (body?.status && body.status !== 'PENDING' && body.status !== 'SENT') return body;
        await new Promise(resolve => setTimeout(resolve, 250));
      }
    })();
    if (record?.status !== 'SUCCESS')
      stop(
        `${person.email} exists with another password: run again with its password in DEMO_${person.roles[0].toUpperCase()}_PASSWORD (${record?.error})`,
      );
    say(`  account made: ${person.email}`);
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
    const accepted = await call('POST', '/accounts/me/email/verify', { code }, token);
    const { body: record } = await (async () => {
      for (;;) {
        const read = await call('GET', `/operations/${accepted.body.operationId}`, undefined, token);
        if (read.body?.status && read.body.status !== 'PENDING' && read.body.status !== 'SENT') return read;
        await new Promise(resolve => setTimeout(resolve, 250));
      }
    })();
    if (record.status === 'SUCCESS') return say('  email verified');
    say(`  refused (${record.error}), try again`);
  }
}

async function acceptTerms(token) {
  const terms = await call('GET', '/terms');
  if (terms.status === 404)
    stop('no terms are published yet: publish a version (POST /v1/admin/terms) before the demo accounts accept them');
  await command('POST', '/accounts/me/terms/accept', { version: terms.body.version }, token);
  return terms.body.version;
}

async function listing(spec, token) {
  const mine = items((await call('GET', '/listings/mine', undefined, token)).body);
  const found = mine.find(each => each.title === spec.body.title && each.status !== 'archived');
  if (found?.status === 'published') return found.id;
  const id = found?.id ?? (await command('POST', '/listings', spec.body, token)).id;
  await command('PUT', `/listings/${id}/location`, spec.location, token);
  await command('PUT', `/listings/${id}/amenities`, { amenities: spec.amenities }, token);
  await command(
    'PUT',
    `/listings/${id}/house-rules`,
    { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
    token,
  );
  await command('PUT', `/listings/${id}/booking-mode`, { mode: spec.mode }, token);
  await command('PUT', `/listings/${id}/arrival-instructions`, { instructions: ARRIVAL }, token);
  const photos = (await call('GET', `/listings/${id}`, undefined, token)).body?.photos ?? [];
  if (photos.length === 0) {
    const added = await command('POST', `/listings/${id}/photos/from-url`, { url: spec.photo }, token, {
      allow: ['PhotosNotConfigured'],
    });
    if (!added) say(`  no photo: this server stores none (PhotosNotConfigured)`);
  }
  await command('POST', `/listings/${id}/publish`, undefined, token);
  say(`  published: ${spec.body.title} (${id})`);
  return id;
}

async function book(token, listingId, stay, status) {
  const bookings = items((await call('GET', '/bookings/mine', undefined, token)).body);
  const existing = bookings.find(each => each.listingId === listingId && each.status === status);
  if (existing) return existing.id;
  const quote = await command('POST', '/quotes', { listingId, ...stay }, token);
  const booking = await command('POST', '/bookings', { quoteId: quote.id }, token);
  say(`  ${status}: ${booking.id} (${stay.checkIn} → ${stay.checkOut})`);
  return booking.id;
}

const prompt = createInterface({ input: process.stdin, output: process.stdout });
const ask = question => prompt.question(question);
const onlyRequest = process.argv.includes('--request');

try {
  say(`Port Ouvert demo accounts on ${API}\n`);
  const tokens = {};
  for (const [role, person] of Object.entries(people)) {
    say(`${role}: ${person.email}`);
    tokens[role] = await signIn(person);
    if (!onlyRequest) {
      await verifyEmail(person, tokens[role], ask);
      say(`  terms ${await acceptTerms(tokens[role])} accepted`);
    }
  }

  say('\nlistings');
  const ids = {};
  for (const spec of LISTINGS) ids[spec.key] = await listing(spec, tokens.host);

  say('\nbookings');
  if (!onlyRequest) await book(tokens.traveller, ids.baixa, BOOKED, 'confirmed');
  await book(tokens.traveller, ids.alfama, REQUESTED, 'requested');

  say('\nFor the review form (keep the passwords out of the repository):');
  for (const person of Object.values(people)) say(`  ${person.email}  ${person.password}`);
} finally {
  prompt.close();
}
