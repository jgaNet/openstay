import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const DAY_MS = 86_400_000;
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

interface Account {
  id: string;
  token: string;
}

interface Quote {
  id: string;
  nightlyPrices: { date: string; price: number }[];
  lines: { label: string; for: string; amount: number }[];
  total: number;
  cancellationPolicy: string;
}

interface Booking {
  id: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: { label: string; for: string; amount: number }[];
  total: number;
  cancellationPolicy: string;
  status: string;
}

let databaseUrl: string;
const started: Application[] = [];

beforeEach(async () => {
  databaseUrl = await testDatabase();
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
});

async function start(options: { databaseUrl?: string; quoteTtlSeconds?: number } = {}): Promise<Application> {
  const app = await createApplication({ databaseUrl, ...options });
  await app.start(0);
  started.push(app);
  return app;
}

async function send(
  app: Application,
  method: string,
  path: string,
  body?: unknown,
  token?: string,
  extraHeaders: Record<string, string> = {},
) {
  const headers: Record<string, string> = { ...extraHeaders };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  return fetch(`${app.address}/${app.apiPrefix}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** The date `days` after today, as `YYYY-MM-DD` in UTC. Negative counts go back. */
function daysFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return new Date(today + days * DAY_MS).toISOString().slice(0, 10);
}

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

const host = (app: Application, email = 'host@example.com') => account(app, email, ['host']);
const traveller = (app: Application, email = 'traveller@example.com') => account(app, email, ['traveller']);

async function createListing(app: Application, owner: Account, body: unknown = DESCRIPTION): Promise<string> {
  const response = await send(app, 'POST', '/listings', body, owner.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** A published listing of the host, optionally with a tourist tax declared. */
async function published(app: Application, owner: Account, tax?: number): Promise<string> {
  const id = await createListing(app, owner);
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  if (tax !== undefined) {
    const declared = await send(app, 'PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: tax }, owner.token);
    expect(declared.status).toBe(200);
  }
  return id;
}

/** Asks for a quote for the stay from `from` to `to`, nights from now, and answers its response. */
async function ask(
  app: Application,
  asker: Account,
  listingId: string,
  from = 10,
  to = 13,
  guests = 2,
): Promise<Response> {
  return send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(to), guests },
    asker.token,
  );
}

async function quoteOf(app: Application, asker: Account, listingId: string, from = 10, to = 13): Promise<string> {
  const response = await ask(app, asker, listingId, from, to);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function readQuote(app: Application, id: string, viewer: Account): Promise<Quote> {
  const response = await send(app, 'GET', `/quotes/${id}`, undefined, viewer.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Quote;
}

/** Books from a quote, with an `Idempotency-Key` header when a key is given. */
async function book(app: Application, booker: Account, quoteId: string, key?: string): Promise<Response> {
  return send(app, 'POST', '/bookings', { quoteId }, booker.token, key === undefined ? {} : { 'idempotency-key': key });
}

async function bookingOf(app: Application, booker: Account, listingId: string, from = 10, to = 13): Promise<string> {
  const quoteId = await quoteOf(app, booker, listingId, from, to);
  const response = await book(app, booker, quoteId);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function calendarOf(app: Application, listingId: string, from: number, to: number) {
  const response = await send(
    app,
    'GET',
    `/listings/${listingId}/calendar?from=${daysFromToday(from)}&to=${daysFromToday(to)}`,
  );
  expect(response.status).toBe(200);
  return (await response.json()) as { date: string; available: boolean }[];
}

describe('booking from a quote', () => {
  it('confirms the stay at once and answers its id; the booking reads back with the quote it came from', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 300);
    const quoteId = await quoteOf(app, guest, listingId);
    const quote = await readQuote(app, quoteId, guest);

    const response = await book(app, guest, quoteId);
    expect(response.status).toBe(201);
    const { id } = (await response.json()) as { id: string };

    const booking = (await (await send(app, 'GET', `/bookings/${id}`, undefined, guest.token)).json()) as Booking;
    expect(booking).toEqual({
      currency: 'EUR',
      id,
      listingId,
      travellerId: guest.id,
      hostId: owner.id,
      checkIn: daysFromToday(10),
      checkOut: daysFromToday(13),
      guests: 2,
      children: 0,
      nightlyPrices: quote.nightlyPrices,
      lines: quote.lines,
      total: quote.total,
      cancellationPolicy: 'moderate',
      houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
      status: 'confirmed',
      // No version of the terms was published when it was booked (request 98).
      termsVersion: null,
      // The traveller reads the host's email, once the stay is confirmed.
      contact: { email: 'host@example.com' },
      // A confirmed booking owes its total until it is paid.
      payment: {
        status: 'due',
        amount: quote.total,
        fee: 0,
        refunded: 0,
        dueBy: expect.any(String),
        verified: false,
        disputed: false,
        transfer: null,
      },
    });
  });

  it('keeps the lines, total and cancellation policy of the quote whatever the listing says afterwards', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 300);
    const quoteId = await quoteOf(app, guest, listingId);
    const quote = await readQuote(app, quoteId, guest);
    const id = ((await (await book(app, guest, quoteId)).json()) as { id: string }).id;

    const changed = await send(
      app,
      'PUT',
      `/listings/${listingId}`,
      { ...DESCRIPTION, nightlyPrice: 99900, cleaningFee: 9000, cancellationPolicy: 'strict' },
      owner.token,
    );
    expect(changed.status).toBe(200);
    expect(
      (await send(app, 'PUT', `/listings/${listingId}/tourist-tax`, { perGuestPerNight: 900 }, owner.token)).status,
    ).toBe(200);

    const booking = (await (await send(app, 'GET', `/bookings/${id}`, undefined, guest.token)).json()) as Booking;
    expect(booking.lines).toEqual(quote.lines);
    expect(booking.total).toBe(quote.total);
    expect(booking.cancellationPolicy).toBe('moderate');
  });

  it('refuses a quote that is someone else’s, as a missing quote', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const other = await traveller(app, 'other@example.com');
    const listingId = await published(app, owner);
    const quoteId = await quoteOf(app, guest, listingId);

    expect((await book(app, other, quoteId)).status).toBe(404);
    expect((await book(app, other, 'no-such-quote')).status).toBe(404);
  });

  it('refuses a quote that is no longer valid', async () => {
    const app = await start({ quoteTtlSeconds: 1 });
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const quoteId = await quoteOf(app, guest, listingId);

    await new Promise(resolve => setTimeout(resolve, 1100));
    const response = await book(app, guest, quoteId);
    expect(response.status).toBe(409);
    expect(((await response.json()) as { message: string }).message).toBe('the quote is no longer valid');
  });

  it('refuses a listing that is no longer published, though the quote is still valid', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const quoteId = await quoteOf(app, guest, listingId);

    expect((await send(app, 'POST', `/listings/${listingId}/suspend`, undefined, owner.token)).status).toBe(200);
    const response = await book(app, guest, quoteId);
    expect(response.status).toBe(409);
  });

  it('refuses a stay one of whose nights has been booked since the quote was made', async () => {
    const app = await start();
    const owner = await host(app);
    const first = await traveller(app, 'first@example.com');
    const second = await traveller(app, 'second@example.com');
    const listingId = await published(app, owner);
    const firstQuote = await quoteOf(app, first, listingId);
    const secondQuote = await quoteOf(app, second, listingId, 12, 14);

    expect((await book(app, first, firstQuote)).status).toBe(201);
    expect((await book(app, second, secondQuote)).status).toBe(409);
  });

  it('refuses a stay one of whose nights has been blocked by the host since the quote was made', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const quoteId = await quoteOf(app, guest, listingId);

    const blocked = await send(
      app,
      'POST',
      `/listings/${listingId}/block`,
      { from: daysFromToday(11), to: daysFromToday(12) },
      owner.token,
    );
    expect(blocked.status).toBe(200);
    expect((await book(app, guest, quoteId)).status).toBe(409);
  });

  it('refuses without a signed-in traveller', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const quoteId = await quoteOf(app, guest, listingId);

    const response = await send(app, 'POST', '/bookings', { quoteId });
    expect(response.status).toBe(401);
  });
});

describe('never the same night twice', () => {
  it('confirms exactly one of many travellers booking the same nights at once, across servers sharing the database', async () => {
    const first = await start();
    const second = await start();
    const owner = await host(first);
    const listingId = await published(first, owner);

    const travellers: Account[] = [];
    const quoteIds: string[] = [];
    for (let i = 0; i < 6; i++) {
      const guest = await traveller(first, `guest${i}@example.com`);
      travellers.push(guest);
      quoteIds.push(await quoteOf(first, guest, listingId));
    }

    const answers = await Promise.all(
      quoteIds.map((quoteId, i) => book(i % 2 === 0 ? first : second, travellers[i], quoteId)),
    );
    const statuses = answers.map(answer => answer.status).sort();
    expect(statuses).toEqual([201, 409, 409, 409, 409, 409]);

    const bookings = (await (
      await send(second, 'GET', `/listings/${listingId}/bookings`, undefined, owner.token)
    ).json()) as Booking[];
    expect(bookings).toHaveLength(1);
  });
});

describe('idempotency', () => {
  it('answers the booking an earlier request with the same key made, and makes no new one', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const quoteId = await quoteOf(app, guest, listingId);

    const made = await book(app, guest, quoteId, 'trip-to-lisbon');
    expect(made.status).toBe(201);
    const { id } = (await made.json()) as { id: string };

    const again = await book(app, guest, quoteId, 'trip-to-lisbon');
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ id });
    expect(
      ((await (await send(app, 'GET', '/bookings/mine', undefined, guest.token)).json()) as Booking[]).length,
    ).toBe(1);
  });

  it('keeps a key to the traveller who used it: another traveller with the same key books their own stay', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const other = await traveller(app, 'other@example.com');
    const listingId = await published(app, owner);
    const quoteId = await quoteOf(app, guest, listingId);
    const otherQuote = await quoteOf(app, other, listingId, 20, 22);

    const { id } = (await (await book(app, guest, quoteId, 'shared-key')).json()) as { id: string };
    const theirs = await book(app, other, otherQuote, 'shared-key');
    expect(theirs.status).toBe(201);
    expect(((await theirs.json()) as { id: string }).id).not.toBe(id);
  });

  it('refuses an empty key', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const quoteId = await quoteOf(app, guest, listingId);

    expect((await book(app, guest, quoteId, '')).status).toBe(400);
  });
});

describe('booked nights are taken', () => {
  it('shows them unavailable in the calendar, leaves the listing out of a search for them, and gives no quote for them', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await bookingOf(app, guest, listingId);

    const days = await calendarOf(app, listingId, 10, 13);
    expect(days.map(day => day.available)).toEqual([false, false, false]);

    const taken = await send(
      app,
      'GET',
      `/listings?city=Lisbon&guests=2&checkIn=${daysFromToday(10)}&checkOut=${daysFromToday(13)}`,
    );
    expect(((await taken.json()) as { id: string }[]).map(found => found.id)).not.toContain(listingId);

    const free = await send(
      app,
      'GET',
      `/listings?city=Lisbon&guests=2&checkIn=${daysFromToday(20)}&checkOut=${daysFromToday(22)}`,
    );
    expect(((await free.json()) as { id: string }[]).map(found => found.id)).toContain(listingId);

    expect((await ask(app, guest, listingId, 11, 14)).status).toBe(409);
  });

  it('cannot be blocked by the host, and a block that reaches one changes none of the nights', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await bookingOf(app, guest, listingId);

    const blocked = await send(
      app,
      'POST',
      `/listings/${listingId}/block`,
      { from: daysFromToday(12), to: daysFromToday(15) },
      owner.token,
    );
    expect(blocked.status).toBe(409);

    const days = await calendarOf(app, listingId, 13, 15);
    expect(days.map(day => day.available)).toEqual([true, true]);
  });
});

describe('who sees a booking', () => {
  it('shows a booking to its traveller and its host, and to nobody else', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const other = await traveller(app, 'other@example.com');
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId);

    expect((await send(app, 'GET', `/bookings/${id}`, undefined, guest.token)).status).toBe(200);
    expect((await send(app, 'GET', `/bookings/${id}`, undefined, owner.token)).status).toBe(200);
    expect((await send(app, 'GET', `/bookings/${id}`, undefined, other.token)).status).toBe(404);
    expect((await send(app, 'GET', `/bookings/no-such-booking`, undefined, guest.token)).status).toBe(404);
    expect((await send(app, 'GET', `/bookings/${id}`)).status).toBe(401);
  });

  it('lists a traveller’s bookings, the most recently made first, and nobody else’s', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const other = await traveller(app, 'other@example.com');
    const listingId = await published(app, owner);
    const first = await bookingOf(app, guest, listingId, 10, 13);
    const second = await bookingOf(app, guest, listingId, 20, 22);
    await bookingOf(app, other, listingId, 30, 32);

    const mine = (await (await send(app, 'GET', '/bookings/mine', undefined, guest.token)).json()) as Booking[];
    expect(mine.map(booking => booking.id)).toEqual([second, first]);
    expect(mine.every(booking => booking.travellerId === guest.id)).toBe(true);
  });

  it('lists a listing’s bookings for its host, the most recently made first, and refuses anyone else', async () => {
    const app = await start();
    const owner = await host(app);
    const otherHost = await host(app, 'otherhost@example.com');
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const first = await bookingOf(app, guest, listingId, 10, 13);
    const second = await bookingOf(app, guest, listingId, 20, 22);

    const listed = (await (
      await send(app, 'GET', `/listings/${listingId}/bookings`, undefined, owner.token)
    ).json()) as Booking[];
    expect(listed.map(booking => booking.id)).toEqual([second, first]);
    expect((await send(app, 'GET', `/listings/${listingId}/bookings`, undefined, otherHost.token)).status).toBe(403);
    expect((await send(app, 'GET', `/listings/${listingId}/bookings`, undefined, guest.token)).status).toBe(403);
    expect((await send(app, 'GET', `/listings/${listingId}/bookings`)).status).toBe(401);
  });
});
