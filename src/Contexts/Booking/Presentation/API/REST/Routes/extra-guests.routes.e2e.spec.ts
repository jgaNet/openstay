import { freshDatabaseUrl } from '@Bootstrap/Testing/freshDatabaseUrl';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { freezeClockAt, releaseClock } from '@Bootstrap/Fastify/frozenClock';

/**
 * The fee per extra guest over HTTP: a host sets how many guests the price includes and a fee per guest above and per night; a quote
 * shows a line of its own for the extra guests, outside the discounts, and keeps it as given; only the host (or a manager) sets it.
 */
let app: FastifyApplication;
let api: string;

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

const extraOf = (quote: { lines: { label: string }[] }) => quote.lines.find(line => line.label === 'Extra guests');

describe('the fee per extra guest', () => {
  let host: string;
  let stranger: string;
  let traveller: string;
  let loft: string;

  beforeAll(async () => {
    host = await accountWith('xena.host@example.org', ['host']);
    stranger = await accountWith('yuri.host@example.org', ['host']);
    traveller = await accountWith('zoe.traveller@example.org', ['traveller']);
    loft = await listing(host);
  });

  it('is none until the host sets it: the listing says null and a quote has no such line', async () => {
    const listed = await (await call('GET', `/listings/${loft}`, undefined, host)).json();
    expect(listed.extraGuests).toBeNull();
    expect(extraOf(await quoteOf(traveller, loft, '2099-01-05', '2099-01-07', 4))).toBeUndefined();
  });

  it('is refused to anyone but the host, and to a listing nobody knows', async () => {
    const body = { fromGuests: 2, perGuestPerNight: 1500 };
    expect((await command('PUT', `/listings/${loft}/extra-guests`, body, stranger)).status).toBe('ERROR');
    expect((await command('PUT', `/listings/${loft}/extra-guests`, body, traveller)).status).toBe('ERROR');
    expect((await command('PUT', '/listings/nobody/extra-guests', body, host)).status).toBe('ERROR');
    expect((await (await call('GET', `/listings/${loft}`, undefined, host)).json()).extraGuests).toBeNull();
  });

  it('is refused outside 1 to 20 guests and below 0 cents, as the operation’s error', async () => {
    for (const body of [
      { fromGuests: 0, perGuestPerNight: 100 },
      { fromGuests: 21, perGuestPerNight: 100 },
      { fromGuests: 2, perGuestPerNight: -1 },
      { fromGuests: 2.5, perGuestPerNight: 100 },
    ]) {
      expect((await command('PUT', `/listings/${loft}/extra-guests`, body, host)).status).toBe('ERROR');
    }
    expect((await call('PUT', `/listings/${loft}/extra-guests`, { fromGuests: 2 }, host)).status).toBe(400);
  });

  it('is set by the host, and the listing reads it as it was set', async () => {
    const done = await command(
      'PUT',
      `/listings/${loft}/extra-guests`,
      { fromGuests: 2, perGuestPerNight: 1500 },
      host,
    );
    expect(done.status).toBe('SUCCESS');
    const listed = await (await call('GET', `/listings/${loft}`, undefined, host)).json();
    expect(listed.extraGuests).toEqual({ fromGuests: 2, perGuestPerNight: 1500 });
  });

  it('adds a line to a quote for more guests than it includes: the guests above, times the nights, times the fee', async () => {
    const quote = await quoteOf(traveller, loft, '2099-02-01', '2099-02-04', 4);
    expect(extraOf(quote)).toEqual({ label: 'Extra guests', for: 'host', amount: 2 * 3 * 1500 });
    expect(quote.total).toBe(30000 + 9000 + 3000);
  });

  it('adds no line for as many guests as the price includes, or fewer', async () => {
    expect(extraOf(await quoteOf(traveller, loft, '2099-02-01', '2099-02-04', 2))).toBeUndefined();
    expect(extraOf(await quoteOf(traveller, loft, '2099-02-01', '2099-02-04', 1))).toBeUndefined();
  });

  it('is not discounted', async () => {
    expect(
      (await command('PUT', `/listings/${loft}/discounts`, { weeklyPercent: 10, monthlyPercent: 20 }, host)).status,
    ).toBe('SUCCESS');
    const quote = await quoteOf(traveller, loft, '2099-03-01', '2099-03-08', 3);
    expect(extraOf(quote)).toEqual({ label: 'Extra guests', for: 'host', amount: 1 * 7 * 1500 });
  });

  it('keeps what a quote showed when the host changes the fee afterwards, and a fee of 0 asks nothing', async () => {
    const before = await quoteOf(traveller, loft, '2099-04-01', '2099-04-03', 3);
    expect(
      (await command('PUT', `/listings/${loft}/extra-guests`, { fromGuests: 3, perGuestPerNight: 0 }, host)).status,
    ).toBe('SUCCESS');
    const stored = await (await call('GET', `/quotes/${before.id}`, undefined, traveller)).json();
    expect(extraOf(stored)).toEqual({ label: 'Extra guests', for: 'host', amount: 1 * 2 * 1500 });
    expect(extraOf(await quoteOf(traveller, loft, '2099-04-10', '2099-04-12', 4))).toBeUndefined();
  });
});
