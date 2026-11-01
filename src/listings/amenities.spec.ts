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

describe('the amenities of a listing', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-amenities-'));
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
  async function accountWith(roles: string[]): Promise<string> {
    const email = `amenities${++accountCount}@example.com`;
    expect((await request('POST', '/accounts', { body: { email, password: 'correct horse', roles } })).status).toBe(
      201,
    );
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return signedIn.body.token as string;
  }
  const host = () => accountWith(['host']);
  const traveller = () => accountWith(['traveller']);

  async function createdListing(token: string): Promise<string> {
    const created = await request('POST', '/listings', { token, body: DESCRIPTION });
    expect(created.status).toBe(201);
    return created.body.id as string;
  }

  const declare = (token: string | undefined, id: string, amenities: unknown) =>
    request('PUT', `/listings/${id}/amenities`, { token, body: { amenities } });

  describe('reading and declaring them', () => {
    it('has none until its host declares them: the listing reads an empty list', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      expect((await request('GET', `/listings/${id}`, { token })).body.amenities).toEqual([]);
    });

    it('is declared as a whole, answered as the listing, in the order the product lists them', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      const declared = await declare(token, id, ['workspace', 'wifi', 'pool']);
      expect(declared.status).toBe(200);
      expect(declared.body).toMatchObject({ id, amenities: ['wifi', 'pool', 'workspace'] });
      expect((await request('GET', `/listings/${id}`, { token })).body.amenities).toEqual([
        'wifi',
        'pool',
        'workspace',
      ]);
    });

    it('accepts each amenity on the list', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      const all = ['wifi', 'kitchen', 'parking', 'washer', 'air-conditioning', 'heating', 'pool', 'workspace'];
      const declared = await declare(token, id, all);
      expect(declared.status).toBe(200);
      expect(declared.body.amenities).toEqual(all);
    });

    it('replaces the whole set when declared again', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      await declare(token, id, ['pool', 'wifi']);
      expect((await declare(token, id, ['kitchen'])).body.amenities).toEqual(['kitchen']);
      expect((await request('GET', `/listings/${id}`, { token })).body.amenities).toEqual(['kitchen']);
    });

    it('is cleared by declaring none', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      await declare(token, id, ['heating']);
      expect((await declare(token, id, [])).body.amenities).toEqual([]);
    });

    it('is shown to anyone who sees a published listing', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      await declare(token, id, ['parking']);
      await request('POST', `/listings/${id}/publish`, { token });
      expect((await request('GET', `/listings/${id}`)).body.amenities).toEqual(['parking']);
    });

    it('is not changed by an edit of the listing’s description', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      await declare(token, id, ['pool']);
      await request('PUT', `/listings/${id}`, { token, body: { ...DESCRIPTION, title: 'Renamed' } });
      expect((await request('GET', `/listings/${id}`, { token })).body.amenities).toEqual(['pool']);
    });
  });

  describe('when they are refused', () => {
    it('refuses an amenity outside the list with 422, and keeps the set the listing had', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      await declare(token, id, ['wifi']);
      const refused = await declare(token, id, ['wifi', 'jacuzzi']);
      expect(refused.status).toBe(422);
      expect((await request('GET', `/listings/${id}`, { token })).body.amenities).toEqual(['wifi']);
    });

    it('matches the names exactly: a different case is outside the list', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      expect((await declare(token, id, ['WiFi'])).status).toBe(422);
      expect((await declare(token, id, ['Air Conditioning'])).status).toBe(422);
    });

    it('refuses an amenity named twice with 422', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      expect((await declare(token, id, ['pool', 'wifi', 'pool'])).status).toBe(422);
      expect((await request('GET', `/listings/${id}`, { token })).body.amenities).toEqual([]);
    });

    it('refuses a missing field, a field that is not a list, or an item that is not text, with 400', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      expect((await request('PUT', `/listings/${id}/amenities`, { token, body: {} })).status).toBe(400);
      expect((await declare(token, id, 'wifi')).status).toBe(400);
      expect((await declare(token, id, ['wifi', 3])).status).toBe(400);
      expect((await request('PUT', `/listings/${id}/amenities`, { token, body: ['wifi'] })).status).toBe(400);
    });

    it('refuses without a signed-in account with 401', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      expect((await declare(undefined, id, ['wifi'])).status).toBe(401);
    });

    it('is declared by its host only: another host is refused with 403, and a traveller with 403', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      await request('POST', `/listings/${id}/publish`, { token });
      expect((await declare(await host(), id, ['wifi'])).status).toBe(403);
      expect((await declare(await traveller(), id, ['wifi'])).status).toBe(403);
    });

    it('treats a listing the caller cannot see as absent: 404, for a draft of another host', async () => {
      await start();
      const id = await createdListing(await host());
      expect((await declare(await host(), id, ['wifi'])).status).toBe(404);
    });

    it('changes no more once the listing is archived: 409, and the amenities it had stay', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      await declare(token, id, ['kitchen']);
      await request('POST', `/listings/${id}/archive`, { token });
      const refused = await declare(token, id, ['pool']);
      expect(refused.status).toBe(409);
      expect((await request('GET', `/listings/${id}`, { token })).body.amenities).toEqual(['kitchen']);
    });
  });
});
