import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { inWindow } from './fixtureDays';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * The tourist tax and the quotes, over HTTP: the application boots on a free port over a database file of its own.
 * A host declares the tax of a listing; a traveller asks for a quote and reads it; the quote is refused for what the
 * storm names; a quote is frozen as it was given; only the traveller it was given to reads it.
 */
describe('the quotes API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<string> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'quote-e2e-secret';
    const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
    const logger = { info() {}, warn() {}, debug() {}, error() {} };
    const app = await createApplication({ logger });
    await app.start(0);
    apps.push(app);
    return `${app.address}/${app.apiPrefix}`;
  };

  const call = async (api: string, method: string, path: string, body?: unknown, token?: string) => {
    const response = await fetch(`${api}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  };

  const tokenFor = async (api: string, email: string, roles: string[]) => {
    await call(api, 'POST', '/accounts', { email, password: 'a long password', roles });
    const signedIn = await call(api, 'POST', '/accounts/login', { email, password: 'a long password' });
    return signedIn.body.token as string;
  };

  const listing = async (api: string, token: string, publish = true) => {
    const drafted = await call(
      api,
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Lisbon',
        capacity: 4,
        nightlyPrice: 10000,
        cleaningFee: 2500,
        cancellationPolicy: 'moderate',
      },
      token,
    );
    expect(drafted.status).toBe(201);
    if (publish) {
      expect((await call(api, 'POST', `/listings/${drafted.body.id}/publish`, undefined, token)).status).toBe(204);
    }
    return drafted.body.id as string;
  };

  const quoteStay = (
    api: string,
    token: string | undefined,
    listingId: string,
    stay: { checkIn: string; checkOut: string; guests: number } = {
      checkIn: inWindow('2030-06-01'),
      checkOut: inWindow('2030-06-04'),
      guests: 2,
    },
  ) => call(api, 'POST', '/quotes', { listingId, ...stay }, token);

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-quote-e2e-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
  });

  it('a host declares the tourist tax of a listing, and the listing shows it, zero until then', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'tax-host@example.test', ['host']);
    const id = await listing(api, host);

    expect((await call(api, 'GET', `/listings/${id}`, undefined, host)).body.touristTax).toBe(0);
    expect((await call(api, 'PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: 250 }, host)).status).toBe(204);
    expect((await call(api, 'GET', `/listings/${id}`, undefined, host)).body.touristTax).toBe(250);
  });

  it('refuses a tourist tax that is negative, and a host other than the one of a published listing', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'tax-host2@example.test', ['host']);
    const other = await tokenFor(api, 'tax-other@example.test', ['host']);
    const id = await listing(api, host);

    expect((await call(api, 'PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: -1 }, host)).status).toBe(422);
    expect((await call(api, 'PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: 100 }, other)).status).toBe(403);
  });

  it('a traveller asks for a quote and reads it: each line is named, the platform share is zero, and it is valid for half an hour', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'quote-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'quote-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    await call(api, 'PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: 200 }, host);

    const asked = await quoteStay(api, traveller, id);
    expect(asked.status).toBe(201);
    const read = await call(api, 'GET', `/quotes/${asked.body.id}`, undefined, traveller);

    expect(read.status).toBe(200);
    expect(read.body).toMatchObject({
      id: asked.body.id,
      listingId: id,
      checkIn: inWindow('2030-06-01'),
      checkOut: inWindow('2030-06-04'),
      guests: 2,
      nights: 3,
      cancellationPolicy: 'moderate',
      total: 30000 + 2500 + 2 * 3 * 200,
    });
    expect(read.body.lines).toEqual([
      { label: 'Nights', for: 'host', amount: 30000 },
      { label: 'Cleaning fee', for: 'host', amount: 2500 },
      { label: 'Tourist tax', for: 'external', amount: 1200 },
      { label: 'OpenStay share', for: 'platform', amount: 0 },
    ]);
    const lifetime = Date.parse(read.body.validUntil) - Date.now();
    expect(lifetime).toBeGreaterThan(1700 * 1000);
    expect(lifetime).toBeLessThanOrEqual(1800 * 1000);
  });

  it('reads a quote only as the traveller it was given to, and needs a signed-in caller', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'read-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'read-traveller@example.test', ['traveller']);
    const stranger = await tokenFor(api, 'read-stranger@example.test', ['traveller']);
    const id = await listing(api, host);
    const asked = await quoteStay(api, traveller, id);

    expect((await call(api, 'GET', `/quotes/${asked.body.id}`, undefined, stranger)).status).toBe(404);
    expect((await call(api, 'GET', `/quotes/${asked.body.id}`)).status).toBe(401);
    expect((await quoteStay(api, undefined, id)).status).toBe(401);
  });

  it('refuses a quote for a listing that is not published, as not found to a traveller', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'draft-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'draft-traveller@example.test', ['traveller']);
    const id = await listing(api, host, false);

    expect((await quoteStay(api, traveller, id)).status).toBe(404);
  });

  it('refuses the host who quotes its own listing, and an account that is not a traveller', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'self-host@example.test', ['host']);
    const id = await listing(api, host);

    expect((await quoteStay(api, host, id)).status).toBe(403);
  });

  it('refuses more guests than the listing takes, a check-in in the past, a stay outside the limits and a blocked night', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'rules-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'rules-traveller@example.test', ['traveller']);
    const id = await listing(api, host);

    expect(
      (
        await quoteStay(api, traveller, id, {
          checkIn: inWindow('2030-06-01'),
          checkOut: inWindow('2030-06-04'),
          guests: 5,
        })
      ).status,
    ).toBe(422);
    expect(
      (await quoteStay(api, traveller, id, { checkIn: '2020-06-01', checkOut: '2020-06-04', guests: 2 })).status,
    ).toBe(422);

    expect((await call(api, 'PUT', `/listings/${id}/stay-limits`, { minNights: 4, maxNights: 10 }, host)).status).toBe(
      204,
    );
    expect((await quoteStay(api, traveller, id)).status).toBe(422);
    await call(api, 'PUT', `/listings/${id}/stay-limits`, { minNights: 1, maxNights: 365 }, host);

    await call(
      api,
      'POST',
      `/listings/${id}/block`,
      { from: inWindow('2030-06-02'), to: inWindow('2030-06-03') },
      host,
    );
    const blocked = await quoteStay(api, traveller, id);
    expect(blocked.status).toBe(422);
  });

  it('keeps a quote as it was given: a later change of the tax does not reach it', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'frozen-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'frozen-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    await call(api, 'PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: 200 }, host);
    const asked = await quoteStay(api, traveller, id);

    await call(api, 'PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: 999 }, host);

    const read = await call(api, 'GET', `/quotes/${asked.body.id}`, undefined, traveller);
    expect(read.body.lines.find((line: { label: string }) => line.label === 'Tourist tax').amount).toBe(1200);
    expect(read.body.total).toBe(30000 + 2500 + 1200);
  });

  it('prices a stay night by night: a season the host sets is what the quote charges its nights, and a quote keeps its price when the season is cleared', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'season-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'season-traveller@example.test', ['traveller']);
    const id = await listing(api, host);

    const set = { from: inWindow('2030-06-02'), to: inWindow('2030-06-04'), nightlyPrice: 15000 };
    expect((await call(api, 'POST', `/listings/${id}/seasonal-prices`, set, host)).status).toBe(204);

    const prices = await call(
      api,
      'GET',
      `/listings/${id}/prices?from=${inWindow('2030-06-01')}&to=${inWindow('2030-06-04')}`,
      undefined,
      traveller,
    );
    expect(prices.body).toEqual([
      { date: inWindow('2030-06-01'), nightlyPrice: 10000 },
      { date: inWindow('2030-06-02'), nightlyPrice: 15000 },
      { date: inWindow('2030-06-03'), nightlyPrice: 15000 },
    ]);

    const asked = await quoteStay(api, traveller, id);
    const read = await call(api, 'GET', `/quotes/${asked.body.id}`, undefined, traveller);
    expect(read.body.lines.find((line: { label: string }) => line.label === 'Nights').amount).toBe(40000);
    expect(read.body.total).toBe(40000 + 2500);

    expect((await call(api, 'POST', `/listings/${id}/seasonal-prices/clear`, set, host)).status).toBe(204);
    const cleared = await call(
      api,
      'GET',
      `/listings/${id}/prices?from=${inWindow('2030-06-01')}&to=${inWindow('2030-06-04')}`,
      undefined,
      traveller,
    );
    expect(cleared.body.map((night: { nightlyPrice: number }) => night.nightlyPrice)).toEqual([10000, 10000, 10000]);

    const kept = await call(api, 'GET', `/quotes/${asked.body.id}`, undefined, traveller);
    expect(kept.body.total).toBe(40000 + 2500);
  });

  it('a host sets the discounts of longer stays: a stay of 7 nights shows the weekly one as a line of its own, and a quote given before a change keeps it', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'discount-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'discount-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    await call(api, 'PUT', `/listings/${id}/discounts`, { weeklyPercent: 10, monthlyPercent: 20 }, host);

    const week = await quoteStay(api, traveller, id, {
      checkIn: inWindow('2030-06-01'),
      checkOut: inWindow('2030-06-08'),
      guests: 2,
    });
    expect(week.status).toBe(201);
    const kept = await call(api, 'GET', `/quotes/${week.body.id}`, undefined, traveller);
    expect(kept.body.lines).toEqual([
      { label: 'Nights', for: 'host', amount: 70000 },
      { label: 'Weekly discount', for: 'host', amount: -7000 },
      { label: 'Cleaning fee', for: 'host', amount: 2500 },
      { label: 'Tourist tax', for: 'external', amount: 0 },
      { label: 'OpenStay share', for: 'platform', amount: 0 },
    ]);
    expect(kept.body.total).toBe(65500);

    const short = await quoteStay(api, traveller, id);
    const shortRead = await call(api, 'GET', `/quotes/${short.body.id}`, undefined, traveller);
    expect(shortRead.body.lines.map((line: { label: string }) => line.label)).not.toContain('Weekly discount');

    await call(api, 'PUT', `/listings/${id}/discounts`, { weeklyPercent: 0, monthlyPercent: 0 }, host);
    const after = await call(api, 'GET', `/quotes/${week.body.id}`, undefined, traveller);
    expect(after.body.lines).toEqual(kept.body.lines);
  });

  it('shows each night of a quote with the price it priced that night at, in date order, and the nights add up to the Nights line', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'nights-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'nights-traveller@example.test', ['traveller']);
    const id = await listing(api, host);

    const set = { from: inWindow('2030-06-02'), to: inWindow('2030-06-04'), nightlyPrice: 15000 };
    expect((await call(api, 'POST', `/listings/${id}/seasonal-prices`, set, host)).status).toBe(204);

    const asked = await quoteStay(api, traveller, id);
    expect(asked.status).toBe(201);
    const read = await call(api, 'GET', `/quotes/${asked.body.id}`, undefined, traveller);

    expect(read.body.nightlyPrices).toEqual([
      { date: inWindow('2030-06-01'), price: 10000 },
      { date: inWindow('2030-06-02'), price: 15000 },
      { date: inWindow('2030-06-03'), price: 15000 },
    ]);
    const nights = read.body.lines.find((line: { label: string }) => line.label === 'Nights');
    const added = read.body.nightlyPrices.reduce((sum: number, night: { price: number }) => sum + night.price, 0);
    expect(added).toBe(nights.amount);
  });
});
