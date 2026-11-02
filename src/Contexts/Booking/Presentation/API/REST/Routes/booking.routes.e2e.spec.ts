import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { inWindow } from './fixtureDays';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * Booking from a quote, over HTTP: the application boots on a free port over a database file of its own. A traveller
 * books a quote and the stay is confirmed at once; the nights are taken for everyone; a repeated key answers the booking
 * it made; the same night is never booked twice, however many ask at once; and the bookings are read by the traveller
 * who made them and the host of the listing.
 */
describe('the bookings API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<string> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'booking-e2e-secret';
    const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
    const logger = { info() {}, warn() {}, debug() {}, error() {} };
    const app = await createApplication({ logger });
    await app.start(0);
    apps.push(app);
    return `${app.address}/${app.apiPrefix}`;
  };

  const call = async (
    api: string,
    method: string,
    path: string,
    body?: unknown,
    token?: string,
    headers: Record<string, string> = {},
  ) => {
    const response = await fetch(`${api}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  };

  const tokenFor = async (api: string, email: string, roles: string[]) => {
    await call(api, 'POST', '/accounts', { email, password: 'a long password', roles });
    const signedIn = await call(api, 'POST', '/accounts/login', { email, password: 'a long password' });
    return signedIn.body.token as string;
  };

  const listing = async (api: string, token: string, city = 'Lisbon') => {
    const drafted = await call(
      api,
      'POST',
      '/listings',
      {
        title: 'A place',
        city,
        capacity: 4,
        nightlyPrice: 10000,
        cleaningFee: 2500,
        cancellationPolicy: 'moderate',
      },
      token,
    );
    expect(drafted.status).toBe(201);
    expect((await call(api, 'POST', `/listings/${drafted.body.id}/publish`, undefined, token)).status).toBe(204);
    return drafted.body.id as string;
  };

  const quoteFor = async (
    api: string,
    token: string,
    listingId: string,
    checkIn = inWindow('2030-06-01'),
    checkOut = inWindow('2030-06-04'),
  ) => {
    const asked = await call(api, 'POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token);
    expect(asked.status).toBe(201);
    return asked.body.id as string;
  };

  const book = (api: string, token: string, quoteId: string, key?: string) =>
    call(api, 'POST', '/bookings', { quoteId }, token, key ? { 'idempotency-key': key } : {});

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-booking-e2e-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
  });

  it('a traveller books a quote of theirs, and the stay is confirmed at once with what the quote showed', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'book-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'book-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    const quoteId = await quoteFor(api, traveller, id);
    const quoted = await call(api, 'GET', `/quotes/${quoteId}`, undefined, traveller);

    const booked = await book(api, traveller, quoteId);
    expect(booked.status).toBe(201);

    const read = await call(api, 'GET', `/bookings/${booked.body.id}`, undefined, traveller);
    expect(read.status).toBe(200);
    expect(read.body).toMatchObject({
      id: booked.body.id,
      listingId: id,
      checkIn: inWindow('2030-06-01'),
      checkOut: inWindow('2030-06-04'),
      guests: 2,
      total: quoted.body.total,
      lines: quoted.body.lines,
      cancellationPolicy: 'moderate',
      status: 'confirmed',
    });
    expect(read.body.travellerId).toBeDefined();
    expect(read.body.hostId).toBeDefined();
  });

  it('a quote and the booking made from it keep the house rules as they were when the quote was given', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'rules-kept-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'rules-kept-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    const accepted = { pets: true, smoking: false, events: true, checkInFrom: '14:00', checkOutBefore: '10:00' };
    expect((await call(api, 'PUT', `/listings/${id}/house-rules`, accepted, host)).status).toBe(204);

    const quoteId = await quoteFor(api, traveller, id);
    expect((await call(api, 'GET', `/quotes/${quoteId}`, undefined, traveller)).body.houseRules).toEqual(accepted);

    const changed = { pets: false, smoking: true, events: false, checkInFrom: '16:00', checkOutBefore: '12:00' };
    expect((await call(api, 'PUT', `/listings/${id}/house-rules`, changed, host)).status).toBe(204);
    expect((await call(api, 'GET', `/listings/${id}`, undefined, host)).body.houseRules).toEqual(changed);

    const booked = await book(api, traveller, quoteId);
    expect(booked.status).toBe(201);
    const read = await call(api, 'GET', `/bookings/${booked.body.id}`, undefined, traveller);
    expect(read.body.houseRules).toEqual(accepted);
    expect((await call(api, 'GET', `/quotes/${quoteId}`, undefined, traveller)).body.houseRules).toEqual(accepted);
  });

  it('a booked night is taken: the calendar shows it unavailable, search does not find it, no quote is given, and the host cannot block it', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'taken-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'taken-traveller@example.test', ['traveller']);
    const other = await tokenFor(api, 'taken-other@example.test', ['traveller']);
    const id = await listing(api, host);
    const quoteId = await quoteFor(api, traveller, id);
    const otherQuote = await quoteFor(api, other, id);
    expect((await book(api, traveller, quoteId)).status).toBe(201);

    const calendar = await call(
      api,
      'GET',
      `/listings/${id}/calendar?from=${inWindow('2030-06-01')}&to=${inWindow('2030-06-04')}`,
      undefined,
      other,
    );
    expect(calendar.body.map((night: { available: boolean }) => night.available)).toEqual([false, false, false]);

    const search = await call(
      api,
      'GET',
      `/listings?city=Lisbon&checkIn=${inWindow('2030-06-01')}&checkOut=${inWindow('2030-06-04')}`,
      undefined,
      other,
    );
    expect(search.body.map((found: { id: string }) => found.id)).not.toContain(id);

    expect(
      (
        await call(
          api,
          'POST',
          '/quotes',
          { listingId: id, checkIn: inWindow('2030-06-02'), checkOut: inWindow('2030-06-03'), guests: 2 },
          other,
        )
      ).status,
    ).toBe(422);
    expect((await book(api, other, otherQuote)).status).toBe(422);

    const blocked = await call(
      api,
      'POST',
      `/listings/${id}/block`,
      { from: inWindow('2030-06-02'), to: inWindow('2030-06-03') },
      host,
    );
    expect(blocked.status).toBe(422);
  });

  it("refuses a quote that is someone else's, a listing no longer published, and a quote that is not there", async () => {
    const api = await boot();
    const host = await tokenFor(api, 'refuse-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'refuse-traveller@example.test', ['traveller']);
    const stranger = await tokenFor(api, 'refuse-stranger@example.test', ['traveller']);
    const id = await listing(api, host);
    const quoteId = await quoteFor(api, traveller, id);

    expect((await book(api, stranger, quoteId)).status).toBe(404);
    expect((await book(api, traveller, 'no-such-quote')).status).toBe(404);
    expect((await call(api, 'POST', '/bookings', { quoteId }, undefined)).status).toBe(401);

    expect((await call(api, 'POST', `/listings/${id}/suspend`, undefined, host)).status).toBe(204);
    expect((await book(api, traveller, quoteId)).status).toBe(422);
  });

  it('several travellers ask for the same nights at the same moment: exactly one is confirmed, every other is refused', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'race-host@example.test', ['host']);
    const id = await listing(api, host);
    const travellers = await Promise.all(
      Array.from({ length: 6 }, (_, index) => tokenFor(api, `race-traveller-${index}@example.test`, ['traveller'])),
    );
    const quotes = await Promise.all(travellers.map(token => quoteFor(api, token, id)));

    const answers = await Promise.all(quotes.map((quoteId, index) => book(api, travellers[index], quoteId)));
    const statuses = answers.map(answer => answer.status).sort();
    expect(statuses).toEqual([201, 422, 422, 422, 422, 422]);

    const bookings = await call(api, 'GET', `/listings/${id}/bookings`, undefined, host);
    expect(bookings.body).toHaveLength(1);
  });

  it('a repeated Idempotency-Key of the same traveller answers the booking it made, and makes no new one', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'key-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'key-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    const quoteId = await quoteFor(api, traveller, id);
    const otherQuote = await quoteFor(api, traveller, id, inWindow('2030-07-01'), inWindow('2030-07-03'));

    const first = await book(api, traveller, quoteId, 'key-1');
    const again = await book(api, traveller, quoteId, 'key-1');
    const withAnotherQuote = await book(api, traveller, otherQuote, 'key-1');

    expect(first.status).toBe(201);
    expect(again.body.id).toBe(first.body.id);
    expect(withAnotherQuote.body.id).toBe(first.body.id);
    expect((await call(api, 'GET', '/bookings/mine', undefined, traveller)).body).toHaveLength(1);
  });

  it("the traveller lists their bookings and the host lists the listing's, the most recently made first; nobody else reads them", async () => {
    const api = await boot();
    const host = await tokenFor(api, 'list-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'list-traveller@example.test', ['traveller']);
    const stranger = await tokenFor(api, 'list-stranger@example.test', ['traveller']);
    const otherHost = await tokenFor(api, 'list-other-host@example.test', ['host']);
    const id = await listing(api, host);
    const first = await book(
      api,
      traveller,
      await quoteFor(api, traveller, id, inWindow('2030-07-01'), inWindow('2030-07-03')),
    );
    const second = await book(
      api,
      traveller,
      await quoteFor(api, traveller, id, inWindow('2030-08-01'), inWindow('2030-08-03')),
    );

    const mine = await call(api, 'GET', '/bookings/mine', undefined, traveller);
    expect(mine.body.map((booking: { id: string }) => booking.id)).toEqual([second.body.id, first.body.id]);

    const ofListing = await call(api, 'GET', `/listings/${id}/bookings`, undefined, host);
    expect(ofListing.body.map((booking: { id: string }) => booking.id)).toEqual([second.body.id, first.body.id]);

    expect((await call(api, 'GET', `/bookings/${first.body.id}`, undefined, stranger)).status).toBe(404);
    expect((await call(api, 'GET', `/listings/${id}/bookings`, undefined, otherHost)).status).toBe(403);
    expect((await call(api, 'GET', `/listings/${id}/bookings`, undefined, traveller)).status).toBe(403);
    expect((await call(api, 'GET', '/bookings/mine')).status).toBe(401);
  });

  it('a host, who is not a traveller, cannot book', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'host-only@example.test', ['host']);
    const traveller = await tokenFor(api, 'quoting-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    const quoteId = await quoteFor(api, traveller, id);

    expect((await book(api, host, quoteId)).status).toBe(403);
  });
});
