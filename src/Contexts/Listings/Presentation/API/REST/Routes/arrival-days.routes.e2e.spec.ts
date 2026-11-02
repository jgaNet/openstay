import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * The arrival days over HTTP: a host sets on which weekdays a stay may start and end; the listing shows them, every day
 * until they are set; a quote on another day is refused, and a search for such dates does not find the listing. The
 * application boots on a free port over a database file of its own.
 */
describe('the arrival days API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const ALL_DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
  const REFUSED =
    'The arrival days are a non-empty list of the days monday to sunday for check-in, and one for check-out';

  const boot = async (): Promise<string> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'arrival-days-e2e-secret';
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
        title: 'Harbour loft',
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

  /** The first day on or after `daysAhead` days from today that falls on the weekday (0 is sunday, 6 saturday). */
  const onWeekday = (weekday: number, daysAhead: number): string => {
    const day = new Date(Date.now() + daysAhead * 86400000);
    while (day.getUTCDay() !== weekday) day.setUTCDate(day.getUTCDate() + 1);
    return day.toISOString().slice(0, 10);
  };

  const dayAfter = (day: string): string =>
    new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-arrival-days-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
    delete process.env.TOKEN_SECRET;
  });

  it('shows every day until the host sets them, then the days it sets, in the order of the week', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'days-host@example.com', ['host']);
    const id = await listing(api, host);

    expect((await call(api, 'GET', `/listings/${id}`, undefined, host)).body.arrivalDays).toEqual({
      checkInDays: ALL_DAYS,
      checkOutDays: ALL_DAYS,
    });

    const set = await call(
      api,
      'PUT',
      `/listings/${id}/arrival-days`,
      { checkInDays: ['saturday', 'monday', 'saturday'], checkOutDays: ['saturday'] },
      host,
    );
    expect(set.status).toBe(204);
    expect((await call(api, 'GET', `/listings/${id}`, undefined, host)).body.arrivalDays).toEqual({
      checkInDays: ['monday', 'saturday'],
      checkOutDays: ['saturday'],
    });
  });

  it('lets only the host of the listing set them, and needs a signed-in caller', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'days-owner@example.com', ['host']);
    const other = await tokenFor(api, 'days-other@example.com', ['host']);
    const id = await listing(api, host);
    const body = { checkInDays: ['saturday'], checkOutDays: ['saturday'] };

    expect((await call(api, 'PUT', `/listings/${id}/arrival-days`, body)).status).toBe(401);
    expect((await call(api, 'PUT', `/listings/${id}/arrival-days`, body, other)).status).toBe(403);
  });

  it('refuses a day outside the seven, or an empty list, and names the refusal', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'days-range@example.com', ['host']);
    const id = await listing(api, host);

    for (const body of [
      { checkInDays: ['funday'], checkOutDays: ALL_DAYS },
      { checkInDays: [], checkOutDays: ALL_DAYS },
      { checkInDays: ALL_DAYS, checkOutDays: [] },
      { checkInDays: ALL_DAYS, checkOutDays: ['Saturday'] },
    ]) {
      const refused = await call(api, 'PUT', `/listings/${id}/arrival-days`, body, host);
      expect(refused.status).toBe(422);
      expect(refused.body.message).toBe(REFUSED);
    }
    expect((await call(api, 'GET', `/listings/${id}`, undefined, host)).body.arrivalDays).toEqual({
      checkInDays: ALL_DAYS,
      checkOutDays: ALL_DAYS,
    });
  });

  it('refuses a body that is missing a field or has one of the wrong type, as a shape error', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'days-shape@example.com', ['host']);
    const id = await listing(api, host);

    expect((await call(api, 'PUT', `/listings/${id}/arrival-days`, { checkInDays: ['monday'] }, host)).status).toBe(
      400,
    );
    expect(
      (await call(api, 'PUT', `/listings/${id}/arrival-days`, { checkInDays: 'monday', checkOutDays: ALL_DAYS }, host))
        .status,
    ).toBe(400);
  });

  it('refuses a quote whose check-in or check-out is on another day, and a search for such dates does not find it', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'days-turnover@example.com', ['host']);
    const traveller = await tokenFor(api, 'days-traveller@example.com', ['traveller']);
    const id = await listing(api, host);
    await call(
      api,
      'PUT',
      `/listings/${id}/arrival-days`,
      { checkInDays: ['saturday'], checkOutDays: ['saturday'] },
      host,
    );

    const saturday = onWeekday(6, 10);
    const monday = onWeekday(1, 10);
    const quote = (checkIn: string, checkOut: string) =>
      call(api, 'POST', '/quotes', { listingId: id, checkIn, checkOut, guests: 2 }, traveller);

    // A Monday check-in, and a Saturday stay that ends on a Sunday, are both on days the listing does not take.
    expect((await quote(monday, dayAfter(monday))).status).toBe(422);
    expect((await quote(saturday, dayAfter(saturday))).status).toBe(422);
    // A week from Saturday to Saturday is on the days it takes.
    const weekLater = onWeekday(6, 17);
    expect((await quote(saturday, weekLater)).status).toBe(201);

    const found = (checkIn: string, checkOut: string) =>
      call(api, 'GET', `/listings?city=Porto&checkIn=${checkIn}&checkOut=${checkOut}`);
    expect((await found(monday, dayAfter(monday))).body.map((l: { id: string }) => l.id)).toEqual([]);
    expect((await found(saturday, weekLater)).body.map((l: { id: string }) => l.id)).toEqual([id]);
  });
});
