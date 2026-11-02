import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * The search over HTTP, as a traveller speaks it, signed in or not: the application boots on a free port over
 * a database file of its own, with a host whose published listings are the ones searched.
 */
describe('the search API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<string> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'search-e2e-secret';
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

  const hostToken = async (api: string) => {
    await call(api, 'POST', '/accounts', { email: 'host@example.com', password: 'a long password', roles: ['host'] });
    const signedIn = await call(api, 'POST', '/accounts/login', {
      email: 'host@example.com',
      password: 'a long password',
    });
    return signedIn.body.token as string;
  };

  /** A listing drafted and published by the host, in the order the calls are made. */
  const publish = async (api: string, token: string, fields: Partial<Record<string, unknown>>) => {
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
        ...fields,
      },
      token,
    );
    expect(drafted.status).toBe(201);
    expect((await call(api, 'POST', `/listings/${drafted.body.id}/publish`, undefined, token)).status).toBe(204);
    return drafted.body.id as string;
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-search-e2e-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
    delete process.env.TOKEN_SECRET;
  });

  it('finds the published listings of a city, anyone asking, in the stated order', async () => {
    const api = await boot();
    const token = await hostToken(api);

    const dear = await publish(api, token, { nightlyPrice: 15000 });
    const firstCheap = await publish(api, token, { nightlyPrice: 9000 });
    const secondCheap = await publish(api, token, { nightlyPrice: 9000, city: 'LISBON' });
    await publish(api, token, { city: 'Porto' });
    const draft = await call(
      api,
      'POST',
      '/listings',
      {
        title: 'Not yet',
        city: 'Lisbon',
        capacity: 4,
        nightlyPrice: 100,
        cleaningFee: 0,
        cancellationPolicy: 'moderate',
      },
      token,
    );
    expect(draft.status).toBe(201);

    const found = await call(api, 'GET', '/listings?city=lisbon');

    expect(found.status).toBe(200);
    expect(found.body.map((listing: { id: string }) => listing.id)).toEqual([firstCheap, secondCheap, dear]);
    expect(found.body[0]).toEqual({
      id: firstCheap,
      hostId: expect.any(String),
      title: 'A place',
      city: 'Lisbon',
      capacity: 4,
      nightlyPrice: 9000,
      cleaningFee: 0,
      cancellationPolicy: 'moderate',
      status: 'published',
    });
  });

  it('takes the guests asked for, and one guest when none is given', async () => {
    const api = await boot();
    const token = await hostToken(api);
    const small = await publish(api, token, { capacity: 2 });
    const large = await publish(api, token, { capacity: 6 });

    const anyone = await call(api, 'GET', '/listings?city=Lisbon');
    expect(anyone.body.map((listing: { id: string }) => listing.id)).toEqual([small, large]);

    const four = await call(api, 'GET', '/listings?city=Lisbon&guests=4');
    expect(four.body.map((listing: { id: string }) => listing.id)).toEqual([large]);
  });

  it('answers 400 for a search that makes no sense, and names the rule', async () => {
    const api = await boot();

    const noCity = await call(api, 'GET', '/listings?checkIn=2027-03-01&checkOut=2027-03-03');
    expect(noCity.status).toBe(400);
    expect(noCity.body.message).toEqual(expect.any(String));

    const oneDate = await call(api, 'GET', '/listings?city=Lisbon&checkIn=2027-03-01');
    expect(oneDate.status).toBe(400);

    const reversed = await call(api, 'GET', '/listings?city=Lisbon&checkIn=2027-03-03&checkOut=2027-03-01');
    expect(reversed.status).toBe(400);

    const noNight = await call(api, 'GET', '/listings?city=Lisbon&checkIn=2027-03-03&checkOut=2027-03-03');
    expect(noNight.status).toBe(400);

    const noGuest = await call(api, 'GET', '/listings?city=Lisbon&guests=0');
    expect(noGuest.status).toBe(400);
  });

  it('answers a stay of nights the same way as a search of the city alone, while no calendar blocks any', async () => {
    const api = await boot();
    const token = await hostToken(api);
    const listing = await publish(api, token, {});

    const stay = await call(api, 'GET', '/listings?city=Lisbon&checkIn=2027-03-01&checkOut=2027-03-04&guests=2');

    expect(stay.status).toBe(200);
    expect(stay.body.map((each: { id: string }) => each.id)).toEqual([listing]);
  });

  it('narrows the search by a highest price, amenities and pets, and keeps the order', async () => {
    const api = await boot();
    const token = await hostToken(api);
    const plain = await publish(api, token, { nightlyPrice: 8000 });
    const pool = await publish(api, token, { nightlyPrice: 9000 });
    const dear = await publish(api, token, { nightlyPrice: 15000 });
    const rules = { pets: true, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' };
    expect((await call(api, 'PUT', `/listings/${pool}/amenities`, { amenities: ['pool', 'wifi'] }, token)).status).toBe(
      204,
    );
    expect((await call(api, 'PUT', `/listings/${dear}/amenities`, { amenities: ['pool'] }, token)).status).toBe(204);
    expect((await call(api, 'PUT', `/listings/${pool}/house-rules`, rules, token)).status).toBe(204);

    const found = async (filters: string) => {
      const response = await call(api, 'GET', `/listings?city=Lisbon${filters}`);
      expect(response.status).toBe(200);
      return response.body.map((listing: { id: string }) => listing.id);
    };

    expect(await found('')).toEqual([plain, pool, dear]);
    expect(await found('&maxPrice=9000')).toEqual([plain, pool]);
    expect(await found('&amenities=pool')).toEqual([pool, dear]);
    expect(await found('&amenities=pool,wifi')).toEqual([pool]);
    expect(await found('&pets=true')).toEqual([pool]);
    expect(await found('&pets=false')).toEqual([plain, pool, dear]);
  });

  it('answers 400 for a filter that makes no sense, and names the rule', async () => {
    const api = await boot();

    for (const filter of ['maxPrice=-1', 'maxPrice=cheap', 'amenities=sauna', 'amenities=wifi,', 'pets=yes']) {
      const refused = await call(api, 'GET', `/listings?city=Lisbon&${filter}`);
      expect(refused.status).toBe(400);
      expect(refused.body.message).toEqual(expect.any(String));
    }
  });

  it('places a listing on the map, and finds the listings in an area, its edges included, with or without a city', async () => {
    const api = await boot();
    const host = await hostToken(api);
    const inside = await publish(api, host, {});
    const onEdge = await publish(api, host, {});
    const outside = await publish(api, host, {});
    const unplaced = await publish(api, host, {});
    const place = (id: string, latitude: number, longitude: number) =>
      call(api, 'PUT', `/listings/${id}/location`, { latitude, longitude }, host);
    expect((await place(inside, 38.75, -9.15)).status).toBe(204);
    expect((await place(onEdge, 38.7, -9.2)).status).toBe(204);
    expect((await place(outside, 39, -9.15)).status).toBe(204);

    expect((await call(api, 'GET', `/listings/${inside}`)).body.location).toEqual({
      latitude: 38.75,
      longitude: -9.15,
    });
    expect((await call(api, 'GET', `/listings/${unplaced}`)).body.location).toBeNull();

    const box = 'south=38.7&west=-9.2&north=38.8&east=-9.1';
    const ids = (body: Array<{ id: string }>) => body.map(listing => listing.id).sort();
    const byArea = await call(api, 'GET', `/listings?${box}`);
    expect(byArea.status).toBe(200);
    expect(ids(byArea.body)).toEqual([inside, onEdge].sort());
    expect(ids((await call(api, 'GET', `/listings?city=lisbon&${box}`)).body)).toEqual([inside, onEdge].sort());

    for (const query of [
      'south=38.7&west=-9.2&north=38.8',
      'south=39&west=-9.2&north=38.8&east=-9.1',
      'south=x&west=-9.2&north=38.8&east=-9.1',
      'south=-91&west=-9.2&north=38.8&east=-9.1',
    ]) {
      expect((await call(api, 'GET', `/listings?${query}`)).status).toBe(400);
    }
    expect((await call(api, 'GET', '/listings')).status).toBe(400);
  });
});
