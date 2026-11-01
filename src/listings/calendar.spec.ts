import { DatabaseSync } from 'node:sqlite';
import { startTestApplication, temporaryDatabase, TestClient } from '../testing';

const description = {
  title: 'Flat by the canal',
  city: 'Amsterdam',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 3000,
  cancellationPolicy: 'moderate',
};

describe('the host’s calendar', () => {
  let client: TestClient;
  let host: string;
  let otherHost: string;
  let traveller: string;

  async function account(email: string, roles: string[]): Promise<string> {
    await client.request('POST', '/accounts', { email, password: 'secret-pass', roles });
    return (await client.request('POST', '/accounts/login', { email, password: 'secret-pass' })).body.token;
  }

  beforeEach(async () => {
    client = await startTestApplication();
    host = await account('host@example.com', ['host']);
    otherHost = await account('other@example.com', ['host']);
    traveller = await account('traveller@example.com', ['traveller']);
  });
  afterEach(async () => {
    await client.close();
  });

  async function listing(moves = ['publish']): Promise<string> {
    const response = await client.request('POST', '/listings', description, host);
    expect(response.status).toBe(201);
    for (const action of moves) {
      expect((await client.request('POST', `/listings/${response.body.id}/${action}`, undefined, host)).status).toBe(
        204,
      );
    }
    return response.body.id;
  }
  const block = (id: string, body: unknown, token = host) =>
    client.request('POST', `/listings/${id}/block`, body, token);
  const unblock = (id: string, body: unknown, token = host) =>
    client.request('POST', `/listings/${id}/unblock`, body, token);
  const limits = (id: string, body: unknown, token = host) =>
    client.request('PUT', `/listings/${id}/stay-limits`, body, token);
  const calendar = (id: string, query: string, token?: string) =>
    client.request('GET', `/listings/${id}/calendar?${query}`, undefined, token);
  /** The nights of the range that cannot be booked. */
  async function taken(id: string, from: string, to: string): Promise<string[]> {
    const response = await calendar(id, `from=${from}&to=${to}`);
    expect(response.status).toBe(200);
    return (response.body as { date: string; available: boolean }[]).filter(n => !n.available).map(n => n.date);
  }
  const idsFound = async (query: string) => {
    const response = await client.request('GET', `/listings?city=Amsterdam&${query}`);
    expect(response.status).toBe(200);
    return (response.body as { id: string }[]).map(found => found.id);
  };

  describe('the calendar', () => {
    it('answers every night from `from` to the night before `to`, in date order, all free at first', async () => {
      const id = await listing();
      const response = await calendar(id, 'from=2027-02-27&to=2027-03-02');
      expect(response).toEqual({
        status: 200,
        body: [
          { date: '2027-02-27', available: true },
          { date: '2027-02-28', available: true },
          { date: '2027-03-01', available: true },
        ],
      });
    });

    it('counts the leap day and crosses the year', async () => {
      const id = await listing();
      const dates = (await calendar(id, 'from=2028-02-28&to=2028-03-01')).body.map((n: { date: string }) => n.date);
      expect(dates).toEqual(['2028-02-28', '2028-02-29']);
      const across = (await calendar(id, 'from=2027-12-31&to=2028-01-02')).body.map((n: { date: string }) => n.date);
      expect(across).toEqual(['2027-12-31', '2028-01-01']);
    });

    it('is read by anyone who can see the listing', async () => {
      const id = await listing();
      for (const token of [undefined, traveller, otherHost, host]) {
        expect((await calendar(id, 'from=2027-01-01&to=2027-01-02', token)).status).toBe(200);
      }
    });

    it('of a draft is read by its host only; to others it does not exist', async () => {
      const id = await listing([]);
      expect((await calendar(id, 'from=2027-01-01&to=2027-01-02', host)).status).toBe(200);
      for (const token of [undefined, traveller, otherHost]) {
        expect((await calendar(id, 'from=2027-01-01&to=2027-01-02', token)).status).toBe(404);
      }
    });

    it('answers 404 for a listing that does not exist', async () => {
      expect((await calendar('nope', 'from=2027-01-01&to=2027-01-02')).status).toBe(404);
    });

    it('reads 365 nights at most', async () => {
      const id = await listing();
      expect((await calendar(id, 'from=2027-01-01&to=2028-01-01')).body).toHaveLength(365);
      expect((await calendar(id, 'from=2027-01-01&to=2028-01-02')).status).toBe(400);
    });

    it.each([
      ['no from', 'to=2027-01-02'],
      ['no to', 'from=2027-01-01'],
      ['two froms', 'from=2027-01-01&from=2027-01-02&to=2027-01-03'],
      ['a from that is not a date', 'from=soon&to=2027-01-02'],
      ['a to on a day that does not exist', 'from=2027-02-27&to=2027-02-30'],
      ['a to on the from', 'from=2027-01-01&to=2027-01-01'],
      ['a to before the from', 'from=2027-01-02&to=2027-01-01'],
    ])('refuses %s with 400', async (_case, query) => {
      const id = await listing();
      expect((await calendar(id, query)).status).toBe(400);
    });
  });

  describe('blocking nights', () => {
    it('blocks the nights from `from` to the night before `to`', async () => {
      const id = await listing();
      expect((await block(id, { from: '2027-01-02', to: '2027-01-04' })).status).toBe(204);
      expect(await taken(id, '2027-01-01', '2027-01-06')).toEqual(['2027-01-02', '2027-01-03']);
    });

    it('keeps blocked nights blocked when they are blocked again', async () => {
      const id = await listing();
      await block(id, { from: '2027-01-02', to: '2027-01-04' });
      expect((await block(id, { from: '2027-01-03', to: '2027-01-05' })).status).toBe(204);
      expect(await taken(id, '2027-01-01', '2027-01-06')).toEqual(['2027-01-02', '2027-01-03', '2027-01-04']);
    });

    it('blocks the nights of a draft or a suspended listing too', async () => {
      for (const moves of [[], ['publish', 'suspend']]) {
        const id = await listing(moves);
        expect((await block(id, { from: '2027-01-01', to: '2027-01-02' })).status).toBe(204);
        expect((await calendar(id, 'from=2027-01-01&to=2027-01-02', host)).body).toEqual([
          { date: '2027-01-01', available: false },
        ]);
      }
    });

    it('blocks one night, and 365', async () => {
      const id = await listing();
      expect((await block(id, { from: '2027-01-01', to: '2027-01-02' })).status).toBe(204);
      expect((await block(id, { from: '2027-03-01', to: '2028-02-29' })).status).toBe(204);
      expect(await taken(id, '2027-01-01', '2028-01-01')).toHaveLength(1 + 306);
    });

    it('touches the listing’s own calendar only', async () => {
      const id = await listing();
      const other = await listing();
      await block(id, { from: '2027-01-01', to: '2027-01-03' });
      expect(await taken(other, '2027-01-01', '2027-01-03')).toEqual([]);
    });
  });

  describe('freeing nights', () => {
    it('frees the nights from `from` to the night before `to`', async () => {
      const id = await listing();
      await block(id, { from: '2027-01-01', to: '2027-01-06' });
      expect((await unblock(id, { from: '2027-01-02', to: '2027-01-04' })).status).toBe(204);
      expect(await taken(id, '2027-01-01', '2027-01-06')).toEqual(['2027-01-01', '2027-01-04', '2027-01-05']);
    });

    it('changes nothing for nights that are not blocked', async () => {
      const id = await listing();
      await block(id, { from: '2027-01-03', to: '2027-01-04' });
      expect((await unblock(id, { from: '2027-01-01', to: '2027-01-03' })).status).toBe(204);
      expect(await taken(id, '2027-01-01', '2027-01-05')).toEqual(['2027-01-03']);
    });
  });

  describe('the length of a stay', () => {
    const get = (id: string) => client.request('GET', `/listings/${id}`, undefined, host);

    it('is 1 to 365 nights until the host sets it', async () => {
      const id = await listing();
      expect((await get(id)).body).toMatchObject({ minNights: 1, maxNights: 365 });
    });

    it.each([
      [2, 14],
      [1, 365],
      [3, 3],
    ])('is set to %i to %i nights', async (minNights, maxNights) => {
      const id = await listing();
      expect((await limits(id, { minNights, maxNights })).status).toBe(204);
      expect((await get(id)).body).toMatchObject({ minNights, maxNights });
      expect((await client.request('GET', `/listings/${id}`)).body).toMatchObject({ minNights, maxNights });
    });

    it('is kept when the description is replaced', async () => {
      const id = await listing();
      await limits(id, { minNights: 2, maxNights: 7 });
      await client.request('PUT', `/listings/${id}`, { ...description, title: 'Loft' }, host);
      expect((await get(id)).body).toMatchObject({ title: 'Loft', minNights: 2, maxNights: 7 });
    });

    it.each([
      ['a shortest stay of 0', { minNights: 0, maxNights: 7 }],
      ['a longest stay of 366', { minNights: 1, maxNights: 366 }],
      ['a shortest stay above the longest', { minNights: 8, maxNights: 7 }],
      ['a fractional shortest stay', { minNights: 1.5, maxNights: 7 }],
      ['a fractional longest stay', { minNights: 1, maxNights: 6.5 }],
    ])('refuses %s with 422, and keeps the old limits', async (_case, body) => {
      const id = await listing();
      await limits(id, { minNights: 2, maxNights: 10 });
      expect((await limits(id, body)).status).toBe(422);
      expect((await get(id)).body).toMatchObject({ minNights: 2, maxNights: 10 });
    });

    it.each<[string, unknown]>([
      ['no body', undefined],
      ['no shortest stay', { maxNights: 7 }],
      ['no longest stay', { minNights: 1 }],
      ['a shortest stay that is not a number', { minNights: '1', maxNights: 7 }],
    ])('refuses %s with 400', async (_case, body) => {
      const id = await listing();
      expect((await limits(id, body)).status).toBe(400);
    });
  });

  describe('a range that makes no sense', () => {
    it.each<[string, unknown, number]>([
      ['no body', undefined, 400],
      ['no from', { to: '2027-01-02' }, 400],
      ['no to', { from: '2027-01-01' }, 400],
      ['a from that is not a string', { from: 20270101, to: '2027-01-02' }, 400],
      ['a from that is not a date', { from: 'tomorrow', to: '2027-01-02' }, 400],
      ['a to with a time', { from: '2027-01-01', to: '2027-01-02T00:00:00Z' }, 400],
      ['a to on a day that does not exist', { from: '2027-02-27', to: '2027-02-29' }, 400],
      ['a to on the from', { from: '2027-01-01', to: '2027-01-01' }, 422],
      ['a to before the from', { from: '2027-01-02', to: '2027-01-01' }, 422],
      ['366 nights', { from: '2027-01-01', to: '2028-01-02' }, 422],
    ])('is refused, %s, with %i, blocking and freeing nothing', async (_case, body, status) => {
      const id = await listing();
      await block(id, { from: '2027-01-01', to: '2027-01-02' });
      expect((await block(id, body)).status).toBe(status);
      expect((await unblock(id, body)).status).toBe(status);
      expect(await taken(id, '2027-01-01', '2027-01-03')).toEqual(['2027-01-01']);
    });
  });

  describe('who acts', () => {
    const actions = [
      ['blocks', (id: string, token?: string) => block(id, { from: '2027-01-01', to: '2027-01-02' }, token)],
      ['frees', (id: string, token?: string) => unblock(id, { from: '2027-01-01', to: '2027-01-02' }, token)],
      ['sets the limits', (id: string, token?: string) => limits(id, { minNights: 2, maxNights: 3 }, token)],
    ] as const;

    it.each(actions)(
      'only its host %s: 401 signed out, 403 when they see it, 404 when they do not',
      async (_c, act) => {
        const published = await listing();
        const draft = await listing([]);
        expect((await act(published, '')).status).toBe(401);
        expect((await act(published, traveller)).status).toBe(403);
        expect((await act(published, otherHost)).status).toBe(403);
        expect((await act(draft, otherHost)).status).toBe(404);
        expect((await act('nope', host)).status).toBe(404);
        expect(await taken(published, '2027-01-01', '2027-01-02')).toEqual([]);
        expect((await client.request('GET', `/listings/${published}`)).body).toMatchObject({
          minNights: 1,
          maxNights: 365,
        });
      },
    );

    it.each(actions)('nobody %s on an archived listing: 409', async (_c, act) => {
      const id = await listing(['archive']);
      expect((await act(id, host)).status).toBe(409);
    });
  });

  describe('search', () => {
    it('does not find a listing with a blocked night in the stay', async () => {
      const id = await listing();
      await block(id, { from: '2027-01-03', to: '2027-01-04' });
      expect(await idsFound('checkIn=2027-01-01&checkOut=2027-01-05')).toEqual([]);
      expect(await idsFound('checkIn=2027-01-03&checkOut=2027-01-04')).toEqual([]);
      expect(await idsFound('checkIn=2027-01-02&checkOut=2027-01-04')).toEqual([]);
    });

    it('finds it when the blocked nights are outside the stay, the check-out day included', async () => {
      const id = await listing();
      await block(id, { from: '2027-01-03', to: '2027-01-04' });
      expect(await idsFound('checkIn=2027-01-01&checkOut=2027-01-03')).toEqual([id]);
      expect(await idsFound('checkIn=2027-01-04&checkOut=2027-01-06')).toEqual([id]);
      expect(await idsFound('')).toEqual([id]);
    });

    it('finds it again once the nights are freed', async () => {
      const id = await listing();
      await block(id, { from: '2027-01-01', to: '2027-01-10' });
      await unblock(id, { from: '2027-01-01', to: '2027-01-10' });
      expect(await idsFound('checkIn=2027-01-02&checkOut=2027-01-04')).toEqual([id]);
    });

    it('does not find a listing for a stay shorter or longer than it takes', async () => {
      const id = await listing();
      await limits(id, { minNights: 3, maxNights: 5 });
      expect(await idsFound('checkIn=2027-01-01&checkOut=2027-01-03')).toEqual([]);
      expect(await idsFound('checkIn=2027-01-01&checkOut=2027-01-04')).toEqual([id]);
      expect(await idsFound('checkIn=2027-01-01&checkOut=2027-01-06')).toEqual([id]);
      expect(await idsFound('checkIn=2027-01-01&checkOut=2027-01-07')).toEqual([]);
      expect(await idsFound('checkIn=2027-12-30&checkOut=2028-01-02')).toEqual([id]);
      expect(await idsFound('')).toEqual([id]);
    });

    it('does not find any listing for a stay of more than 365 nights', async () => {
      await listing();
      expect(await idsFound('checkIn=2027-01-01&checkOut=2028-01-01')).toHaveLength(1);
      expect(await idsFound('checkIn=2027-01-01&checkOut=2028-01-02')).toEqual([]);
    });
  });
});

describe('the calendar on a database made before it', () => {
  it('gives the listings already there stays of 1 to 365 nights and no blocked night', async () => {
    const database = temporaryDatabase();
    try {
      // A database as the previous release left it: its schema at version 3, with a listing in it.
      const old = new DatabaseSync(database.path);
      old.exec(`
        CREATE TABLE accounts (id TEXT PRIMARY KEY, email TEXT NOT NULL, email_key TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL, roles TEXT NOT NULL, created_at TEXT NOT NULL);
        CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id),
          created_at TEXT NOT NULL);
        CREATE TABLE listings (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
          host_id TEXT NOT NULL REFERENCES accounts(id), title TEXT NOT NULL, city TEXT NOT NULL,
          capacity INTEGER NOT NULL, nightly_price INTEGER NOT NULL, cleaning_fee INTEGER NOT NULL,
          cancellation_policy TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL,
          city_key TEXT NOT NULL DEFAULT '', published_seq INTEGER);
        INSERT INTO accounts VALUES ('h', 'h@example.com', 'h@example.com', 'x', '["host"]', '2026-01-01');
        INSERT INTO listings (id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy,
          status, created_at, city_key, published_seq)
          VALUES ('old', 'h', 'A', 'Évora', 2, 9000, 0, 'strict', 'published', '2026-01-01', 'évora', 1);
        PRAGMA user_version = 3;`);
      old.close();

      const client = await startTestApplication(database.path);
      try {
        expect((await client.request('GET', '/listings/old')).body).toMatchObject({ minNights: 1, maxNights: 365 });
        const calendar = await client.request('GET', '/listings/old/calendar?from=2027-01-01&to=2027-01-02');
        expect(calendar.body).toEqual([{ date: '2027-01-01', available: true }]);
        const found = await client.request(
          'GET',
          `/listings?city=${encodeURIComponent('Évora')}&checkIn=2027-01-01&checkOut=2027-01-02`,
        );
        expect(found.body.map((listing: { id: string }) => listing.id)).toEqual(['old']);
      } finally {
        await client.close();
      }
    } finally {
      database.remove();
    }
  });
});
