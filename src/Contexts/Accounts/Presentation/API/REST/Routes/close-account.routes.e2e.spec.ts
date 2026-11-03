import { freshDatabaseUrl } from '@Bootstrap/Testing/freshDatabaseUrl';
import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * Closing an account over HTTP (feature 50): an account closes itself, refused while a stay is to come; once closed it cannot sign in,
 * its email is free, its listings are archived, and its holds and favourites are gone. Its bookings and their money stay (ADR 54).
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

const closeMyAccount = async (token?: string) => command('POST', '/accounts/me/close', undefined, token);

describe('closing an account', () => {
  it('lets a traveller with no stay to come close, and then signs them out for good', async () => {
    const email = 'ivo.close@example.org';
    const token = await accountWith(email, ['traveller']);

    expect((await closeMyAccount(token)).status).toBe('SUCCESS');

    expect((await call('POST', '/accounts/login', { email, password: 'correct horse' })).status).toBe(401);
    expect((await call('GET', '/accounts/me', undefined, token)).status).toBe(404);
    expect(await accountWith(email, ['traveller'])).toEqual(expect.any(String));
  });

  it('is refused while a booking to come is confirmed, as its traveller', async () => {
    const host = await accountWith('hana.close-host@example.org', ['host']);
    const loft = await publishedListing(host);
    const guest = await accountWith('gil.close@example.org', ['traveller']);
    const quoted = await command(
      'POST',
      '/quotes',
      { listingId: loft, checkIn: dayFromToday(30), checkOut: dayFromToday(32), guests: 2 },
      guest,
    );
    expect((await command('POST', '/bookings', { quoteId: quoted.result }, guest)).status).toBe('SUCCESS');

    expect((await closeMyAccount(guest)).status).toBe('ERROR');
    expect(
      (await call('POST', '/accounts/login', { email: 'gil.close@example.org', password: 'correct horse' })).status,
    ).toBe(200);
  });

  it('is refused while a booking to come is on a listing its host hosts', async () => {
    const host = await accountWith('hugo.close-host@example.org', ['host']);
    const loft = await publishedListing(host);
    const guest = await accountWith('lia.close@example.org', ['traveller']);
    const quoted = await command(
      'POST',
      '/quotes',
      { listingId: loft, checkIn: dayFromToday(30), checkOut: dayFromToday(32), guests: 2 },
      guest,
    );
    expect((await command('POST', '/bookings', { quoteId: quoted.result }, guest)).status).toBe('SUCCESS');

    expect((await closeMyAccount(host)).status).toBe('ERROR');
  });

  it("archives the host's listings, releases the holds and forgets the favourites of the account", async () => {
    const host = await accountWith('ola.close-host@example.org', ['host']);
    const loft = await publishedListing(host);
    const ines = await accountWith('ines.close@example.org', ['traveller']);
    const ruy = await accountWith('ruy.close@example.org', ['traveller']);
    const nights = { listingId: loft, checkIn: dayFromToday(90), checkOut: dayFromToday(92), guests: 2 };

    expect((await command('POST', `/listings/${loft}/favourite`, undefined, ines)).status).toBe('SUCCESS');
    expect((await command('POST', '/holds', nights, ines)).status).toBe('SUCCESS');
    expect((await command('POST', '/holds', nights, ruy)).status).toBe('ERROR');

    expect((await closeMyAccount(ines)).status).toBe('SUCCESS');
    expect((await command('POST', '/holds', nights, ruy)).status).toBe('SUCCESS');

    expect((await closeMyAccount(host)).status).toBe('SUCCESS');
    expect((await call('GET', `/listings/${loft}`)).status).toBe(404);
  });
});
