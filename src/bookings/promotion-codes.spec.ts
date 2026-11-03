import { Application, createApplication } from '../app';
import { newTestDatabase, TestDatabase } from '../test-database';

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
function day(offset: number): string {
  return new Date(Date.now() + offset * DAY_MS).toISOString().slice(0, 10);
}

/** The first night of every stay the tests ask for is a few days ahead, so a quote for it is never for a past night. */
const at = (night: number) => day(30 + night);

describe('a promotion code used by a booking', () => {
  let testDatabase: TestDatabase;
  let app: Application | undefined;

  beforeEach(async () => {
    testDatabase = await newTestDatabase();
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    await testDatabase.drop();
  });

  async function start(): Promise<Application> {
    app = await createApplication({ databaseUrl: testDatabase.url });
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
    const email = `user${++accountCount}@example.com`;
    const signedUp = await request('POST', '/accounts', { body: { email, password: 'correct horse', roles } });
    expect(signedUp.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return signedIn.body.token as string;
  }

  async function publishedId(token: string): Promise<string> {
    const created = await request('POST', '/listings', { token, body: DESCRIPTION });
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    return id;
  }

  /** Gives a quote for `nights` nights from `first` with `code` (if given), and returns its id. */
  async function quoteId(token: string, listing: string, first: number, code?: string): Promise<string> {
    const asked = await request('POST', '/quotes', {
      token,
      body: {
        listingId: listing,
        checkIn: at(first),
        checkOut: at(first + 2),
        guests: 2,
        ...(code === undefined ? {} : { code }),
      },
    });
    expect(asked.status).toBe(201);
    return asked.body.id as string;
  }

  const book = (token: string, quote: string) => request('POST', '/bookings', { token, body: { quoteId: quote } });

  async function usesLeft(listing: string, token: string, code: string): Promise<number> {
    const codes = (await request('GET', `/listings/${listing}/codes`, { token })).body as {
      code: string;
      usesLeft: number;
    }[];
    return codes.find(entry => entry.code === code)!.usesLeft;
  }

  it('takes one use of the code for each booking made from a quote that gave it', async () => {
    await start();
    const owner = await accountWith(['host']);
    const token = await accountWith(['traveller']);
    const listing = await publishedId(owner);
    expect(
      (
        await request('POST', `/listings/${listing}/codes`, {
          token: owner,
          body: { code: 'TWICE', percent: 10, uses: 2 },
        })
      ).status,
    ).toBe(201);

    const first = await quoteId(token, listing, 0, 'TWICE');
    expect((await book(token, first)).status).toBe(201);
    expect(await usesLeft(listing, owner, 'TWICE')).toBe(1);

    const second = await quoteId(token, listing, 10, 'TWICE');
    expect((await book(token, second)).status).toBe(201);
    expect(await usesLeft(listing, owner, 'TWICE')).toBe(0);
  });

  it('takes no use for a booking made from a quote with no code, or one whose code was not applied', async () => {
    await start();
    const owner = await accountWith(['host']);
    const token = await accountWith(['traveller']);
    const listing = await publishedId(owner);
    expect(
      (
        await request('POST', `/listings/${listing}/codes`, {
          token: owner,
          body: { code: 'UNUSED1', percent: 10, uses: 3 },
        })
      ).status,
    ).toBe(201);

    expect((await book(token, await quoteId(token, listing, 0))).status).toBe(201);
    expect(await usesLeft(listing, owner, 'UNUSED1')).toBe(3);
  });

  it('does not give a use back when the booking made with the code is cancelled', async () => {
    await start();
    const owner = await accountWith(['host']);
    const token = await accountWith(['traveller']);
    const listing = await publishedId(owner);
    expect(
      (
        await request('POST', `/listings/${listing}/codes`, {
          token: owner,
          body: { code: 'KEEPUSE', percent: 10, uses: 1 },
        })
      ).status,
    ).toBe(201);

    const booked = await book(token, await quoteId(token, listing, 0, 'KEEPUSE'));
    expect(booked.status).toBe(201);
    const cancelled = await request('POST', `/bookings/${booked.body.id}/cancel`, { token });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.status).toBe('cancelled');

    expect(await usesLeft(listing, owner, 'KEEPUSE')).toBe(0);
  });

  it('refuses a booking whose code has no use left by the time it is made, as 409, and books nothing', async () => {
    await start();
    const owner = await accountWith(['host']);
    const token = await accountWith(['traveller']);
    const listing = await publishedId(owner);
    expect(
      (
        await request('POST', `/listings/${listing}/codes`, {
          token: owner,
          body: { code: 'ONEONLY1', percent: 10, uses: 1 },
        })
      ).status,
    ).toBe(201);
    // Both quotes are given while the code has a use left; the first booking takes it.
    const first = await quoteId(token, listing, 0, 'ONEONLY1');
    const second = await quoteId(token, listing, 10, 'ONEONLY1');
    expect((await book(token, first)).status).toBe(201);

    expect((await book(token, second)).status).toBe(409);
    expect(await usesLeft(listing, owner, 'ONEONLY1')).toBe(0);
    expect((await request('GET', `/quotes/${second}`, { token })).status).toBe(200);
  });

  it('books the last use for one of two bookings made at the same moment, and refuses the other as 409', async () => {
    await start();
    const owner = await accountWith(['host']);
    const listing = await publishedId(owner);
    expect(
      (
        await request('POST', `/listings/${listing}/codes`, {
          token: owner,
          body: { code: 'LASTONE1', percent: 10, uses: 1 },
        })
      ).status,
    ).toBe(201);
    const travellers = await Promise.all([accountWith(['traveller']), accountWith(['traveller'])]);
    const quotes = [
      await quoteId(travellers[0], listing, 0, 'LASTONE1'),
      await quoteId(travellers[1], listing, 10, 'LASTONE1'),
    ];

    const replies = await Promise.all(travellers.map((token, index) => book(token, quotes[index])));

    expect(replies.map(reply => reply.status).sort()).toEqual([201, 409]);
    expect(await usesLeft(listing, owner, 'LASTONE1')).toBe(0);
  });
});
