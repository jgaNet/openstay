import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Application, createApplication } from '../app';

interface Reply {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests read the JSON they expect
  body: any;
}

interface Signed {
  id: string;
  token: string;
}

const PASSWORD = 'correct horse';
const description = {
  title: 'Sunny loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

describe('the location of a listing', () => {
  let directory: string;
  let app: Application;
  let host: Signed;
  let otherHost: Signed;
  let traveller: Signed;

  async function send(method: string, path: string, body?: unknown, token?: string): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app.address}/${app.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  }

  async function signIn(email: string, roles: string[]): Promise<Signed> {
    const created = await send('POST', '/accounts', { email, password: PASSWORD, roles });
    const login = await send('POST', '/accounts/login', { email, password: PASSWORD });
    return { id: created.body.id, token: login.body.token };
  }

  async function draft(): Promise<string> {
    return (await send('POST', '/listings', description, host.token)).body.id;
  }

  const place = (id: string, body: unknown, token = host.token) => send('PUT', `/listings/${id}/location`, body, token);

  beforeEach(async () => {
    directory = mkdtempSync(join(tmpdir(), 'openstay-location-'));
    app = await createApplication({ databasePath: join(directory, 'openstay.db') });
    await app.start(0);
    host = await signIn('host@example.com', ['host']);
    otherHost = await signIn('other-host@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
  });

  afterEach(async () => {
    await app.stop();
    rmSync(directory, { recursive: true, force: true });
  });

  describe('reading it', () => {
    it('is null on a listing that has not been placed, for its host and for anyone', async () => {
      const id = await draft();
      expect((await send('GET', `/listings/${id}`, undefined, host.token)).body.location).toBeNull();
      expect((await send('GET', '/listings/mine', undefined, host.token)).body[0].location).toBeNull();
    });

    it('is null on a published listing that has not been placed', async () => {
      const id = await draft();
      await send('POST', `/listings/${id}/publish`, undefined, host.token);
      expect((await send('GET', `/listings/${id}`)).body.location).toBeNull();
    });
  });

  describe('placing it', () => {
    it('is the host who places a listing, and the place is then read by anyone who can see it', async () => {
      const id = await draft();
      await send('POST', `/listings/${id}/publish`, undefined, host.token);
      const reply = await place(id, { latitude: 38.7223, longitude: -9.1393 });
      expect(reply.status).toBe(200);
      expect(reply.body.location).toEqual({ latitude: 38.7223, longitude: -9.1393 });
      expect((await send('GET', `/listings/${id}`)).body.location).toEqual({
        latitude: 38.7223,
        longitude: -9.1393,
      });
      expect((await send('GET', `/listings/${id}`, undefined, traveller.token)).body.location).toEqual({
        latitude: 38.7223,
        longitude: -9.1393,
      });
    });

    it('replaces the place a listing had before', async () => {
      const id = await draft();
      await send('POST', `/listings/${id}/publish`, undefined, host.token);
      await place(id, { latitude: 38.7, longitude: -9.1 });
      await place(id, { latitude: -33.9, longitude: 151.2 });
      expect((await send('GET', `/listings/${id}`)).body.location).toEqual({ latitude: -33.9, longitude: 151.2 });
    });

    it('does not change the description, the status or the other fields of the listing', async () => {
      const id = await draft();
      const before = (await send('GET', `/listings/${id}`, undefined, host.token)).body;
      await place(id, { latitude: 1, longitude: 2 });
      const after = (await send('GET', `/listings/${id}`, undefined, host.token)).body;
      expect({ ...after, location: null }).toEqual(before);
    });

    it('takes the edges of the ranges: latitudes from -90 to 90 and longitudes from -180 to 180', async () => {
      const id = await draft();
      for (const [latitude, longitude] of [
        [-90, -180],
        [90, 180],
        [0, 0],
      ]) {
        expect((await place(id, { latitude, longitude })).status).toBe(200);
      }
    });

    it('is refused with 422 when a coordinate is out of its range', async () => {
      const id = await draft();
      const bad: [number, number][] = [
        [90.0001, 0],
        [-91, 0],
        [0, 180.5],
        [0, -181],
      ];
      for (const [latitude, longitude] of bad) {
        expect((await place(id, { latitude, longitude })).status).toBe(422);
      }
      expect((await send('GET', `/listings/${id}`, undefined, host.token)).body.location).toBeNull();
    });

    it('is refused with 400 when a coordinate is missing, or not a number', async () => {
      const id = await draft();
      const bad = [
        {},
        { latitude: 1 },
        { longitude: 1 },
        { latitude: '1', longitude: 2 },
        { latitude: 1, longitude: null },
        { latitude: [1], longitude: 2 },
      ];
      for (const body of bad) {
        expect((await place(id, body)).status).toBe(400);
      }
      expect((await place(id, [1, 2])).status).toBe(400);
      expect((await place(id, undefined)).status).toBe(400);
    });

    it('is refused with 401 without a sign-in, and with 403 for a listing that is not the one of the signed-in host', async () => {
      const id = await draft();
      await send('POST', `/listings/${id}/publish`, undefined, host.token);
      expect((await place(id, { latitude: 1, longitude: 2 }, 'not-a-token')).status).toBe(401);
      expect((await place(id, { latitude: 1, longitude: 2 }, traveller.token)).status).toBe(403);
      expect((await place(id, { latitude: 1, longitude: 2 }, otherHost.token)).status).toBe(403);
    });

    it('is refused with 404 for a listing that does not exist', async () => {
      const reply = await place('no-such-listing', { latitude: 1, longitude: 2 });
      expect(reply.status).toBe(404);
    });

    it('is refused with 409 for an archived listing, whose place is kept', async () => {
      const id = await draft();
      await place(id, { latitude: 1, longitude: 2 });
      await send('POST', `/listings/${id}/archive`, undefined, host.token);
      expect((await place(id, { latitude: 3, longitude: 4 })).status).toBe(409);
      expect((await send('GET', `/listings/${id}`, undefined, host.token)).body.location).toEqual({
        latitude: 1,
        longitude: 2,
      });
    });
  });
});
