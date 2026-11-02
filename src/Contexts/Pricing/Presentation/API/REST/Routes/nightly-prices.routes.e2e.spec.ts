import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * The nightly prices of many nights over HTTP: a host sets them all at once, a stranger is refused, a request with one bad
 * night refuses them all, and a night set replaces the season the listing had on it, as the listing shows it.
 */
describe('the nightly prices API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<string> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'nightly-prices-e2e-secret';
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

  /** The day `n` days from today, as YYYY-MM-DD: the nights a request may still price. */
  const ahead = (n: number): string => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

  const pricesOf = async (api: string, id: string, token: string, from: string, to: string) =>
    (await call(api, 'GET', `/listings/${id}/prices?from=${from}&to=${to}`, undefined, token)).body as {
      date: string;
      nightlyPrice: number;
    }[];

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-nightly-prices-e2e-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
    delete process.env.TOKEN_SECRET;
  });

  it('a host sets the price of many nights at once, and the listing shows each of them', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'bulk-host@example.test', ['host']);
    const id = await listing(api, host);
    const [first, second] = [ahead(40), ahead(41)];

    const set = await call(
      api,
      'PUT',
      `/listings/${id}/prices`,
      {
        prices: [
          { date: second, nightlyPrice: 12000 },
          { date: first, nightlyPrice: 11000 },
        ],
      },
      host,
    );
    expect(set.status).toBe(204);

    expect(await pricesOf(api, id, host, first, ahead(43))).toEqual([
      { date: first, nightlyPrice: 11000 },
      { date: second, nightlyPrice: 12000 },
      { date: ahead(42), nightlyPrice: 10000 },
    ]);
  });

  it('refuses a stranger, and refuses every night when one of them is past, repeated or too cheap', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'bulk-host2@example.test', ['host']);
    const stranger = await tokenFor(api, 'bulk-stranger@example.test', ['host']);
    const id = await listing(api, host);
    const day = ahead(50);

    expect(
      (await call(api, 'PUT', `/listings/${id}/prices`, { prices: [{ date: day, nightlyPrice: 11000 }] }, stranger))
        .status,
    ).toBe(403);
    expect(
      (
        await call(
          api,
          'PUT',
          `/listings/${id}/prices`,
          {
            prices: [
              { date: day, nightlyPrice: 11000 },
              { date: ahead(-1), nightlyPrice: 11000 },
            ],
          },
          host,
        )
      ).status,
    ).toBe(422);
    expect(
      (
        await call(
          api,
          'PUT',
          `/listings/${id}/prices`,
          {
            prices: [
              { date: day, nightlyPrice: 11000 },
              { date: day, nightlyPrice: 12000 },
            ],
          },
          host,
        )
      ).status,
    ).toBe(422);
    expect(
      (await call(api, 'PUT', `/listings/${id}/prices`, { prices: [{ date: day, nightlyPrice: 99 }] }, host)).status,
    ).toBe(422);
    expect((await call(api, 'PUT', `/listings/${id}/prices`, { prices: [{ date: day }] }, host)).status).toBe(400);

    expect(await pricesOf(api, id, host, day, ahead(51))).toEqual([{ date: day, nightlyPrice: 10000 }]);
  });

  it('a night set replaces the season the listing had on it, and keeps the rest of the season', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'bulk-host3@example.test', ['host']);
    const id = await listing(api, host);
    const [from, to] = [ahead(60), ahead(63)];
    await call(api, 'POST', `/listings/${id}/seasonal-prices`, { from, to, nightlyPrice: 15000 }, host);

    await call(api, 'PUT', `/listings/${id}/prices`, { prices: [{ date: ahead(61), nightlyPrice: 18000 }] }, host);

    expect(await pricesOf(api, id, host, from, to)).toEqual([
      { date: from, nightlyPrice: 15000 },
      { date: ahead(61), nightlyPrice: 18000 },
      { date: ahead(62), nightlyPrice: 15000 },
    ]);
  });
});
