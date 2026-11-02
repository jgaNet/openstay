import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * The listings over HTTP, as a client speaks them: the application boots on a free port over a database
 * file of its own, with the accounts that sign in and the listings in it.
 */
describe('the listings API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<string> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'listings-e2e-secret';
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

  const signUpAndIn = async (api: string, email: string, roles: string[]) => {
    await call(api, 'POST', '/accounts', { email, password: 'a long password', roles });
    const signedIn = await call(api, 'POST', '/accounts/login', { email, password: 'a long password' });
    return signedIn.body.token as string;
  };

  const flat = {
    title: 'Sea view flat',
    city: 'Lisbon',
    capacity: 4,
    nightlyPrice: 12000,
    cleaningFee: 3000,
    cancellationPolicy: 'moderate',
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-listings-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
    delete process.env.TOKEN_SECRET;
  });

  it('lets a host draft, describe, publish, suspend and archive a listing, and answers what each step is', async () => {
    const api = await boot();
    const host = await signUpAndIn(api, 'host@example.com', ['host']);

    const drafted = await call(api, 'POST', '/listings', flat, host);
    expect(drafted.status).toBe(201);
    const id = drafted.body.id;

    const read = await call(api, 'GET', `/listings/${id}`, undefined, host);
    expect(read.status).toBe(200);
    expect(read.body).toEqual({
      id,
      hostId: expect.any(String),
      extraGuests: null,
      lastMinute: null,
      ...flat,
      organisationId: null,
      status: 'draft',
      minNights: 1,
      maxNights: 365,
      touristTax: 0,
      bookingMode: 'instant',
      amenities: [],
      houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
      location: null,
      discounts: { weeklyPercent: 0, monthlyPercent: 0 },
      bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
      arrivalDays: {
        checkInDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
        checkOutDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
      },
    });

    expect((await call(api, 'PUT', `/listings/${id}`, { ...flat, title: 'Renamed' }, host)).status).toBe(204);
    expect((await call(api, 'POST', `/listings/${id}/publish`, undefined, host)).status).toBe(204);
    expect((await call(api, 'POST', `/listings/${id}/suspend`, undefined, host)).status).toBe(204);
    expect((await call(api, 'POST', `/listings/${id}/publish`, undefined, host)).status).toBe(204);
    expect((await call(api, 'POST', `/listings/${id}/archive`, undefined, host)).status).toBe(204);

    const archived = await call(api, 'GET', `/listings/${id}`, undefined, host);
    expect(archived.body).toMatchObject({ title: 'Renamed', status: 'archived' });
    expect((await call(api, 'PUT', `/listings/${id}`, flat, host)).status).toBe(409);
  });

  it('lets a host declare the amenities and the house rules of a listing, and answers them as declared', async () => {
    const api = await boot();
    const host = await signUpAndIn(api, 'host@example.com', ['host']);
    const other = await signUpAndIn(api, 'other-host@example.com', ['host']);
    const id = (await call(api, 'POST', '/listings', flat, host)).body.id;
    const rules = { pets: true, smoking: false, events: false, checkInFrom: '14:00', checkOutBefore: '10:30' };

    expect(
      (await call(api, 'PUT', `/listings/${id}/amenities`, { amenities: ['pool', 'wifi', 'kitchen'] }, host)).status,
    ).toBe(204);
    expect((await call(api, 'PUT', `/listings/${id}/house-rules`, rules, host)).status).toBe(204);

    const read = await call(api, 'GET', `/listings/${id}`, undefined, host);
    expect(read.body).toMatchObject({ amenities: ['wifi', 'kitchen', 'pool'], houseRules: rules });

    expect((await call(api, 'PUT', `/listings/${id}/amenities`, { amenities: [] }, host)).status).toBe(204);
    expect((await call(api, 'GET', `/listings/${id}`, undefined, host)).body.amenities).toEqual([]);

    const unknown = await call(api, 'PUT', `/listings/${id}/amenities`, { amenities: ['sauna'] }, host);
    expect(unknown.status).toBe(422);
    expect(unknown.body.message).toBe('An amenity is one of the list the application offers');
    expect((await call(api, 'PUT', `/listings/${id}/amenities`, { amenities: ['wifi', 'wifi'] }, host)).status).toBe(
      422,
    );
    expect(
      (await call(api, 'PUT', `/listings/${id}/house-rules`, { ...rules, checkInFrom: '25:00' }, host)).status,
    ).toBe(422);
    expect(
      (await call(api, 'PUT', `/listings/${id}/house-rules`, { ...rules, checkOutBefore: 'noon' }, host)).status,
    ).toBe(422);
    expect((await call(api, 'PUT', `/listings/${id}/house-rules`, { ...rules, pets: 'yes' }, host)).status).toBe(400);

    expect((await call(api, 'POST', `/listings/${id}/publish`, undefined, host)).status).toBe(204);
    expect((await call(api, 'PUT', `/listings/${id}/amenities`, { amenities: ['wifi'] }, other)).status).toBe(403);

    expect((await call(api, 'POST', `/listings/${id}/archive`, undefined, host)).status).toBe(204);
    expect((await call(api, 'PUT', `/listings/${id}/house-rules`, rules, host)).status).toBe(409);
  });

  it('refuses an account that is not a host, and an invalid description with the rule that refused it', async () => {
    const api = await boot();
    const traveller = await signUpAndIn(api, 'traveller@example.com', ['traveller']);
    const host = await signUpAndIn(api, 'host@example.com', ['host']);

    expect((await call(api, 'POST', '/listings', flat, traveller)).status).toBe(403);
    expect((await call(api, 'POST', '/listings', flat)).status).toBe(401);

    const tooCheap = await call(api, 'POST', '/listings', { ...flat, nightlyPrice: 99 }, host);
    expect(tooCheap.status).toBe(422);
    expect(tooCheap.body).toEqual({ message: expect.stringContaining('at least 100') });

    expect((await call(api, 'POST', '/listings', { ...flat, capacity: 'four' }, host)).status).toBe(400);
  });

  it('shows a published listing to anyone, and a draft or a suspended one to its host only', async () => {
    const api = await boot();
    const host = await signUpAndIn(api, 'host@example.com', ['host']);
    const stranger = await signUpAndIn(api, 'other@example.com', ['traveller']);
    const id = (await call(api, 'POST', '/listings', flat, host)).body.id;

    expect((await call(api, 'GET', `/listings/${id}`)).status).toBe(404);
    expect((await call(api, 'GET', `/listings/${id}`, undefined, stranger)).status).toBe(404);
    expect((await call(api, 'POST', `/listings/${id}/publish`, undefined, stranger)).status).toBe(404);

    await call(api, 'POST', `/listings/${id}/publish`, undefined, host);
    expect((await call(api, 'GET', `/listings/${id}`)).status).toBe(200);

    await call(api, 'POST', `/listings/${id}/suspend`, undefined, host);
    expect((await call(api, 'GET', `/listings/${id}`)).status).toBe(404);
    expect((await call(api, 'GET', `/listings/${id}`, undefined, host)).status).toBe(200);
  });

  it('refuses a change that is not its host, and a state change the listing does not allow', async () => {
    const api = await boot();
    const host = await signUpAndIn(api, 'host@example.com', ['host']);
    const otherHost = await signUpAndIn(api, 'other-host@example.com', ['host']);
    const id = (await call(api, 'POST', '/listings', flat, host)).body.id;
    await call(api, 'POST', `/listings/${id}/publish`, undefined, host);

    expect((await call(api, 'PUT', `/listings/${id}`, flat, otherHost)).status).toBe(403);
    expect((await call(api, 'POST', `/listings/${id}/publish`, undefined, host)).status).toBe(409);
    expect((await call(api, 'POST', `/listings/${id}/suspend`, undefined, otherHost)).status).toBe(403);
    expect((await call(api, 'POST', `/listings/${id}/publish`, undefined, host)).status).toBe(409);
  });

  it('lists a host its own listings, whatever their state, the most recently created first', async () => {
    const api = await boot();
    const host = await signUpAndIn(api, 'host@example.com', ['host']);
    const other = await signUpAndIn(api, 'other@example.com', ['host']);
    const first = (await call(api, 'POST', '/listings', { ...flat, title: 'First' }, host)).body.id;
    const second = (await call(api, 'POST', '/listings', { ...flat, title: 'Second' }, host)).body.id;
    await call(api, 'POST', '/listings', { ...flat, title: 'Not mine' }, other);
    await call(api, 'POST', `/listings/${first}/publish`, undefined, host);

    const mine = await call(api, 'GET', '/listings/mine', undefined, host);

    expect(mine.status).toBe(200);
    expect(mine.body.map((listing: { id: string }) => listing.id)).toEqual([second, first]);
    expect(mine.body.map((listing: { status: string }) => listing.status)).toEqual(['draft', 'published']);
    expect((await call(api, 'GET', '/listings/mine')).status).toBe(401);
  });

  it('keeps what it stored when the application is stopped and started again on the same file', async () => {
    const api = await boot();
    const host = await signUpAndIn(api, 'host@example.com', ['host']);
    const id = (await call(api, 'POST', '/listings', flat, host)).body.id;
    await apps[0].stop();
    apps = [];

    const restarted = await boot();

    expect((await call(restarted, 'GET', `/listings/${id}`, undefined, host)).status).toBe(200);
  });
});
