import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Application, createApplication } from '../app';

interface Reply {
  status: number;
  // The bodies are read loosely here: each test checks the shape it asserts on.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

describe('the location of a listing, and the search by area', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-location-'));
    databasePath = join(folder, 'openstay.db');
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    rmSync(folder, { recursive: true, force: true });
  });

  async function start(): Promise<Application> {
    app = await createApplication({ databasePath });
    await app.start(0);
    return app;
  }

  async function request(
    method: string,
    path: string,
    { body, token }: { body?: unknown; token?: string } = {},
  ): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app!.address}/${app!.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  let accountCount = 0;
  async function host(): Promise<string> {
    const email = `location${++accountCount}@example.com`;
    expect(
      (await request('POST', '/accounts', { body: { email, password: 'correct horse', roles: ['host'] } })).status,
    ).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return signedIn.body.token as string;
  }

  async function created(token: string, overrides: Record<string, unknown> = {}): Promise<string> {
    const reply = await request('POST', '/listings', { token, body: { ...DESCRIPTION, ...overrides } });
    expect(reply.status).toBe(201);
    return reply.body.id as string;
  }

  async function place(token: string, id: string, latitude: number, longitude: number): Promise<void> {
    expect((await request('PUT', `/listings/${id}/location`, { token, body: { latitude, longitude } })).status).toBe(
      200,
    );
  }

  /** A published listing, placed at `latitude` and `longitude` when given, and left unplaced otherwise. */
  async function publishedAt(
    token: string,
    {
      latitude,
      longitude,
      city = 'Lisbon',
      nightlyPrice = 12000,
    }: { latitude?: number; longitude?: number; city?: string; nightlyPrice?: number } = {},
  ): Promise<string> {
    const id = await created(token, { city, nightlyPrice });
    if (latitude !== undefined && longitude !== undefined) {
      await place(token, id, latitude, longitude);
    }
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    return id;
  }

  const search = (query: string) => request('GET', `/listings${query}`);
  const idsOf = (reply: Reply): string[] => reply.body.map((listing: { id: string }) => listing.id);

  describe('placing a listing', () => {
    it('has no location until it is placed, and answers null for it', async () => {
      await start();
      const token = await host();
      const id = await created(token);
      expect((await request('GET', `/listings/${id}`, { token })).body.location).toBeNull();
    });

    it('places a listing and answers it with its location, which a read gives back', async () => {
      await start();
      const token = await host();
      const id = await created(token);

      const placed = await request('PUT', `/listings/${id}/location`, {
        token,
        body: { latitude: 38.7223, longitude: -9.1393 },
      });
      expect(placed.status).toBe(200);
      expect(placed.body).toMatchObject({ id, location: { latitude: 38.7223, longitude: -9.1393 } });
      expect((await request('GET', `/listings/${id}`, { token })).body.location).toEqual({
        latitude: 38.7223,
        longitude: -9.1393,
      });
    });

    it('replaces an earlier place with the new one', async () => {
      await start();
      const token = await host();
      const id = await created(token);
      await place(token, id, 38.7, -9.1);
      await place(token, id, -33.9, 151.2);
      expect((await request('GET', `/listings/${id}`, { token })).body.location).toEqual({
        latitude: -33.9,
        longitude: 151.2,
      });
    });

    it('takes the edges of the ranges: latitudes from -90 to 90 and longitudes from -180 to 180', async () => {
      await start();
      const token = await host();
      const id = await created(token);
      for (const [latitude, longitude] of [
        [90, 180],
        [-90, -180],
        [0, 0],
      ]) {
        await place(token, id, latitude, longitude);
        expect((await request('GET', `/listings/${id}`, { token })).body.location).toEqual({ latitude, longitude });
      }
    });

    it('refuses a location with a coordinate missing or not a number, with 400', async () => {
      await start();
      const token = await host();
      const id = await created(token);
      const bodies = [
        {},
        { latitude: 38.7 },
        { longitude: -9.1 },
        { latitude: '38.7', longitude: -9.1 },
        { latitude: 38.7, longitude: null },
      ];
      for (const body of bodies) {
        expect((await request('PUT', `/listings/${id}/location`, { token, body })).status).toBe(400);
      }
      expect((await request('PUT', `/listings/${id}/location`, { token, body: [38.7, -9.1] })).status).toBe(400);
      expect((await request('GET', `/listings/${id}`, { token })).body.location).toBeNull();
    });

    it('refuses a coordinate out of range, with 422, and keeps the earlier place', async () => {
      await start();
      const token = await host();
      const id = await created(token);
      await place(token, id, 38.7, -9.1);
      const bodies = [
        { latitude: 90.5, longitude: 0 },
        { latitude: -91, longitude: 0 },
        { latitude: 0, longitude: 180.01 },
        { latitude: 0, longitude: -181 },
      ];
      for (const body of bodies) {
        expect((await request('PUT', `/listings/${id}/location`, { token, body })).status).toBe(422);
      }
      expect((await request('GET', `/listings/${id}`, { token })).body.location).toEqual({
        latitude: 38.7,
        longitude: -9.1,
      });
    });

    it('lets only the host place a listing: another host of a published one is refused with 403', async () => {
      await start();
      const token = await host();
      const other = await host();
      const id = await publishedAt(token);
      expect(
        (await request('PUT', `/listings/${id}/location`, { token: other, body: { latitude: 1, longitude: 1 } }))
          .status,
      ).toBe(403);
    });

    it('does not show another host a draft listing to place, with 404', async () => {
      await start();
      const id = await created(await host());
      expect(
        (await request('PUT', `/listings/${id}/location`, { token: await host(), body: { latitude: 1, longitude: 1 } }))
          .status,
      ).toBe(404);
    });

    it('refuses a change of location once the listing is archived, with 409, and keeps its place', async () => {
      await start();
      const token = await host();
      const id = await created(token);
      await place(token, id, 38.7, -9.1);
      expect((await request('POST', `/listings/${id}/archive`, { token })).status).toBe(200);
      expect(
        (await request('PUT', `/listings/${id}/location`, { token, body: { latitude: 0, longitude: 0 } })).status,
      ).toBe(409);
      expect((await request('GET', `/listings/${id}`, { token })).body.location).toEqual({
        latitude: 38.7,
        longitude: -9.1,
      });
    });
  });

  describe('searching by area', () => {
    // The box runs from 38 to 39 degrees north and from -10 to -9 degrees east: its edges are in it.
    const BOX = '?south=38&west=-10&north=39&east=-9';

    it('finds the listings placed inside the box, those on its edges and corners included, and no others', async () => {
      await start();
      const token = await host();
      const inside = await publishedAt(token, { latitude: 38.5, longitude: -9.5 });
      const southWest = await publishedAt(token, { latitude: 38, longitude: -10 });
      const northEast = await publishedAt(token, { latitude: 39, longitude: -9 });
      const northOfBox = await publishedAt(token, { latitude: 39.0001, longitude: -9.5 });
      const eastOfBox = await publishedAt(token, { latitude: 38.5, longitude: -8.9999 });
      await publishedAt(token, { latitude: 37.9999, longitude: -9.5 });
      await publishedAt(token, { latitude: 38.5, longitude: -10.0001 });

      const found = idsOf(await search(BOX));
      expect(new Set(found)).toEqual(new Set([inside, southWest, northEast]));
      expect(found).not.toContain(northOfBox);
      expect(found).not.toContain(eastOfBox);
    });

    it('never finds a listing with no location by an area, however wide the box', async () => {
      await start();
      const token = await host();
      await publishedAt(token);
      expect(idsOf(await search('?south=-90&west=-180&north=90&east=180'))).toEqual([]);
    });

    it('finds across cities when only an area is given, and only in the city given when both are', async () => {
      await start();
      const token = await host();
      const lisbon = await publishedAt(token, { latitude: 38.7, longitude: -9.1, city: 'Lisbon' });
      const porto = await publishedAt(token, { latitude: 38.8, longitude: -9.2, city: 'Porto' });

      expect(new Set(idsOf(await search(BOX)))).toEqual(new Set([lisbon, porto]));
      expect(idsOf(await search(`?city=Porto${BOX.replace('?', '&')}`))).toEqual([porto]);
      expect(idsOf(await search(`?city=lisbon${BOX.replace('?', '&')}`))).toEqual([lisbon]);
    });

    it('keeps the other filters and the order: the lowest price first, whatever the box', async () => {
      await start();
      const token = await host();
      const dear = await publishedAt(token, { latitude: 38.5, longitude: -9.5, nightlyPrice: 20000 });
      const cheap = await publishedAt(token, { latitude: 38.6, longitude: -9.6, nightlyPrice: 9000 });
      const middle = await publishedAt(token, { latitude: 38.7, longitude: -9.7, nightlyPrice: 12000 });

      expect(idsOf(await search(BOX))).toEqual([cheap, middle, dear]);
      expect(idsOf(await search(`${BOX}&maxPrice=12000`))).toEqual([cheap, middle]);
    });

    it('finds nothing in a box where no listing is placed', async () => {
      await start();
      await publishedAt(await host(), { latitude: 38.5, longitude: -9.5 });
      expect(idsOf(await search('?south=-40&west=100&north=-39&east=101'))).toEqual([]);
    });

    it('takes a box with its south equal to its north, and one with its west equal to its east', async () => {
      await start();
      const token = await host();
      const id = await publishedAt(token, { latitude: 38.5, longitude: -9.5 });
      expect(idsOf(await search('?south=38.5&west=-10&north=38.5&east=-9'))).toEqual([id]);
      expect(idsOf(await search('?south=38&west=-9.5&north=39&east=-9.5'))).toEqual([id]);
    });

    it('refuses a search with neither a city nor an area, with 400', async () => {
      await start();
      expect((await search('')).status).toBe(400);
      expect((await search('?guests=2')).status).toBe(400);
    });

    it('refuses an area given in part, with 400', async () => {
      await start();
      for (const query of [
        '?south=38&west=-10&north=39',
        '?south=38&west=-10&east=-9',
        '?south=38&north=39&east=-9',
        '?west=-10&north=39&east=-9',
        '?south=38',
        '?city=Lisbon&south=38',
      ]) {
        expect((await search(query)).status).toBe(400);
      }
    });

    it('refuses an edge that is not a number of degrees, or outside its range, with 400', async () => {
      await start();
      const edges = { south: '38', west: '-10', north: '39', east: '-9' };
      const withEdge = (name: keyof typeof edges, value: string) =>
        `?${Object.entries({ ...edges, [name]: value })
          .map(([key, v]) => `${key}=${v}`)
          .join('&')}`;
      for (const value of ['', 'north', '1e1', '+3', '.5', '5.', '38,5', '-']) {
        expect((await search(withEdge('south', value))).status).toBe(400);
      }
      for (const value of ['91', '-90.5']) {
        expect((await search(withEdge('north', value))).status).toBe(400);
        expect((await search(withEdge('south', value))).status).toBe(400);
      }
      for (const value of ['180.5', '-181']) {
        expect((await search(withEdge('east', value))).status).toBe(400);
        expect((await search(withEdge('west', value))).status).toBe(400);
      }
    });

    it('refuses a box whose south is above its north, or whose west is east of its east, with 400', async () => {
      await start();
      expect((await search('?south=39&west=-10&north=38&east=-9')).status).toBe(400);
      expect((await search('?south=38&west=-9&north=39&east=-10')).status).toBe(400);
    });

    it('refuses a blank city given with an area, with 400', async () => {
      await start();
      expect((await search('?city=&south=38&west=-10&north=39&east=-9')).status).toBe(400);
    });
  });
});
