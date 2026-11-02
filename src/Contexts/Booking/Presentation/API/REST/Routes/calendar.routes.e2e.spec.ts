import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * The calendar, the stay limits and the search's nights, over HTTP: the application boots on a free port over a
 * database file of its own. A host blocks and frees nights of its listings; anyone who sees a listing reads its
 * calendar; a search keeps to the stay limits and to the nights the calendar leaves free.
 */
describe('the calendar API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<string> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'calendar-e2e-secret';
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

  const hostToken = async (api: string, email: string) => {
    await call(api, 'POST', '/accounts', { email, password: 'a long password', roles: ['host'] });
    const signedIn = await call(api, 'POST', '/accounts/login', { email, password: 'a long password' });
    return signedIn.body.token as string;
  };

  /** A listing drafted by the host and published, when `publish` is true. */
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
        cleaningFee: 0,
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

  const calendar = (api: string, id: string, from: string, to: string, token?: string) =>
    call(api, 'GET', `/listings/${id}/calendar?from=${from}&to=${to}`, undefined, token);

  const availableOf = (body: Array<{ date: string; available: boolean }>) =>
    body.map(night => [night.date, night.available]);

  const searchIds = async (api: string, query: string) => {
    const found = await call(api, 'GET', `/listings?${query}`);
    expect(found.status).toBe(200);
    // Listings at one price are ordered by when they were published and then by id: the test compares the set.
    return (found.body as Array<{ id: string }>).map(listing => listing.id).sort();
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-calendar-e2e-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
    delete process.env.TOKEN_SECRET;
  });

  it('blocks the nights from a date up to the night before another, and frees them the same way', async () => {
    const api = await boot();
    const host = await hostToken(api, 'host@example.com');
    const id = await listing(api, host);

    expect(
      (await call(api, 'POST', `/listings/${id}/block`, { from: '2027-03-01', to: '2027-03-03' }, host)).status,
    ).toBe(204);

    const blocked = await calendar(api, id, '2027-02-28', '2027-03-04');
    expect(blocked.status).toBe(200);
    expect(availableOf(blocked.body)).toEqual([
      ['2027-02-28', true],
      ['2027-03-01', false],
      ['2027-03-02', false],
      ['2027-03-03', true],
    ]);

    expect(
      (await call(api, 'POST', `/listings/${id}/unblock`, { from: '2027-03-01', to: '2027-03-02' }, host)).status,
    ).toBe(204);
    const freed = await calendar(api, id, '2027-03-01', '2027-03-03');
    expect(availableOf(freed.body)).toEqual([
      ['2027-03-01', true],
      ['2027-03-02', false],
    ]);
  });

  it('accepts a block of a blocked night and a free of a free night, and changes nothing', async () => {
    const api = await boot();
    const host = await hostToken(api, 'host@example.com');
    const id = await listing(api, host);
    await call(api, 'POST', `/listings/${id}/block`, { from: '2027-03-01', to: '2027-03-02' }, host);

    expect(
      (await call(api, 'POST', `/listings/${id}/block`, { from: '2027-03-01', to: '2027-03-02' }, host)).status,
    ).toBe(204);
    expect(
      (await call(api, 'POST', `/listings/${id}/unblock`, { from: '2027-04-01', to: '2027-04-02' }, host)).status,
    ).toBe(204);

    expect(availableOf((await calendar(api, id, '2027-03-01', '2027-03-02')).body)).toEqual([['2027-03-01', false]]);
  });

  it('refuses a range with no night or of more than 365 nights, and a day that is not real', async () => {
    const api = await boot();
    const host = await hostToken(api, 'host@example.com');
    const id = await listing(api, host);

    expect(
      (await call(api, 'POST', `/listings/${id}/block`, { from: '2027-03-01', to: '2027-03-01' }, host)).status,
    ).toBe(422);
    expect(
      (await call(api, 'POST', `/listings/${id}/block`, { from: '2027-01-01', to: '2028-01-02' }, host)).status,
    ).toBe(422);
    expect(
      (await call(api, 'POST', `/listings/${id}/block`, { from: '2027-02-30', to: '2027-03-02' }, host)).status,
    ).toBe(422);

    const reading = await calendar(api, id, '2027-03-05', '2027-03-01');
    expect(reading.status).toBe(400);
    expect(reading.body.message).toMatch(/at least one night/);
  });

  it('lets only the host of a listing block it, and shows a draft to its host alone', async () => {
    const api = await boot();
    const host = await hostToken(api, 'host@example.com');
    const other = await hostToken(api, 'other@example.com');
    const published = await listing(api, host);
    const draft = await listing(api, host, false);

    expect(
      (await call(api, 'POST', `/listings/${published}/block`, { from: '2027-03-01', to: '2027-03-02' })).status,
    ).toBe(401);
    expect(
      (await call(api, 'POST', `/listings/${published}/block`, { from: '2027-03-01', to: '2027-03-02' }, other)).status,
    ).toBe(403);
    expect(
      (await call(api, 'POST', `/listings/${draft}/block`, { from: '2027-03-01', to: '2027-03-02' }, other)).status,
    ).toBe(404);

    expect((await calendar(api, published, '2027-03-01', '2027-03-02')).status).toBe(200);
    expect((await calendar(api, draft, '2027-03-01', '2027-03-02')).status).toBe(404);
    expect((await calendar(api, draft, '2027-03-01', '2027-03-02', other)).status).toBe(404);
    expect((await calendar(api, draft, '2027-03-01', '2027-03-02', host)).status).toBe(200);
  });

  it('sets the stay limits, which the listing shows, and refuses a shortest stay above the longest', async () => {
    const api = await boot();
    const host = await hostToken(api, 'host@example.com');
    const id = await listing(api, host);

    expect((await call(api, 'GET', `/listings/${id}`)).body).toMatchObject({ minNights: 1, maxNights: 365 });

    expect((await call(api, 'PUT', `/listings/${id}/stay-limits`, { minNights: 2, maxNights: 5 }, host)).status).toBe(
      204,
    );
    expect((await call(api, 'GET', `/listings/${id}`)).body).toMatchObject({ minNights: 2, maxNights: 5 });

    const inverted = await call(api, 'PUT', `/listings/${id}/stay-limits`, { minNights: 6, maxNights: 5 }, host);
    expect(inverted.status).toBe(422);
    expect(inverted.body.message).toMatch(/shortest stay/);
    expect((await call(api, 'PUT', `/listings/${id}/stay-limits`, { minNights: 0, maxNights: 5 }, host)).status).toBe(
      422,
    );
  });

  it('finds a listing for a stay only where its length is within the limits and no night is blocked', async () => {
    const api = await boot();
    const host = await hostToken(api, 'host@example.com');
    const free = await listing(api, host);
    const blocked = await listing(api, host);
    const tight = await listing(api, host);
    await call(api, 'POST', `/listings/${blocked}/block`, { from: '2027-03-02', to: '2027-03-03' }, host);
    await call(api, 'PUT', `/listings/${tight}/stay-limits`, { minNights: 3, maxNights: 10 }, host);

    const twoNights = 'city=Lisbon&checkIn=2027-03-01&checkOut=2027-03-03';
    expect(await searchIds(api, twoNights)).toEqual([free]);
    expect(await searchIds(api, 'city=Lisbon')).toEqual([free, blocked, tight].sort());
    expect(await searchIds(api, 'city=Lisbon&checkIn=2027-03-04&checkOut=2027-03-06')).toEqual([free, blocked].sort());
  });
});
