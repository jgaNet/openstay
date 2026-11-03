import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * A traveller's export over HTTP: the signed-in account asks for everything OpenStay holds about it, its account without
 * its password, its bookings with their history and conditions, its quotes, its holds, its favourites and its receipts,
 * and nothing about anyone else (docs/adr/0050-the-traveller-export.md).
 */
describe('a traveller export over the API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<string> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'export-e2e-secret';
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

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-export-e2e-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
    delete process.env.TOKEN_SECRET;
  });

  it('gives a signed-in traveller its account, its booking with history and conditions, its quote, hold and favourite', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'export-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'export-traveller@example.test', ['traveller']);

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

    const quoted = await call(
      api,
      'POST',
      '/quotes',
      { listingId, checkIn: inWindow('2030-06-01'), checkOut: inWindow('2030-06-04'), guests: 2 },
      traveller,
    );
    expect(quoted.status).toBe(201);
    const booked = await call(api, 'POST', '/bookings', { quoteId: quoted.body.id }, traveller);
    expect(booked.status).toBe(201);
    const held = await call(
      api,
      'POST',
      '/holds',
      { listingId, checkIn: inWindow('2030-07-01'), checkOut: inWindow('2030-07-03'), guests: 2 },
      traveller,
    );
    expect(held.status).toBe(201);
    expect((await call(api, 'POST', `/listings/${listingId}/favourite`, undefined, traveller)).status).toBe(204);

    const exported = await call(api, 'GET', '/accounts/me/export', undefined, traveller);

    expect(exported.status).toBe(200);
    expect(exported.body.account).toEqual({
      id: expect.any(String),
      email: 'export-traveller@example.test',
      roles: ['traveller'],
    });
    expect(JSON.stringify(exported.body)).not.toContain('password');
    expect(exported.body.bookings).toEqual([
      expect.objectContaining({
        id: booked.body.id,
        listingId,
        status: 'confirmed',
        history: [{ status: 'confirmed', by: null, at: expect.any(String) }],
        conditions: [expect.objectContaining({ version: 1, by: expect.any(String) })],
      }),
    ]);
    expect(exported.body.quotes).toEqual([
      expect.objectContaining({ id: quoted.body.id, listingId, valid: expect.any(Boolean) }),
    ]);
    expect(exported.body.holds).toEqual([expect.objectContaining({ id: held.body.id, listingId })]);
    expect(exported.body.favourites).toEqual([
      expect.objectContaining({ id: listingId, title: 'A place', city: 'Lisbon' }),
    ]);
    expect(exported.body.receipts).toEqual([]);
  });

  it('shows nothing of a traveller to anyone else: not a stranger, not the host of the stay', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'theirs-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'theirs-traveller@example.test', ['traveller']);
    const stranger = await tokenFor(api, 'theirs-stranger@example.test', ['traveller']);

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
    await call(api, 'POST', `/listings/${listingId}/publish`, undefined, host);
    const quoted = await call(
      api,
      'POST',
      '/quotes',
      { listingId, checkIn: inWindow('2030-06-01'), checkOut: inWindow('2030-06-04'), guests: 2 },
      traveller,
    );
    await call(api, 'POST', '/bookings', { quoteId: quoted.body.id }, traveller);

    const asStranger = await call(api, 'GET', '/accounts/me/export', undefined, stranger);
    expect(asStranger.body.account.email).toBe('theirs-stranger@example.test');
    expect(asStranger.body.bookings).toEqual([]);
    expect(asStranger.body.quotes).toEqual([]);

    const asHost = await call(api, 'GET', '/accounts/me/export', undefined, host);
    expect(asHost.body.bookings).toEqual([]);
    expect(asHost.body.quotes).toEqual([]);
  });

  it('asks an anonymous caller to sign in', async () => {
    const api = await boot();

    expect((await call(api, 'GET', '/accounts/me/export')).status).toBe(401);
  });
});
