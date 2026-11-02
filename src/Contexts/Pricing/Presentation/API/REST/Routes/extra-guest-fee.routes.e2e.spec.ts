import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * The extra-guest fee over HTTP: a host sets it, the listing shows it, anyone else is refused, and a quote for more guests
 * than the fee includes gets a line of its own. The application boots on a free port over a database file of its own.
 */
describe('the extra-guest fee API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<string> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'extra-guest-fee-e2e-secret';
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

  /** A stay a year from today, within the booking window: 2030-06-01 is the first day of the window (see the quote specs). */
  const inWindow = (day: string): string => {
    const anchor = Date.parse('2030-06-01T00:00:00Z');
    const today = Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
    const gap = (Date.parse(`${day}T00:00:00Z`) - anchor) / 86_400_000;
    return new Date(today + (31 + gap) * 86_400_000).toISOString().slice(0, 10);
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-extra-guests-e2e-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
    delete process.env.TOKEN_SECRET;
  });

  it('a listing has no extra-guest fee until its host sets one, and shows it once set', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'fee-host@example.test', ['host']);
    const id = await listing(api, host);

    expect((await call(api, 'GET', `/listings/${id}`, undefined, host)).body.extraGuests).toBeNull();
    expect(
      (await call(api, 'PUT', `/listings/${id}/extra-guests`, { fromGuests: 2, perGuestPerNight: 1500 }, host)).status,
    ).toBe(204);
    expect((await call(api, 'GET', `/listings/${id}`, undefined, host)).body.extraGuests).toEqual({
      fromGuests: 2,
      perGuestPerNight: 1500,
    });
  });

  it('refuses a stranger and a fee outside its rule', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'fee-host2@example.test', ['host']);
    const stranger = await tokenFor(api, 'fee-stranger@example.test', ['host']);
    const id = await listing(api, host);

    expect(
      (await call(api, 'PUT', `/listings/${id}/extra-guests`, { fromGuests: 2, perGuestPerNight: 1500 }, stranger))
        .status,
    ).toBe(403);
    expect(
      (await call(api, 'PUT', `/listings/${id}/extra-guests`, { fromGuests: 0, perGuestPerNight: 1500 }, host)).status,
    ).toBe(422);
    expect(
      (await call(api, 'PUT', `/listings/${id}/extra-guests`, { fromGuests: 2, perGuestPerNight: -1 }, host)).status,
    ).toBe(422);
    expect((await call(api, 'GET', `/listings/${id}`, undefined, host)).body.extraGuests).toBeNull();
  });

  it('a quote for more guests than the fee includes has a line of its own, and one for fewer has none', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'fee-quote-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'fee-quote-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    await call(api, 'PUT', `/listings/${id}/extra-guests`, { fromGuests: 2, perGuestPerNight: 1500 }, host);

    const stay = { checkIn: inWindow('2030-06-01'), checkOut: inWindow('2030-06-04') };
    const four = await call(api, 'POST', '/quotes', { listingId: id, guests: 4, ...stay }, traveller);
    expect(four.status).toBe(201);
    const fourRead = await call(api, 'GET', `/quotes/${four.body.id}`, undefined, traveller);
    expect(fourRead.body.lines).toContainEqual({ label: 'Extra guests', for: 'host', amount: 2 * 3 * 1500 });

    const two = await call(api, 'POST', '/quotes', { listingId: id, guests: 2, ...stay }, traveller);
    const twoRead = await call(api, 'GET', `/quotes/${two.body.id}`, undefined, traveller);
    expect(twoRead.body.lines.map((line: { label: string }) => line.label)).not.toContain('Extra guests');
  });
});
