import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const send = (method: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
const read = (path: string, token?: string) => send('GET', path, undefined, token);

type Outcome = { status: string; result?: { id: string }; error?: { type: string } };

/** Follows an operation to its outcome, as a client does. */
async function outcome(response: Response, token?: string): Promise<Outcome> {
  expect(response.status).toBe(202);
  const { operationId } = await response.json();
  for (let attempt = 0; attempt < 50; attempt++) {
    const record = await (await read(`/operations/${operationId}`, token)).json();
    if (record.status !== 'PENDING') return record;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error(`Operation ${operationId} never ended`);
}

async function account(email: string, roles: string[]): Promise<string> {
  await outcome(await send('POST', '/accounts', { email, password: 'correct horse', roles }));
  const login = await send('POST', '/accounts/login', { email, password: 'correct horse' });
  return (await login.json()).token;
}

/** A day `days` from today, `YYYY-MM-DD`. */
const inDays = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

describe('a booking', () => {
  let host: string;
  let traveller: string;
  let other: string;
  let listing: string;
  const command = async (method: string, path: string, body: unknown, token: string) =>
    outcome(await send(method, path, body, token), token);
  const quote = async (from: number, to: number, token = traveller) =>
    (
      await command(
        'POST',
        '/quotes',
        { listingId: listing, checkIn: inDays(from), checkOut: inDays(to), guests: 2 },
        token,
      )
    ).result!.id;
  const book = async (quoteId: string, token = traveller, key?: string) =>
    outcome(await send('POST', '/bookings', { quoteId }, token, key ? { 'idempotency-key': key } : {}), token);
  const found = async (from: number, to: number) =>
    (
      (await (
        await read(`/listings?city=Bookingham&checkIn=${inDays(from)}&checkOut=${inDays(to)}&guests=1`)
      ).json()) as { id: string }[]
    ).map(({ id }) => id);

  beforeAll(async () => {
    host = await account('booking-host@example.com', ['host', 'traveller']);
    traveller = await account('booking-traveller@example.com', ['traveller']);
    other = await account('booking-other@example.com', ['traveller']);
    const drafted = await command(
      'POST',
      '/listings',
      {
        title: 'A booked place',
        city: 'Bookingham',
        capacity: 3,
        nightlyPrice: 10000,
        cleaningFee: 2500,
        cancellationPolicy: 'strict',
      },
      host,
    );
    listing = drafted.result!.id;
    await command('POST', `/listings/${listing}/publish`, undefined, host);
  });

  it('is confirmed at the quote’s lines, total and policy, whatever the listing says afterwards', async () => {
    const quoteId = await quote(10, 13);
    const quoted = await (await read(`/quotes/${quoteId}`, traveller)).json();
    await command('PUT', `/listings/${listing}/tourist-tax`, { perGuestPerNight: 500 }, host);

    const booked = await book(quoteId);
    expect(booked.status).toBe('SUCCESS');
    const id = booked.result!.id;
    const response = await read(`/bookings/${id}`, traveller);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      id,
      listingId: listing,
      travellerId: expect.any(String),
      hostId: expect.any(String),
      checkIn: inDays(10),
      checkOut: inDays(13),
      guests: 2,
      lines: quoted.lines,
      total: quoted.total,
      cancellationPolicy: 'strict',
      status: 'confirmed',
      contact: { email: 'booking-host@example.com' },
    });
    expect((await read(`/bookings/${id}`, host)).status).toBe(200);
    expect((await read(`/bookings/${id}`, other)).status).toBe(404);
    expect((await read(`/bookings/${id}`)).status).toBe(401);
  });

  it('takes its nights: the calendar, a search, a quote and the host all see them taken', async () => {
    const booked = await book(await quote(30, 32));
    expect(booked.status).toBe('SUCCESS');

    const nights = await (await read(`/listings/${listing}/calendar?from=${inDays(29)}&to=${inDays(33)}`)).json();
    expect(nights.map(({ available }: { available: boolean }) => available)).toEqual([true, false, false, true]);
    expect(await found(31, 32)).toEqual([]);
    expect(await found(32, 33)).toEqual([listing]);
    const quoted = await command(
      'POST',
      '/quotes',
      { listingId: listing, checkIn: inDays(31), checkOut: inDays(33), guests: 1 },
      other,
    );
    expect(quoted.error?.type).toBe('NightsNotAvailable');
    const blocked = await command('POST', `/listings/${listing}/block`, { from: inDays(31), to: inDays(32) }, host);
    expect(blocked.error?.type).toBe('NightsBooked');
  });

  it('confirms exactly one of several travellers booking the same nights at once', async () => {
    const third = await account('booking-third@example.com', ['traveller']);
    const travellers = [traveller, other, third, other];
    const quotes = await Promise.all(travellers.map(token => quote(40, 42, token)));
    const outcomes = await Promise.all(quotes.map((quoteId, i) => book(quoteId, travellers[i])));
    expect(outcomes.filter(({ status }) => status === 'SUCCESS')).toHaveLength(1);
    for (const refused of outcomes.filter(({ status }) => status !== 'SUCCESS')) {
      expect(refused.error?.type).toBe('NightsNotAvailable');
    }
  });

  it('answers the earlier booking to the same key, and books nothing new', async () => {
    const quoteId = await quote(50, 52);
    const first = await book(quoteId, traveller, 'key-1');
    const again = await book(quoteId, traveller, 'key-1');
    expect(again.status).toBe('SUCCESS');
    expect(again.result!.id).toBe(first.result!.id);
    // The same key is another traveller's own.
    expect((await book(await quote(60, 62, other), other, 'key-1')).result!.id).not.toBe(first.result!.id);
  });

  it('is refused for a quote of someone else’s, and once the listing is no longer published', async () => {
    const quoteId = await quote(70, 72);
    expect((await book(quoteId, other)).error?.type).toBe('NotFound');
    await command('POST', `/listings/${listing}/suspend`, undefined, host);
    expect((await book(quoteId)).error?.type).toBe('ListingNotPublished');
    await command('POST', `/listings/${listing}/publish`, undefined, host);
  });

  it('lists the traveller’s, and the listing’s for its host, the most recently made first', async () => {
    // Each booking of this file was made for later nights than the one before it.
    const newestFirst = (bookings: { checkIn: string }[]) => {
      const checkIns = bookings.map(({ checkIn }) => checkIn);
      expect(checkIns).toEqual([...checkIns].sort().reverse());
      return checkIns;
    };
    const mine = (await (await read('/bookings/mine', traveller)).json()) as { checkIn: string; travellerId: string }[];
    expect(newestFirst(mine)).toEqual(expect.arrayContaining([inDays(50), inDays(30), inDays(10)]));
    expect(new Set(mine.map(({ travellerId }) => travellerId)).size).toBe(1);
    const hosted = await read(`/listings/${listing}/bookings`, host);
    expect(hosted.status).toBe(200);
    const all = newestFirst(await hosted.json());
    expect(all).toEqual([inDays(60), inDays(50), inDays(40), inDays(30), inDays(10)]);
    expect((await read(`/listings/${listing}/bookings`, traveller)).status).toBe(404);
    expect((await read('/bookings/mine')).status).toBe(401);
  });

  it('refuses a body of the wrong shape with 400', async () => {
    expect((await send('POST', '/bookings', {}, traveller)).status).toBe(400);
  });
});
