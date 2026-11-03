import { freshDatabaseUrl } from '@Bootstrap/Testing/freshDatabaseUrl';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { freezeClockAt, releaseClock } from '@Bootstrap/Fastify/frozenClock';

/**
 * The last-minute discount over HTTP: a host sets a percentage for the stays that start within some days of today; a quote shows one
 * line for the largest discount that applies; only the host (or a manager) sets it; a quote given before keeps what it showed.
 */
let app: FastifyApplication;
let api: string;

// Today, for these tests, is 15 December 2098: a stay that starts on 18 December is 3 days away.
beforeAll(() => freezeClockAt('2098-12-15T10:00:00.000Z'));
afterAll(() => releaseClock());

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
  nightlyPrice: 10000,
  cleaningFee: 3000,
  cancellationPolicy: 'moderate',
};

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

async function listing(token: string): Promise<string> {
  const done = await command('POST', '/listings', LOFT, token);
  const id = done.result as string;
  expect((await command('POST', `/listings/${id}/publish`, undefined, token)).status).toBe('SUCCESS');
  return id;
}

/** Asks for a quote, and reads it back: its lines and its total. */
async function quoteOf(token: string, listingId: string, checkIn: string, checkOut: string, guests = 2) {
  const done = await command('POST', '/quotes', { listingId, checkIn, checkOut, guests }, token);
  expect(done.status).toBe('SUCCESS');
  const response = await call('GET', `/quotes/${done.result}`, undefined, token);
  return response.json();
}

const discountOf = (quote: { lines: { label: string }[] }) =>
  quote.lines.filter(line => line.label.includes('discount'));

describe('the last-minute discount', () => {
  let host: string;
  let stranger: string;
  let traveller: string;
  let loft: string;

  beforeAll(async () => {
    host = await accountWith('ana.host@example.org', ['host']);
    stranger = await accountWith('bruno.host@example.org', ['host']);
    traveller = await accountWith('carla.traveller@example.org', ['traveller']);
    loft = await listing(host);
  });

  it('is none until the host sets it: the listing says null and a quote has no such line', async () => {
    const listed = await (await call('GET', `/listings/${loft}`, undefined, host)).json();
    expect(listed.lastMinute).toBeNull();
    expect(discountOf(await quoteOf(traveller, loft, '2098-12-18', '2098-12-25'))).toEqual([]);
  });

  it('is refused to anyone but the host, and to a listing nobody knows', async () => {
    const body = { withinDays: 7, percent: 20 };
    expect((await command('PUT', `/listings/${loft}/last-minute`, body, stranger)).status).toBe('ERROR');
    expect((await command('PUT', `/listings/${loft}/last-minute`, body, traveller)).status).toBe('ERROR');
    expect((await command('PUT', '/listings/nobody/last-minute', body, host)).status).toBe('ERROR');
    expect((await (await call('GET', `/listings/${loft}`, undefined, host)).json()).lastMinute).toBeNull();
  });

  it('is refused outside 1 to 30 days and 0 to 50 percent, as the operation’s error', async () => {
    for (const body of [
      { withinDays: 0, percent: 10 },
      { withinDays: 31, percent: 10 },
      { withinDays: 7, percent: -1 },
      { withinDays: 7, percent: 51 },
      { withinDays: 2.5, percent: 10 },
    ]) {
      expect((await command('PUT', `/listings/${loft}/last-minute`, body, host)).status).toBe('ERROR');
    }
    expect((await call('PUT', `/listings/${loft}/last-minute`, { withinDays: 7 }, host)).status).toBe(400);
  });

  it('is set by the host, and the listing reads it as it was set', async () => {
    const done = await command('PUT', `/listings/${loft}/last-minute`, { withinDays: 7, percent: 20 }, host);
    expect(done.status).toBe('SUCCESS');
    const listed = await (await call('GET', `/listings/${loft}`, undefined, host)).json();
    expect(listed.lastMinute).toEqual({ withinDays: 7, percent: 20 });
  });

  it('takes its percentage off the nights of a stay that starts within its days, as one line named for it', async () => {
    const quote = await quoteOf(traveller, loft, '2098-12-18', '2098-12-25');
    // 7 nights at 10 000 cents are 70 000 cents; 20 % of them is 14 000 cents off the nights.
    expect(discountOf(quote)).toEqual([{ label: 'Last-minute discount', for: 'host', amount: -14000 }]);
    expect(quote.total).toBe(70000 - 14000 + 3000);
  });

  it('takes nothing off a stay that starts further away than its days', async () => {
    expect(discountOf(await quoteOf(traveller, loft, '2098-12-23', '2098-12-30'))).toEqual([]);
  });

  it('is the one discount taken: the largest of it and the weekly one, not both', async () => {
    expect(
      (await command('PUT', `/listings/${loft}/discounts`, { weeklyPercent: 25, monthlyPercent: 0 }, host)).status,
    ).toBe('SUCCESS');
    const weekly = await quoteOf(traveller, loft, '2098-12-23', '2098-12-30');
    expect(discountOf(weekly)).toEqual([{ label: 'Weekly discount', for: 'host', amount: -17500 }]);

    const both = await quoteOf(traveller, loft, '2098-12-18', '2098-12-25');
    expect(discountOf(both)).toEqual([{ label: 'Weekly discount', for: 'host', amount: -17500 }]);
  });

  it('keeps what a quote showed when the host changes the discount afterwards, and 0 percent takes none', async () => {
    const before = await quoteOf(traveller, loft, '2098-12-18', '2098-12-19');
    expect((await command('PUT', `/listings/${loft}/last-minute`, { withinDays: 7, percent: 0 }, host)).status).toBe(
      'SUCCESS',
    );
    // The quote given before keeps the 20 % it showed: 1 night at 10 000 cents, 2 000 cents off.
    const stored = await (await call('GET', `/quotes/${before.id}`, undefined, traveller)).json();
    expect(discountOf(stored)).toEqual([{ label: 'Last-minute discount', for: 'host', amount: -2000 }]);
    expect(discountOf(await quoteOf(traveller, loft, '2098-12-18', '2098-12-19'))).toEqual([]);
  });

  it('is kept beside the extra-guest fee, which is set and read as before', async () => {
    expect(
      (await command('PUT', `/listings/${loft}/extra-guests`, { fromGuests: 2, perGuestPerNight: 1500 }, host)).status,
    ).toBe('SUCCESS');
    expect((await command('PUT', `/listings/${loft}/last-minute`, { withinDays: 30, percent: 10 }, host)).status).toBe(
      'SUCCESS',
    );
    const listed = await (await call('GET', `/listings/${loft}`, undefined, host)).json();
    expect(listed.extraGuests).toEqual({ fromGuests: 2, perGuestPerNight: 1500 });
    expect(listed.lastMinute).toEqual({ withinDays: 30, percent: 10 });
  });
});
