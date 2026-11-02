import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * The discounts over HTTP: a host sets the weekly and the monthly discount of its listing, the listing shows them, zero
 * until they are set, and what is refused is refused with its name. The application boots on a free port over a
 * database file of its own.
 */
describe('the discounts API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<string> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'discounts-e2e-secret';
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
        title: 'Garden flat',
        city: 'Porto',
        capacity: 4,
        nightlyPrice: 12000,
        cleaningFee: 3000,
        cancellationPolicy: 'moderate',
      },
      token,
    );
    await call(api, 'POST', `/listings/${drafted.body.id}/publish`, undefined, token);
    return drafted.body.id as string;
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-discounts-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
    delete process.env.TOKEN_SECRET;
  });

  it('shows no discount until the host sets one, then the weekly and the monthly percentage', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'discount-host@example.com', ['host']);
    const id = await listing(api, host);

    expect((await call(api, 'GET', `/listings/${id}`, undefined, host)).body.discounts).toEqual({
      weeklyPercent: 0,
      monthlyPercent: 0,
    });

    const set = await call(api, 'PUT', `/listings/${id}/discounts`, { weeklyPercent: 10, monthlyPercent: 25 }, host);
    expect(set.status).toBe(204);
    expect((await call(api, 'GET', `/listings/${id}`, undefined, host)).body.discounts).toEqual({
      weeklyPercent: 10,
      monthlyPercent: 25,
    });
  });

  it('lets only the host of the listing set them, and needs a signed-in caller', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'discount-owner@example.com', ['host']);
    const other = await tokenFor(api, 'discount-other@example.com', ['host']);
    const id = await listing(api, host);
    const body = { weeklyPercent: 10, monthlyPercent: 20 };

    expect((await call(api, 'PUT', `/listings/${id}/discounts`, body)).status).toBe(401);
    expect((await call(api, 'PUT', `/listings/${id}/discounts`, body, other)).status).toBe(403);
  });

  it('refuses a percentage that is not a whole number from 0 to 50, and names the refusal', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'discount-range@example.com', ['host']);
    const id = await listing(api, host);

    for (const body of [
      { weeklyPercent: 51, monthlyPercent: 0 },
      { weeklyPercent: 10, monthlyPercent: -1 },
      { weeklyPercent: 12.5, monthlyPercent: 0 },
    ]) {
      const refused = await call(api, 'PUT', `/listings/${id}/discounts`, body, host);
      expect(refused.status).toBe(422);
      expect(refused.body.message).toBe(
        'A discount is a whole percentage from 0 to 50, for the weekly and for the monthly stay',
      );
    }
    expect((await call(api, 'GET', `/listings/${id}`, undefined, host)).body.discounts).toEqual({
      weeklyPercent: 0,
      monthlyPercent: 0,
    });
  });

  it('refuses a body that is missing a field or has one of the wrong type, as a shape error', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'discount-shape@example.com', ['host']);
    const id = await listing(api, host);

    expect((await call(api, 'PUT', `/listings/${id}/discounts`, { weeklyPercent: 10 }, host)).status).toBe(400);
    expect(
      (await call(api, 'PUT', `/listings/${id}/discounts`, { weeklyPercent: '10', monthlyPercent: 0 }, host)).status,
    ).toBe(400);
  });
});
