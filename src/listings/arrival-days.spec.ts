import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Application, createApplication } from '../app';
import { dayOf } from '../dates';
import { weekdayOf } from './arrival-days';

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

const EVERY_DAY = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const UNDECLARED = { checkInDays: EVERY_DAY, checkOutDays: EVERY_DAY };
const SATURDAYS = { checkInDays: ['saturday'], checkOutDays: ['saturday'] };
const WEEKDAYS_AND_SUNDAY = { checkInDays: ['tuesday', 'friday', 'sunday'], checkOutDays: ['monday', 'saturday'] };

const DAY_MS = 86_400_000;
/** The weekday names in the order `Date.prototype.getUTCDay` numbers them, Sunday first. */
const SUNDAY_FIRST = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** The first date at least `from` days ahead of today that falls on `weekday`, as `YYYY-MM-DD`, in UTC. */
function nextOn(weekday: string, from = 1): string {
  for (let offset = from; offset < from + 7; offset++) {
    const at = new Date(Date.now() + offset * DAY_MS);
    if (SUNDAY_FIRST[at.getUTCDay()] === weekday) {
      return at.toISOString().slice(0, 10);
    }
  }
  throw new Error(`no ${weekday} in a week`);
}

/** The date `days` days after `date`, as `YYYY-MM-DD`, in UTC. */
function after(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

describe('the arrival days of a listing', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-arrival-days-'));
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
    const email = `arrival${++accountCount}@example.com`;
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

  async function publishedListing(token: string): Promise<string> {
    const id = await createdListing(token);
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    return id;
  }

  const setDays = (token: string | undefined, id: string, days: unknown) =>
    request('PUT', `/listings/${id}/arrival-days`, { token, body: days });

  /** A quote for two guests on the listing, for one stay. Returns the reply. */
  const quoteStay = (token: string, listing: string, checkIn: string, checkOut: string) =>
    request('POST', '/quotes', { token, body: { listingId: listing, checkIn, checkOut, guests: 2 } });

  describe('reading and setting them', () => {
    it('allow every day, both ways, until the host sets them, and anyone who sees the listing reads them', async () => {
      await start();
      const token = await host();
      const id = await publishedListing(token);
      expect((await request('GET', `/listings/${id}`, { token })).body.arrivalDays).toEqual(UNDECLARED);
      expect((await request('GET', `/listings/${id}`, { token: await traveller() })).body.arrivalDays).toEqual(
        UNDECLARED,
      );
    });

    it('are set as a whole, answered as the listing, and read back', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      const set = await setDays(token, id, SATURDAYS);
      expect(set.status).toBe(200);
      expect(set.body).toMatchObject({ id, arrivalDays: SATURDAYS });
      expect((await request('GET', `/listings/${id}`, { token })).body.arrivalDays).toEqual(SATURDAYS);
    });

    it('are answered in the order monday to sunday, whatever order the host gave them in', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      const set = await setDays(token, id, {
        checkInDays: ['sunday', 'friday', 'tuesday'],
        checkOutDays: ['saturday', 'monday'],
      });
      expect(set.body.arrivalDays).toEqual(WEEKDAYS_AND_SUNDAY);
      expect((await request('GET', `/listings/${id}`, { token })).body.arrivalDays).toEqual(WEEKDAYS_AND_SUNDAY);
    });

    it('keep a day named twice once', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      const set = await setDays(token, id, { checkInDays: ['friday', 'friday'], checkOutDays: ['sunday'] });
      expect(set.status).toBe(200);
      expect(set.body.arrivalDays).toEqual({ checkInDays: ['friday'], checkOutDays: ['sunday'] });
    });

    it('are replaced whole when set again', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      await setDays(token, id, SATURDAYS);
      const replaced = await setDays(token, id, WEEKDAYS_AND_SUNDAY);
      expect(replaced.body.arrivalDays).toEqual(WEEKDAYS_AND_SUNDAY);
      expect((await request('GET', `/listings/${id}`, { token })).body.arrivalDays).toEqual(WEEKDAYS_AND_SUNDAY);
    });

    it('may be set on a draft, which only its host reads', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      expect((await setDays(token, id, SATURDAYS)).status).toBe(200);
      expect((await request('GET', `/listings/${id}`, { token })).body.arrivalDays).toEqual(SATURDAYS);
      expect((await request('GET', `/listings/${id}`, { token: await traveller() })).status).toBe(404);
    });

    it('are not changed by an edit of the listing’s description', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      await setDays(token, id, SATURDAYS);
      await request('PUT', `/listings/${id}`, { token, body: { ...DESCRIPTION, title: 'Renamed' } });
      expect((await request('GET', `/listings/${id}`, { token })).body.arrivalDays).toEqual(SATURDAYS);
    });
  });

  describe('when they are refused', () => {
    it.each(['Saturday', 'funday', 'sat', '', 'weekend'])('refuses the day %p with 422', async day => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      expect((await setDays(token, id, { checkInDays: [day], checkOutDays: EVERY_DAY })).status).toBe(422);
      expect((await setDays(token, id, { checkInDays: EVERY_DAY, checkOutDays: [day] })).status).toBe(422);
    });

    it('refuses an empty list with 422, for either direction', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      expect((await setDays(token, id, { checkInDays: [], checkOutDays: EVERY_DAY })).status).toBe(422);
      expect((await setDays(token, id, { checkInDays: EVERY_DAY, checkOutDays: [] })).status).toBe(422);
    });

    it('refuses a missing field, a field that is not a list, or a list with a non-string, with 400', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      expect((await setDays(token, id, { checkInDays: EVERY_DAY })).status).toBe(400);
      expect((await setDays(token, id, { checkOutDays: EVERY_DAY })).status).toBe(400);
      expect((await setDays(token, id, { checkInDays: 'saturday', checkOutDays: EVERY_DAY })).status).toBe(400);
      expect((await setDays(token, id, { checkInDays: [6], checkOutDays: EVERY_DAY })).status).toBe(400);
      expect((await setDays(token, id, ['saturday'])).status).toBe(400);
    });

    it('refuses a declaration without changing the days the listing had', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      await setDays(token, id, WEEKDAYS_AND_SUNDAY);
      expect((await setDays(token, id, { checkInDays: ['saturday'], checkOutDays: ['funday'] })).status).toBe(422);
      expect((await request('GET', `/listings/${id}`, { token })).body.arrivalDays).toEqual(WEEKDAYS_AND_SUNDAY);
    });

    it('refuses without a signed-in account with 401', async () => {
      await start();
      const id = await createdListing(await host());
      expect((await setDays(undefined, id, SATURDAYS)).status).toBe(401);
    });

    it('is set by its host only: another host or a traveller is refused with 403', async () => {
      await start();
      const id = await publishedListing(await host());
      expect((await setDays(await host(), id, SATURDAYS)).status).toBe(403);
      expect((await setDays(await traveller(), id, SATURDAYS)).status).toBe(403);
    });

    it('treats a listing the caller cannot see as absent: 404, for a draft of another host', async () => {
      await start();
      const id = await createdListing(await host());
      expect((await setDays(await host(), id, SATURDAYS)).status).toBe(404);
    });

    it('changes no more once the listing is archived: 409, and the days it had stay', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      await setDays(token, id, WEEKDAYS_AND_SUNDAY);
      await request('POST', `/listings/${id}/archive`, { token });
      expect((await setDays(token, id, SATURDAYS)).status).toBe(409);
      expect((await request('GET', `/listings/${id}`, { token })).body.arrivalDays).toEqual(WEEKDAYS_AND_SUNDAY);
    });
  });

  describe('quotes', () => {
    it('gives a quote for a stay that starts and ends on the days the listing allows', async () => {
      await start();
      const token = await traveller();
      const id = await publishedListing(await host());
      const checkIn = nextOn('saturday');
      await setDays(await host(), id, SATURDAYS);
      expect((await quoteStay(token, id, checkIn, after(checkIn, 7))).status).toBe(201);
    });

    it('refuses a stay that starts on a day the listing does not allow, with 422', async () => {
      await start();
      const hostToken = await host();
      const token = await traveller();
      const id = await publishedListing(hostToken);
      await setDays(hostToken, id, { checkInDays: ['saturday'], checkOutDays: EVERY_DAY });
      const checkIn = nextOn('sunday');
      expect((await quoteStay(token, id, checkIn, after(checkIn, 1))).status).toBe(422);
    });

    it('refuses a stay that ends on a day the listing does not allow, with 422', async () => {
      await start();
      const hostToken = await host();
      const token = await traveller();
      const id = await publishedListing(hostToken);
      await setDays(hostToken, id, { checkInDays: EVERY_DAY, checkOutDays: ['saturday'] });
      const checkIn = nextOn('friday');
      expect((await quoteStay(token, id, checkIn, after(checkIn, 2))).status).toBe(422);
      expect((await quoteStay(token, id, checkIn, after(checkIn, 1))).status).toBe(201);
    });

    it('refuses a stay that ends on a day the listing does not allow, and takes the next day it does', async () => {
      await start();
      const hostToken = await host();
      const token = await traveller();
      const id = await publishedListing(hostToken);
      await setDays(hostToken, id, { checkInDays: ['saturday'], checkOutDays: ['monday'] });
      const checkIn = nextOn('saturday');
      expect((await quoteStay(token, id, checkIn, after(checkIn, 1))).status).toBe(422);
      expect((await quoteStay(token, id, checkIn, after(checkIn, 2))).status).toBe(201);
    });

    it('a quote given before the days changed is still booked as it was given', async () => {
      await start();
      const hostToken = await host();
      const token = await traveller();
      const id = await publishedListing(hostToken);
      const checkIn = nextOn('sunday');
      const quote = await quoteStay(token, id, checkIn, after(checkIn, 1));
      expect(quote.status).toBe(201);

      await setDays(hostToken, id, SATURDAYS);
      const booked = await request('POST', '/bookings', { token, body: { quoteId: quote.body.id } });
      expect(booked.status).toBe(201);
    });
  });

  describe('search', () => {
    it('finds the listing for a stay that starts and ends on the days it allows', async () => {
      await start();
      const hostToken = await host();
      const id = await publishedListing(hostToken);
      await setDays(hostToken, id, SATURDAYS);
      const checkIn = nextOn('saturday');
      const reply = await request('GET', `/listings?city=Lisbon&checkIn=${checkIn}&checkOut=${after(checkIn, 7)}`);
      expect(reply.body.map((listing: { id: string }) => listing.id)).toEqual([id]);
    });

    it('does not find the listing for a stay that starts on another day', async () => {
      await start();
      const hostToken = await host();
      const id = await publishedListing(hostToken);
      await setDays(hostToken, id, SATURDAYS);
      const checkIn = nextOn('sunday');
      const reply = await request('GET', `/listings?city=Lisbon&checkIn=${checkIn}&checkOut=${after(checkIn, 6)}`);
      expect(reply.body).toEqual([]);
    });

    it('does not find the listing for a stay that ends on another day', async () => {
      await start();
      const hostToken = await host();
      const id = await publishedListing(hostToken);
      await setDays(hostToken, id, SATURDAYS);
      const checkIn = nextOn('saturday');
      const reply = await request('GET', `/listings?city=Lisbon&checkIn=${checkIn}&checkOut=${after(checkIn, 1)}`);
      expect(reply.body).toEqual([]);
    });

    it('finds the listing for a search with no dates, whatever its days', async () => {
      await start();
      const hostToken = await host();
      const id = await publishedListing(hostToken);
      await setDays(hostToken, id, SATURDAYS);
      const reply = await request('GET', '/listings?city=Lisbon');
      expect(reply.body.map((listing: { id: string }) => listing.id)).toEqual([id]);
    });
  });

  describe('the weekday of a date', () => {
    it.each([
      ['1970-01-01', 'thursday'],
      ['1969-12-31', 'wednesday'],
      ['2000-02-29', 'tuesday'],
      ['2026-11-01', 'sunday'],
      ['2026-11-02', 'monday'],
    ])('is the weekday of %s in UTC: %s', (date, weekday) => {
      expect(weekdayOf(dayOf(date)!)).toBe(weekday);
    });
  });
});
