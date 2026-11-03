import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * Closing an account over HTTP: an account closes itself, is refused while a stay is to come, and then cannot sign in, its
 * email is free, its favourites are forgotten, its holds are released and its listings archived (docs/adr/0051-closing-an-account.md).
 */
describe('closing an account over the API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<string> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'close-account-e2e-secret';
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

  /** A stay inside the listing's booking window: the 2030 fixture days, moved to the place they keep (see the Booking fixtures). */
  const inWindow = (day: string): string => {
    const anchor = Date.parse('2030-06-01T00:00:00Z');
    const today = Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
    const gap = (Date.parse(`${day}T00:00:00Z`) - anchor) / 86_400_000;
    return new Date(today + (31 + gap) * 86_400_000).toISOString().slice(0, 10);
  };

  const publishedListing = async (api: string, host: string): Promise<string> => {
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
      host,
    );
    const listingId = drafted.body.id as string;
    expect((await call(api, 'POST', `/listings/${listingId}/publish`, undefined, host)).status).toBe(204);
    return listingId;
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-close-e2e-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
    delete process.env.TOKEN_SECRET;
  });

  it('refuses to close while a stay is to come, as traveller, and the account stays as it was', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'close-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'close-stays@example.test', ['traveller']);
    const listingId = await publishedListing(api, host);

    const quoted = await call(
      api,
      'POST',
      '/quotes',
      { listingId, checkIn: inWindow('2030-06-01'), checkOut: inWindow('2030-06-04'), guests: 2 },
      traveller,
    );
    expect((await call(api, 'POST', '/bookings', { quoteId: quoted.body.id }, traveller)).status).toBe(201);

    const refused = await call(api, 'POST', '/accounts/me/close', undefined, traveller);

    expect(refused.status).toBe(422);
    expect(refused.body.message).toContain('stay to come');
    expect(
      (await call(api, 'POST', '/accounts/login', { email: 'close-stays@example.test', password: 'a long password' }))
        .status,
    ).toBe(200);
  });

  it('closes an account with nothing to come: it cannot sign in, its email is free and its favourites and holds are gone', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'close-owner@example.test', ['host']);
    const listingId = await publishedListing(api, host);
    const leaving = await tokenFor(api, 'close-leaves@example.test', ['traveller']);
    const staying = await tokenFor(api, 'close-stays-too@example.test', ['traveller']);

    expect((await call(api, 'POST', `/listings/${listingId}/favourite`, undefined, leaving)).status).toBe(204);
    const held = await call(
      api,
      'POST',
      '/holds',
      { listingId, checkIn: inWindow('2030-07-01'), checkOut: inWindow('2030-07-03'), guests: 2 },
      leaving,
    );
    expect(held.status).toBe(201);

    expect((await call(api, 'POST', '/accounts/me/close', undefined, leaving)).status).toBe(204);

    expect(
      (await call(api, 'POST', '/accounts/login', { email: 'close-leaves@example.test', password: 'a long password' }))
        .status,
    ).toBe(401);
    const again = await call(api, 'POST', '/accounts', {
      email: 'close-leaves@example.test',
      password: 'a long password',
      roles: ['traveller'],
    });
    expect(again.status).toBe(201);
    expect((await call(api, 'GET', '/favourites', undefined, leaving)).body).toEqual([]);
    expect((await call(api, 'POST', '/accounts/me/close', undefined, leaving)).status).toBe(422);

    const takenNights = await call(
      api,
      'POST',
      '/holds',
      { listingId, checkIn: inWindow('2030-07-01'), checkOut: inWindow('2030-07-03'), guests: 2 },
      staying,
    );
    expect(takenNights.status).toBe(201);
  });

  it('archives the listings of a host who closes, and refuses the closing while the host has a stay to come', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'close-landlord@example.test', ['host']);
    const traveller = await tokenFor(api, 'close-guest@example.test', ['traveller']);
    const listingId = await publishedListing(api, host);

    const quoted = await call(
      api,
      'POST',
      '/quotes',
      { listingId, checkIn: inWindow('2030-08-01'), checkOut: inWindow('2030-08-03'), guests: 2 },
      traveller,
    );
    expect((await call(api, 'POST', '/bookings', { quoteId: quoted.body.id }, traveller)).status).toBe(201);
    expect((await call(api, 'POST', '/accounts/me/close', undefined, host)).status).toBe(422);

    const cleanHost = await tokenFor(api, 'close-empty-host@example.test', ['host']);
    const emptyListing = await publishedListing(api, cleanHost);
    expect((await call(api, 'POST', '/accounts/me/close', undefined, cleanHost)).status).toBe(204);
    expect((await call(api, 'GET', `/listings/${emptyListing}`, undefined, cleanHost)).body.status).toBe('archived');
    expect((await call(api, 'GET', `/listings/${listingId}`, undefined, host)).body.status).toBe('published');
  });

  it('asks an anonymous caller to sign in before it closes anything', async () => {
    const api = await boot();

    expect((await call(api, 'POST', '/accounts/me/close')).status).toBe(401);
  });
});
