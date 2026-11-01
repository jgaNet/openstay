import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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
  cancellationPolicy: 'flexible',
};

const DAY_MS = 86_400_000;

/** The date `days` days from today, as `YYYY-MM-DD`, in UTC: the day the server counts from. */
function daysFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

describe('a traveller’s quotes', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-quotes-mine-'));
    databasePath = join(folder, 'openstay.db');
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    rmSync(folder, { recursive: true, force: true });
  });

  async function start(options: { quoteTtlSeconds?: number } = {}): Promise<Application> {
    app = await createApplication({ databasePath, ...options });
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
  /** Creates and signs in an account with `roles`, and returns its id and token. */
  async function accountWith(roles: string[]): Promise<{ id: string; token: string }> {
    const email = `quotes-mine${++accountCount}@example.com`;
    const created = await request('POST', '/accounts', { body: { email, password: 'correct horse', roles } });
    expect(created.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return { id: created.body.id as string, token: signedIn.body.token as string };
  }

  /** A published listing of `hostToken`, and its id. */
  async function publishedListing(hostToken: string): Promise<string> {
    const created = await request('POST', '/listings', { token: hostToken, body: DESCRIPTION });
    const id = created.body.id as string;
    expect((await request('POST', `/listings/${id}/publish`, { token: hostToken })).status).toBe(200);
    return id;
  }

  const stay = (listingId: string, startsIn: number) => ({
    listingId,
    checkIn: daysFromToday(startsIn),
    checkOut: daysFromToday(startsIn + 2),
    guests: 2,
  });

  async function ask(token: string, listingId: string, startsIn: number): Promise<string> {
    const asked = await request('POST', '/quotes', { token, body: stay(listingId, startsIn) });
    expect(asked.status).toBe(201);
    return asked.body.id as string;
  }

  /** Moves a quote’s `validUntil` into the past, as if its time had run out. */
  function lapseQuote(id: string): void {
    const database = new DatabaseSync(databasePath);
    try {
      database
        .prepare('UPDATE quotes SET valid_until = ? WHERE id = ?')
        .run(new Date(Date.now() - 60_000).toISOString(), id);
    } finally {
      database.close();
    }
  }

  it('answers an empty list for a traveller who has asked for no quote', async () => {
    await start();

    const reply = await request('GET', '/quotes/mine', { token: (await accountWith(['traveller'])).token });

    expect(reply.status).toBe(200);
    expect(reply.body).toEqual([]);
  });

  it('lists the quotes most recently given first, each as its stay, total and whether it is still valid', async () => {
    await start();
    const listing = await publishedListing((await accountWith(['host'])).token);
    const traveller = await accountWith(['traveller']);
    const first = await ask(traveller.token, listing, 10);
    const second = await ask(traveller.token, listing, 20);

    const reply = await request('GET', '/quotes/mine', { token: traveller.token });
    const quote = (await request('GET', `/quotes/${second}`, { token: traveller.token })).body;

    expect(reply.status).toBe(200);
    expect(reply.body.map((summary: { id: string }) => summary.id)).toEqual([second, first]);
    expect(reply.body[0]).toEqual({
      id: second,
      listingId: listing,
      checkIn: quote.checkIn,
      checkOut: quote.checkOut,
      guests: 2,
      total: quote.total,
      validUntil: quote.validUntil,
      valid: true,
    });
  });

  it('says a quote is not valid once its validUntil has passed, and that a booked quote is valid until then', async () => {
    await start();
    const listing = await publishedListing((await accountWith(['host'])).token);
    const traveller = await accountWith(['traveller']);
    const booked = await ask(traveller.token, listing, 10);
    const lapsed = await ask(traveller.token, listing, 20);
    const bookedAndLapsed = await ask(traveller.token, listing, 30);
    expect((await request('POST', '/bookings', { token: traveller.token, body: { quoteId: booked } })).status).toBe(
      201,
    );
    expect(
      (await request('POST', '/bookings', { token: traveller.token, body: { quoteId: bookedAndLapsed } })).status,
    ).toBe(201);
    lapseQuote(lapsed);
    lapseQuote(bookedAndLapsed);

    const reply = await request('GET', '/quotes/mine', { token: traveller.token });

    const validity = Object.fromEntries(
      reply.body.map((summary: { id: string; valid: boolean }) => [summary.id, summary.valid]),
    );
    expect(validity).toEqual({ [booked]: true, [lapsed]: false, [bookedAndLapsed]: false });
  });

  it('lists only the quotes given to the signed-in traveller', async () => {
    await start();
    const listing = await publishedListing((await accountWith(['host'])).token);
    const mine = await accountWith(['traveller']);
    const theirs = await accountWith(['traveller']);
    const myQuote = await ask(mine.token, listing, 10);
    await ask(theirs.token, listing, 20);

    const reply = await request('GET', '/quotes/mine', { token: mine.token });

    expect(reply.body.map((summary: { id: string }) => summary.id)).toEqual([myQuote]);
  });

  it('refuses no sign-in with 401, and a token that proves nothing', async () => {
    await start();

    expect((await request('GET', '/quotes/mine')).status).toBe(401);
    expect((await request('GET', '/quotes/mine', { token: 'not-a-token' })).status).toBe(401);
  });
});
