import { freshDatabaseUrl } from '@Bootstrap/Testing/freshDatabaseUrl';
import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { freezeClockAt, releaseClock } from '@Bootstrap/Fastify/frozenClock';

/**
 * Seasonal prices over HTTP: a host prices ranges of nights apart from the listing's nightly price, anyone who sees the
 * listing reads each night's price, a quote sums them and keeps them (ADR 19).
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

async function listing(token: string, publish = true): Promise<string> {
  const done = await command('POST', '/listings', LOFT, token);
  const id = done.result as string;
  if (publish) expect((await command('POST', `/listings/${id}/publish`, undefined, token)).status).toBe('SUCCESS');
  return id;
}

const prices = async (id: string, from: string, to: string, token?: string) =>
  call('GET', `/listings/${id}/prices?from=${from}&to=${to}`, undefined, token);

describe('seasonal prices', () => {
  let host: string;
  let traveller: string;
  let loft: string;

  beforeAll(async () => {
    host = await accountWith('sol.host@example.org', ['host']);
    traveller = await accountWith('sol.traveller@example.org', ['traveller']);
    loft = await listing(host);
  });

  it('price every night at the nightly price until the host sets a season', async () => {
    const response = await prices(loft, '2099-08-01', '2099-08-03');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([
      { date: '2099-08-01', nightlyPrice: 12000 },
      { date: '2099-08-02', nightlyPrice: 12000 },
    ]);
  });

  it('are set for a range, replaced by a later season on shared nights, and cleared back to the nightly price', async () => {
    expect(
      (
        await command(
          'POST',
          `/listings/${loft}/seasonal-prices`,
          { from: '2099-08-01', to: '2099-08-05', nightlyPrice: 20000 },
          host,
        )
      ).status,
    ).toBe('SUCCESS');
    expect(
      (
        await command(
          'POST',
          `/listings/${loft}/seasonal-prices`,
          { from: '2099-08-03', to: '2099-08-06', nightlyPrice: 30000 },
          host,
        )
      ).status,
    ).toBe('SUCCESS');

    expect(await (await prices(loft, '2099-07-31', '2099-08-07', traveller)).json()).toEqual([
      { date: '2099-07-31', nightlyPrice: 12000 },
      { date: '2099-08-01', nightlyPrice: 20000 },
      { date: '2099-08-02', nightlyPrice: 20000 },
      { date: '2099-08-03', nightlyPrice: 30000 },
      { date: '2099-08-04', nightlyPrice: 30000 },
      { date: '2099-08-05', nightlyPrice: 30000 },
      { date: '2099-08-06', nightlyPrice: 12000 },
    ]);

    expect(
      (await command('POST', `/listings/${loft}/seasonal-prices/clear`, { from: '2099-08-02', to: '2099-08-04' }, host))
        .status,
    ).toBe('SUCCESS');
    const after = (await (await prices(loft, '2099-08-01', '2099-08-06')).json()) as { nightlyPrice: number }[];
    expect(after.map(night => night.nightlyPrice)).toEqual([20000, 12000, 12000, 30000, 30000]);
  });

  it('are refused behind the 202 by the domain, and by the transport only when the shape is wrong', async () => {
    const cheap = await command(
      'POST',
      `/listings/${loft}/seasonal-prices`,
      { from: '2099-09-01', to: '2099-09-02', nightlyPrice: 99 },
      host,
    );
    expect(cheap.status).toBe('ERROR');
    expect(cheap.error.type).toBe('InvalidSeasonalPrice');

    const empty = await command(
      'POST',
      `/listings/${loft}/seasonal-prices`,
      { from: '2099-09-02', to: '2099-09-02', nightlyPrice: 500 },
      host,
    );
    expect(empty.error.type).toBe('NoNightInSeason');

    const long = await command(
      'POST',
      `/listings/${loft}/seasonal-prices/clear`,
      { from: '2099-01-01', to: '2100-01-02' },
      host,
    );
    expect(long.error.type).toBe('TooManyNightsInSeason');

    const shape = await call(
      'POST',
      `/listings/${loft}/seasonal-prices`,
      { from: '2099-09-01', to: '2099-09-02' },
      host,
    );
    expect(shape.status).toBe(400);
  });

  it('are the host’s alone to set and to clear', async () => {
    const set = await command(
      'POST',
      `/listings/${loft}/seasonal-prices`,
      { from: '2099-09-01', to: '2099-09-02', nightlyPrice: 500 },
      traveller,
    );
    expect(set.status).toBe('ERROR');
    const clear = await command(
      'POST',
      `/listings/${loft}/seasonal-prices/clear`,
      { from: '2099-09-01', to: '2099-09-02' },
      traveller,
    );
    expect(clear.status).toBe('ERROR');
  });

  it('are read by whoever sees the listing: a draft only by its host, and a range is checked', async () => {
    const draft = await listing(host, false);
    expect((await prices(draft, '2099-08-01', '2099-08-02', traveller)).status).toBe(404);
    expect((await prices(draft, '2099-08-01', '2099-08-02', host)).status).toBe(200);
    expect((await prices(loft, '2099-08-02', '2099-08-02')).status).toBe(400);
  });

  it('make a quote sum each night’s own price, and a quote given keeps its prices', async () => {
    const place = await listing(host);
    await command(
      'POST',
      `/listings/${place}/seasonal-prices`,
      { from: '2099-10-02', to: '2099-10-03', nightlyPrice: 30000 },
      host,
    );

    const first = await command(
      'POST',
      '/quotes',
      { listingId: place, checkIn: '2099-10-01', checkOut: '2099-10-04', guests: 2 },
      traveller,
    );
    expect(first.status).toBe('SUCCESS');
    const quote = await (await call('GET', `/quotes/${first.result}`, undefined, traveller)).json();
    expect(quote.lines[0]).toEqual({ label: 'Nights', for: 'host', amount: 12000 + 30000 + 12000 });
    // Each night is shown at its own price, in date order, before any discount (feature 44).
    expect(quote.nightlyPrices).toEqual([
      { date: '2099-10-01', price: 12000 },
      { date: '2099-10-02', price: 30000 },
      { date: '2099-10-03', price: 12000 },
    ]);

    await command(
      'POST',
      `/listings/${place}/seasonal-prices`,
      { from: '2099-10-01', to: '2099-10-05', nightlyPrice: 50000 },
      host,
    );
    const again = await (await call('GET', `/quotes/${first.result}`, undefined, traveller)).json();
    expect(again.lines[0].amount).toBe(54000);
    expect(again.nightlyPrices).toEqual(quote.nightlyPrices);

    const second = await command(
      'POST',
      '/quotes',
      { listingId: place, checkIn: '2099-10-01', checkOut: '2099-10-04', guests: 2 },
      traveller,
    );
    const fresh = await (await call('GET', `/quotes/${second.result}`, undefined, traveller)).json();
    expect(fresh.lines[0].amount).toBe(150000);
    expect(fresh.nightlyPrices.map((night: { price: number }) => night.price)).toEqual([50000, 50000, 50000]);
  });

  it('leave the highest-price filter of a search on the nightly price', async () => {
    const place = await listing(host);
    await command(
      'POST',
      `/listings/${place}/seasonal-prices`,
      { from: '2099-10-01', to: '2099-10-30', nightlyPrice: 99000 },
      host,
    );
    const response = await call(
      'GET',
      '/listings?city=Lisbon&guests=2&checkIn=2099-10-10&checkOut=2099-10-12&maxPrice=12000',
      undefined,
      traveller,
    );
    expect(response.status).toBe(200);
    const ids = ((await response.json()) as { id: string }[]).map(found => found.id);
    expect(ids).toContain(place);
  });
});
