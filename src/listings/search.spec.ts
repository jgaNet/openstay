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

describe('search', () => {
  let client: TestClient;
  let host: string;

  async function account(email: string, roles: string[]): Promise<string> {
    await client.request('POST', '/accounts', { email, password: 'secret-pass', roles });
    return (await client.request('POST', '/accounts/login', { email, password: 'secret-pass' })).body.token;
  }

  beforeEach(async () => {
    client = await startTestApplication();
    host = await account('host@example.com', ['host']);
  });
  afterEach(async () => {
    await client.close();
  });

  const move = (id: string, action: string) => client.request('POST', `/listings/${id}/${action}`, undefined, host);
  async function listing(change: Partial<typeof description> = {}, moves = ['publish']): Promise<string> {
    const response = await client.request('POST', '/listings', { ...description, ...change }, host);
    expect(response.status).toBe(201);
    for (const action of moves) expect((await move(response.body.id, action)).status).toBe(204);
    return response.body.id;
  }
  const search = (query: string, token?: string) => client.request('GET', `/listings?${query}`, undefined, token);
  const idsFound = async (query: string) => {
    const response = await search(query);
    expect(response.status).toBe(200);
    return (response.body as { id: string }[]).map(found => found.id);
  };

  it('finds a published listing in the city, as it is described, to anyone signed in or not', async () => {
    const id = await listing();
    const hostId = (await client.request('GET', '/accounts/me', undefined, host)).body.id;
    const expected = [
      {
        id,
        hostId,
        ...description,
        status: 'published',
        minNights: 1,
        maxNights: 365,
        touristTax: 0,
        bookingMode: 'instant',
      },
    ];
    const traveller = await account('traveller@example.com', ['traveller']);
    for (const token of [undefined, traveller, host, 'not-a-token']) {
      const response = await search('city=Amsterdam', token);
      expect(response.status).toBe(200);
      expect(response.body).toEqual(expected);
    }
  });

  it('answers an empty list when nothing is found', async () => {
    await listing();
    expect(await idsFound('city=Utrecht')).toEqual([]);
  });

  it.each(['amsterdam', 'AMSTERDAM', 'aMsTeRdAm', '%20Amsterdam%20'])(
    'matches the city %s whatever its case',
    async city => {
      const id = await listing();
      expect(await idsFound(`city=${city}`)).toEqual([id]);
    },
  );

  it('matches a city beyond ASCII whatever its case', async () => {
    const id = await listing({ city: 'Évora' });
    const other = await listing({ city: 'Straße' });
    expect(await idsFound(`city=${encodeURIComponent('éVORA')}`)).toEqual([id]);
    expect(await idsFound(`city=${encodeURIComponent('STRASSE')}`)).toEqual([other]);
  });

  it('does not find a listing in another city, nor by part of its city', async () => {
    await listing({ city: 'Amsterdam-Noord' });
    expect(await idsFound('city=Amsterdam')).toEqual([]);
  });

  it('finds a listing by its city as last described', async () => {
    const id = await listing();
    await client.request('PUT', `/listings/${id}`, { ...description, city: 'Utrecht' }, host);
    expect(await idsFound('city=Amsterdam')).toEqual([]);
    expect(await idsFound('city=utrecht')).toEqual([id]);
  });

  it.each([
    ['a draft', []],
    ['a suspended listing', ['publish', 'suspend']],
    ['an archived listing', ['publish', 'archive']],
    ['an archived draft', ['archive']],
  ])('never finds %s', async (_case, moves) => {
    await listing({}, moves);
    expect(await idsFound('city=Amsterdam')).toEqual([]);
    expect(await idsFound('city=Amsterdam&checkIn=2027-01-01&checkOut=2027-01-03&guests=2')).toEqual([]);
  });

  it('finds a suspended listing again once it is published again', async () => {
    const id = await listing({}, ['publish', 'suspend', 'publish']);
    expect(await idsFound('city=Amsterdam')).toEqual([id]);
  });

  describe('guests', () => {
    it('finds the listings that take that many guests', async () => {
      const two = await listing({ capacity: 2 });
      const four = await listing({ capacity: 4, nightlyPrice: 13000 });
      expect(await idsFound('city=Amsterdam&guests=2')).toEqual([two, four]);
      expect(await idsFound('city=Amsterdam&guests=3')).toEqual([four]);
      expect(await idsFound('city=Amsterdam&guests=4')).toEqual([four]);
      expect(await idsFound('city=Amsterdam&guests=5')).toEqual([]);
    });

    it('counts 1 guest when none is given', async () => {
      const one = await listing({ capacity: 1 });
      expect(await idsFound('city=Amsterdam')).toEqual([one]);
    });
  });

  describe('the order', () => {
    it('puts the lowest nightly price first', async () => {
      const dear = await listing({ nightlyPrice: 20000 });
      const cheap = await listing({ nightlyPrice: 9000 });
      const middle = await listing({ nightlyPrice: 15000 });
      expect(await idsFound('city=Amsterdam')).toEqual([cheap, middle, dear]);
    });

    it('then the listing published first, whenever it was created', async () => {
      const createdFirst = await listing({}, []);
      const publishedFirst = await listing();
      await move(createdFirst, 'publish');
      expect(await idsFound('city=Amsterdam')).toEqual([publishedFirst, createdFirst]);
    });

    it('keeps the place of the first publication when a listing is suspended and published again', async () => {
      const first = await listing();
      const second = await listing();
      await move(first, 'suspend');
      await move(first, 'publish');
      expect(await idsFound('city=Amsterdam')).toEqual([first, second]);
    });

    it('is the same for everyone', async () => {
      for (const price of [12000, 9000, 12000, 15000, 9000]) await listing({ nightlyPrice: price });
      const traveller = await account('traveller@example.com', ['traveller']);
      const anonymous = await search('city=Amsterdam');
      expect((await search('city=Amsterdam', traveller)).body).toEqual(anonymous.body);
      expect((await search('city=Amsterdam', host)).body).toEqual(anonymous.body);
    });
  });

  describe('dates', () => {
    it.each([
      ['one night', '2027-01-01', '2027-01-02'],
      ['several nights', '2027-01-01', '2027-01-08'],
      ['a stay across a year', '2026-12-30', '2027-01-02'],
      ['a stay across the leap day', '2028-02-28', '2028-03-01'],
    ])('finds the listings free for %s', async (_case, checkIn, checkOut) => {
      const id = await listing();
      expect(await idsFound(`city=Amsterdam&checkIn=${checkIn}&checkOut=${checkOut}`)).toEqual([id]);
    });
  });

  describe('a search that makes no sense', () => {
    it.each([
      ['no city', 'guests=2'],
      ['an empty city', 'city='],
      ['a blank city', 'city=%20%20'],
      ['two cities', 'city=Amsterdam&city=Utrecht'],
      ['a check-in without a check-out', 'city=Amsterdam&checkIn=2027-01-01'],
      ['a check-out without a check-in', 'city=Amsterdam&checkOut=2027-01-02'],
      ['a check-out on the check-in', 'city=Amsterdam&checkIn=2027-01-01&checkOut=2027-01-01'],
      ['a check-out before the check-in', 'city=Amsterdam&checkIn=2027-01-02&checkOut=2027-01-01'],
      ['an empty check-in', 'city=Amsterdam&checkIn=&checkOut=2027-01-02'],
      ['a check-in that is not a date', 'city=Amsterdam&checkIn=tomorrow&checkOut=2027-01-02'],
      ['a check-in not written YYYY-MM-DD', 'city=Amsterdam&checkIn=2027-1-1&checkOut=2027-01-02'],
      ['a check-out with a time', 'city=Amsterdam&checkIn=2027-01-01&checkOut=2027-01-02T10:00:00Z'],
      ['a check-out on a day that does not exist', 'city=Amsterdam&checkIn=2027-02-27&checkOut=2027-02-29'],
      ['a check-in in month 13', 'city=Amsterdam&checkIn=2027-13-01&checkOut=2028-01-02'],
      ['0 guests', 'city=Amsterdam&guests=0'],
      ['-1 guests', 'city=Amsterdam&guests=-1'],
      ['a fractional number of guests', 'city=Amsterdam&guests=1.5'],
      ['guests that are not a number', 'city=Amsterdam&guests=two'],
      ['an empty number of guests', 'city=Amsterdam&guests='],
    ])('refuses %s with 400', async (_case, query) => {
      await listing();
      const response = await search(query);
      expect(response.status).toBe(400);
      expect(typeof response.body.error).toBe('string');
    });
  });
});

describe('search on a database made before it', () => {
  it('finds the listings already published, in the order they were created, whatever the case of the city', async () => {
    const database = temporaryDatabase();
    try {
      // A database as the previous release left it: its schema at version 2, with listings in it.
      const old = new DatabaseSync(database.path);
      old.exec(`
        CREATE TABLE accounts (id TEXT PRIMARY KEY, email TEXT NOT NULL, email_key TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL, roles TEXT NOT NULL, created_at TEXT NOT NULL);
        CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id),
          created_at TEXT NOT NULL);
        CREATE TABLE listings (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
          host_id TEXT NOT NULL REFERENCES accounts(id), title TEXT NOT NULL, city TEXT NOT NULL,
          capacity INTEGER NOT NULL, nightly_price INTEGER NOT NULL, cleaning_fee INTEGER NOT NULL,
          cancellation_policy TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL);
        CREATE INDEX listings_by_host ON listings (host_id, seq);
        INSERT INTO accounts VALUES ('h', 'h@example.com', 'h@example.com', 'x', '["host"]', '2026-01-01');
        INSERT INTO listings (id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy,
          status, created_at) VALUES
          ('z-first', 'h', 'A', 'ÉVORA', 2, 9000, 0, 'strict', 'published', '2026-01-01'),
          ('a-second', 'h', 'B', 'évora', 2, 9000, 0, 'strict', 'published', '2026-01-02'),
          ('draft', 'h', 'C', 'Évora', 2, 9000, 0, 'strict', 'draft', '2026-01-03');
        PRAGMA user_version = 2;`);
      old.close();

      const client = await startTestApplication(database.path);
      try {
        const response = await client.request('GET', `/listings?city=${encodeURIComponent('Évora')}`);
        expect(response.body.map((found: { id: string }) => found.id)).toEqual(['z-first', 'a-second']);
      } finally {
        await client.close();
      }
    } finally {
      database.remove();
    }
  });
});
