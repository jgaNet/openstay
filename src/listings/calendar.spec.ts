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

describe('the host’s calendar', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-calendar-'));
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
    { body, token, authorization }: { body?: unknown; token?: string; authorization?: string } = {},
  ): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    if (authorization !== undefined) {
      headers.authorization = authorization;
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
  async function createdId(token: string, overrides: Record<string, unknown> = {}): Promise<string> {
    const reply = await request('POST', '/listings', { token, body: { ...DESCRIPTION, ...overrides } });
    expect(reply.status).toBe(201);
    return reply.body.id as string;
  }

  /** Creates a listing for `token`, publishes it and returns its id. */
  async function publishedId(token: string, overrides: Record<string, unknown> = {}): Promise<string> {
    const id = await createdId(token, overrides);
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    return id;
  }

  const block = (id: string, token: string, from: string, to: string) =>
    request('POST', `/listings/${id}/block`, { token, body: { from, to } });
  const unblock = (id: string, token: string, from: string, to: string) =>
    request('POST', `/listings/${id}/unblock`, { token, body: { from, to } });
  const calendar = (id: string, from: string, to: string, token?: string) =>
    request('GET', `/listings/${id}/calendar?from=${from}&to=${to}`, { token });
  const search = (query: string) => request('GET', `/listings${query}`);
  const idsOf = (reply: Reply): string[] => reply.body.map((listing: { id: string }) => listing.id);

  /** The nights of a calendar reply that cannot be booked, as dates. */
  const blockedDates = (reply: Reply): string[] =>
    reply.body.filter((night: { available: boolean }) => !night.available).map((night: { date: string }) => night.date);

  describe('blocking and freeing nights', () => {
    it('blocks the nights from `from` up to the night before `to`, and answers the listing', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      const reply = await block(id, token, '2027-03-01', '2027-03-04');
      expect(reply.status).toBe(200);
      expect(reply.body).toMatchObject({ id, status: 'draft', minNights: 1, maxNights: 365 });

      const reading = await calendar(id, '2027-02-28', '2027-03-06', token);
      expect(blockedDates(reading)).toEqual(['2027-03-01', '2027-03-02', '2027-03-03']);
    });

    it('frees blocked nights the same way, and leaves the other blocked nights blocked', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      await block(id, token, '2027-03-01', '2027-03-06');
      expect((await unblock(id, token, '2027-03-02', '2027-03-05')).status).toBe(200);

      const reading = await calendar(id, '2027-03-01', '2027-03-06', token);
      expect(blockedDates(reading)).toEqual(['2027-03-01', '2027-03-05']);
    });

    it('frees a night that is not blocked, and changes nothing', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      await block(id, token, '2027-03-10', '2027-03-11');
      const reply = await unblock(id, token, '2027-03-01', '2027-03-04');
      expect(reply.status).toBe(200);
      expect(blockedDates(await calendar(id, '2027-03-01', '2027-03-12', token))).toEqual(['2027-03-10']);
    });

    it('blocks a night that is already blocked, and changes nothing', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      await block(id, token, '2027-03-01', '2027-03-03');
      expect((await block(id, token, '2027-03-02', '2027-03-04')).status).toBe(200);
      expect(blockedDates(await calendar(id, '2027-03-01', '2027-03-05', token))).toEqual([
        '2027-03-01',
        '2027-03-02',
        '2027-03-03',
      ]);
    });

    it('blocks only the listing it is asked about', async () => {
      await start();
      const token = await host();
      const blocked = await createdId(token);
      const other = await createdId(token);
      await block(blocked, token, '2027-03-01', '2027-03-02');
      expect(blockedDates(await calendar(other, '2027-03-01', '2027-03-02', token))).toEqual([]);
    });

    it('accepts a range of exactly one night, and of exactly 365 nights', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      expect((await block(id, token, '2027-03-01', '2027-03-02')).status).toBe(200);
      expect((await block(id, token, '2027-01-01', '2028-01-01')).status).toBe(200);
      const reading = await calendar(id, '2027-01-01', '2028-01-01', token);
      expect(reading.body).toHaveLength(365);
    });

    it('keeps the blocked nights after a restart on the same file', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      await block(id, token, '2027-03-01', '2027-03-03');
      await app!.stop();
      app = undefined;

      await start();
      expect(blockedDates(await calendar(id, '2027-03-01', '2027-03-04', token))).toEqual(['2027-03-01', '2027-03-02']);
    });

    it.each([
      ['a range of no nights', '2027-03-01', '2027-03-01'],
      ['a range that ends before it starts', '2027-03-05', '2027-03-01'],
      ['a range of 366 nights', '2027-01-01', '2028-01-02'],
      ['a from that is not a real date', '2027-02-29', '2027-03-05'],
      ['a to that is not a real date', '2027-03-01', '2027-13-01'],
      ['a from in the wrong shape', '2027-3-1', '2027-03-05'],
      ['a to that is not a date', '2027-03-01', 'tomorrow'],
    ])('refuses %s with 422, and blocks nothing', async (_case, from, to) => {
      await start();
      const token = await host();
      const id = await createdId(token);
      expect((await block(id, token, from, to)).status).toBe(422);
      expect((await unblock(id, token, from, to)).status).toBe(422);
      expect(blockedDates(await calendar(id, '2027-01-01', '2027-12-31', token))).toEqual([]);
    });

    it.each([
      ['a missing from', { to: '2027-03-05' }],
      ['a missing to', { from: '2027-03-01' }],
      ['a from that is not a string', { from: 20270301, to: '2027-03-05' }],
      ['a to that is not a string', { from: '2027-03-01', to: null }],
    ])('refuses %s with 400', async (_case, body) => {
      await start();
      const token = await host();
      const id = await createdId(token);
      expect((await request('POST', `/listings/${id}/block`, { token, body })).status).toBe(400);
      expect((await request('POST', `/listings/${id}/unblock`, { token, body })).status).toBe(400);
    });

    it('refuses a body that is not an object with 400', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      expect((await request('POST', `/listings/${id}/block`, { token, body: ['2027-03-01'] })).status).toBe(400);
    });

    it('refuses a block or free by a signed-out caller with 401', async () => {
      await start();
      const id = await createdId(await host());
      const body = { from: '2027-03-01', to: '2027-03-02' };
      expect((await request('POST', `/listings/${id}/block`, { body })).status).toBe(401);
      expect((await request('POST', `/listings/${id}/unblock`, { body })).status).toBe(401);
    });

    it('refuses a token that proves nothing with 401', async () => {
      await start();
      const id = await createdId(await host());
      const body = { from: '2027-03-01', to: '2027-03-02' };
      expect((await request('POST', `/listings/${id}/block`, { token: 'not-a-real-token', body })).status).toBe(401);
    });

    it('refuses a block of a published listing by another host with 403, and blocks nothing', async () => {
      await start();
      const id = await publishedId(await host());
      const other = await host();
      expect((await block(id, other, '2027-03-01', '2027-03-02')).status).toBe(403);
      expect((await unblock(id, other, '2027-03-01', '2027-03-02')).status).toBe(403);
      expect(blockedDates(await calendar(id, '2027-03-01', '2027-03-02'))).toEqual([]);
    });

    it('refuses a block of a published listing by a traveller with 403', async () => {
      await start();
      const id = await publishedId(await host());
      expect((await block(id, await traveller(), '2027-03-01', '2027-03-02')).status).toBe(403);
    });

    it('answers 404 to a block of a draft by someone other than its host, and to one of no listing', async () => {
      await start();
      const id = await createdId(await host());
      const other = await host();
      expect((await block(id, other, '2027-03-01', '2027-03-02')).status).toBe(404);
      expect((await block('no-such-listing', other, '2027-03-01', '2027-03-02')).status).toBe(404);
    });

    it('refuses a block or free of an archived listing with 409, and changes nothing', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      await block(id, token, '2027-03-01', '2027-03-02');
      await request('POST', `/listings/${id}/archive`, { token });
      expect((await block(id, token, '2027-03-03', '2027-03-04')).status).toBe(409);
      expect((await unblock(id, token, '2027-03-01', '2027-03-02')).status).toBe(409);
      expect(blockedDates(await calendar(id, '2027-03-01', '2027-03-05', token))).toEqual(['2027-03-01']);
    });
  });

  describe('the length of a stay', () => {
    it('is 1 to 365 nights until the host sets it', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      expect((await request('GET', `/listings/${id}`, { token })).body).toMatchObject({ minNights: 1, maxNights: 365 });
    });

    it('sets the shortest and the longest stay, and reads them back', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      const reply = await request('PUT', `/listings/${id}/stay-limits`, {
        token,
        body: { minNights: 2, maxNights: 14 },
      });
      expect(reply.status).toBe(200);
      expect(reply.body).toMatchObject({ id, minNights: 2, maxNights: 14 });
      expect((await request('GET', `/listings/${id}`, { token })).body).toMatchObject({ minNights: 2, maxNights: 14 });
    });

    it('accepts the bounds 1 and 365, and a shortest equal to the longest', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      for (const limits of [
        { minNights: 1, maxNights: 1 },
        { minNights: 1, maxNights: 365 },
        { minNights: 365, maxNights: 365 },
        { minNights: 3, maxNights: 3 },
      ]) {
        const reply = await request('PUT', `/listings/${id}/stay-limits`, { token, body: limits });
        expect(reply.status).toBe(200);
        expect(reply.body).toMatchObject(limits);
      }
    });

    it.each([
      ['a shortest of 0', { minNights: 0, maxNights: 5 }],
      ['a longest of 366', { minNights: 1, maxNights: 366 }],
      ['a shortest above the longest', { minNights: 6, maxNights: 5 }],
      ['a shortest that is not whole', { minNights: 2.5, maxNights: 5 }],
      ['a longest that is negative', { minNights: 1, maxNights: -1 }],
    ])('refuses %s with 422, and keeps the limits it had', async (_case, limits) => {
      await start();
      const token = await host();
      const id = await createdId(token);
      expect((await request('PUT', `/listings/${id}/stay-limits`, { token, body: limits })).status).toBe(422);
      expect((await request('GET', `/listings/${id}`, { token })).body).toMatchObject({ minNights: 1, maxNights: 365 });
    });

    it.each([
      ['a missing shortest', { maxNights: 5 }],
      ['a missing longest', { minNights: 1 }],
      ['a shortest that is not a number', { minNights: '2', maxNights: 5 }],
    ])('refuses %s with 400', async (_case, limits) => {
      await start();
      const token = await host();
      const id = await createdId(token);
      expect((await request('PUT', `/listings/${id}/stay-limits`, { token, body: limits })).status).toBe(400);
    });

    it('refuses a change by a signed-out caller with 401, and by another host with 403', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      const limits = { minNights: 2, maxNights: 5 };
      expect((await request('PUT', `/listings/${id}/stay-limits`, { body: limits })).status).toBe(401);
      expect((await request('PUT', `/listings/${id}/stay-limits`, { token: await host(), body: limits })).status).toBe(
        403,
      );
    });

    it('answers 404 to a change of a draft by someone other than its host', async () => {
      await start();
      const id = await createdId(await host());
      const limits = { minNights: 2, maxNights: 5 };
      expect((await request('PUT', `/listings/${id}/stay-limits`, { token: await host(), body: limits })).status).toBe(
        404,
      );
    });

    it('refuses a change of an archived listing with 409', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      await request('POST', `/listings/${id}/archive`, { token });
      const reply = await request('PUT', `/listings/${id}/stay-limits`, {
        token,
        body: { minNights: 2, maxNights: 5 },
      });
      expect(reply.status).toBe(409);
    });
  });

  describe('reading the calendar', () => {
    it('answers one night per date from `from` up to the night before `to`, in date order', async () => {
      await start();
      const id = await publishedId(await host());
      const reply = await calendar(id, '2027-02-27', '2027-03-02');
      expect(reply.status).toBe(200);
      expect(reply.body).toEqual([
        { date: '2027-02-27', available: true },
        { date: '2027-02-28', available: true },
        { date: '2027-03-01', available: true },
      ]);
    });

    it('crosses a leap day in date order', async () => {
      await start();
      const id = await publishedId(await host());
      const reply = await calendar(id, '2028-02-28', '2028-03-02');
      expect(reply.body.map((night: { date: string }) => night.date)).toEqual([
        '2028-02-28',
        '2028-02-29',
        '2028-03-01',
      ]);
    });

    it('shows a night as not available only when it is blocked', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await block(id, token, '2027-03-02', '2027-03-03');
      const reply = await calendar(id, '2027-03-01', '2027-03-04');
      expect(reply.body).toEqual([
        { date: '2027-03-01', available: true },
        { date: '2027-03-02', available: false },
        { date: '2027-03-03', available: true },
      ]);
    });

    it('lets anyone read a published listing’s calendar: signed out, a traveller, or another host', async () => {
      await start();
      const id = await publishedId(await host());
      expect((await calendar(id, '2027-03-01', '2027-03-02')).status).toBe(200);
      expect((await calendar(id, '2027-03-01', '2027-03-02', await traveller())).status).toBe(200);
      expect((await calendar(id, '2027-03-01', '2027-03-02', await host())).status).toBe(200);
    });

    it('hides a draft’s calendar from anyone but its host, who reads it', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      expect((await calendar(id, '2027-03-01', '2027-03-02')).status).toBe(404);
      expect((await calendar(id, '2027-03-01', '2027-03-02', await traveller())).status).toBe(404);
      expect((await calendar(id, '2027-03-01', '2027-03-02', token)).status).toBe(200);
    });

    it('answers 404 for a listing that does not exist', async () => {
      await start();
      expect((await calendar('no-such-listing', '2027-03-01', '2027-03-02')).status).toBe(404);
    });

    it('refuses a token that proves nothing with 401', async () => {
      await start();
      const id = await publishedId(await host());
      expect((await calendar(id, '2027-03-01', '2027-03-02', 'not-a-real-token')).status).toBe(401);
    });

    it.each([
      ['no from', '?to=2027-03-05'],
      ['no to', '?from=2027-03-01'],
      ['a from that is not a real date', '?from=2027-02-29&to=2027-03-05'],
      ['a to in the wrong shape', '?from=2027-03-01&to=2027/03/05'],
      ['a to before the from', '?from=2027-03-05&to=2027-03-01'],
      ['a range of no nights', '?from=2027-03-01&to=2027-03-01'],
      ['a range of 366 nights', '?from=2027-01-01&to=2028-01-02'],
      ['a from given twice', '?from=2027-03-01&from=2027-03-02&to=2027-03-05'],
    ])('refuses a calendar with %s with 400', async (_case, query) => {
      await start();
      const id = await publishedId(await host());
      expect((await request('GET', `/listings/${id}/calendar${query}`)).status).toBe(400);
    });

    it('reads a range of exactly 365 nights', async () => {
      await start();
      const id = await publishedId(await host());
      const reply = await calendar(id, '2027-01-01', '2028-01-01');
      expect(reply.status).toBe(200);
      expect(reply.body).toHaveLength(365);
    });
  });

  describe('searching for a stay', () => {
    it('leaves out a listing when a night of the stay is blocked', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await block(id, token, '2027-03-03', '2027-03-04');

      expect(idsOf(await search('?city=Lisbon&checkIn=2027-03-01&checkOut=2027-03-05'))).toEqual([]);
      expect(idsOf(await search('?city=Lisbon&checkIn=2027-03-03&checkOut=2027-03-04'))).toEqual([]);
    });

    it('still finds a listing whose blocked night is only the checkout day, which is not a night of the stay', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await block(id, token, '2027-03-03', '2027-03-04');

      expect(idsOf(await search('?city=Lisbon&checkIn=2027-03-01&checkOut=2027-03-03'))).toEqual([id]);
      expect(idsOf(await search('?city=Lisbon&checkIn=2027-03-04&checkOut=2027-03-08'))).toEqual([id]);
    });

    it('finds the listing again once its blocked night is freed', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await block(id, token, '2027-03-03', '2027-03-04');
      await unblock(id, token, '2027-03-03', '2027-03-04');
      expect(idsOf(await search('?city=Lisbon&checkIn=2027-03-01&checkOut=2027-03-05'))).toEqual([id]);
    });

    it('leaves out only the listing with the blocked night, and keeps the other in the search', async () => {
      await start();
      const token = await host();
      const blocked = await publishedId(token);
      const open = await publishedId(token);
      await block(blocked, token, '2027-03-01', '2027-03-02');
      expect(idsOf(await search('?city=Lisbon&checkIn=2027-03-01&checkOut=2027-03-02'))).toEqual([open]);
    });

    it('leaves out a listing when the stay is shorter than its shortest stay', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await request('PUT', `/listings/${id}/stay-limits`, { token, body: { minNights: 3, maxNights: 10 } });

      expect(idsOf(await search('?city=Lisbon&checkIn=2027-03-01&checkOut=2027-03-03'))).toEqual([]);
      expect(idsOf(await search('?city=Lisbon&checkIn=2027-03-01&checkOut=2027-03-04'))).toEqual([id]);
    });

    it('leaves out a listing when the stay is longer than its longest stay', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await request('PUT', `/listings/${id}/stay-limits`, { token, body: { minNights: 1, maxNights: 4 } });

      expect(idsOf(await search('?city=Lisbon&checkIn=2027-03-01&checkOut=2027-03-06'))).toEqual([]);
      expect(idsOf(await search('?city=Lisbon&checkIn=2027-03-01&checkOut=2027-03-05'))).toEqual([id]);
    });

    it('does not apply the stay limits to a search with no stay', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await request('PUT', `/listings/${id}/stay-limits`, { token, body: { minNights: 3, maxNights: 4 } });
      expect(idsOf(await search('?city=Lisbon'))).toEqual([id]);
    });
  });

  it('keeps the stay limits after a restart on the same file', async () => {
    await start();
    const token = await host();
    const id = await publishedId(token);
    await request('PUT', `/listings/${id}/stay-limits`, { token, body: { minNights: 2, maxNights: 7 } });
    await app!.stop();
    app = undefined;

    await start();
    expect((await request('GET', `/listings/${id}`)).body).toMatchObject({ minNights: 2, maxNights: 7 });
  });
});
