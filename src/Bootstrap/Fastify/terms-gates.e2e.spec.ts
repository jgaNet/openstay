import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * The terms in force gate a booking and a publication, and a booking keeps the version it was made under (request 98). Before any
 * version exists nothing is asked and a booking shows `termsVersion: null`. Once one is published, a host who has not accepted it
 * cannot publish a listing and a traveller who has not accepted it cannot book; accepting lets them through. A version published
 * later is announced fifteen days ahead (terms, article 4.2): until it takes effect the one in force still gates, and an account that
 * accepted the new one in advance stands on it; once it does, it asks everyone else again, and leaves the bookings already made as they
 * were. The server is restarted on the same database with a later `CLOCK_OFFSET_DAYS` to reach that day.
 */

const ADMIN = 'terms-gates-admin@example.com';

let databaseUrl: string;
let app: FastifyApplication;
let api: string;
/** A listing published before any version existed: a traveller books it once the terms are in force. */
let earlyListing: string;

async function start(clockOffsetDays: number) {
  app = await createApplication({ databaseUrl, adminEmails: ADMIN, clockOffsetDays });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
}

beforeAll(async () => {
  databaseUrl = suiteDatabaseUrl = await createEphemeralUrl();
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
  await start(0);
});

afterAll(() => app.stop());

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Outcome = { status: string; error?: string; result?: { id: string } };

async function settle(operationId: string, token?: string): Promise<Outcome> {
  for (let attempt = 0; attempt < 500; attempt++) {
    const record = (await (await request('GET', `/operations/${operationId}`, undefined, token)).json()) as Outcome;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

/** A command answered 202: the outcome its operation ended with. */
async function command(method: string, path: string, body: unknown, token: string): Promise<Outcome> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settle(((await accepted.json()) as { operationId: string }).operationId, token);
}

/** A command whose operation must succeed: its result. */
async function succeeded(method: string, path: string, body: unknown, token: string): Promise<Outcome> {
  const outcome = await command(method, path, body, token);
  expect(outcome.status).toBe('SUCCESS');
  return outcome;
}

async function account(email: string, roles: string[]): Promise<string> {
  const made = await command(
    'POST',
    '/accounts',
    { email: administrators.address(email), password: 'a-long-password', roles },
    '',
  );
  expect(made.status).toBe('SUCCESS');
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** Drafts a listing in Lisbon, takes two guests, and returns its id. */
async function draftedListing(host: string): Promise<string> {
  const drafted = await succeeded(
    'POST',
    '/listings',
    {
      title: 'A place',
      city: 'Lisbon',
      capacity: 2,
      nightlyPrice: 10000,
      cleaningFee: 0,
      cancellationPolicy: 'flexible',
    },
    host,
  );
  return drafted.result!.id;
}

/** Books a stay at a listing: the quote, then the booking, which answers its outcome. */
async function book(listingId: string, traveller: string, from: number): Promise<Outcome> {
  const quote = await succeeded(
    'POST',
    '/quotes',
    { listingId, checkIn: day(from), checkOut: day(from + 2), guests: 2 },
    traveller,
  );
  return command('POST', '/bookings', { quoteId: quote.result!.id }, traveller);
}

const termsBody = (version: string) => ({ version, text: `The terms ${version}.` });

describe('The terms in force (request 98)', () => {
  it('asks nothing while no version is published, and a booking then shows no version', async () => {
    await account(ADMIN, ['traveller']);
    const host = await account('gates-host@example.com', ['host']);
    const traveller = await account('gates-traveller@example.com', ['traveller']);

    earlyListing = await draftedListing(host);
    expect((await command('POST', `/listings/${earlyListing}/publish`, undefined, host)).status).toBe('SUCCESS');

    const booked = await book(earlyListing, traveller, 1);
    expect(booked.status).toBe('SUCCESS');

    const view = (await (await request('GET', `/bookings/${booked.result!.id}`, undefined, traveller)).json()) as {
      termsVersion: unknown;
    };
    expect(view.termsVersion).toBeNull();
  });

  it('refuses a publication and a booking until the account accepts the version in force, then lets them through', async () => {
    const admin = await adminToken();
    expect((await command('POST', '/admin/terms', termsBody('gates-1'), admin)).status).toBe('SUCCESS');

    const host = await account('gates-host-2@example.com', ['host']);
    const traveller = await account('gates-traveller-2@example.com', ['traveller']);
    const listing = await draftedListing(host);

    const refusedPublish = await command('POST', `/listings/${listing}/publish`, undefined, host);
    expect(refusedPublish.status).toBe('ERROR');
    expect(refusedPublish.error).toBe('TermsNotAccepted');

    const refusedBooking = await book(earlyListing, traveller, 10);
    expect(refusedBooking.status).toBe('ERROR');
    expect(refusedBooking.error).toBe('TermsNotAccepted');

    await succeeded('POST', '/accounts/me/terms/accept', { version: 'gates-1' }, host);
    expect((await command('POST', `/listings/${listing}/publish`, undefined, host)).status).toBe('SUCCESS');

    await succeeded('POST', '/accounts/me/terms/accept', { version: 'gates-1' }, traveller);
    const booked = await book(listing, traveller, 10);
    expect(booked.status).toBe('SUCCESS');

    const view = (await (await request('GET', `/bookings/${booked.result!.id}`, undefined, traveller)).json()) as {
      termsVersion: string;
    };
    expect(view.termsVersion).toBe('gates-1');
  });

  it('keeps the version in force until a newer one takes effect, then asks everyone again but who accepted it in advance', async () => {
    const admin = await adminToken();
    const host = await account('gates-host-3@example.com', ['host']);
    const traveller = await account('gates-traveller-3@example.com', ['traveller']);
    const early = await account('gates-traveller-4@example.com', ['traveller']);
    await succeeded('POST', '/accounts/me/terms/accept', { version: 'gates-1' }, host);
    await succeeded('POST', '/accounts/me/terms/accept', { version: 'gates-1' }, traveller);
    const listing = await publishedListing(host);

    const first = await book(listing, traveller, 20);
    expect(first.status).toBe('SUCCESS');

    expect((await command('POST', '/admin/terms', termsBody('gates-2'), admin)).status).toBe('SUCCESS');

    // Announced, not in force yet: the version in force still gates, and a booking is made under it.
    const meanwhile = await book(listing, traveller, 30);
    expect(meanwhile.status).toBe('SUCCESS');
    // An account that accepted the version to come in advance stands on the one in force until then.
    await succeeded('POST', '/accounts/me/terms/accept', { version: 'gates-2' }, early);
    const inAdvance = await book(listing, early, 34);
    expect(inAdvance.status).toBe('SUCCESS');
    for (const [booking, token] of [
      [meanwhile, traveller],
      [inAdvance, early],
    ] as const) {
      const view = (await (await request('GET', `/bookings/${booking.result!.id}`, undefined, token)).json()) as {
        termsVersion: string;
      };
      expect(view.termsVersion).toBe('gates-1');
    }

    // Sixteen days later, the new version is in force.
    await app.stop();
    await start(16);
    expect(await (await request('GET', '/terms')).json()).toMatchObject({ version: 'gates-2', upcoming: null });

    const refused = await book(listing, traveller, 40);
    expect(refused.status).toBe('ERROR');
    expect(refused.error).toBe('TermsNotAccepted');
    const refusedPublish = await command('POST', `/listings/${await draftedListing(host)}/publish`, undefined, host);
    expect(refusedPublish.error).toBe('TermsNotAccepted');

    const accepted = await book(listing, early, 44);
    expect(accepted.status).toBe('SUCCESS');
    const underNew = (await (await request('GET', `/bookings/${accepted.result!.id}`, undefined, early)).json()) as {
      termsVersion: string;
    };
    expect(underNew.termsVersion).toBe('gates-2');

    const kept = (await (await request('GET', `/bookings/${first.result!.id}`, undefined, traveller)).json()) as {
      termsVersion: string;
    };
    expect(kept.termsVersion).toBe('gates-1');
  });
});

/** The administrator's token: an account whose email is ADMIN_EMAILS names. */
async function adminToken(): Promise<string> {
  const login = await request('POST', '/accounts/login', { email: ADMIN, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

/** A listing drafted and published by the host, in Lisbon. */
async function publishedListing(host: string): Promise<string> {
  const id = await draftedListing(host);
  await succeeded('POST', `/listings/${id}/publish`, undefined, host);
  return id;
}

describe('Accounts → Booking', () => {
  it('books for the account the sign-up answered, and the booking shows the version that account accepted', async () => {
    const made = await command(
      'POST',
      '/accounts',
      { email: 'gates-relation-traveller@example.com', password: 'a-long-password', roles: ['traveller'] },
      '',
    );
    expect(made.status).toBe('SUCCESS');
    // Sign-up's operation result is the id of the account it made, as a string.
    const travellerId = made.result as unknown as string;
    const login = await request('POST', '/accounts/login', {
      email: 'gates-relation-traveller@example.com',
      password: 'a-long-password',
    });
    const traveller = ((await login.json()) as { token: string }).token;
    await succeeded('POST', '/accounts/me/terms/accept', { version: 'gates-2' }, traveller);

    const host = await account('gates-relation-host@example.com', ['host']);
    await succeeded('POST', '/accounts/me/terms/accept', { version: 'gates-2' }, host);
    const listing = await publishedListing(host);

    const booked = await book(listing, traveller, 50);
    expect(booked.status).toBe('SUCCESS');
    const view = (await (await request('GET', `/bookings/${booked.result!.id}`, undefined, traveller)).json()) as {
      travellerId: string;
      termsVersion: string;
    };
    expect(view).toMatchObject({ travellerId, termsVersion: 'gates-2' });
  });
});

describe('Accounts → Listings', () => {
  it('moves a listing into the organisation the account created, and the listing shows the id that request answered', async () => {
    const host = await account('gates-relation-owner@example.com', ['host']);
    const organisation = (await succeeded('POST', '/organisations', { name: 'Casa Gates' }, host)).result!.id;
    const listing = await draftedListing(host);
    await succeeded('POST', `/listings/${listing}/move-to-organisation`, { organisationId: organisation }, host);

    const shown = (await (await request('GET', `/listings/${listing}`, undefined, host)).json()) as {
      organisationId: string;
    };
    expect(shown.organisationId).toBe(organisation);
  });
});
