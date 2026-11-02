import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * The last-minute discount over HTTP: a host sets it, the listing shows it, anyone else is refused, and a quote for a stay
 * that starts soon takes it as a line of its own, the largest discount only. The application boots on a free port over a
 * database file of its own.
 */
describe('the last-minute discount API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<string> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'last-minute-e2e-secret';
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
    dir = mkdtempSync(join(tmpdir(), 'openstay-last-minute-e2e-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
    delete process.env.TOKEN_SECRET;
  });

  it('a listing has no last-minute discount until its host sets one, and shows it once set', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'last-minute-host@example.test', ['host']);
    const id = await listing(api, host);

    expect((await call(api, 'GET', `/listings/${id}`, undefined, host)).body.lastMinute).toBeNull();
    expect((await call(api, 'PUT', `/listings/${id}/last-minute`, { withinDays: 14, percent: 20 }, host)).status).toBe(
      204,
    );
    expect((await call(api, 'GET', `/listings/${id}`, undefined, host)).body.lastMinute).toEqual({
      withinDays: 14,
      percent: 20,
    });
  });

  it('refuses a stranger and a discount outside its rule', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'last-minute-host2@example.test', ['host']);
    const stranger = await tokenFor(api, 'last-minute-stranger@example.test', ['host']);
    const id = await listing(api, host);

    expect(
      (await call(api, 'PUT', `/listings/${id}/last-minute`, { withinDays: 14, percent: 20 }, stranger)).status,
    ).toBe(403);
    expect((await call(api, 'PUT', `/listings/${id}/last-minute`, { withinDays: 0, percent: 20 }, host)).status).toBe(
      422,
    );
    expect((await call(api, 'PUT', `/listings/${id}/last-minute`, { withinDays: 31, percent: 20 }, host)).status).toBe(
      422,
    );
    expect((await call(api, 'PUT', `/listings/${id}/last-minute`, { withinDays: 14, percent: 51 }, host)).status).toBe(
      422,
    );
    expect((await call(api, 'GET', `/listings/${id}`, undefined, host)).body.lastMinute).toBeNull();
  });

  it('a stay starting within its days takes the discount as one line on the nights; a stay starting later takes none', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'last-minute-quote-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'last-minute-quote-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    await call(api, 'PUT', `/listings/${id}/last-minute`, { withinDays: 14, percent: 20 }, host);

    const soon = { checkIn: daysFromToday(3), checkOut: daysFromToday(6) };
    const near = await call(api, 'POST', '/quotes', { listingId: id, guests: 2, ...soon }, traveller);
    expect(near.status).toBe(201);
    const nearRead = await call(api, 'GET', `/quotes/${near.body.id}`, undefined, traveller);
    // 3 nights at 10 000 cents, 20 % off the nights: 6 000 cents.
    expect(nearRead.body.lines).toContainEqual({ label: 'Last-minute discount', for: 'host', amount: -6000 });

    const later = { checkIn: daysFromToday(60), checkOut: daysFromToday(63) };
    const far = await call(api, 'POST', '/quotes', { listingId: id, guests: 2, ...later }, traveller);
    const farRead = await call(api, 'GET', `/quotes/${far.body.id}`, undefined, traveller);
    expect(farRead.body.lines.map((line: { label: string }) => line.label)).not.toContain('Last-minute discount');
  });

  it('a stay that could take a weekly discount takes the largest one only', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'last-minute-largest-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'last-minute-largest-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    await call(api, 'PUT', `/listings/${id}/discounts`, { weeklyPercent: 10, monthlyPercent: 0 }, host);
    await call(api, 'PUT', `/listings/${id}/last-minute`, { withinDays: 14, percent: 20 }, host);

    // 7 nights at 10 000 cents: the weekly 10 % would be −7 000, the last-minute 20 % is −14 000, and only that one is a line.
    const quote = await call(
      api,
      'POST',
      '/quotes',
      { listingId: id, guests: 2, checkIn: daysFromToday(3), checkOut: daysFromToday(10) },
      traveller,
    );
    const read = await call(api, 'GET', `/quotes/${quote.body.id}`, undefined, traveller);
    const discounts = read.body.lines.filter((line: { label: string }) => line.label.endsWith('discount'));
    expect(discounts).toEqual([{ label: 'Last-minute discount', for: 'host', amount: -14000 }]);
  });
});
