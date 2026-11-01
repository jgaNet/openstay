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

const HOUSE_RULES = { smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' };

describe('the search filters', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-search-filters-'));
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
    const email = `filters${++accountCount}@example.com`;
    expect(
      (await request('POST', '/accounts', { body: { email, password: 'correct horse', roles: ['host'] } })).status,
    ).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return signedIn.body.token as string;
  }

  /**
   * Creates a listing for `token` with the given price, amenities, pets, city and capacity, publishes it and returns
   * its id. Unless told otherwise it is a 12000-cent listing in Lisbon for 4 guests, with no amenities and no pets.
   */
  async function publishedId(
    token: string,
    {
      nightlyPrice = 12000,
      amenities = [] as string[],
      pets = false,
      city = 'Lisbon',
      capacity = 4,
    }: { nightlyPrice?: number; amenities?: string[]; pets?: boolean; city?: string; capacity?: number } = {},
  ): Promise<string> {
    const body = { ...DESCRIPTION, city, nightlyPrice, capacity };
    const created = await request('POST', '/listings', { token, body });
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    expect((await request('PUT', `/listings/${id}/amenities`, { token, body: { amenities } })).status).toBe(200);
    expect(
      (await request('PUT', `/listings/${id}/house-rules`, { token, body: { ...HOUSE_RULES, pets } })).status,
    ).toBe(200);
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    return id;
  }

  const search = (query: string) => request('GET', `/listings${query}`);
  const idsOf = (reply: Reply): string[] => reply.body.map((listing: { id: string }) => listing.id);

  describe('the highest nightly price', () => {
    it('finds the listings whose nightly price is at most the highest price, that price itself included', async () => {
      await start();
      const token = await host();
      const cheap = await publishedId(token, { nightlyPrice: 9000 });
      const exact = await publishedId(token, { nightlyPrice: 12000 });
      const dear = await publishedId(token, { nightlyPrice: 12001 });

      expect(idsOf(await search('?city=Lisbon&maxPrice=12000'))).toEqual([cheap, exact]);
      expect(idsOf(await search('?city=Lisbon&maxPrice=9000'))).toEqual([cheap]);
      expect(idsOf(await search('?city=Lisbon&maxPrice=12001'))).toEqual([cheap, exact, dear]);
    });

    it('finds nothing with a highest price of 0, since no listing is free', async () => {
      await start();
      await publishedId(await host());
      expect(idsOf(await search('?city=Lisbon&maxPrice=0'))).toEqual([]);
    });

    it('filters nothing when no highest price is given', async () => {
      await start();
      const token = await host();
      const a = await publishedId(token, { nightlyPrice: 900000 });
      const b = await publishedId(token, { nightlyPrice: 100 });
      expect(new Set(idsOf(await search('?city=Lisbon')))).toEqual(new Set([a, b]));
    });

    it('refuses a highest price below 0, or not a whole number of cents, with 400', async () => {
      await start();
      for (const maxPrice of ['-1', '-0.5', '12.5', '1e4', 'cheap', '']) {
        expect((await search(`?city=Lisbon&maxPrice=${maxPrice}`)).status).toBe(400);
      }
    });

    it('refuses a highest price given twice with 400', async () => {
      await start();
      expect((await search('?city=Lisbon&maxPrice=100&maxPrice=200')).status).toBe(400);
    });
  });

  describe('the amenities', () => {
    it('finds only the listings that have every amenity asked for', async () => {
      await start();
      const token = await host();
      const wifiKitchen = await publishedId(token, { amenities: ['wifi', 'kitchen'] });
      const wifi = await publishedId(token, { amenities: ['wifi'] });
      const everything = await publishedId(token, { amenities: ['wifi', 'kitchen', 'pool'] });

      expect(new Set(idsOf(await search('?city=Lisbon&amenities=wifi')))).toEqual(
        new Set([wifiKitchen, wifi, everything]),
      );
      expect(new Set(idsOf(await search('?city=Lisbon&amenities=wifi,kitchen')))).toEqual(
        new Set([wifiKitchen, everything]),
      );
      expect(idsOf(await search('?city=Lisbon&amenities=wifi,kitchen,pool'))).toEqual([everything]);
      expect(idsOf(await search('?city=Lisbon&amenities=heating'))).toEqual([]);
    });

    it('takes the amenities in any order, and an amenity named twice is the same as once', async () => {
      await start();
      const token = await host();
      const both = await publishedId(token, { amenities: ['wifi', 'kitchen'] });
      await publishedId(token, { amenities: ['wifi'] });

      expect(idsOf(await search('?city=Lisbon&amenities=kitchen,wifi'))).toEqual([both]);
      expect(idsOf(await search('?city=Lisbon&amenities=wifi,wifi,kitchen'))).toEqual([both]);
    });

    it('filters nothing when no amenity is asked for', async () => {
      await start();
      const token = await host();
      const bare = await publishedId(token);
      const equipped = await publishedId(token, { amenities: ['pool'] });
      expect(new Set(idsOf(await search('?city=Lisbon')))).toEqual(new Set([bare, equipped]));
    });

    it('refuses an amenity outside the list, an empty one, or one that differs in case or spacing, with 400', async () => {
      await start();
      for (const amenities of ['spa', '', 'WiFi', 'wifi,', ',wifi', 'wifi, kitchen', 'wifi,spa']) {
        expect((await search(`?city=Lisbon&amenities=${encodeURIComponent(amenities)}`)).status).toBe(400);
      }
    });

    it('refuses amenities given twice with 400', async () => {
      await start();
      expect((await search('?city=Lisbon&amenities=wifi&amenities=kitchen')).status).toBe(400);
    });
  });

  describe('pets', () => {
    it('finds only the listings that allow pets when pets is true', async () => {
      await start();
      const token = await host();
      const withPets = await publishedId(token, { pets: true });
      await publishedId(token, { pets: false });
      expect(idsOf(await search('?city=Lisbon&pets=true'))).toEqual([withPets]);
    });

    it('filters nothing when pets is false or absent', async () => {
      await start();
      const token = await host();
      const a = await publishedId(token, { pets: true });
      const b = await publishedId(token, { pets: false });
      expect(new Set(idsOf(await search('?city=Lisbon&pets=false')))).toEqual(new Set([a, b]));
      expect(new Set(idsOf(await search('?city=Lisbon')))).toEqual(new Set([a, b]));
    });

    it('refuses a pets value that is not true or false with 400', async () => {
      await start();
      for (const pets of ['yes', '1', 'TRUE', '']) {
        expect((await search(`?city=Lisbon&pets=${pets}`)).status).toBe(400);
      }
    });
  });

  describe('with the rest of a search', () => {
    it('keeps the order of the search whatever the filters', async () => {
      await start();
      const token = await host();
      const dear = await publishedId(token, { nightlyPrice: 15000, amenities: ['wifi'], pets: true });
      await new Promise(resolve => setTimeout(resolve, 5));
      const cheap = await publishedId(token, { nightlyPrice: 9000, amenities: ['wifi'], pets: true });
      await publishedId(token, { nightlyPrice: 9500, amenities: ['kitchen'], pets: true });
      await publishedId(token, { nightlyPrice: 9800, amenities: ['wifi'], pets: false });

      expect(idsOf(await search('?city=Lisbon&amenities=wifi&pets=true'))).toEqual([cheap, dear]);
      expect(idsOf(await search('?city=Lisbon&amenities=wifi&pets=true&maxPrice=20000'))).toEqual([cheap, dear]);
    });

    it('applies every filter together with the city, the guests and the stay: each one must hold', async () => {
      await start();
      const token = await host();
      const fits = { nightlyPrice: 10000, amenities: ['wifi', 'pool'], pets: true };
      const match = await publishedId(token, fits);
      // Each of these breaks exactly one condition of the search, and is left out.
      await publishedId(token, { ...fits, nightlyPrice: 10001 });
      await publishedId(token, { ...fits, amenities: ['wifi'] });
      await publishedId(token, { ...fits, pets: false });
      await publishedId(token, { ...fits, city: 'Porto' });
      await publishedId(token, { ...fits, capacity: 1 });
      const blocked = await publishedId(token, fits);
      const block = { token, body: { from: '2027-03-02', to: '2027-03-03' } };
      expect((await request('POST', `/listings/${blocked}/block`, block)).status).toBe(200);

      const reply = await search(
        '?city=Lisbon&guests=2&checkIn=2027-03-01&checkOut=2027-03-05&maxPrice=10000&amenities=wifi,pool&pets=true',
      );
      expect(reply.status).toBe(200);
      expect(idsOf(reply)).toEqual([match]);
    });
  });
});
