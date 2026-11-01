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

const DAY_MS = 86_400_000;

/** The date `offset` days from today, as `YYYY-MM-DD`, in UTC: the day the server counts from. */
function daysFromToday(offset: number): string {
  return new Date(Date.now() + offset * DAY_MS).toISOString().slice(0, 10);
}

const DEFAULT_WINDOW = { minNoticeDays: 0, maxAdvanceDays: 365 };

describe('booking window', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-window-'));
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

  /** Signs up an account with these roles and returns a token for it. */
  async function accountWith(email: string, roles: string[]): Promise<string> {
    const signedUp = await request('POST', '/accounts', {
      body: { email, password: 'correct horse', roles },
    });
    expect(signedUp.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return signedIn.body.token as string;
  }

  // Each call signs up a new account, so a test may ask for as many as it needs.
  let accountCount = 0;
  const host = () => accountWith(`host${++accountCount}@example.com`, ['host']);
  const traveller = () => accountWith(`trav${++accountCount}@example.com`, ['traveller']);

  /** Creates a draft for `token` and returns its id. */
  async function createdId(token: string): Promise<string> {
    const reply = await request('POST', '/listings', { token, body: DESCRIPTION });
    expect(reply.status).toBe(201);
    return reply.body.id as string;
  }

  /** Creates a listing for `token`, publishes it and returns its id. */
  async function publishedId(token: string): Promise<string> {
    const id = await createdId(token);
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    return id;
  }

  const setWindow = (id: string, token: string | undefined, body: unknown) =>
    request('PUT', `/listings/${id}/booking-window`, { token, body });
  const read = (id: string, token?: string) => request('GET', `/listings/${id}`, { token });
  /** A quote for the one night that starts on `checkIn`. */
  const askQuote = (token: string, listingId: string, checkIn: string) =>
    request('POST', '/quotes', { token, body: { listingId, checkIn, checkOut: nextDay(checkIn), guests: 2 } });
  const search = (query: string) => request('GET', `/listings${query}`);

  /** The day after `day`, as `YYYY-MM-DD`. */
  function nextDay(day: string): string {
    return new Date(Date.parse(`${day}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
  }

  describe('the window a listing has', () => {
    it('is no notice and up to 365 days ahead until the host sets it, and anyone who sees the listing reads it', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);

      expect((await read(id)).body.bookingWindow).toEqual(DEFAULT_WINDOW);
      expect((await read(id, await traveller())).body.bookingWindow).toEqual(DEFAULT_WINDOW);
    });

    it('is set together by the host, and answered with the listing', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);

      const reply = await setWindow(id, token, { minNoticeDays: 2, maxAdvanceDays: 90 });
      expect(reply.status).toBe(200);
      expect(reply.body).toMatchObject({
        id,
        status: 'published',
        bookingWindow: { minNoticeDays: 2, maxAdvanceDays: 90 },
      });
      expect((await read(id)).body.bookingWindow).toEqual({ minNoticeDays: 2, maxAdvanceDays: 90 });
      expect((await read(id, await traveller())).body.bookingWindow).toEqual({ minNoticeDays: 2, maxAdvanceDays: 90 });
    });

    it('is replaced whole by a later set', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setWindow(id, token, { minNoticeDays: 5, maxAdvanceDays: 60 });

      await setWindow(id, token, { minNoticeDays: 0, maxAdvanceDays: 30 });
      expect((await read(id)).body.bookingWindow).toEqual({ minNoticeDays: 0, maxAdvanceDays: 30 });
    });

    it('may be set on a draft, which only its host can read', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);

      const reply = await setWindow(id, token, { minNoticeDays: 3, maxAdvanceDays: 200 });
      expect(reply.status).toBe(200);
      expect(reply.body.bookingWindow).toEqual({ minNoticeDays: 3, maxAdvanceDays: 200 });
      expect((await read(id, token)).body.bookingWindow).toEqual({ minNoticeDays: 3, maxAdvanceDays: 200 });
      expect((await read(id)).status).toBe(404);
    });

    it('takes the edges of each range: notice from 0 to 30 days, advance from 1 to 730 days', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);

      for (const window of [
        { minNoticeDays: 0, maxAdvanceDays: 1 },
        { minNoticeDays: 30, maxAdvanceDays: 730 },
        { minNoticeDays: 30, maxAdvanceDays: 30 },
      ]) {
        expect((await setWindow(id, token, window)).status).toBe(200);
        expect((await read(id)).body.bookingWindow).toEqual(window);
      }
    });

    it('refuses a missing or mistyped field with 400', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);

      const bodies: [string, unknown][] = [
        ['no body', undefined],
        ['no minNoticeDays', { maxAdvanceDays: 30 }],
        ['no maxAdvanceDays', { minNoticeDays: 2 }],
        ['a minNoticeDays that is text', { minNoticeDays: '2', maxAdvanceDays: 30 }],
        ['a maxAdvanceDays that is text', { minNoticeDays: 2, maxAdvanceDays: '30' }],
      ];
      for (const [, body] of bodies) {
        expect((await setWindow(id, token, body)).status).toBe(400);
      }
      expect((await read(id)).body.bookingWindow).toEqual(DEFAULT_WINDOW);
    });

    it('refuses a value outside its range, or a notice longer than the advance, with 422', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);

      const bodies: [string, unknown][] = [
        ['a negative notice', { minNoticeDays: -1, maxAdvanceDays: 30 }],
        ['a notice above 30 days', { minNoticeDays: 31, maxAdvanceDays: 730 }],
        ['a notice that is not whole days', { minNoticeDays: 1.5, maxAdvanceDays: 30 }],
        ['an advance of 0 days', { minNoticeDays: 0, maxAdvanceDays: 0 }],
        ['an advance above 730 days', { minNoticeDays: 0, maxAdvanceDays: 731 }],
        ['an advance that is not whole days', { minNoticeDays: 0, maxAdvanceDays: 12.5 }],
        ['a notice longer than the advance', { minNoticeDays: 10, maxAdvanceDays: 5 }],
      ];
      for (const [name, body] of bodies) {
        expect({ name, status: (await setWindow(id, token, body)).status }).toEqual({ name, status: 422 });
      }
      expect((await read(id)).body.bookingWindow).toEqual(DEFAULT_WINDOW);
    });

    it('is set only by its host: no token is 401, another account is 403, and a listing they cannot see is 404', async () => {
      await start();
      const token = await host();
      const published = await publishedId(token);
      const draft = await createdId(token);
      const body = { minNoticeDays: 1, maxAdvanceDays: 90 };

      expect((await setWindow(published, undefined, body)).status).toBe(401);
      expect((await setWindow(published, await traveller(), body)).status).toBe(403);
      expect((await setWindow(published, await host(), body)).status).toBe(403);
      expect((await setWindow(draft, await host(), body)).status).toBe(404);
      expect((await read(published)).body.bookingWindow).toEqual(DEFAULT_WINDOW);
    });

    it('cannot be changed once the listing is archived, and is answered 409', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setWindow(id, token, { minNoticeDays: 4, maxAdvanceDays: 40 });
      expect((await request('POST', `/listings/${id}/archive`, { token })).status).toBe(200);

      const reply = await setWindow(id, token, { minNoticeDays: 0, maxAdvanceDays: 365 });
      expect(reply.status).toBe(409);
      expect((await read(id, token)).body.bookingWindow).toEqual({ minNoticeDays: 4, maxAdvanceDays: 40 });
    });
  });

  describe('quotes', () => {
    it('refuses a stay that starts with less notice than the listing takes', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setWindow(id, token, { minNoticeDays: 2, maxAdvanceDays: 90 });

      expect((await askQuote(await traveller(), id, daysFromToday(0))).status).toBe(422);
      expect((await askQuote(await traveller(), id, daysFromToday(1))).status).toBe(422);
    });

    it('gives a quote for a stay that starts exactly the notice the listing takes', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setWindow(id, token, { minNoticeDays: 2, maxAdvanceDays: 90 });

      expect((await askQuote(await traveller(), id, daysFromToday(2))).status).toBe(201);
    });

    it('refuses a stay that starts further ahead than the listing takes', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setWindow(id, token, { minNoticeDays: 0, maxAdvanceDays: 90 });

      expect((await askQuote(await traveller(), id, daysFromToday(91))).status).toBe(422);
      expect((await askQuote(await traveller(), id, daysFromToday(365))).status).toBe(422);
    });

    it('gives a quote for a stay that starts exactly the advance the listing takes', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setWindow(id, token, { minNoticeDays: 0, maxAdvanceDays: 90 });

      expect((await askQuote(await traveller(), id, daysFromToday(90))).status).toBe(201);
    });

    it('with no window set, takes a stay that starts today, and one up to 365 days ahead, but not further', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      const guest = await traveller();

      expect((await askQuote(guest, id, daysFromToday(0))).status).toBe(201);
      expect((await askQuote(guest, id, daysFromToday(365))).status).toBe(201);
      expect((await askQuote(guest, id, daysFromToday(366))).status).toBe(422);
    });

    it('counts the days to the check-in in UTC, so the window moves with today', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setWindow(id, token, { minNoticeDays: 0, maxAdvanceDays: 1 });
      const guest = await traveller();

      // A stay starting in the day after tomorrow is two days ahead: past the advance of one day.
      expect((await askQuote(guest, id, daysFromToday(2))).status).toBe(422);
      expect((await askQuote(guest, id, daysFromToday(1))).status).toBe(201);
    });
  });

  describe('search', () => {
    it('does not find the listing for a stay that starts with less notice, or further ahead, than it takes', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setWindow(id, token, { minNoticeDays: 2, maxAdvanceDays: 90 });
      const dates = (offset: number) => `checkIn=${daysFromToday(offset)}&checkOut=${nextDay(daysFromToday(offset))}`;

      const found = async (offset: number) => {
        const reply = await search(`?city=Lisbon&${dates(offset)}`);
        expect(reply.status).toBe(200);
        return reply.body.map((listing: { id: string }) => listing.id);
      };
      expect(await found(0)).toEqual([]);
      expect(await found(1)).toEqual([]);
      expect(await found(2)).toEqual([id]);
      expect(await found(90)).toEqual([id]);
      expect(await found(91)).toEqual([]);
    });

    it('finds the listing for a search with no dates, whatever its window', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setWindow(id, token, { minNoticeDays: 30, maxAdvanceDays: 30 });

      const reply = await search('?city=Lisbon');
      expect(reply.body.map((listing: { id: string }) => listing.id)).toEqual([id]);
    });

    it('does not find the listing for a stay that started before today', async () => {
      await start();
      await publishedId(await host());

      const reply = await search(`?city=Lisbon&checkIn=${daysFromToday(-1)}&checkOut=${daysFromToday(0)}`);
      expect(reply.status).toBe(200);
      expect(reply.body).toEqual([]);
    });
  });
});
