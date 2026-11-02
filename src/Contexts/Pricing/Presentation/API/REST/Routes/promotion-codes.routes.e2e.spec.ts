import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * Promotion codes over HTTP: a host creates and lists them, anyone else is refused; a quote gives a code's discount as its own
 * line and keeps the code; a booking takes one use, and the last use cannot be taken twice (docs/adr/0045-promotion-codes.md).
 */
describe('the promotion codes API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<string> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'promotion-codes-e2e-secret';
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

  const listing = async (api: string, token: string) => {
    const drafted = await call(
      api,
      'POST',
      '/listings',
      {
        title: 'A place for four',
        city: 'Lisbon',
        capacity: 4,
        nightlyPrice: 10000,
        cleaningFee: 2500,
        cancellationPolicy: 'moderate',
      },
      token,
    );
    expect(drafted.status).toBe(201);
    expect((await call(api, 'POST', `/listings/${drafted.body.id}/publish`, undefined, token)).status).toBe(204);
    return drafted.body.id as string;
  };

  /** The day `days` from today, as YYYY-MM-DD, in UTC. */
  const daysFromToday = (days: number): string => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-promotion-codes-e2e-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
    delete process.env.TOKEN_SECRET;
  });

  it('a host creates a code in capitals, lists it with its uses left, and a code is unique on the listing', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'codes-host@example.test', ['host']);
    const id = await listing(api, host);

    const created = await call(api, 'POST', `/listings/${id}/codes`, { code: 'friends24', percent: 15, uses: 2 }, host);
    expect(created.status).toBe(201);
    expect(created.body.id).toEqual(expect.any(String));

    const again = await call(api, 'POST', `/listings/${id}/codes`, { code: 'FRIENDS24', percent: 5, uses: 1 }, host);
    expect(again.status).toBe(409);

    const listed = await call(api, 'GET', `/listings/${id}/codes`, undefined, host);
    expect(listed.status).toBe(200);
    expect(listed.body).toEqual([{ id: created.body.id, code: 'FRIENDS24', percent: 15, uses: 2, usesLeft: 2 }]);
  });

  it('refuses a code that is not 4 to 20 letters and digits, or whose percentage or uses are out of range', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'codes-shape@example.test', ['host']);
    const id = await listing(api, host);

    expect((await call(api, 'POST', `/listings/${id}/codes`, { code: 'ABC', percent: 15, uses: 1 }, host)).status).toBe(
      422,
    );
    expect(
      (await call(api, 'POST', `/listings/${id}/codes`, { code: 'FRIENDS24', percent: 0, uses: 1 }, host)).status,
    ).toBe(422);
    expect(
      (await call(api, 'POST', `/listings/${id}/codes`, { code: 'FRIENDS24', percent: 51, uses: 1 }, host)).status,
    ).toBe(422);
    expect(
      (await call(api, 'POST', `/listings/${id}/codes`, { code: 'FRIENDS24', percent: 15, uses: 0 }, host)).status,
    ).toBe(422);
  });

  it('only the host, or a manager of its organisation, creates and lists codes', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'codes-owner@example.test', ['host']);
    const stranger = await tokenFor(api, 'codes-stranger@example.test', ['host']);
    const id = await listing(api, host);

    expect(
      (await call(api, 'POST', `/listings/${id}/codes`, { code: 'FRIENDS24', percent: 15, uses: 1 }, stranger)).status,
    ).toBe(403);
    expect((await call(api, 'GET', `/listings/${id}/codes`, undefined, stranger)).status).toBe(403);
    expect((await call(api, 'GET', `/listings/${id}/codes`)).status).toBe(401);
  });

  it('a quote gives a code its discount as its own line and keeps the code; a booking takes the last use only once', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'codes-quote-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'codes-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    expect(
      (await call(api, 'POST', `/listings/${id}/codes`, { code: 'friends24', percent: 20, uses: 1 }, host)).status,
    ).toBe(201);

    const quotedFirst = await call(
      api,
      'POST',
      '/quotes',
      { listingId: id, checkIn: daysFromToday(10), checkOut: daysFromToday(12), guests: 2, code: 'Friends24' },
      traveller,
    );
    expect(quotedFirst.status).toBe(201);
    const view = await call(api, 'GET', `/quotes/${quotedFirst.body.id}`, undefined, traveller);
    expect(view.body.code).toBe('FRIENDS24');
    expect(view.body.lines).toContainEqual({ label: 'Promotion code', for: 'host', amount: -4000 });

    const plain = await call(
      api,
      'POST',
      '/quotes',
      { listingId: id, checkIn: daysFromToday(20), checkOut: daysFromToday(22), guests: 2 },
      traveller,
    );
    expect((await call(api, 'GET', `/quotes/${plain.body.id}`, undefined, traveller)).body.code).toBeNull();

    // Two quotes give the last use before either booking is made: the first booking takes it, the second is refused.
    const quotedSecond = await call(
      api,
      'POST',
      '/quotes',
      { listingId: id, checkIn: daysFromToday(30), checkOut: daysFromToday(32), guests: 2, code: 'FRIENDS24' },
      traveller,
    );
    expect(quotedSecond.status).toBe(201);

    expect((await call(api, 'POST', '/bookings', { quoteId: quotedFirst.body.id }, traveller)).status).toBe(201);
    expect((await call(api, 'GET', `/listings/${id}/codes`, undefined, host)).body[0].usesLeft).toBe(0);

    expect((await call(api, 'POST', '/bookings', { quoteId: quotedSecond.body.id }, traveller)).status).toBe(422);
    expect((await call(api, 'GET', `/listings/${id}/codes`, undefined, host)).body[0].usesLeft).toBe(0);

    const late = await call(
      api,
      'POST',
      '/quotes',
      { listingId: id, checkIn: daysFromToday(40), checkOut: daysFromToday(42), guests: 2, code: 'FRIENDS24' },
      traveller,
    );
    expect(late.status).toBe(422);
  });

  it('an unknown code refuses the quote', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'codes-unknown-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'codes-unknown-traveller@example.test', ['traveller']);
    const id = await listing(api, host);

    const quoted = await call(
      api,
      'POST',
      '/quotes',
      { listingId: id, checkIn: daysFromToday(10), checkOut: daysFromToday(12), guests: 2, code: 'NOPE1234' },
      traveller,
    );
    expect(quoted.status).toBe(422);
  });
});
