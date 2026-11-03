import { freshDatabaseUrl } from '@Bootstrap/Testing/freshDatabaseUrl';
import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * A traveller's export over HTTP (feature 49): what OpenStay holds about the signed-in account, for that account and nobody else. The
 * account comes without its password, the bookings with their history and conditions, the quotes, the holds and the favourites are the
 * traveller's own, and a host's contact is never in it.
 */
let app: FastifyApplication;
let api: string;

beforeAll(async () => {
  process.env.DATABASE_URL = await freshDatabaseUrl();
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const LOFT = {
  title: 'Canal-side loft',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 3000,
  cancellationPolicy: 'moderate',
};

const DAY_MS = 86_400_000;
/** The day `days` from today, as YYYY-MM-DD, in UTC: the day the server counts from. */
const dayFromToday = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

async function call(method: string, path: string, body?: unknown, token?: string) {
  return fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function outcome(operationId: string, token?: string) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const response = await fetch(`${api}/operations/${operationId}`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    const body = await response.json();
    if (body.status !== 'PENDING') return body;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('the operation never ended');
}

async function command(method: string, path: string, body?: unknown, token?: string) {
  const response = await call(method, path, body, token);
  expect(response.status).toBe(202);
  return outcome((await response.json()).operationId, token);
}

async function accountWith(email: string, roles: string[]): Promise<string> {
  const done = await command('POST', '/accounts', { email, password: 'correct horse', roles });
  expect(done.status).toBe('SUCCESS');
  const { token } = await (await call('POST', '/accounts/login', { email, password: 'correct horse' })).json();
  return token;
}

async function publishedListing(token: string): Promise<string> {
  const done = await command('POST', '/listings', LOFT, token);
  expect(done.status).toBe('SUCCESS');
  const id = done.result as string;
  expect((await command('POST', `/listings/${id}/publish`, undefined, token)).status).toBe('SUCCESS');
  return id;
}

const exported = async (token?: string) => call('GET', '/accounts/me/export', undefined, token);

describe("a traveller's export", () => {
  const HOST_EMAIL = 'mara.export-host@example.org';
  const ANA_EMAIL = 'ana.export@example.org';
  const BEN_EMAIL = 'ben.export@example.org';
  let host: string;
  let ana: string;
  let ben: string;
  let loft: string;

  beforeAll(async () => {
    host = await accountWith(HOST_EMAIL, ['host']);
    ana = await accountWith(ANA_EMAIL, ['traveller']);
    ben = await accountWith(BEN_EMAIL, ['traveller']);
    loft = await publishedListing(host);
  });

  it('is refused to a signed-out caller', async () => {
    expect((await exported()).status).toBe(401);
  });

  it('shows a new traveller their account, without its password, and empty lists', async () => {
    const response = await exported(ben);
    expect(response.status).toBe(200);
    const body = await response.json();

    expect(body).toEqual({
      account: { id: expect.stringMatching(/^[0-9a-f-]{36}$/), email: BEN_EMAIL, roles: ['traveller'] },
      bookings: [],
      quotes: [],
      holds: [],
      favourites: [],
      receipts: [],
    });
    expect(JSON.stringify(body)).not.toContain('correct horse');
  });

  it('shows the favourites, quotes, holds and bookings of the traveller, with the history and conditions of each booking', async () => {
    expect((await command('POST', `/listings/${loft}/favourite`, undefined, ana)).status).toBe('SUCCESS');

    const checkIn = dayFromToday(30);
    const quoted = await command(
      'POST',
      '/quotes',
      { listingId: loft, checkIn, checkOut: dayFromToday(32), guests: 2 },
      ana,
    );
    expect(quoted.status).toBe('SUCCESS');
    const booked = await command('POST', '/bookings', { quoteId: quoted.result }, ana);
    expect(booked.status).toBe('SUCCESS');
    const bookingId = booked.result as string;

    expect(
      (
        await command(
          'POST',
          '/holds',
          { listingId: loft, checkIn: dayFromToday(60), checkOut: dayFromToday(62), guests: 2 },
          ana,
        )
      ).status,
    ).toBe('SUCCESS');

    const body = await (await exported(ana)).json();

    expect(body.account).toEqual({ id: expect.any(String), email: ANA_EMAIL, roles: ['traveller'] });
    expect(body.favourites).toEqual([
      { id: loft, title: 'Canal-side loft', city: 'Lisbon', nightlyPrice: 12000, status: 'published' },
    ]);
    expect(body.quotes).toEqual([expect.objectContaining({ id: quoted.result, listingId: loft, checkIn, guests: 2 })]);
    expect(body.holds).toEqual([expect.objectContaining({ listingId: loft, guests: 2 })]);
    expect(body.receipts).toEqual([]);

    expect(body.bookings).toHaveLength(1);
    const [booking] = body.bookings;
    expect(booking).toEqual(
      expect.objectContaining({ id: bookingId, listingId: loft, checkIn, status: 'confirmed', expiresAt: null }),
    );
    expect(booking.history.map((change: { status: string }) => change.status)).toEqual(['confirmed']);
    expect(booking.conditions).toEqual([expect.objectContaining({ version: 1, checkIn, guests: 2 })]);
  });

  it('never shows a host contact: neither the host email nor any other account of the host', async () => {
    const text = JSON.stringify(await (await exported(ana)).json());
    expect(text).not.toContain(HOST_EMAIL);
    expect(text).not.toContain(BEN_EMAIL);
    expect(text).not.toContain('correct horse');
  });

  it('shows another traveller none of it', async () => {
    const body = await (await exported(ben)).json();
    expect(body.bookings).toEqual([]);
    expect(body.quotes).toEqual([]);
    expect(body.holds).toEqual([]);
    expect(body.favourites).toEqual([]);
    expect(JSON.stringify(body)).not.toContain(ANA_EMAIL);
  });
});
