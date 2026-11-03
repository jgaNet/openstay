import { testDatabaseUrl } from '../testing/test-database';
import { Application, createApplication } from '../app';
import { DAYS_OF_WEEK, DayOfWeek, dayOfWeekOf } from './arrival-days';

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
/** The names of the days, indexed as `Date.getUTCDay` counts them: Sunday is 0. Written here apart from the code. */
const WEEK_FROM_SUNDAY: DayOfWeek[] = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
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

/** `YYYY-MM-DD` for the first day, at least `after` days from today, that falls on `day`, in UTC. */
function dateOn(day: DayOfWeek, after: number): string {
  for (let days = after; ; days++) {
    const date = dayFromToday(days);
    if (WEEK_FROM_SUNDAY[new Date(`${date}T00:00:00Z`).getUTCDay()] === day) {
      return date;
    }
  }
}

/** The date `nights` after `date`, both written `YYYY-MM-DD`: the check-out of a stay that checks in on `date`. */
function plusDays(date: string, nights: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + nights * DAY_MS).toISOString().slice(0, 10);
}

describe('the day of the week of a date', () => {
  it('is that of the date in UTC, with Monday the first day of the week', () => {
    expect(dayOfWeekOf('2026-11-01')).toBe('sunday');
    expect(dayOfWeekOf('2026-11-02')).toBe('monday');
    expect(dayOfWeekOf('2026-11-07')).toBe('saturday');
    expect(dayOfWeekOf('2026-12-31')).toBe('thursday');
    expect(DAYS_OF_WEEK).toEqual(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']);
  });
});

describe('the arrival days of a listing', () => {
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

  /** A published listing in Lisbon, whose host has set the arrival days `checkInDays` and `checkOutDays`. */
  async function listingWithDays(
    checkInDays: readonly DayOfWeek[],
    checkOutDays: readonly DayOfWeek[],
  ): Promise<string> {
    const id = await listingIn('published');
    const reply = await setDays(id, { checkInDays, checkOutDays });
    expect(reply.status).toBe(200);
    return id;
  }

  const setDays = (id: string, body: unknown, signed: Signed = host) =>
    send('PUT', `/listings/${id}/arrival-days`, body, signed.token);
  /** Whether a quote for a stay from `checkIn` to `checkOut` is given, and the reply. */
  const quote = (id: string, checkIn: string, checkOut: string) =>
    send('POST', '/quotes', { listingId: id, checkIn, checkOut, guests: 1 }, traveller.token);
  /** The ids a search for a stay from `checkIn` to `checkOut` finds in Lisbon. */
  const foundFor = async (checkIn: string, checkOut: string): Promise<string[]> => {
    const query = `city=Lisbon&checkIn=${checkIn}&checkOut=${checkOut}&guests=1`;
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

  describe('the days the host sets', () => {
    it('are every day of the week until the host sets them, and the listing shows all seven, in order', async () => {
      const id = await listingIn('published');
      expect((await send('GET', `/listings/${id}`)).body).toMatchObject({
        arrivalDays: { checkInDays: DAYS_OF_WEEK, checkOutDays: DAYS_OF_WEEK },
      });
    });

    it('are set by the host, who gets the listing back with the new days, and the listing shows them', async () => {
      const id = await listingIn('published');
      const reply = await setDays(id, { checkInDays: ['saturday'], checkOutDays: ['saturday', 'sunday'] });
      expect(reply.status).toBe(200);
      expect(reply.body).toMatchObject({
        id,
        arrivalDays: { checkInDays: ['saturday'], checkOutDays: ['saturday', 'sunday'] },
      });
      expect((await send('GET', `/listings/${id}`)).body).toMatchObject({
        arrivalDays: { checkInDays: ['saturday'], checkOutDays: ['saturday', 'sunday'] },
      });
    });

    it('are kept in the order of the week, whatever the order sent', async () => {
      const id = await listingIn('draft');
      const reply = await setDays(id, {
        checkInDays: ['sunday', 'friday', 'monday'],
        checkOutDays: ['saturday', 'tuesday'],
      });
      expect(reply.body).toMatchObject({
        arrivalDays: { checkInDays: ['monday', 'friday', 'sunday'], checkOutDays: ['tuesday', 'saturday'] },
      });
    });

    it('replace the days set before, both lists at once', async () => {
      const id = await listingIn('draft');
      await setDays(id, { checkInDays: ['monday'], checkOutDays: ['tuesday'] });
      await setDays(id, { checkInDays: DAYS_OF_WEEK, checkOutDays: ['friday'] });
      expect((await send('GET', `/listings/${id}`, undefined, host.token)).body).toMatchObject({
        arrivalDays: { checkInDays: DAYS_OF_WEEK, checkOutDays: ['friday'] },
      });
    });

    it('refuse a day that is not a day of the week, an empty list, or a day named twice, with 422, and change nothing', async () => {
      const id = await listingIn('draft');
      expect((await setDays(id, { checkInDays: ['funday'], checkOutDays: DAYS_OF_WEEK })).status).toBe(422);
      expect((await setDays(id, { checkInDays: DAYS_OF_WEEK, checkOutDays: ['Saturday'] })).status).toBe(422);
      expect((await setDays(id, { checkInDays: [], checkOutDays: DAYS_OF_WEEK })).status).toBe(422);
      expect((await setDays(id, { checkInDays: DAYS_OF_WEEK, checkOutDays: [] })).status).toBe(422);
      expect((await setDays(id, { checkInDays: ['monday', 'monday'], checkOutDays: DAYS_OF_WEEK })).status).toBe(422);
      expect((await send('GET', `/listings/${id}`, undefined, host.token)).body).toMatchObject({
        arrivalDays: { checkInDays: DAYS_OF_WEEK, checkOutDays: DAYS_OF_WEEK },
      });
    });

    it('refuse a body that is not an object, a list missing or not a list, or a day not a string, with 400, and change nothing', async () => {
      const id = await listingIn('draft');
      expect((await setDays(id, ['monday'])).status).toBe(400);
      expect((await setDays(id, { checkInDays: ['monday'] })).status).toBe(400);
      expect((await setDays(id, { checkInDays: 'monday', checkOutDays: DAYS_OF_WEEK })).status).toBe(400);
      expect((await setDays(id, { checkInDays: [1], checkOutDays: DAYS_OF_WEEK })).status).toBe(400);
      expect((await send('GET', `/listings/${id}`, undefined, host.token)).body).toMatchObject({
        arrivalDays: { checkInDays: DAYS_OF_WEEK, checkOutDays: DAYS_OF_WEEK },
      });
    });

    it('let only the host of the listing set them, and refuse an archived listing with 409', async () => {
      const published = await listingIn('published');
      const days = { checkInDays: ['monday'], checkOutDays: ['monday'] };
      expect((await setDays(published, days, otherHost)).status).toBe(403);
      expect((await send('PUT', `/listings/${published}/arrival-days`, days)).status).toBe(401);
      expect((await setDays('no-such-listing', days)).status).toBe(404);

      const archived = await listingIn('archived');
      expect((await setDays(archived, days)).status).toBe(409);
    });
  });

  describe('quotes', () => {
    it('are refused for a check-in on a day the listing does not allow, and name the days it takes', async () => {
      const id = await listingWithDays(['saturday'], DAYS_OF_WEEK);
      const friday = dateOn('friday', 1);
      const reply = await quote(id, friday, plusDays(friday, 1));
      expect(reply.status).toBe(422);
      expect(reply.body.error).toContain('saturday');
    });

    it('are refused for a check-out on a day the listing does not allow, and name the days it takes', async () => {
      const id = await listingWithDays(DAYS_OF_WEEK, ['monday']);
      const saturday = dateOn('saturday', 1);
      const reply = await quote(id, saturday, plusDays(saturday, 1));
      expect(reply.status).toBe(422);
      expect(reply.body.error).toContain('monday');
    });

    it('are given for a stay whose check-in and check-out both fall on days the listing allows', async () => {
      const id = await listingWithDays(['saturday'], ['sunday']);
      const saturday = dateOn('saturday', 1);
      expect((await quote(id, saturday, plusDays(saturday, 1))).status).toBe(201);
    });

    it('are given for every day of the week until the host sets the days', async () => {
      const id = await listingIn('published');
      const friday = dateOn('friday', 1);
      expect((await quote(id, friday, plusDays(friday, 1))).status).toBe(201);
    });
  });

  describe('search', () => {
    it('leaves out a listing for a stay whose check-in or check-out falls on a day it does not allow', async () => {
      const id = await listingWithDays(['saturday'], ['monday']);
      const friday = dateOn('friday', 1);
      const saturday = dateOn('saturday', 1);
      expect(await foundFor(friday, plusDays(friday, 1))).not.toContain(id);
      expect(await foundFor(saturday, plusDays(saturday, 1))).not.toContain(id);
      expect(await foundFor(saturday, plusDays(saturday, 2))).toContain(id);
    });

    it('is not applied to a search without a stay, which finds the listing whatever its days', async () => {
      const id = await listingWithDays(['saturday'], ['saturday']);
      const friday = dateOn('friday', 1);
      expect(await foundFor(friday, plusDays(friday, 1))).not.toContain(id);
      const bare = await send('GET', '/listings?city=Lisbon');
      expect(bare.body.map((listing: { id: string }) => listing.id)).toContain(id);
    });
  });
});
