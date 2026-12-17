import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A booking over HTTP: a traveller books from a quote and it is confirmed at once, keeping what the quote showed; it
 * is refused for a quote that is not theirs or a listing no longer published; the same night is never booked twice,
 * however many ask at once; a key sent twice makes one booking; booked nights are taken for the calendar, the search,
 * the quotes and the host; and the traveller and the host list their bookings, the latest first.
 */
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const request = (method: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; result?: { id: string } };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string, headers = {}) {
  const accepted = await request(method, path, body, token, headers);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

async function account(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

const listingBody = {
  title: 'A place',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 2000,
  cancellationPolicy: 'flexible',
};

async function listing(token: string): Promise<string> {
  const id = (await command('POST', '/listings', listingBody, token)).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

const quote = async (token: string, listingId: string, checkIn = '2027-03-02', checkOut = '2027-03-05') =>
  (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;

const book = (token: string, quoteId: string, headers = {}) =>
  command('POST', '/bookings', { quoteId }, token, headers);

const read = async (path: string, token?: string) => {
  const response = await request('GET', path, undefined, token);
  return { status: response.status, body: (await response.json()) as unknown };
};

describe('A booking', () => {
  it('is confirmed at once, keeps what the quote showed, and is read by the traveller and the host alone', async () => {
    const host = await account('host-book-1@example.com', ['host']);
    const traveller = await account('traveller-book-1@example.com', ['traveller']);
    const someoneElse = await account('someone-book-1@example.com', ['traveller']);
    const id = await listing(host);
    const quoteId = await quote(traveller, id);

    const booked = await book(traveller, quoteId);
    expect(booked.status).toBe('SUCCESS');
    const bookingId = booked.result!.id;

    // The host changes the terms afterwards; the booking is as it was quoted.
    await command(
      'PUT',
      `/listings/${id}`,
      { ...listingBody, nightlyPrice: 99900, cancellationPolicy: 'strict' },
      host,
    );

    const seen = await read(`/bookings/${bookingId}`, traveller);
    expect(seen.status).toBe(200);
    expect(seen.body).toMatchObject({
      id: bookingId,
      listingId: id,
      checkIn: '2027-03-02',
      checkOut: '2027-03-05',
      guests: 2,
      total: 32000,
      cancellationPolicy: 'flexible',
      status: 'confirmed',
      lines: [
        { label: 'Nights', for: 'host', amount: 30000 },
        { label: 'Cleaning fee', for: 'host', amount: 2000 },
        { label: 'Tourist tax', for: 'external', amount: 0 },
        { label: 'Platform share', for: 'platform', amount: 0 },
      ],
    });
    expect(seen.body).toHaveProperty('travellerId');
    expect(seen.body).toHaveProperty('hostId');
    // The host reads the same booking; what cancelling now would refund is theirs as the party cancelling (ADR 100). Neither party
    // reads the other's email while the booking is not paid.
    expect(seen.body).not.toHaveProperty('contact');
    expect((await read(`/bookings/${bookingId}`, host)).body).toEqual({
      ...(seen.body as object),
      cancellationNow: { by: 'host', refundable: 32000 },
      digest: expect.any(String),
    });
    // Once it is paid (here declared paid by the host), each reads the other's.
    expect((await command('POST', `/bookings/${bookingId}/declare-paid`, undefined, host)).status).toBe('SUCCESS');
    expect((await read(`/bookings/${bookingId}`, host)).body).toMatchObject({
      contact: { email: 'traveller-book-1@example.com' },
    });
    expect((await read(`/bookings/${bookingId}`, traveller)).body).toHaveProperty('contact.email');
    expect((await read(`/bookings/${bookingId}`, someoneElse)).status).toBe(404);
    expect((await read(`/bookings/${bookingId}`)).status).toBe(401);
  });

  it('is refused for a quote that is not the caller, a quote that is not there, and a listing no longer published', async () => {
    const host = await account('host-book-2@example.com', ['host']);
    const traveller = await account('traveller-book-2@example.com', ['traveller']);
    const someoneElse = await account('someone-book-2@example.com', ['traveller']);
    const id = await listing(host);
    const quoteId = await quote(traveller, id);

    expect((await book(someoneElse, quoteId)).status).toBe('ERROR');
    expect((await book(traveller, 'no-such-quote')).status).toBe('ERROR');
    expect((await request('POST', '/bookings', { quoteId })).status).toBe(401);
    expect((await request('POST', '/bookings', {}, traveller)).status).toBe(400);

    await command('POST', `/listings/${id}/suspend`, undefined, host);
    expect((await book(traveller, quoteId)).status).toBe('ERROR');
  });

  it('is refused when one of the nights was taken since the quote, and the calendar, search, quotes and host see it taken', async () => {
    const host = await account('host-book-3@example.com', ['host']);
    const first = await account('first-book-3@example.com', ['traveller']);
    const second = await account('second-book-3@example.com', ['traveller']);
    const id = await listing(host);
    const firstQuote = await quote(first, id, '2027-04-02', '2027-04-05');
    const secondQuote = await quote(second, id, '2027-04-04', '2027-04-07');

    expect((await book(first, firstQuote)).status).toBe('SUCCESS');
    expect((await book(second, secondQuote)).status).toBe('ERROR');

    const calendar = (await read(`/listings/${id}/calendar?from=2027-04-01&to=2027-04-06`)).body as {
      available: boolean;
    }[];
    expect(calendar.map(night => night.available)).toEqual([true, false, false, false, true]);
    const found = async (checkIn: string, checkOut: string) =>
      (
        (await read(`/listings?city=Lisbon&guests=2&checkIn=${checkIn}&checkOut=${checkOut}`)).body as { id: string }[]
      ).map(l => l.id);
    expect(await found('2027-04-03', '2027-04-04')).not.toContain(id);
    expect(await found('2027-04-05', '2027-04-06')).toContain(id);
    expect(
      (
        await command(
          'POST',
          '/quotes',
          { listingId: id, checkIn: '2027-04-03', checkOut: '2027-04-04', guests: 2 },
          second,
        )
      ).status,
    ).toBe('ERROR');
    expect(
      (await command('POST', `/listings/${id}/block`, { from: '2027-04-04', to: '2027-04-06' }, host)).status,
    ).toBe('ERROR');
    expect(
      (await command('POST', `/listings/${id}/block`, { from: '2027-04-05', to: '2027-04-06' }, host)).status,
    ).toBe('SUCCESS');
  });

  it('is confirmed for exactly one of the travellers who book the same nights at the same moment', async () => {
    const host = await account('host-book-4@example.com', ['host']);
    const id = await listing(host);
    const travellers: string[] = [];
    for (let i = 0; i < 8; i++) travellers.push(await account(`racer-book-4-${i}@example.com`, ['traveller']));
    const quotes = await Promise.all(travellers.map(token => quote(token, id, '2027-05-02', '2027-05-05')));

    const outcomes = await Promise.all(travellers.map((token, i) => book(token, quotes[i])));

    expect(outcomes.filter(outcome => outcome.status === 'SUCCESS')).toHaveLength(1);
    expect(outcomes.filter(outcome => outcome.status === 'ERROR')).toHaveLength(7);
    expect((await read(`/listings/${id}/bookings`, host)).body).toHaveLength(1);
  });

  it('is made once when the same key is sent again, and the key belongs to the traveller', async () => {
    const host = await account('host-book-5@example.com', ['host']);
    const traveller = await account('traveller-book-5@example.com', ['traveller']);
    const other = await account('other-book-5@example.com', ['traveller']);
    const id = await listing(host);
    const quoteId = await quote(traveller, id, '2027-06-02', '2027-06-05');

    const once = await book(traveller, quoteId, { 'Idempotency-Key': 'key-1' });
    const again = await book(traveller, quoteId, { 'Idempotency-Key': 'key-1' });
    expect(once.status).toBe('SUCCESS');
    expect(again.result!.id).toBe(once.result!.id);

    const together = await Promise.all([1, 2, 3].map(() => book(traveller, quoteId, { 'Idempotency-Key': 'key-1' })));
    expect(together.map(each => each.result?.id)).toEqual([once.result!.id, once.result!.id, once.result!.id]);
    expect((await read('/bookings/mine', traveller)).body).toHaveLength(1);

    // Another traveller's quote of the same nights is refused, key or not: the nights are taken.
    const otherQuote = await quote(other, id, '2027-07-02', '2027-07-05');
    expect((await book(other, otherQuote, { 'Idempotency-Key': 'key-1' })).result!.id).not.toBe(once.result!.id);
  });

  it('is listed by the traveller and by the host of the listing, the most recently made first', async () => {
    const host = await account('host-book-6@example.com', ['host']);
    const other = await account('other-host-book-6@example.com', ['host']);
    const traveller = await account('traveller-book-6@example.com', ['traveller']);
    const id = await listing(host);
    const first = (await book(traveller, await quote(traveller, id, '2027-08-02', '2027-08-04'))).result!.id;
    const second = (await book(traveller, await quote(traveller, id, '2027-08-10', '2027-08-12'))).result!.id;

    const mine = (await read('/bookings/mine', traveller)).body as {
      id: string;
      madeAt: string;
      paidAt: string | null;
      paidBy: string | null;
      stay?: string;
    }[];
    expect(mine.map(booking => booking.id)).toEqual([second, first]);
    // Each says when it was made, so a screen may order them otherwise, and whether it is paid yet.
    expect(Date.parse(mine[1].madeAt)).toBeLessThanOrEqual(Date.parse(mine[0].madeAt));
    expect(mine.map(booking => [booking.paidAt, booking.paidBy])).toEqual([
      [null, null],
      [null, null],
    ]);
    // The traveller's list says where each stay stands on Akoste's date; the host's says nothing of it.
    expect(mine.map(booking => booking.stay)).toEqual(['upcoming', 'upcoming']);
    const ofListing = (await read(`/listings/${id}/bookings`, host)).body as { id: string; stay?: string }[];
    expect(ofListing.map(booking => booking.id)).toEqual([second, first]);
    expect(ofListing.map(booking => booking.stay)).toEqual([undefined, undefined]);

    expect((await read(`/listings/${id}/bookings`, other)).status).toBe(404);
    expect((await read(`/listings/${id}/bookings`, traveller)).status).toBe(404);
    expect((await read(`/listings/${id}/bookings`)).status).toBe(401);
    expect((await read('/bookings/mine')).status).toBe(401);
    expect((await read('/bookings/mine', other)).body).toEqual([]);
  });
});
