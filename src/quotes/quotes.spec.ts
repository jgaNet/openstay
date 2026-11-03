import { testDatabaseUrl } from '../testing/test-database';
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

const DAY_MS = 24 * 60 * 60 * 1000;
/** `YYYY-MM-DD` for the day `days` after today, in UTC. */
function dayFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

describe('quotes', () => {
  let app: Application;
  let host: Signed;
  let otherHost: Signed;
  let traveller: Signed;
  let otherTraveller: Signed;

  async function start(options: { quoteTtlSeconds?: number } = {}): Promise<Application> {
    const started = await createApplication({ databaseUrl: await testDatabaseUrl(), ...options });
    await started.start(0);
    return started;
  }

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
    await send('POST', '/accounts', { email, password: PASSWORD, roles });
    const login = await send('POST', '/accounts/login', { email, password: PASSWORD });
    const me = await send('GET', '/accounts/me', undefined, login.body.token);
    return { id: me.body.id, token: login.body.token };
  }

  /** A published listing of the host's, with a tourist tax of `touristTax` cents per guest and night. */
  async function publishedListing(touristTax = 300, signed: Signed = host): Promise<string> {
    const id = (await send('POST', '/listings', description, signed.token)).body.id;
    await send('PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: touristTax }, signed.token);
    await send('POST', `/listings/${id}/publish`, undefined, signed.token);
    return id;
  }

  const ask = (body: unknown, signed: Signed = traveller) => send('POST', '/quotes', body, signed.token);
  const stay = (listingId: string, checkIn: string, checkOut: string, guests: number) => ({
    listingId,
    checkIn,
    checkOut,
    guests,
  });
  /** A quote asked for by a traveller, for a stay of `nights` nights from `daysAhead` days from today. */
  async function quoteFor(listingId: string, guests = 2, nights = 3, daysAhead = 10): Promise<string> {
    const reply = await ask(stay(listingId, dayFromToday(daysAhead), dayFromToday(daysAhead + nights), guests));
    expect(reply.status).toBe(201);
    return reply.body.id;
  }

  beforeEach(async () => {
    app = await start();
    host = await signIn('host@example.com', ['host']);
    otherHost = await signIn('other@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
    otherTraveller = await signIn('someone@example.com', ['traveller']);
  });

  afterEach(async () => {
    await app.stop();
  });

  describe('asking for a quote', () => {
    it('answers the id of the quote, and reads back its every field', async () => {
      const listingId = await publishedListing(300);
      const checkIn = dayFromToday(10);
      const checkOut = dayFromToday(13);
      const created = await ask(stay(listingId, checkIn, checkOut, 2));
      expect(created.status).toBe(201);
      expect(created.body).toEqual({ id: expect.any(String) });

      const read = await send('GET', `/quotes/${created.body.id}`, undefined, traveller.token);
      expect(read.status).toBe(200);
      expect(read.body).toEqual({
        id: created.body.id,
        listingId,
        checkIn,
        checkOut,
        guests: 2,
        nights: 3,
        nightlyPrices: [
          { date: checkIn, price: 12000 },
          { date: dayFromToday(11), price: 12000 },
          { date: dayFromToday(12), price: 12000 },
        ],
        lines: [
          { label: 'Nights', for: 'host', amount: 36000 },
          { label: 'Cleaning fee', for: 'host', amount: 2500 },
          { label: 'Tourist tax', for: 'external', amount: 1800 },
          { label: 'OpenStay fee', for: 'platform', amount: 0 },
        ],
        total: 40300,
        code: null,
        cancellationPolicy: 'moderate',
        validUntil: expect.any(String),
        houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
      });
    });

    it('names every euro: the nights and the cleaning fee for the host, the tax for the city, nothing for the platform', async () => {
      const listingId = await publishedListing(0);
      const id = await quoteFor(listingId, 1, 1);
      const { lines, total } = (await send('GET', `/quotes/${id}`, undefined, traveller.token)).body;

      expect(lines.filter((line: { for: string }) => line.for === 'platform')).toHaveLength(1);
      expect(lines.find((line: { for: string }) => line.for === 'platform').amount).toBe(0);
      expect(lines.find((line: { label: string }) => line.label === 'Tourist tax').amount).toBe(0);
      expect(total).toBe(lines.reduce((sum: number, line: { amount: number }) => sum + line.amount, 0));
    });

    it('charges the tourist tax per guest and per night, and the nightly price per night', async () => {
      const listingId = await publishedListing(250);
      const id = await quoteFor(listingId, 2, 4);
      const { lines, total, nights } = (await send('GET', `/quotes/${id}`, undefined, traveller.token)).body;

      expect(nights).toBe(4);
      const amountOf = (label: string) => lines.find((line: { label: string }) => line.label === label).amount;
      expect(amountOf('Nights')).toBe(4 * 12000);
      expect(amountOf('Cleaning fee')).toBe(2500);
      expect(amountOf('Tourist tax')).toBe(2 * 4 * 250);
      expect(total).toBe(4 * 12000 + 2500 + 2 * 4 * 250);
    });

    it('states the cancellation policy the listing has', async () => {
      const listingId = await publishedListing();
      await send('PUT', `/listings/${listingId}`, { ...description, cancellationPolicy: 'strict' }, host.token);
      const id = await quoteFor(listingId);
      expect((await send('GET', `/quotes/${id}`, undefined, traveller.token)).body.cancellationPolicy).toBe('strict');
    });

    it('is valid for 1800 seconds when QUOTE_TTL_SECONDS is not set', async () => {
      const listingId = await publishedListing();
      const before = Date.now();
      const id = await quoteFor(listingId);
      const validUntil = Date.parse((await send('GET', `/quotes/${id}`, undefined, traveller.token)).body.validUntil);
      expect(validUntil - before).toBeGreaterThanOrEqual(1800 * 1000);
      expect(validUntil - before).toBeLessThanOrEqual(1800 * 1000 + 5000);
    });

    it('is valid for the number of seconds the application is started with', async () => {
      await app.stop();
      app = await start({ quoteTtlSeconds: 60 });
      host = await signIn('host@example.com', ['host']);
      traveller = await signIn('traveller@example.com', ['traveller']);

      const listingId = await publishedListing();
      const before = Date.now();
      const id = await quoteFor(listingId);
      const validUntil = Date.parse((await send('GET', `/quotes/${id}`, undefined, traveller.token)).body.validUntil);
      expect(validUntil - before).toBeGreaterThanOrEqual(60 * 1000);
      expect(validUntil - before).toBeLessThanOrEqual(60 * 1000 + 5000);
    });

    it('refuses to start with a QUOTE_TTL_SECONDS that is not a whole number of seconds, at least 1', async () => {
      await expect(createApplication({ databaseUrl: await testDatabaseUrl(), quoteTtlSeconds: 0 })).rejects.toThrow(
        'QUOTE_TTL_SECONDS',
      );
      await expect(createApplication({ databaseUrl: await testDatabaseUrl(), quoteTtlSeconds: 1.5 })).rejects.toThrow(
        'QUOTE_TTL_SECONDS',
      );
      await expect(createApplication({ databaseUrl: await testDatabaseUrl(), quoteTtlSeconds: NaN })).rejects.toThrow(
        'QUOTE_TTL_SECONDS',
      );
    });

    it('takes a stay of exactly the listing’s shortest and longest nights', async () => {
      const listingId = await publishedListing();
      await send('PUT', `/listings/${listingId}/stay-limits`, { minNights: 2, maxNights: 4 }, host.token);
      expect((await ask(stay(listingId, dayFromToday(10), dayFromToday(12), 1))).status).toBe(201);
      expect((await ask(stay(listingId, dayFromToday(10), dayFromToday(14), 1))).status).toBe(201);
    });

    it('takes a check-in of today', async () => {
      const listingId = await publishedListing();
      expect((await ask(stay(listingId, dayFromToday(0), dayFromToday(1), 1))).status).toBe(201);
    });
  });

  describe('refusals', () => {
    it('refuses a listing that is not published, to anyone but its host, as if it did not exist', async () => {
      const draft = (await send('POST', '/listings', description, host.token)).body.id;
      const suspended = await publishedListing();
      await send('POST', `/listings/${suspended}/suspend`, undefined, host.token);
      const archived = await publishedListing();
      await send('POST', `/listings/${archived}/archive`, undefined, host.token);

      for (const listingId of [draft, suspended, archived]) {
        expect((await ask(stay(listingId, dayFromToday(10), dayFromToday(12), 1))).status).toBe(404);
      }
    });

    it('refuses the host of the listing with 403', async () => {
      const listingId = await publishedListing();
      expect((await ask(stay(listingId, dayFromToday(10), dayFromToday(12), 1), host)).status).toBe(403);
    });

    it('takes a quote from a host for a listing that is someone else’s', async () => {
      const listingId = await publishedListing();
      expect((await ask(stay(listingId, dayFromToday(10), dayFromToday(12), 1), otherHost)).status).toBe(201);
    });

    it('refuses a listing that does not exist with 404', async () => {
      expect((await ask(stay('no-such-listing', dayFromToday(10), dayFromToday(12), 1))).status).toBe(404);
    });

    it('refuses more guests than the listing takes, with 422', async () => {
      const listingId = await publishedListing();
      expect((await ask(stay(listingId, dayFromToday(10), dayFromToday(12), 3))).status).toBe(422);
      expect((await ask(stay(listingId, dayFromToday(10), dayFromToday(12), 2))).status).toBe(201);
    });

    it('refuses a check-in before today, with 422', async () => {
      const listingId = await publishedListing();
      expect((await ask(stay(listingId, dayFromToday(-1), dayFromToday(1), 1))).status).toBe(422);
    });

    it('refuses a stay with a night that is blocked, with 409', async () => {
      const listingId = await publishedListing();
      await send('POST', `/listings/${listingId}/block`, { from: dayFromToday(11), to: dayFromToday(12) }, host.token);
      expect((await ask(stay(listingId, dayFromToday(10), dayFromToday(13), 1))).status).toBe(409);
      expect((await ask(stay(listingId, dayFromToday(10), dayFromToday(11), 1))).status).toBe(201);
    });

    it('refuses a stay shorter than the listing takes, and one longer, with 422', async () => {
      const listingId = await publishedListing();
      await send('PUT', `/listings/${listingId}/stay-limits`, { minNights: 3, maxNights: 5 }, host.token);
      expect((await ask(stay(listingId, dayFromToday(10), dayFromToday(12), 1))).status).toBe(422);
      expect((await ask(stay(listingId, dayFromToday(10), dayFromToday(16), 1))).status).toBe(422);
    });

    it('refuses a request that is not signed in, or whose token belongs to no account, with 401', async () => {
      const listingId = await publishedListing();
      const body = stay(listingId, dayFromToday(10), dayFromToday(12), 1);
      expect((await send('POST', '/quotes', body)).status).toBe(401);
      expect((await send('POST', '/quotes', body, 'made-up-token')).status).toBe(401);
    });

    it('refuses a body that is not right with 400 or 422', async () => {
      const listingId = await publishedListing();
      const checkIn = dayFromToday(10);
      const checkOut = dayFromToday(12);
      expect((await ask(['not', 'an', 'object'])).status).toBe(400);
      expect((await ask({ checkIn, checkOut, guests: 1 })).status).toBe(400);
      expect((await ask({ listingId, checkIn, checkOut, guests: '1' })).status).toBe(400);
      expect((await ask({ listingId, checkIn, guests: 1 })).status).toBe(400);
      expect((await ask(stay(listingId, checkIn, checkOut, 0))).status).toBe(422);
      expect((await ask(stay(listingId, checkIn, checkOut, 1.5))).status).toBe(422);
      expect((await ask(stay(listingId, 'tomorrow', checkOut, 1))).status).toBe(422);
      expect((await ask(stay(listingId, checkOut, checkIn, 1))).status).toBe(422);
      expect((await ask(stay(listingId, checkIn, checkIn, 1))).status).toBe(422);
    });
  });

  describe('a quote', () => {
    it('does not change when the host changes the price, the fee, the tax or the policy afterwards', async () => {
      const listingId = await publishedListing(300);
      const id = await quoteFor(listingId);
      const before = (await send('GET', `/quotes/${id}`, undefined, traveller.token)).body;

      await send(
        'PUT',
        `/listings/${listingId}`,
        { ...description, nightlyPrice: 99999, cleaningFee: 1, cancellationPolicy: 'flexible' },
        host.token,
      );
      await send('PUT', `/listings/${listingId}/tourist-tax`, { perGuestPerNight: 9999 }, host.token);

      expect((await send('GET', `/quotes/${id}`, undefined, traveller.token)).body).toEqual(before);

      const later = await quoteFor(listingId);
      const after = (await send('GET', `/quotes/${later}`, undefined, traveller.token)).body;
      expect(after.cancellationPolicy).toBe('flexible');
      expect(after.total).toBe(3 * 99999 + 1 + 2 * 3 * 9999);
    });

    it('is read only by the traveller who asked for it, and refused to anyone else with 404', async () => {
      const listingId = await publishedListing();
      const id = await quoteFor(listingId);
      expect((await send('GET', `/quotes/${id}`, undefined, otherTraveller.token)).status).toBe(404);
      expect((await send('GET', `/quotes/${id}`, undefined, host.token)).status).toBe(404);
      expect((await send('GET', `/quotes/${id}`)).status).toBe(401);
      expect((await send('GET', `/quotes/${id}`, undefined, traveller.token)).status).toBe(200);
    });

    it('answers 404 for a quote that does not exist', async () => {
      expect((await send('GET', '/quotes/no-such-quote', undefined, traveller.token)).status).toBe(404);
    });
  });
});
