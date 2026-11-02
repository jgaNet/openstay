import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * The booking window over HTTP: a host sets how soon, and how far ahead, a stay at its listing may start; the listing shows
 * it, a year ahead and no notice until it is set, and what is refused is refused with its name. The application boots on a free port over a
 * database file of its own.
 */
describe('the booking window API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<string> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'booking-window-e2e-secret';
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
    dir = mkdtempSync(join(tmpdir(), 'openstay-booking-window-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
    delete process.env.TOKEN_SECRET;
  });

  it('shows the default window until the host sets one, then the notice and the advance it sets', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'window-host@example.com', ['host']);
    const id = await listing(api, host);

    expect((await call(api, 'GET', `/listings/${id}`, undefined, host)).body.bookingWindow).toEqual({
      minNoticeDays: 0,
      maxAdvanceDays: 365,
    });

    const set = await call(
      api,
      'PUT',
      `/listings/${id}/booking-window`,
      { minNoticeDays: 2, maxAdvanceDays: 90 },
      host,
    );
    expect(set.status).toBe(204);
    expect((await call(api, 'GET', `/listings/${id}`, undefined, host)).body.bookingWindow).toEqual({
      minNoticeDays: 2,
      maxAdvanceDays: 90,
    });
  });

  it('lets only the host of the listing set it, and needs a signed-in caller', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'window-owner@example.com', ['host']);
    const other = await tokenFor(api, 'window-other@example.com', ['host']);
    const id = await listing(api, host);
    const body = { minNoticeDays: 2, maxAdvanceDays: 90 };

    expect((await call(api, 'PUT', `/listings/${id}/booking-window`, body)).status).toBe(401);
    expect((await call(api, 'PUT', `/listings/${id}/booking-window`, body, other)).status).toBe(403);
  });

  it('refuses a window out of its ranges, or a notice longer than its advance, and names the refusal', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'window-range@example.com', ['host']);
    const id = await listing(api, host);

    for (const body of [
      { minNoticeDays: 31, maxAdvanceDays: 365 },
      { minNoticeDays: 0, maxAdvanceDays: 731 },
      { minNoticeDays: 0, maxAdvanceDays: 0 },
      { minNoticeDays: 10, maxAdvanceDays: 9 },
      { minNoticeDays: 1.5, maxAdvanceDays: 365 },
    ]) {
      const refused = await call(api, 'PUT', `/listings/${id}/booking-window`, body, host);
      expect(refused.status).toBe(422);
      expect(refused.body.message).toBe(
        'A booking window is a notice of 0 to 30 days and an advance of 1 to 730 days, whole numbers, the notice not longer than the advance',
      );
    }
    expect((await call(api, 'GET', `/listings/${id}`, undefined, host)).body.bookingWindow).toEqual({
      minNoticeDays: 0,
      maxAdvanceDays: 365,
    });
  });

  it('refuses a body that is missing a field or has one of the wrong type, as a shape error', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'window-shape@example.com', ['host']);
    const id = await listing(api, host);

    expect((await call(api, 'PUT', `/listings/${id}/booking-window`, { minNoticeDays: 2 }, host)).status).toBe(400);
    expect(
      (await call(api, 'PUT', `/listings/${id}/booking-window`, { minNoticeDays: '2', maxAdvanceDays: 90 }, host))
        .status,
    ).toBe(400);
  });
});
