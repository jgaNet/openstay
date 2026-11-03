import { freshDatabaseUrl } from '@Bootstrap/Testing/freshDatabaseUrl';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { freezeClockAt, releaseClock } from '@Bootstrap/Fastify/frozenClock';

/**
 * A quote over HTTP, as a traveller and a host speak it: a signed-in traveller asks what a stay costs and reads the quote
 * back; the host's tourist tax reaches the quotes given after it and no other; the refusals are the operation's ERROR.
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
  nightlyPrice: 12000,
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

/** Reads an operation until it has an outcome. */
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

/** Sends a change, and waits for its outcome. */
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

/** Drafts a listing and, unless told otherwise, publishes it. Answers its id. */
async function listing(token: string, changes: Record<string, unknown> = {}, publish = true): Promise<string> {
  const done = await command('POST', '/listings', { ...LOFT, ...changes }, token);
  expect(done.status).toBe('SUCCESS');
  const id = done.result as string;
  if (publish) expect((await command('POST', `/listings/${id}/publish`, undefined, token)).status).toBe('SUCCESS');
  return id;
}

/** Asks for a quote; answers the operation's outcome, whose result is the quote's id when it succeeded. */
const ask = (token: string, listingId: string, checkIn: string, checkOut: string, guests: number) =>
  command('POST', '/quotes', { listingId, checkIn, checkOut, guests }, token);

const read = (id: string, token?: string) => call('GET', `/quotes/${id}`, undefined, token);

describe('a quote', () => {
  let host: string;
  let traveller: string;
  let other: string;
  let loft: string;

  beforeAll(async () => {
    host = await accountWith('mara.host@example.org', ['host']);
    traveller = await accountWith('nico.traveller@example.org', ['traveller']);
    other = await accountWith('ada.traveller@example.org', ['traveller']);
    loft = await listing(host);
  });

  it('names every euro line by line, with the platform at zero, and the total is their sum', async () => {
    const done = await ask(traveller, loft, '2099-07-02', '2099-07-04', 2);
    expect(done.status).toBe('SUCCESS');

    const response = await read(done.result, traveller);
    expect(response.status).toBe(200);
    const quote = await response.json();
    expect(quote).toEqual({
      id: done.result,
      listingId: loft,
      checkIn: '2099-07-02',
      checkOut: '2099-07-04',
      guests: 2,
      nights: 2,
      lines: [
        { label: 'Nights', for: 'host', amount: 24000 },
        { label: 'Cleaning fee', for: 'host', amount: 3000 },
        { label: 'Tourist tax', for: 'external', amount: 0 },
        { label: 'Platform share', for: 'platform', amount: 0 },
      ],
      total: 27000,
      nightlyPrices: [
        { date: '2099-07-02', price: 12000 },
        { date: '2099-07-03', price: 12000 },
      ],
      cancellationPolicy: 'moderate',
      houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
      validUntil: expect.any(String),
      code: null,
    });
  });

  it('is valid for 1800 seconds when QUOTE_TTL_SECONDS is not set', async () => {
    const done = await ask(traveller, loft, '2099-07-02', '2099-07-03', 1);
    const quote = await (await read(done.result, traveller)).json();
    const remaining = Date.parse(quote.validUntil) - Date.now();
    expect(remaining).toBeGreaterThan(1790_000);
    expect(remaining).toBeLessThanOrEqual(1800_000);
  });

  it('names the tourist tax the host declared, for the quotes given after it, and never changes a quote given before', async () => {
    const before = await ask(traveller, loft, '2099-08-01', '2099-08-03', 2);
    expect(before.status).toBe('SUCCESS');

    expect((await command('PUT', `/listings/${loft}/tourist-tax`, { perGuestPerNight: 500 }, host)).status).toBe(
      'SUCCESS',
    );
    const listed = await (await call('GET', `/listings/${loft}`, undefined, host)).json();
    expect(listed.touristTax).toBe(500);

    const after = await ask(traveller, loft, '2099-08-01', '2099-08-03', 2);
    const taxed = await (await read(after.result, traveller)).json();
    expect(taxed.lines[2]).toEqual({ label: 'Tourist tax', for: 'external', amount: 2000 });
    expect(taxed.total).toBe(29000);

    const kept = await (await read(before.result, traveller)).json();
    expect(kept.lines[2].amount).toBe(0);
    expect(kept.total).toBe(27000);
  });

  it('refuses the host asking about their own stay, an unpublished listing, too many guests and a past check-in', async () => {
    expect((await ask(host, loft, '2099-09-01', '2099-09-02', 1)).status).toBe('ERROR');

    const draft = await listing(host, {}, false);
    expect((await ask(traveller, draft, '2099-09-01', '2099-09-02', 1)).status).toBe('ERROR');

    expect((await ask(traveller, loft, '2099-09-01', '2099-09-02', 5)).status).toBe('ERROR');
    expect((await ask(traveller, loft, '2020-01-01', '2020-01-02', 1)).status).toBe('ERROR');
  });

  it('refuses a stay with a night that cannot be booked, and a caller who is not a traveller', async () => {
    expect(
      (await command('POST', `/listings/${loft}/block`, { from: '2099-10-05', to: '2099-10-06' }, host)).status,
    ).toBe('SUCCESS');
    expect((await ask(traveller, loft, '2099-10-04', '2099-10-07', 1)).status).toBe('ERROR');

    const hostOnly = await accountWith('ren.host@example.org', ['host']);
    expect((await ask(hostOnly, loft, '2099-11-01', '2099-11-02', 1)).status).toBe('ERROR');
  });

  it('shows a quote only to the traveller who asked for it, and to nobody signed out', async () => {
    const done = await ask(traveller, loft, '2099-12-01', '2099-12-02', 1);
    expect((await read(done.result, other)).status).toBe(404);
    expect((await read(done.result)).status).toBe(401);
    expect((await read(done.result, traveller)).status).toBe(200);
  });
});
