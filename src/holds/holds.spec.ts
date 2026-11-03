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

const pastOneSecond = () => new Promise(resolve => setTimeout(resolve, 1100));

describe('holds', () => {
  let app: Application;
  let host: Signed;
  let traveller: Signed;
  let otherTraveller: Signed;
  let thirdTraveller: Signed;

  async function start(options: { holdTtlSeconds?: number } = {}): Promise<Application> {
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

  /** A published listing of the host's. */
  async function publishedListing(title = description.title): Promise<string> {
    const id = (await send('POST', '/listings', { ...description, title }, host.token)).body.id;
    await send('POST', `/listings/${id}/publish`, undefined, host.token);
    return id;
  }

  /** A stay from `daysAhead` days from today, for `nights` nights. */
  const stay = (daysAhead: number, nights = 2) => ({
    checkIn: dayFromToday(daysAhead),
    checkOut: dayFromToday(daysAhead + nights),
  });

  const hold = (listingId: string, days: { checkIn: string; checkOut: string }, token = traveller.token, guests = 1) =>
    send('POST', '/holds', { listingId, ...days, guests }, token);
  const mine = (token = traveller.token) => send('GET', '/holds/mine', undefined, token);
  const release = (id: string, token = traveller.token) => send('POST', `/holds/${id}/release`, undefined, token);
  const quote = (listingId: string, days: { checkIn: string; checkOut: string }, token = traveller.token) =>
    send('POST', '/quotes', { listingId, ...days, guests: 1 }, token);
  const book = (quoteId: string, token = traveller.token) => send('POST', '/bookings', { quoteId }, token);
  const calendar = (listingId: string, days: { checkIn: string; checkOut: string }, token?: string) =>
    send('GET', `/listings/${listingId}/calendar?from=${days.checkIn}&to=${days.checkOut}`, undefined, token);

  beforeEach(async () => {
    app = await start();
    host = await signIn('host@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
    otherTraveller = await signIn('someone@example.com', ['traveller']);
    thirdTraveller = await signIn('third@example.com', ['traveller']);
  });

  afterEach(async () => {
    await app.stop();
  });

  describe('making a hold', () => {
    it('answers the id of the hold, and lists it with its nights, guests and expiry', async () => {
      const listingId = await publishedListing();
      const days = stay(10, 3);
      const before = Date.now();
      const made = await hold(listingId, days, traveller.token, 2);
      expect(made.status).toBe(201);
      expect(made.body).toEqual({ id: expect.any(String) });

      const listed = await mine();
      expect(listed.status).toBe(200);
      expect(listed.body).toEqual([
        {
          id: made.body.id,
          listingId,
          checkIn: days.checkIn,
          checkOut: days.checkOut,
          guests: 2,
          expiresAt: expect.any(String),
        },
      ]);
      // Held for 900 seconds when HOLD_TTL_SECONDS is not set.
      const expiresAt = Date.parse(listed.body[0].expiresAt);
      expect(expiresAt).toBeGreaterThanOrEqual(before + 900 * 1000);
      expect(expiresAt).toBeLessThanOrEqual(Date.now() + 900 * 1000);
    });

    it('lists only the holds of the traveller who asks', async () => {
      const listingId = await publishedListing();
      await hold(listingId, stay(10));
      expect((await mine(otherTraveller.token)).body).toEqual([]);
    });

    it('is refused without a sign-in', async () => {
      const listingId = await publishedListing();
      const anonymous = await send('POST', '/holds', { listingId, ...stay(10), guests: 1 });
      expect(anonymous.status).toBe(401);
      expect((await send('GET', '/holds/mine')).status).toBe(401);
    });

    it('refuses a body of the wrong shape, and a stay that is not a real one', async () => {
      const listingId = await publishedListing();
      const malformed = await send('POST', '/holds', 'nights please', traveller.token);
      expect(malformed.status).toBe(400);
      const notAStay = await send(
        'POST',
        '/holds',
        { listingId, checkIn: '2030-02-30', checkOut: '2030-03-02', guests: 1 },
        traveller.token,
      );
      expect(notAStay.status).toBe(422);
      const noGuests = await send('POST', '/holds', { listingId, ...stay(10), guests: 0 }, traveller.token);
      expect(noGuests.status).toBe(422);
    });

    it('is refused for an unknown or unpublished listing, and for the host of the listing', async () => {
      const draft = (await send('POST', '/listings', description, host.token)).body.id;
      expect((await hold(draft, stay(10))).status).toBe(404);
      expect((await hold('no-such-listing', stay(10))).status).toBe(404);
      const published = await publishedListing();
      expect((await hold(published, stay(10), host.token)).status).toBe(403);
    });

    it('is refused for everything a quote would refuse: too many guests, a stay the listing does not take', async () => {
      const listingId = await publishedListing();
      expect((await hold(listingId, stay(10), traveller.token, 3)).status).toBe(422);
      expect((await hold(listingId, stay(-1))).status).toBe(422);
      expect((await mine()).body).toEqual([]);
    });

    it('is refused for nights already booked', async () => {
      const listingId = await publishedListing();
      const days = stay(10);
      const booked = (await quote(listingId, days, otherTraveller.token)).body.id;
      expect((await book(booked, otherTraveller.token)).status).toBe(201);
      expect((await hold(listingId, days)).status).toBe(409);
    });

    it('is refused for nights the host has blocked', async () => {
      const listingId = await publishedListing();
      const days = stay(10);
      await send('POST', `/listings/${listingId}/block`, { from: days.checkIn, to: days.checkOut }, host.token);
      expect((await hold(listingId, days)).status).toBe(409);
    });

    it('is refused for nights another traveller holds', async () => {
      const listingId = await publishedListing();
      const days = stay(10, 3);
      expect((await hold(listingId, days, otherTraveller.token)).status).toBe(201);
      expect((await hold(listingId, { checkIn: dayFromToday(11), checkOut: dayFromToday(12) })).status).toBe(409);
    });

    it('lets a traveller hold nights that share none of the held ones', async () => {
      const listingId = await publishedListing();
      await hold(listingId, stay(10, 2), otherTraveller.token);
      expect((await hold(listingId, stay(12, 2))).status).toBe(201);
    });

    it('holds at most three stays at a time: a fourth is refused until one of them ends', async () => {
      const listingId = await publishedListing();
      const ids: string[] = [];
      for (const daysAhead of [10, 20, 30]) {
        const made = await hold(listingId, stay(daysAhead));
        expect(made.status).toBe(201);
        ids.push(made.body.id);
      }
      const fourth = await hold(listingId, stay(40));
      expect(fourth.status).toBe(409);
      expect((await mine()).body).toHaveLength(3);

      expect((await release(ids[0])).status).toBe(204);
      expect((await hold(listingId, stay(40))).status).toBe(201);
    });

    it('does not count the holds of another traveller against the limit', async () => {
      const listingId = await publishedListing();
      for (const daysAhead of [10, 20, 30]) {
        await hold(listingId, stay(daysAhead), otherTraveller.token);
      }
      expect((await hold(listingId, stay(40))).status).toBe(201);
    });
  });

  describe('what a hold takes from everyone else', () => {
    it('is not quoted by another traveller, nor booked by one with a quote given before the hold', async () => {
      const listingId = await publishedListing();
      const days = stay(10);
      const earlier = await quote(listingId, days, otherTraveller.token);
      expect(earlier.status).toBe(201);

      await hold(listingId, days);

      expect((await quote(listingId, days, otherTraveller.token)).status).toBe(409);
      expect((await book(earlier.body.id, otherTraveller.token)).status).toBe(409);
    });

    it('is not blocked by the host', async () => {
      const listingId = await publishedListing();
      const days = stay(10);
      await hold(listingId, days);
      const blocked = await send(
        'POST',
        `/listings/${listingId}/block`,
        { from: days.checkIn, to: days.checkOut },
        host.token,
      );
      expect(blocked.status).toBe(409);
      expect(blocked.body).toEqual({ error: 'a held night cannot be blocked' });
    });

    it('is shown as unavailable on the calendar, to anyone who asks', async () => {
      const listingId = await publishedListing();
      const days = stay(10, 2);
      await hold(listingId, days);
      const shown = (await calendar(listingId, days, otherTraveller.token)).body;
      expect(shown.map((day: { available: boolean }) => day.available)).toEqual([false, false]);
      const anonymous = (await calendar(listingId, days)).body;
      expect(anonymous.map((day: { available: boolean }) => day.available)).toEqual([false, false]);
    });

    it('is not found by a search for a stay on the held nights', async () => {
      const listingId = await publishedListing();
      const days = stay(10, 2);
      const search = (checkIn: string, checkOut: string) =>
        send('GET', `/listings?city=Lisbon&checkIn=${checkIn}&checkOut=${checkOut}`);
      expect((await search(days.checkIn, days.checkOut)).body.map((found: { id: string }) => found.id)).toEqual([
        listingId,
      ]);

      await hold(listingId, days, otherTraveller.token);
      expect((await search(days.checkIn, days.checkOut)).body).toEqual([]);
      // A stay on other nights still finds the listing.
      const later = stay(20, 2);
      expect((await search(later.checkIn, later.checkOut)).body.map((found: { id: string }) => found.id)).toEqual([
        listingId,
      ]);
    });

    it('is not taken by a booking of the traveller moving onto it', async () => {
      const listingId = await publishedListing();
      const ours = stay(10, 2);
      const booked = (await quote(listingId, ours, traveller.token)).body.id;
      const { id: bookingId } = (await book(booked, traveller.token)).body;

      const held = stay(20, 2);
      await hold(listingId, held, otherTraveller.token);
      const moved = await send('POST', `/bookings/${bookingId}/change-dates`, held, traveller.token);
      expect(moved.status).toBe(409);
    });
  });

  describe('what the holder may do with their own hold', () => {
    it('quotes and books the nights they hold, and the hold is used up', async () => {
      const listingId = await publishedListing();
      const days = stay(10, 2);
      const made = await hold(listingId, days);

      const asked = await quote(listingId, days);
      expect(asked.status).toBe(201);
      const booked = await book(asked.body.id);
      expect(booked.status).toBe(201);

      expect((await mine()).body).toEqual([]);
      expect((await release(made.body.id)).status).toBe(404);
    });

    it('is shown the nights as unavailable on the calendar, as everyone else is', async () => {
      const listingId = await publishedListing();
      const days = stay(10, 2);
      await hold(listingId, days);
      const shown = (await calendar(listingId, days, traveller.token)).body;
      expect(shown.map((day: { available: boolean }) => day.available)).toEqual([false, false]);
    });

    it('may hold the same nights again: its own holds take no nights from it', async () => {
      const listingId = await publishedListing();
      const days = stay(10, 2);
      await hold(listingId, days);
      expect((await hold(listingId, days)).status).toBe(201);
      expect((await mine()).body).toHaveLength(2);
    });

    it('books a stay that shares a night with its hold, and the hold ends; a hold on other nights runs on', async () => {
      const listingId = await publishedListing();
      const held = stay(10, 2);
      const elsewhere = stay(20, 2);
      await hold(listingId, held);
      await hold(listingId, elsewhere);

      const sharing = await quote(listingId, { checkIn: dayFromToday(11), checkOut: dayFromToday(13) });
      expect(sharing.status).toBe(201);
      expect((await book(sharing.body.id)).status).toBe(201);

      const left = (await mine()).body;
      expect(left).toHaveLength(1);
      expect(left[0]).toMatchObject({ checkIn: elsewhere.checkIn, checkOut: elsewhere.checkOut });
    });

    it('moves a booking onto its held nights, and the hold ends', async () => {
      const listingId = await publishedListing();
      const booked = (await quote(listingId, stay(5, 2))).body.id;
      const { id: bookingId } = (await book(booked)).body;

      const held = stay(20, 2);
      await hold(listingId, held);
      const moved = await send('POST', `/bookings/${bookingId}/change-dates`, held, traveller.token);
      expect(moved.status).toBe(200);
      expect((await mine()).body).toEqual([]);
    });
  });

  describe('releasing a hold', () => {
    it('frees its nights at once', async () => {
      const listingId = await publishedListing();
      const days = stay(10, 2);
      const made = await hold(listingId, days, otherTraveller.token);
      expect((await quote(listingId, days, thirdTraveller.token)).status).toBe(409);

      expect((await release(made.body.id, otherTraveller.token)).status).toBe(204);
      expect((await quote(listingId, days, thirdTraveller.token)).status).toBe(201);
      expect((await mine(otherTraveller.token)).body).toEqual([]);
    });

    it("is refused for a hold that is not the traveller's, and leaves it running", async () => {
      const listingId = await publishedListing();
      const made = await hold(listingId, stay(10));
      expect((await release(made.body.id, otherTraveller.token)).status).toBe(404);
      expect((await mine()).body).toHaveLength(1);
    });

    it('is refused once the hold has ended, and for an unknown hold', async () => {
      const listingId = await publishedListing();
      const made = await hold(listingId, stay(10));
      expect((await release(made.body.id)).status).toBe(204);
      expect((await release(made.body.id)).status).toBe(404);
      expect((await release('no-such-hold')).status).toBe(404);
    });

    it('is refused without a sign-in', async () => {
      const listingId = await publishedListing();
      const made = await hold(listingId, stay(10));
      expect((await send('POST', `/holds/${made.body.id}/release`)).status).toBe(401);
      expect((await mine()).body).toHaveLength(1);
    });
  });

  describe('when a hold runs out', () => {
    it('ends when its time has passed: its nights are free again and it is no longer listed', async () => {
      await app.stop();
      app = await start({ holdTtlSeconds: 1 });
      host = await signIn('host@example.com', ['host']);
      traveller = await signIn('traveller@example.com', ['traveller']);
      otherTraveller = await signIn('someone@example.com', ['traveller']);

      const listingId = await publishedListing();
      const days = stay(10, 2);
      expect((await hold(listingId, days)).status).toBe(201);
      expect((await quote(listingId, days, otherTraveller.token)).status).toBe(409);

      await pastOneSecond();
      expect((await mine()).body).toEqual([]);
      expect((await quote(listingId, days, otherTraveller.token)).status).toBe(201);
    });
  });

  describe('configuration', () => {
    it('refuses to start with a HOLD_TTL_SECONDS that is not a whole number of seconds, at least 1', async () => {
      await expect(createApplication({ databaseUrl: await testDatabaseUrl(), holdTtlSeconds: 0 })).rejects.toThrow(
        'HOLD_TTL_SECONDS',
      );
      await expect(createApplication({ databaseUrl: await testDatabaseUrl(), holdTtlSeconds: 1.5 })).rejects.toThrow(
        'HOLD_TTL_SECONDS',
      );
      await expect(createApplication({ databaseUrl: await testDatabaseUrl(), holdTtlSeconds: NaN })).rejects.toThrow(
        'HOLD_TTL_SECONDS',
      );
    });
  });
});
