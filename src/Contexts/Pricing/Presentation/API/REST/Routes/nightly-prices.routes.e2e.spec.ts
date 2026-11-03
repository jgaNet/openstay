import { freshDatabaseUrl } from '@Bootstrap/Testing/freshDatabaseUrl';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { freezeClockAt, releaseClock } from '@Bootstrap/Fastify/frozenClock';

/**
 * Many nights priced at once over HTTP (feature 45): each night given is a season of one night, all or nothing; only the host (or
 * a manager) prices them; a quote given before keeps its prices.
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
  return (await call('GET', `/quotes/${done.result}`, undefined, token)).json();
}

const pricesOf = async (id: string, from: string, to: string, token: string) =>
  (await call('GET', `/listings/${id}/prices?from=${from}&to=${to}`, undefined, token)).json();

describe('prices for many nights at once', () => {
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

  it('replaces what an earlier season said for each night given, and leaves the other nights alone', async () => {
    const season = { from: '2098-12-20', to: '2098-12-24', nightlyPrice: 20000 };
    expect((await command('POST', `/listings/${loft}/seasonal-prices`, season, host)).status).toBe('SUCCESS');
    const prices = [
      { date: '2098-12-21', nightlyPrice: 15000 },
      { date: '2098-12-25', nightlyPrice: 30000 },
    ];
    expect((await command('PUT', `/listings/${loft}/prices`, { prices }, host)).status).toBe('SUCCESS');
    expect(await pricesOf(loft, '2098-12-20', '2098-12-26', host)).toEqual([
      { date: '2098-12-20', nightlyPrice: 20000 },
      { date: '2098-12-21', nightlyPrice: 15000 },
      { date: '2098-12-22', nightlyPrice: 20000 },
      { date: '2098-12-23', nightlyPrice: 20000 },
      { date: '2098-12-24', nightlyPrice: 10000 },
      { date: '2098-12-25', nightlyPrice: 30000 },
    ]);
  });

  it('is what a quote charges for those nights, and a quote given before keeps its prices', async () => {
    const before = await quoteOf(traveller, loft, '2098-12-21', '2098-12-23');
    expect(before.lines[0]).toEqual({ label: 'Nights', for: 'host', amount: 15000 + 20000 });

    const prices = [{ date: '2098-12-22', nightlyPrice: 5000 }];
    expect((await command('PUT', `/listings/${loft}/prices`, { prices }, host)).status).toBe('SUCCESS');

    const after = await quoteOf(traveller, loft, '2098-12-21', '2098-12-23');
    expect(after.lines[0]).toEqual({ label: 'Nights', for: 'host', amount: 15000 + 5000 });
    const again = await (await call('GET', `/quotes/${before.id}`, undefined, traveller)).json();
    expect(again.lines[0]).toEqual({ label: 'Nights', for: 'host', amount: 15000 + 20000 });
  });

  it('refuses them all for a night given twice, a night in the past, or a price under 100 cents', async () => {
    const fine = { date: '2098-12-28', nightlyPrice: 12000 };
    for (const [other, refusal] of [
      [{ date: '2098-12-28', nightlyPrice: 13000 }, 'NightGivenTwice'],
      [{ date: '2098-12-14', nightlyPrice: 13000 }, 'NightInThePast'],
      [{ date: '2098-12-29', nightlyPrice: 99 }, 'InvalidNightlyPrices'],
    ] as const) {
      const done = await command('PUT', `/listings/${loft}/prices`, { prices: [fine, other] }, host);
      expect(done.status).toBe('ERROR');
      expect(JSON.stringify(done)).toContain(refusal);
    }
    expect(await pricesOf(loft, '2098-12-28', '2098-12-29', host)).toEqual([
      { date: '2098-12-28', nightlyPrice: 10000 },
    ]);
  });

  it('takes up to 366 nights, and refuses more', async () => {
    const year = Array.from({ length: 367 }, (_, day) => ({
      date: new Date(Date.UTC(2099, 0, 1 + day)).toISOString().slice(0, 10),
      nightlyPrice: 11000,
    }));
    expect((await command('PUT', `/listings/${loft}/prices`, { prices: year }, host)).status).toBe('ERROR');
    expect((await command('PUT', `/listings/${loft}/prices`, { prices: year.slice(0, 366) }, host)).status).toBe(
      'SUCCESS',
    );
    expect(await pricesOf(loft, '2100-01-01', '2100-01-03', host)).toEqual([
      // 2099 has 365 nights: the 366th is the first of 2100, and the 367th was never priced.
      { date: '2100-01-01', nightlyPrice: 11000 },
      { date: '2100-01-02', nightlyPrice: 10000 },
    ]);
  });

  it('is refused to anyone but the host and to an unknown listing; a body of the wrong shape is a 400', async () => {
    const body = { prices: [{ date: '2098-12-30', nightlyPrice: 12000 }] };
    expect((await command('PUT', `/listings/${loft}/prices`, body, stranger)).status).toBe('ERROR');
    expect((await command('PUT', `/listings/${loft}/prices`, body, traveller)).status).toBe('ERROR');
    expect((await command('PUT', '/listings/nobody/prices', body, host)).status).toBe('ERROR');
    expect((await command('PUT', `/listings/${loft}/prices`, body)).status).toBe('ERROR');
    expect((await call('PUT', `/listings/${loft}/prices`, { prices: [{ date: '2098-12-30' }] }, host)).status).toBe(
      400,
    );
    expect((await call('PUT', `/listings/${loft}/prices`, {}, host)).status).toBe(400);
  });
});
