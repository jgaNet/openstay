import { createApplication } from '../app';
import { startTestApplication, temporaryDatabase, TestClient } from '../testing';

const description = {
  title: 'Flat by the canal',
  city: 'Amsterdam',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 3000,
  cancellationPolicy: 'moderate',
};

const DAY = 24 * 60 * 60 * 1000;
/** The date `days` from today, UTC. */
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);

describe('quotes', () => {
  let client: TestClient;
  let host: string;
  let traveller: string;
  let otherTraveller: string;
  let hostTraveller: string;

  async function account(email: string, roles: string[]): Promise<string> {
    await client.request('POST', '/accounts', { email, password: 'secret-pass', roles });
    return (await client.request('POST', '/accounts/login', { email, password: 'secret-pass' })).body.token;
  }

  async function start(ttl?: number) {
    client = await startTestApplication(undefined, ttl === undefined ? {} : { quoteTtlSeconds: ttl });
    host = await account('host@example.com', ['host', 'traveller']);
    traveller = await account('traveller@example.com', ['traveller']);
    otherTraveller = await account('other@example.com', ['traveller']);
    hostTraveller = await account('both@example.com', ['host', 'traveller']);
  }

  beforeEach(async () => {
    await start();
  });
  afterEach(async () => {
    await client.close();
  });

  async function listing(moves = ['publish'], token = host): Promise<string> {
    const response = await client.request('POST', '/listings', description, token);
    expect(response.status).toBe(201);
    for (const action of moves) {
      expect((await client.request('POST', `/listings/${response.body.id}/${action}`, undefined, token)).status).toBe(
        204,
      );
    }
    return response.body.id;
  }
  const tax = (id: string, body: unknown, token = host) =>
    client.request('PUT', `/listings/${id}/tourist-tax`, body, token);
  const ask = (body: unknown, token = traveller) => client.request('POST', '/quotes', body, token);
  const read = (id: string, token = traveller) => client.request('GET', `/quotes/${id}`, undefined, token);
  const stay = (listingId: string, from = 10, nights = 3, guests = 2) => ({
    listingId,
    checkIn: inDays(from),
    checkOut: inDays(from + nights),
    guests,
  });
  async function quote(body: unknown, token = traveller) {
    const created = await ask(body, token);
    expect(created.status).toBe(201);
    const response = await read(created.body.id, token);
    expect(response.status).toBe(200);
    return response.body;
  }

  describe('the tourist tax', () => {
    it('is 0 until the host declares it, then shows on the listing', async () => {
      const id = await listing();
      expect((await client.request('GET', `/listings/${id}`)).body.touristTax).toBe(0);
      expect((await tax(id, { perGuestPerNight: 250 })).status).toBe(204);
      expect((await client.request('GET', `/listings/${id}`)).body.touristTax).toBe(250);
      expect((await tax(id, { perGuestPerNight: 0 })).status).toBe(204);
      expect((await client.request('GET', `/listings/${id}`)).body.touristTax).toBe(0);
    });

    it('refuses an amount that is not a whole number of cents, 0 or more, and keeps the old one', async () => {
      const id = await listing();
      await tax(id, { perGuestPerNight: 100 });
      expect((await tax(id, {})).status).toBe(400);
      expect((await tax(id, { perGuestPerNight: '100' })).status).toBe(400);
      expect((await tax(id, { perGuestPerNight: -1 })).status).toBe(422);
      expect((await tax(id, { perGuestPerNight: 1.5 })).status).toBe(422);
      expect((await client.request('GET', `/listings/${id}`)).body.touristTax).toBe(100);
    });

    it('is declared by the host only, and not on an archived listing', async () => {
      const id = await listing();
      const draft = await listing([]);
      expect((await tax(id, { perGuestPerNight: 1 }, '')).status).toBe(401);
      expect((await tax(id, { perGuestPerNight: 1 }, traveller)).status).toBe(403);
      expect((await tax(draft, { perGuestPerNight: 1 }, traveller)).status).toBe(404);
      expect((await tax('nope', { perGuestPerNight: 1 })).status).toBe(404);
      expect((await tax(await listing(['archive']), { perGuestPerNight: 1 })).status).toBe(409);
    });
  });

  describe('what a quote shows', () => {
    it('names every line, whom it is for, the total, the policy and how long it is valid', async () => {
      const id = await listing();
      await tax(id, { perGuestPerNight: 250 });
      const before = Date.now();
      const created = await ask(stay(id, 10, 3, 2));
      expect(created.status).toBe(201);
      expect(Object.keys(created.body)).toEqual(['id']);
      const response = await read(created.body.id);
      expect(response).toEqual({
        status: 200,
        body: {
          id: created.body.id,
          listingId: id,
          checkIn: inDays(10),
          checkOut: inDays(13),
          guests: 2,
          nights: 3,
          lines: [
            { label: 'nights', for: 'host', amount: 36000 },
            { label: 'cleaning fee', for: 'host', amount: 3000 },
            { label: 'tourist tax', for: 'external', amount: 1500 },
            { label: 'platform fee', for: 'platform', amount: 0 },
          ],
          total: 40500,
          cancellationPolicy: 'moderate',
          validUntil: expect.any(String),
        },
      });
      const validUntil = Date.parse(response.body.validUntil);
      expect(validUntil).toBeGreaterThanOrEqual(before + 1800 * 1000 - 1000);
      expect(validUntil).toBeLessThanOrEqual(Date.now() + 1800 * 1000 + 1000);
    });

    it('has exactly one platform line, at 0, and a total that is the sum of its lines', async () => {
      const id = await listing();
      const body = await quote(stay(id, 1, 1, 1));
      const platform = body.lines.filter((line: { for: string }) => line.for === 'platform');
      expect(platform).toEqual([{ label: 'platform fee', for: 'platform', amount: 0 }]);
      expect(body.total).toBe(body.lines.reduce((sum: number, line: { amount: number }) => sum + line.amount, 0));
      expect(body.total).toBe(15000);
    });

    it('is valid for QUOTE_TTL_SECONDS', async () => {
      await client.close();
      await start(60);
      const id = await listing();
      const before = Date.now();
      const body = await quote(stay(id));
      const validUntil = Date.parse(body.validUntil);
      expect(validUntil).toBeGreaterThanOrEqual(before + 60_000 - 1000);
      expect(validUntil).toBeLessThanOrEqual(Date.now() + 60_000 + 1000);
    });

    it('stays as it was when the host changes the price, the fee, the tax or the policy', async () => {
      const id = await listing();
      await tax(id, { perGuestPerNight: 100 });
      const created = await ask(stay(id));
      const before = (await read(created.body.id)).body;
      const changed = { ...description, nightlyPrice: 99000, cleaningFee: 7, cancellationPolicy: 'strict' };
      expect((await client.request('PUT', `/listings/${id}`, changed, host)).status).toBe(204);
      expect((await tax(id, { perGuestPerNight: 900 })).status).toBe(204);
      expect((await read(created.body.id)).body).toEqual(before);
      const fresh = await quote(stay(id));
      expect(fresh.cancellationPolicy).toBe('strict');
      expect(fresh.total).not.toBe(before.total);
    });

    it('is read by the traveller who asked for it only', async () => {
      const id = await listing();
      const created = await ask(stay(id));
      expect((await read(created.body.id, '')).status).toBe(401);
      expect((await read(created.body.id, otherTraveller)).status).toBe(404);
      expect((await read(created.body.id, host)).status).toBe(404);
      expect((await read('nope')).status).toBe(404);
    });

    it('is kept in the database across a restart', async () => {
      const database = temporaryDatabase();
      await client.close();
      client = await startTestApplication(database.path);
      host = await account('host@example.com', ['host']);
      traveller = await account('traveller@example.com', ['traveller']);
      const id = await listing();
      const created = await ask(stay(id));
      const before = (await read(created.body.id)).body;
      await client.close();
      client = await startTestApplication(database.path);
      expect((await read(created.body.id)).body).toEqual(before);
      await client.close();
      database.remove();
      await start();
    });
  });

  describe('asking for a quote', () => {
    it('quotes a check-in today, and a stay as long as the listing takes', async () => {
      const id = await listing();
      expect((await ask(stay(id, 0, 1))).status).toBe(201);
      await client.request('PUT', `/listings/${id}/stay-limits`, { minNights: 2, maxNights: 4 }, host);
      expect((await ask(stay(id, 5, 2))).status).toBe(201);
      expect((await ask(stay(id, 5, 4))).status).toBe(201);
      expect((await ask(stay(id, 5, 4, 4))).status).toBe(201);
    });

    it('refuses anyone not signed in with 401, and an account that is not a traveller with 403', async () => {
      const id = await listing();
      expect((await ask(stay(id), '')).status).toBe(401);
      const onlyHost = await account('only-host@example.com', ['host']);
      expect((await ask(stay(id), onlyHost)).status).toBe(403);
    });

    it('refuses the listing’s host with 403', async () => {
      const id = await listing();
      expect((await ask(stay(id), host)).status).toBe(403);
      expect((await ask(stay(id), hostTraveller)).status).toBe(201);
    });

    it('refuses a listing that is not published with 404', async () => {
      for (const moves of [[], ['publish', 'suspend'], ['archive']]) {
        expect((await ask(stay(await listing(moves)))).status).toBe(404);
      }
      expect((await ask(stay('nope'))).status).toBe(404);
    });

    it('refuses more guests than the listing takes with 422', async () => {
      const id = await listing();
      expect((await ask(stay(id, 10, 3, 5))).status).toBe(422);
    });

    it('refuses a check-in before today with 422', async () => {
      const id = await listing();
      expect((await ask(stay(id, -1, 3))).status).toBe(422);
    });

    it('refuses a stay with a night that cannot be booked with 409', async () => {
      const id = await listing();
      await client.request('POST', `/listings/${id}/block`, { from: inDays(12), to: inDays(13) }, host);
      expect((await ask(stay(id, 10, 3))).status).toBe(409);
      expect((await ask(stay(id, 10, 2))).status).toBe(201);
      expect((await ask(stay(id, 13, 2))).status).toBe(201);
    });

    it('refuses a stay shorter or longer than the listing takes with 422', async () => {
      const id = await listing();
      await client.request('PUT', `/listings/${id}/stay-limits`, { minNights: 2, maxNights: 4 }, host);
      expect((await ask(stay(id, 10, 1))).status).toBe(422);
      expect((await ask(stay(id, 10, 5))).status).toBe(422);
    });

    it('refuses a request that makes no sense with 400 or 422', async () => {
      const id = await listing();
      const good = stay(id);
      expect((await ask(undefined)).status).toBe(400);
      expect((await ask({ ...good, listingId: undefined })).status).toBe(400);
      expect((await ask({ ...good, checkIn: '2027-02-30' })).status).toBe(400);
      expect((await ask({ ...good, checkOut: 'tomorrow' })).status).toBe(400);
      expect((await ask({ ...good, guests: '2' })).status).toBe(400);
      expect((await ask({ ...good, guests: 0 })).status).toBe(422);
      expect((await ask({ ...good, guests: 1.5 })).status).toBe(422);
      expect((await ask({ ...good, checkOut: good.checkIn })).status).toBe(422);
    });
  });
});

describe('the quote lifetime setting', () => {
  it('refuses to start with a QUOTE_TTL_SECONDS that is not a number of seconds', async () => {
    await expect(createApplication({ databasePath: ':memory:', quoteTtlSeconds: Number('soon') })).rejects.toThrow(
      'QUOTE_TTL_SECONDS',
    );
  });
});
