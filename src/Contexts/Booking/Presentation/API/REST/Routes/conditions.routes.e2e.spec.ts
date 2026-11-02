import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { inWindow } from './fixtureDays';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * A booking's conditions and a traveller's quotes, over HTTP: every version of the conditions a booking was under is kept,
 * oldest first, and read by its traveller and its host; a traveller lists their own quotes, most recent first, each with
 * whether it is still valid.
 */
describe('a booking conditions and the quotes a traveller lists over the API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<{ api: string; app: FastifyApplication }> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'conditions-e2e-secret';
    const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
    const logger = { info() {}, warn() {}, debug() {}, error() {} };
    const app = await createApplication({ logger });
    await app.start(0);
    apps.push(app);
    return { api: `${app.address}/${app.apiPrefix}`, app };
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

  const instantListing = async (api: string, token: string) => {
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
    expect((await call(api, 'POST', `/listings/${drafted.body.id}/publish`, undefined, token)).status).toBe(204);
    return drafted.body.id as string;
  };

  const quote = async (api: string, token: string, listingId: string, checkIn: string, checkOut: string) => {
    const quoted = await call(api, 'POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token);
    expect(quoted.status).toBe(201);
    return quoted.body.id as string;
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-conditions-e2e-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
    delete process.env.QUOTE_TTL_SECONDS;
  });

  it('a booking reads one version of its conditions, then one more with each change of dates, oldest first', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'conditions-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'conditions-traveller@example.test', ['traveller']);
    const listingId = await instantListing(api, host);
    const quoteId = await quote(api, traveller, listingId, inWindow('2030-06-01'), inWindow('2030-06-04'));
    const bookingId = (await call(api, 'POST', '/bookings', { quoteId }, traveller)).body.id as string;
    const travellerId = (await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller)).body.travellerId;

    const first = await call(api, 'GET', `/bookings/${bookingId}/conditions`, undefined, traveller);
    expect(first.status).toBe(200);
    expect(first.body).toEqual([
      {
        version: 1,
        since: expect.any(String),
        by: travellerId,
        checkIn: inWindow('2030-06-01'),
        checkOut: inWindow('2030-06-04'),
        guests: 2,
        lines: expect.any(Array),
        total: expect.any(Number),
        cancellationPolicy: 'moderate',
        houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
      },
    ]);
    expect(Date.parse(first.body[0].since)).not.toBeNaN();

    const changed = await call(
      api,
      'POST',
      `/bookings/${bookingId}/change-dates`,
      { checkIn: inWindow('2030-07-01'), checkOut: inWindow('2030-07-03') },
      traveller,
    );
    expect(changed.status).toBe(204);

    const after = await call(api, 'GET', `/bookings/${bookingId}/conditions`, undefined, host);
    expect(after.status).toBe(200);
    expect(after.body.map((version: { version: number }) => version.version)).toEqual([1, 2]);
    expect(after.body[0]).toEqual(first.body[0]);
    expect(after.body[1]).toMatchObject({
      version: 2,
      by: travellerId,
      checkIn: inWindow('2030-07-01'),
      checkOut: inWindow('2030-07-03'),
    });
    expect(Date.parse(after.body[1].since)).toBeGreaterThanOrEqual(Date.parse(after.body[0].since));
    expect((await call(api, 'GET', `/bookings/${bookingId}/conditions`, undefined, traveller)).body).toEqual(
      after.body,
    );
  });

  it('a stranger does not read the conditions of a booking, and an anonymous caller is refused', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'private-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'private-traveller@example.test', ['traveller']);
    const stranger = await tokenFor(api, 'private-stranger@example.test', ['traveller']);
    const listingId = await instantListing(api, host);
    const quoteId = await quote(api, traveller, listingId, inWindow('2030-06-01'), inWindow('2030-06-04'));
    const bookingId = (await call(api, 'POST', '/bookings', { quoteId }, traveller)).body.id as string;

    expect((await call(api, 'GET', `/bookings/${bookingId}/conditions`, undefined, stranger)).status).toBe(404);
    expect((await call(api, 'GET', `/bookings/${bookingId}/conditions`)).status).toBe(401);
    expect((await call(api, 'GET', `/bookings/missing/conditions`, undefined, traveller)).status).toBe(404);
  });

  it('lists the quotes a traveller was given, most recent first, each valid until its validUntil and not after', async () => {
    process.env.QUOTE_TTL_SECONDS = '1';
    const { api } = await boot();
    const host = await tokenFor(api, 'quotes-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'quotes-traveller@example.test', ['traveller']);
    const other = await tokenFor(api, 'quotes-other@example.test', ['traveller']);
    const listingId = await instantListing(api, host);

    const older = await quote(api, traveller, listingId, inWindow('2030-06-01'), inWindow('2030-06-04'));
    await new Promise(resolve => setTimeout(resolve, 1100));
    const newer = await quote(api, traveller, listingId, inWindow('2030-07-01'), inWindow('2030-07-04'));
    await quote(api, other, listingId, inWindow('2030-08-01'), inWindow('2030-08-04'));

    const mine = await call(api, 'GET', '/quotes/mine', undefined, traveller);
    expect(mine.status).toBe(200);
    expect(mine.body.map((quoted: { id: string }) => quoted.id)).toEqual([newer, older]);
    expect(mine.body[0]).toEqual({
      id: newer,
      listingId,
      checkIn: inWindow('2030-07-01'),
      checkOut: inWindow('2030-07-04'),
      guests: 2,
      total: expect.any(Number),
      validUntil: expect.any(String),
      valid: true,
    });
    expect(mine.body[1].valid).toBe(false);

    expect((await call(api, 'GET', '/quotes/mine')).status).toBe(401);
  });
});
