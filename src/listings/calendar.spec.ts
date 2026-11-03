import { testDatabaseUrl } from '../testing/test-database';
import { Application, createApplication } from '../app';
import { daysBetween } from '../listings/dates';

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

/**
 * The day `date` (a 2026-07 date written here) moved to the same distance from today, in UTC. A search's stay must start
 * within a listing's booking window, which counts from today, so these dates are kept ahead of today.
 */
const soon = (date: string): string =>
  new Date(Date.now() + (10 + daysBetween('2026-07-01', date)) * DAY_MS).toISOString().slice(0, 10);
const description = {
  title: 'Sunny loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

describe('the host calendar', () => {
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

  const block = (id: string, from: unknown, to: unknown, signed: Signed = host) =>
    send('POST', `/listings/${id}/block`, { from, to }, signed.token);
  const unblock = (id: string, from: unknown, to: unknown, signed: Signed = host) =>
    send('POST', `/listings/${id}/unblock`, { from, to }, signed.token);
  const setLimits = (id: string, body: unknown, signed: Signed = host) =>
    send('PUT', `/listings/${id}/stay-limits`, body, signed.token);
  const calendar = (id: string, from: string, to: string, token?: string) =>
    send('GET', `/listings/${id}/calendar?from=${from}&to=${to}`, undefined, token);
  /** The dates of a calendar answer that are available, in order. */
  const availableDates = (days: { date: string; available: boolean }[]) =>
    days.filter(day => day.available).map(day => day.date);
  /** The ids a search for `query` finds. */
  const found = async (query: string): Promise<string[]> =>
    (await send('GET', `/listings${query}`)).body.map((listing: { id: string }) => listing.id);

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

  describe('blocking nights', () => {
    it('blocks the nights from `from` up to the night before `to`, and nobody can book them', async () => {
      const id = await listingIn('published');
      expect((await block(id, '2026-07-01', '2026-07-04')).status).toBe(204);

      const days = (await calendar(id, '2026-06-30', '2026-07-05')).body;
      expect(days).toEqual([
        { date: '2026-06-30', available: true },
        { date: '2026-07-01', available: false },
        { date: '2026-07-02', available: false },
        { date: '2026-07-03', available: false },
        { date: '2026-07-04', available: true },
      ]);
    });

    it('blocks a single night when `to` is the day after `from`', async () => {
      const id = await listingIn('published');
      expect((await block(id, '2026-07-01', '2026-07-02')).status).toBe(204);
      expect(availableDates((await calendar(id, '2026-07-01', '2026-07-03')).body)).toEqual(['2026-07-02']);
    });

    it('keeps a night blocked when it is blocked again', async () => {
      const id = await listingIn('published');
      await block(id, '2026-07-01', '2026-07-03');
      expect((await block(id, '2026-07-02', '2026-07-05')).status).toBe(204);
      expect(availableDates((await calendar(id, '2026-07-01', '2026-07-06')).body)).toEqual(['2026-07-05']);
    });

    it('blocks nothing in another listing', async () => {
      const blocked = await listingIn('published');
      const other = await listingIn('published');
      await block(blocked, '2026-07-01', '2026-07-03');
      expect(availableDates((await calendar(other, '2026-07-01', '2026-07-03')).body)).toEqual([
        '2026-07-01',
        '2026-07-02',
      ]);
    });

    it('accepts a range of 1 to 365 nights and refuses one with no night or more than 365', async () => {
      const id = await listingIn('published');
      expect((await block(id, '2026-07-01', '2026-07-02')).status).toBe(204);
      expect((await block(id, '2026-01-01', '2027-01-01')).status).toBe(204);
      expect((await block(id, '2026-07-01', '2026-07-01')).status).toBe(422);
      expect((await block(id, '2026-07-02', '2026-07-01')).status).toBe(422);
      expect((await block(id, '2026-01-01', '2027-01-02')).status).toBe(422);
    });

    it('refuses a date that is not a real calendar date written YYYY-MM-DD with 422', async () => {
      const id = await listingIn('published');
      expect((await block(id, '2026-02-30', '2026-03-02')).status).toBe(422);
      expect((await block(id, '2026-07-01', '07/04/2026')).status).toBe(422);
    });

    it('refuses a missing date, or one that is not a string, with 400', async () => {
      const id = await listingIn('published');
      expect((await block(id, undefined, '2026-07-04')).status).toBe(400);
      expect((await block(id, '2026-07-01', 20260704)).status).toBe(400);
      expect((await send('POST', `/listings/${id}/block`, ['not', 'an', 'object'], host.token)).status).toBe(400);
    });

    it('lets only the host block: a stranger sees a draft as absent and a published one as not theirs', async () => {
      const draft = await listingIn('draft');
      const published = await listingIn('published');
      expect((await block(draft, '2026-07-01', '2026-07-02', otherHost)).status).toBe(404);
      expect((await block(published, '2026-07-01', '2026-07-02', otherHost)).status).toBe(403);
      expect((await block(published, '2026-07-01', '2026-07-02', traveller)).status).toBe(403);
    });

    it('refuses a block with no token with 401, and for a listing that does not exist with 404', async () => {
      const id = await listingIn('published');
      expect((await send('POST', `/listings/${id}/block`, { from: '2026-07-01', to: '2026-07-02' })).status).toBe(401);
      expect((await block('no-such-listing', '2026-07-01', '2026-07-02')).status).toBe(404);
    });

    it('refuses to block an archived listing with 409, and changes nothing', async () => {
      const id = await listingIn('archived');
      expect((await block(id, '2026-07-01', '2026-07-02')).status).toBe(409);
      expect(availableDates((await calendar(id, '2026-07-01', '2026-07-02', host.token)).body)).toEqual(['2026-07-01']);
    });
  });

  describe('freeing nights', () => {
    it('frees the blocked nights of the range and leaves the other blocked nights blocked', async () => {
      const id = await listingIn('published');
      await block(id, '2026-07-01', '2026-07-06');
      expect((await unblock(id, '2026-07-02', '2026-07-04')).status).toBe(204);

      expect(availableDates((await calendar(id, '2026-07-01', '2026-07-06')).body)).toEqual([
        '2026-07-02',
        '2026-07-03',
      ]);
    });

    it('changes nothing when the night freed is not blocked', async () => {
      const id = await listingIn('published');
      await block(id, '2026-07-05', '2026-07-06');
      const before = (await calendar(id, '2026-07-01', '2026-07-07')).body;
      expect((await unblock(id, '2026-07-01', '2026-07-04')).status).toBe(204);
      expect((await calendar(id, '2026-07-01', '2026-07-07')).body).toEqual(before);
    });

    it('takes the same range as blocking: 1 to 365 nights', async () => {
      const id = await listingIn('published');
      expect((await unblock(id, '2026-07-01', '2026-07-01')).status).toBe(422);
      expect((await unblock(id, '2026-01-01', '2027-01-02')).status).toBe(422);
      expect((await unblock(id, '2026-01-01', '2027-01-01')).status).toBe(204);
    });

    it('lets only the host free nights, and refuses an archived listing with 409', async () => {
      const published = await listingIn('published');
      await block(published, '2026-07-01', '2026-07-02');
      expect((await unblock(published, '2026-07-01', '2026-07-02', otherHost)).status).toBe(403);
      expect((await unblock(published, '2026-07-01', '2026-07-02', traveller)).status).toBe(403);
      expect(
        (await send('POST', `/listings/${published}/unblock`, { from: '2026-07-01', to: '2026-07-02' })).status,
      ).toBe(401);

      const archived = await listingIn('archived');
      expect((await unblock(archived, '2026-07-01', '2026-07-02')).status).toBe(409);
    });
  });

  describe('the length of a stay', () => {
    it('is 1 to 365 nights until the host sets it, and the listing shows it', async () => {
      const id = await listingIn('published');
      expect((await send('GET', `/listings/${id}`)).body).toMatchObject({ minNights: 1, maxNights: 365 });
    });

    it('is set by the host, who gets the listing back with the new limits', async () => {
      const id = await listingIn('published');
      const reply = await setLimits(id, { minNights: 2, maxNights: 14 });
      expect(reply.status).toBe(200);
      expect(reply.body).toMatchObject({ id, minNights: 2, maxNights: 14, status: 'published' });
      expect((await send('GET', `/listings/${id}`)).body).toMatchObject({ minNights: 2, maxNights: 14 });
    });

    it('accepts a shortest and a longest stay anywhere from 1 to 365, the same when equal', async () => {
      const id = await listingIn('draft');
      expect((await setLimits(id, { minNights: 1, maxNights: 1 })).status).toBe(200);
      expect((await setLimits(id, { minNights: 365, maxNights: 365 })).status).toBe(200);
      expect((await setLimits(id, { minNights: 1, maxNights: 365 })).status).toBe(200);
    });

    it('refuses a limit below 1 or above 365, a fraction, and a shortest above the longest, with 422', async () => {
      const id = await listingIn('draft');
      expect((await setLimits(id, { minNights: 0, maxNights: 10 })).status).toBe(422);
      expect((await setLimits(id, { minNights: 1, maxNights: 366 })).status).toBe(422);
      expect((await setLimits(id, { minNights: 1.5, maxNights: 10 })).status).toBe(422);
      expect((await setLimits(id, { minNights: 5, maxNights: 4 })).status).toBe(422);
    });

    it('refuses a body with a limit missing or not a number with 400, and changes nothing', async () => {
      const id = await listingIn('draft');
      expect((await setLimits(id, { minNights: 2 })).status).toBe(400);
      expect((await setLimits(id, { minNights: '2', maxNights: 10 })).status).toBe(400);
      expect((await setLimits(id, ['2', '10'])).status).toBe(400);
      expect((await send('GET', `/listings/${id}`, undefined, host.token)).body).toMatchObject({
        minNights: 1,
        maxNights: 365,
      });
    });

    it('lets only the host set the limits, and refuses an archived listing with 409', async () => {
      const published = await listingIn('published');
      expect((await setLimits(published, { minNights: 2, maxNights: 3 }, otherHost)).status).toBe(403);
      expect((await send('PUT', `/listings/${published}/stay-limits`, { minNights: 2, maxNights: 3 })).status).toBe(
        401,
      );
      expect((await setLimits('no-such-listing', { minNights: 2, maxNights: 3 })).status).toBe(404);

      const archived = await listingIn('archived');
      expect((await setLimits(archived, { minNights: 2, maxNights: 3 })).status).toBe(409);
    });
  });

  describe('the calendar', () => {
    it('gives one day per night from `from` up to the night before `to`, in date order', async () => {
      const id = await listingIn('published');
      const days = (await calendar(id, '2026-02-27', '2026-03-02')).body;
      expect(days.map((day: { date: string }) => day.date)).toEqual(['2026-02-27', '2026-02-28', '2026-03-01']);
      expect(days.every((day: { available: boolean }) => day.available === true)).toBe(true);
    });

    it('is readable by anyone for a published listing, signed in or not', async () => {
      const id = await listingIn('published');
      await block(id, '2026-07-01', '2026-07-02');
      const expected = [
        { date: '2026-07-01', available: false },
        { date: '2026-07-02', available: true },
      ];
      expect(await calendar(id, '2026-07-01', '2026-07-03')).toEqual({ status: 200, body: expected });
      expect((await calendar(id, '2026-07-01', '2026-07-03', traveller.token)).body).toEqual(expected);
    });

    it('is a draft only for its host: a stranger gets 404, a suspended one too', async () => {
      const draft = await listingIn('draft');
      const suspended = await listingIn('suspended');
      expect((await calendar(draft, '2026-07-01', '2026-07-02')).status).toBe(404);
      expect((await calendar(draft, '2026-07-01', '2026-07-02', otherHost.token)).status).toBe(404);
      expect((await calendar(suspended, '2026-07-01', '2026-07-02')).status).toBe(404);
      expect((await calendar(draft, '2026-07-01', '2026-07-02', host.token)).status).toBe(200);
      expect((await calendar(suspended, '2026-07-01', '2026-07-02', host.token)).status).toBe(200);
    });

    it('refuses a presented token that belongs to no account with 401, and an unknown listing with 404', async () => {
      const id = await listingIn('published');
      expect((await calendar(id, '2026-07-01', '2026-07-02', 'made-up-token')).status).toBe(401);
      expect((await calendar('no-such-listing', '2026-07-01', '2026-07-02')).status).toBe(404);
    });

    it('needs both dates, each a real date written YYYY-MM-DD, and a range of 1 to 365 nights', async () => {
      const id = await listingIn('published');
      expect((await send('GET', `/listings/${id}/calendar?from=2026-07-01`)).status).toBe(400);
      expect((await send('GET', `/listings/${id}/calendar?to=2026-07-02`)).status).toBe(400);
      expect((await send('GET', `/listings/${id}/calendar?from=2026-07-01&from=2026-07-02&to=2026-07-03`)).status).toBe(
        400,
      );
      expect((await calendar(id, '2026-02-30', '2026-03-02')).status).toBe(422);
      expect((await calendar(id, '2026-07-02', '2026-07-02')).status).toBe(422);
      expect((await calendar(id, '2026-01-01', '2027-01-02')).status).toBe(422);
      expect((await calendar(id, '2026-01-01', '2027-01-01')).body).toHaveLength(365);
    });
  });

  describe('search and the calendar', () => {
    const stayed = (checkIn: string, checkOut: string) => `?city=Lisbon&checkIn=${checkIn}&checkOut=${checkOut}`;

    it('leaves out a listing when one of the nights of the stay is blocked', async () => {
      const id = await listingIn('published');
      await block(id, soon('2026-07-03'), soon('2026-07-04'));
      expect(await found(stayed(soon('2026-07-01'), soon('2026-07-05')))).toEqual([]);
    });

    it('still finds a listing whose blocked night is the check-out day or a night before the check-in', async () => {
      const id = await listingIn('published');
      await block(id, soon('2026-07-05'), soon('2026-07-06'));
      await block(id, soon('2026-06-30'), soon('2026-07-01'));
      expect(await found(stayed(soon('2026-07-01'), soon('2026-07-05')))).toEqual([id]);
    });

    it('leaves out a listing whose stay limits the stay breaks, and finds one whose limits it meets', async () => {
      const id = await listingIn('published');
      await setLimits(id, { minNights: 3, maxNights: 5 });
      expect(await found(stayed(soon('2026-07-01'), soon('2026-07-03')))).toEqual([]);
      expect(await found(stayed(soon('2026-07-01'), soon('2026-07-04')))).toEqual([id]);
      expect(await found(stayed(soon('2026-07-01'), soon('2026-07-06')))).toEqual([id]);
      expect(await found(stayed(soon('2026-07-01'), soon('2026-07-07')))).toEqual([]);
    });

    it('ignores the blocked nights and the limits when a search gives no stay', async () => {
      const id = await listingIn('published');
      await block(id, soon('2026-07-01'), soon('2026-07-02'));
      await setLimits(id, { minNights: 3, maxNights: 3 });
      expect(await found('?city=Lisbon')).toEqual([id]);
    });
  });
});
