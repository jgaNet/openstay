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

type Status = 'draft' | 'published' | 'suspended' | 'archived';

const PASSWORD = 'correct horse';
const DAY_MS = 24 * 60 * 60 * 1000;
const description = {
  title: 'Sunny loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

/** `YYYY-MM-DD` for the day `days` after today, in UTC: quotes are only given from today on. */
function dayFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

describe('the booking window of a listing', () => {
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
    await send('POST', '/accounts', { email, password: PASSWORD, roles });
    const login = await send('POST', '/accounts/login', { email, password: PASSWORD });
    const me = await send('GET', '/accounts/me', undefined, login.body.token);
    return { id: me.body.id, token: login.body.token };
  }

  /** A host's listing, created with `description` and then moved to `status` through the lifecycle. */
  async function listingIn(status: Status, signed: Signed = host): Promise<string> {
    const id = (await send('POST', '/listings', description, signed.token)).body.id;
    if (status === 'published' || status === 'suspended')
      await send('POST', `/listings/${id}/publish`, undefined, signed.token);
    if (status === 'suspended') await send('POST', `/listings/${id}/suspend`, undefined, signed.token);
    if (status === 'archived') await send('POST', `/listings/${id}/archive`, undefined, signed.token);
    return id;
  }

  /** A published listing in Lisbon, whose host has set the window `minNoticeDays` and `maxAdvanceDays`. */
  async function listingWithWindow(minNoticeDays: number, maxAdvanceDays: number): Promise<string> {
    const id = await listingIn('published');
    const reply = await setWindow(id, { minNoticeDays, maxAdvanceDays });
    expect(reply.status).toBe(200);
    return id;
  }

  const setWindow = (id: string, body: unknown, signed: Signed = host) =>
    send('PUT', `/listings/${id}/booking-window`, body, signed.token);
  /** Whether a quote for one night starting `days` from today is given, and the reply. */
  const quoteStarting = (id: string, days: number) =>
    send(
      'POST',
      '/quotes',
      { listingId: id, checkIn: dayFromToday(days), checkOut: dayFromToday(days + 1), guests: 1 },
      traveller.token,
    );
  /** The ids a search for a one-night stay starting `days` from today finds in Lisbon. */
  const foundStarting = async (days: number): Promise<string[]> => {
    const query = `city=Lisbon&checkIn=${dayFromToday(days)}&checkOut=${dayFromToday(days + 1)}&guests=1`;
    return (await send('GET', `/listings?${query}`)).body.map((listing: { id: string }) => listing.id);
  };

  beforeEach(async () => {
    app = await createApplication({ databaseUrl: await testDatabaseUrl() });
    await app.start(0);
    host = await signIn('host@example.com', ['host']);
    otherHost = await signIn('other@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
  });

  afterEach(async () => {
    await app.stop();
  });

  describe('the window the host sets', () => {
    it('is no notice and a year ahead until the host sets it, and the listing shows it', async () => {
      const id = await listingIn('published');
      expect((await send('GET', `/listings/${id}`)).body).toMatchObject({
        bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
      });
    });

    it('is set by the host, who gets the listing back with the new window, and the listing shows it', async () => {
      const id = await listingIn('published');
      const reply = await setWindow(id, { minNoticeDays: 3, maxAdvanceDays: 90 });
      expect(reply.status).toBe(200);
      expect(reply.body).toMatchObject({ id, bookingWindow: { minNoticeDays: 3, maxAdvanceDays: 90 } });
      expect((await send('GET', `/listings/${id}`)).body).toMatchObject({
        bookingWindow: { minNoticeDays: 3, maxAdvanceDays: 90 },
      });
    });

    it('replaces the window set before, both values at once', async () => {
      const id = await listingIn('draft');
      await setWindow(id, { minNoticeDays: 10, maxAdvanceDays: 20 });
      await setWindow(id, { minNoticeDays: 0, maxAdvanceDays: 730 });
      expect((await send('GET', `/listings/${id}`, undefined, host.token)).body).toMatchObject({
        bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 730 },
      });
    });

    it('accepts the ends of both ranges, and a notice equal to the advance', async () => {
      const id = await listingIn('draft');
      expect((await setWindow(id, { minNoticeDays: 0, maxAdvanceDays: 1 })).status).toBe(200);
      expect((await setWindow(id, { minNoticeDays: 30, maxAdvanceDays: 730 })).status).toBe(200);
      expect((await setWindow(id, { minNoticeDays: 7, maxAdvanceDays: 7 })).status).toBe(200);
    });

    it('refuses a notice above 30 or below 0, an advance above 730 or below 1, and a fraction, with 422', async () => {
      const id = await listingIn('draft');
      expect((await setWindow(id, { minNoticeDays: -1, maxAdvanceDays: 365 })).status).toBe(422);
      expect((await setWindow(id, { minNoticeDays: 31, maxAdvanceDays: 365 })).status).toBe(422);
      expect((await setWindow(id, { minNoticeDays: 1.5, maxAdvanceDays: 365 })).status).toBe(422);
      expect((await setWindow(id, { minNoticeDays: 0, maxAdvanceDays: 0 })).status).toBe(422);
      expect((await setWindow(id, { minNoticeDays: 0, maxAdvanceDays: 731 })).status).toBe(422);
      expect((await setWindow(id, { minNoticeDays: 0, maxAdvanceDays: 2.5 })).status).toBe(422);
    });

    it('refuses a notice longer than the advance, with 422, and changes nothing', async () => {
      const id = await listingIn('draft');
      expect((await setWindow(id, { minNoticeDays: 20, maxAdvanceDays: 10 })).status).toBe(422);
      expect((await send('GET', `/listings/${id}`, undefined, host.token)).body).toMatchObject({
        bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
      });
    });

    it('refuses a body with a value missing or not a number with 400, and changes nothing', async () => {
      const id = await listingIn('draft');
      expect((await setWindow(id, { minNoticeDays: 2 })).status).toBe(400);
      expect((await setWindow(id, { minNoticeDays: '2', maxAdvanceDays: 10 })).status).toBe(400);
      expect((await setWindow(id, ['2', '10'])).status).toBe(400);
      expect((await send('GET', `/listings/${id}`, undefined, host.token)).body).toMatchObject({
        bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
      });
    });

    it('lets only the host of the listing set it, and refuses an archived listing with 409', async () => {
      const published = await listingIn('published');
      expect((await setWindow(published, { minNoticeDays: 2, maxAdvanceDays: 3 }, otherHost)).status).toBe(403);
      expect(
        (await send('PUT', `/listings/${published}/booking-window`, { minNoticeDays: 2, maxAdvanceDays: 3 })).status,
      ).toBe(401);
      expect((await setWindow('no-such-listing', { minNoticeDays: 2, maxAdvanceDays: 3 })).status).toBe(404);

      const archived = await listingIn('archived');
      expect((await setWindow(archived, { minNoticeDays: 2, maxAdvanceDays: 3 })).status).toBe(409);
    });
  });

  describe('quotes', () => {
    it('are given for a stay that starts today, and up to a year ahead, until the host sets a window', async () => {
      const id = await listingIn('published');
      expect((await quoteStarting(id, 0)).status).toBe(201);
      expect((await quoteStarting(id, 365)).status).toBe(201);
      expect((await quoteStarting(id, 366)).status).toBe(422);
    });

    it('are refused for a stay that starts with less notice than the listing takes', async () => {
      const id = await listingWithWindow(5, 365);
      const reply = await quoteStarting(id, 4);
      expect(reply.status).toBe(422);
      expect(reply.body.error).toContain('5 to 365 days from today');
      expect((await quoteStarting(id, 5)).status).toBe(201);
    });

    it('are refused for a stay that starts further ahead than the listing takes', async () => {
      const id = await listingWithWindow(0, 30);
      expect((await quoteStarting(id, 31)).status).toBe(422);
      expect((await quoteStarting(id, 30)).status).toBe(201);
    });

    it('given before the host changes the window keep the stay they showed, and stay readable', async () => {
      const id = await listingWithWindow(0, 30);
      const created = await quoteStarting(id, 30);
      expect(created.status).toBe(201);
      await setWindow(id, { minNoticeDays: 0, maxAdvanceDays: 5 });
      const read = await send('GET', `/quotes/${created.body.id}`, undefined, traveller.token);
      expect(read.status).toBe(200);
      expect(read.body).toMatchObject({ checkIn: dayFromToday(30), checkOut: dayFromToday(31) });
    });
  });

  describe('search', () => {
    it('leaves out a listing for dates with less notice than it takes, or further ahead than it takes', async () => {
      const id = await listingWithWindow(5, 30);
      expect(await foundStarting(4)).not.toContain(id);
      expect(await foundStarting(31)).not.toContain(id);
      expect(await foundStarting(5)).toContain(id);
      expect(await foundStarting(30)).toContain(id);
    });

    it('is not applied to a search without a stay, which finds the listing whatever its window', async () => {
      const id = await listingWithWindow(0, 2);
      expect(await foundStarting(10)).not.toContain(id);
      const bare = await send('GET', '/listings?city=Lisbon');
      expect(bare.body.map((listing: { id: string }) => listing.id)).toContain(id);
    });
  });
});
