#!/usr/bin/env node
/**
 * The test accounts and their listings (ADR 212), made through the public API like any account: a test host and a test traveller on
 * two mailboxes of exostic.com, and the published listings catalogue.mjs says, held by the test host: about a thousand across every
 * département of France, then six in each tourist town (Aix-en-Provence, Arles…).
 * Once an administrator marks both accounts as test accounts (TESTER_EMAILS, or POST /admin/accounts/{id}/mark-as-tester), the
 * listings exist for test accounts only: the test traveller finds them beside the real ones, books them, and pays none of them by
 * card; the test host declares a booking paid directly. Nothing here reaches the database or skips a rule: the codes that verify the
 * emails are read in the mailbox and typed in, and the terms in force are accepted as on the site.
 *
 *   node deployments/test/seed.mjs                 everything, re-runnable: a listing already published is left as it is
 *   node deployments/test/seed.mjs --count 50      only the first 50 listings (a trial run)
 *   node deployments/test/seed.mjs --accounts      only the two accounts, signed in, verified, terms accepted
 *   node deployments/test/seed.mjs --tourist       only the tourist towns' listings (Aix-en-Provence, Arles…: catalogue.mjs)
 *   node deployments/test/seed.mjs --refresh       also gives the listings already published their photo and tourist tax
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

import { ARRIVAL, catalogue } from './catalogue.mjs';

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
const LISTINGS = catalogue();
const onlyTourist = process.argv.includes('--tourist');
const FROM = onlyTourist ? LISTINGS.findIndex(each => each.place.setting) : 0;
const COUNT = Math.min(LISTINGS.length, FROM + Number(argument('--count') ?? LISTINGS.length));
const onlyAccounts = process.argv.includes('--accounts');
const refresh = process.argv.includes('--refresh');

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

/**
 * Gives a listing already published the photo and the tourist tax its catalogue entry now says (`--refresh`): the photo is added
 * first and the others removed after, so that the listing is never left without one.
 */
async function refreshed(spec, id, token) {
  if (spec.touristTax !== null)
    await command('PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: spec.touristTax }, token);
  const before = (await call('GET', `/listings/${id}`, undefined, token)).body?.photos ?? [];
  const added = await command('POST', `/listings/${id}/photos/from-url`, { url: spec.photo }, token, {
    allow: ['PhotosNotConfigured', 'PhotoUnreachable', 'PhotoUrlNotAllowed', 'PhotoStoreUnavailable', 'TooManyPhotos'],
  });
  if (!added) return say(`  photo of ${spec.title} kept: the new one was refused`);
  for (const photo of before)
    await command('POST', `/listings/${id}/photos/${encodeURIComponent(photo.fileId)}/remove`, undefined, token, {
      allow: ['PhotoNotFound'],
    });
}

/**
 * Makes the listing, or finishes the one a run left unpublished; one already published is left as it is, unless `--refresh` asks
 * for its photo and its tourist tax.
 */
async function listing(spec, mine, token) {
  const found = mine.get(spec.title);
  if (found?.status === 'published') {
    if (!refresh) return 'kept';
    await refreshed(spec, found.id, token);
    return 'refreshed';
  }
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
  if (spec.touristTax !== null)
    await command('PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: spec.touristTax }, token);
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
    say(`\nlistings of ${me.body?.id ?? 'the test host'}: ${COUNT - FROM} of ${LISTINGS.length}, at ${PER_MINUTE} requests a minute`);
    const mine = new Map(
      items((await call('GET', '/listings/mine', undefined, tokens.host)).body)
        .filter(each => each.status !== 'archived')
        .map(each => [each.title, each]),
    );
    const counted = { made: 0, finished: 0, kept: 0, refreshed: 0 };
    for (let n = FROM; n < COUNT; n++) {
      counted[await listing(LISTINGS[n], mine, tokens.host)]++;
      if ((n + 1 - FROM) % 25 === 0 || n + 1 === COUNT)
        say(
          `  ${n + 1 - FROM}/${COUNT - FROM}: ${counted.made} made, ${counted.finished} finished, ${counted.kept} kept, ${counted.refreshed} refreshed`,
        );
    }
  }

  say('\nMark both accounts as test accounts if they are not yet (TESTER_EMAILS, or the admin routes).');
  say('For the password manager (keep the passwords out of the repository):');
  for (const person of Object.values(people)) say(`  ${person.email}  ${person.password}`);
} finally {
  prompt.close();
}
