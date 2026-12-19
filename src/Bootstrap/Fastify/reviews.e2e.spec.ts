import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Booking tells Reviews whether a stay took place: a stay is reviewed by its traveller from its check-out day (ADR 179), up to
 * 14 days after it, and published when that window closes (ADR 59). The servers are restarted on the same database with a later
 * `CLOCK_OFFSET_DAYS`, which is how a stay becomes one that took place, and then one whose window has closed.
 */
const YEAR_SECONDS = 365 * 24 * 60 * 60;
const COMMENT = 'The flat was clean and the host answered every question at once.';

let databaseUrl: string;
let app: FastifyApplication;
let api: string;

async function start(clockOffsetDays: number) {
  app = await createApplication({ databaseUrl, clockOffsetDays, paymentTtlSeconds: YEAR_SECONDS });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
}

beforeAll(async () => {
  databaseUrl = await createEphemeralUrl();
});
afterEach(() => app.stop());

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; result?: { id: string }; error?: string };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

type Person = { token: string; id: string };

async function account(email: string, roles: string[]): Promise<Person> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

/** The Akoste day `days` after the machine's today, as the server reads days (UTC). */
function day(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

async function listing(token: string): Promise<string> {
  const id = (
    await command(
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Lisbon',
        capacity: 2,
        nightlyPrice: 10000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
      },
      token,
    )
  ).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

async function book(token: string, listingId: string, checkIn: string, checkOut: string): Promise<string> {
  const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;
  const accepted = await request('POST', '/bookings', { quoteId }, token);
  expect(accepted.status).toBe(202);
  return (await settled(((await accepted.json()) as { operationId: string }).operationId, token)).result!.id;
}

describe('Booking → Reviews', () => {
  it('a traveller reviews a stay that took place once, and it is published when its window closes', async () => {
    // The stay is booked on the machine's day: it checks out on day +3, and the traveller is answered as a booking of the day.
    await start(0);
    const host = await account('reviews-host-1@example.com', ['host']);
    const traveller = await account('reviews-traveller-1@example.com', ['traveller']);
    const stranger = await account('reviews-stranger-1@example.com', ['traveller']);
    const bookingId = await book(traveller.token, await listing(host.token), day(1), day(3));
    await app.stop();

    // On day +3, its check-out day, the stay took place and its window is open (ADR 179).
    await start(3);
    const ratings = { cleanliness: 5, accuracy: 4, communication: 5, comment: COMMENT };
    const reviewed = await command('POST', `/bookings/${bookingId}/review`, ratings, traveller.token);
    expect(reviewed.status).toBe('SUCCESS');
    const reviewId = reviewed.result!.id;

    const again = await command('POST', `/bookings/${bookingId}/review`, ratings, traveller.token);
    expect(again.error).toBe('StayAlreadyReviewed');
    const byHost = await command('POST', `/bookings/${bookingId}/review`, ratings, host.token);
    expect(byHost.error).toBe('NotTheTraveller');

    const mine = (await (
      await request('GET', `/bookings/${bookingId}/reviews`, undefined, traveller.token)
    ).json()) as {
      traveller: { id: string; authorId: string; comment: string } | null;
    };
    expect(mine.traveller).toMatchObject({ id: reviewId, authorId: traveller.id, cleanliness: 5, comment: COMMENT });
    const hostView = (await (await request('GET', `/bookings/${bookingId}/reviews`, undefined, host.token)).json()) as {
      traveller: unknown;
    };
    expect(hostView.traveller).toBeNull();
    expect((await request('GET', `/bookings/${bookingId}/reviews`, undefined, stranger.token)).status).toBe(404);
    expect((await request('GET', `/bookings/${bookingId}/reviews`)).status).toBe(401);
    expect(
      await (await request('GET', `/listings/${await listingOf(bookingId, traveller.token)}/reviews`)).json(),
    ).toEqual([]);
    await app.stop();

    // On day +20 the window has closed: the review is published, and the listing shows it.
    await start(20);
    const published = (await (
      await request('GET', `/listings/${await listingOf(bookingId, traveller.token)}/reviews`)
    ).json()) as {
      id: string;
    }[];
    expect(published).toHaveLength(1);
    expect(published[0]).toMatchObject({ id: reviewId, bookingId, authorId: traveller.id });
    const hostAfter = (await (
      await request('GET', `/bookings/${bookingId}/reviews`, undefined, host.token)
    ).json()) as {
      traveller: { id: string } | null;
    };
    expect(hostAfter.traveller?.id).toBe(reviewId);
  });

  it('a stay that has not checked out yet is refused', async () => {
    await start(0);
    const host = await account('reviews-host-2@example.com', ['host']);
    const traveller = await account('reviews-traveller-2@example.com', ['traveller']);
    const bookingId = await book(traveller.token, await listing(host.token), day(1), day(3));

    const refused = await command(
      'POST',
      `/bookings/${bookingId}/review`,
      { cleanliness: 5, accuracy: 5, communication: 5, comment: COMMENT },
      traveller.token,
    );
    expect(refused.error).toBe('StayDidNotTakePlace');
  });
});

/** The listing of a booking, read from the booking as its traveller reads it. */
async function listingOf(bookingId: string, token: string): Promise<string> {
  const body = (await (await request('GET', `/bookings/${bookingId}`, undefined, token)).json()) as {
    listingId: string;
  };
  return body.listingId;
}

describe('Accounts → Booking', () => {
  it('reads the traveller and the host of a booking by the ids the accounts were answered', async () => {
    await start(0);
    const host = await account('reviews-accounts-host@example.com', ['host']);
    const traveller = await account('reviews-accounts-traveller@example.com', ['traveller']);
    const bookingId = await book(traveller.token, await listing(host.token), day(1), day(3));

    const booking = (await (await request('GET', `/bookings/${bookingId}`, undefined, traveller.token)).json()) as {
      id: string;
      travellerId: string;
      hostId: string;
    };
    expect(booking).toMatchObject({ id: bookingId, travellerId: traveller.id, hostId: host.id });
  });
});

describe('Listings → Booking', () => {
  it('reads the listing a booking is at by the id the listing was answered', async () => {
    await start(0);
    const host = await account('reviews-listings-host@example.com', ['host']);
    const traveller = await account('reviews-listings-traveller@example.com', ['traveller']);
    const listingId = await listing(host.token);
    const bookingId = await book(traveller.token, listingId, day(1), day(3));

    expect(await listingOf(bookingId, traveller.token)).toBe(listingId);
  });
});

describe('Payments → Booking', () => {
  it('shows the payment of a booking by the booking id, as Payments made it', async () => {
    await start(0);
    const host = await account('reviews-payments-host@example.com', ['host']);
    const traveller = await account('reviews-payments-traveller@example.com', ['traveller']);
    const bookingId = await book(traveller.token, await listing(host.token), day(1), day(3));

    const booking = (await (await request('GET', `/bookings/${bookingId}`, undefined, traveller.token)).json()) as {
      payment: { status: string; amount: number } | null;
    };
    expect(booking.payment).toMatchObject({ status: 'due' });
    expect(booking.payment!.amount).toBeGreaterThan(0);
  });
});

/** A GET of the API, read as the JSON it answers. */
const read = async <T = Record<string, unknown>>(path: string, token?: string): Promise<T> =>
  (await request('GET', path, undefined, token)).json() as Promise<T>;

describe('Host → Reviews', () => {
  const GUEST = { rating: 4, comment: COMMENT };
  const RATINGS = { cleanliness: 5, accuracy: 4, communication: 5, comment: COMMENT };

  it('the host reviews the guest once, and the two reviews of a stay are published together', async () => {
    await start(0);
    const host = await account('reviews-host-3@example.com', ['host']);
    const traveller = await account('reviews-traveller-3@example.com', ['traveller']);
    const stranger = await account('reviews-stranger-3@example.com', ['traveller']);
    const bookingId = await book(traveller.token, await listing(host.token), day(1), day(3));
    await app.stop();

    // On day +4 the stay took place: the traveller cannot review the guest, a stranger cannot, and the host can, once.
    await start(4);
    expect((await command('POST', `/bookings/${bookingId}/guest-review`, GUEST, traveller.token)).error).toBe(
      'NotTheHost',
    );
    expect((await command('POST', `/bookings/${bookingId}/guest-review`, GUEST, stranger.token)).status).toBe('ERROR');
    const hostReview = await command('POST', `/bookings/${bookingId}/guest-review`, GUEST, host.token);
    expect(hostReview.status).toBe('SUCCESS');
    const hostReviewId = hostReview.result!.id;
    expect((await command('POST', `/bookings/${bookingId}/guest-review`, GUEST, host.token)).error).toBe(
      'GuestAlreadyReviewed',
    );

    // Alone, the host's review is read by its author only.
    const hostAlone = await read(`/bookings/${bookingId}/reviews`, host.token);
    expect(hostAlone.host).toMatchObject({ id: hostReviewId, authorId: host.id, rating: 4, comment: COMMENT });
    expect((await read(`/bookings/${bookingId}/reviews`, traveller.token)).host).toBeNull();
    expect(await read(`/accounts/${traveller.id}/guest-reviews`, stranger.token)).toEqual([]);

    // The traveller reviews the stay: both are written, so both are published, and each reads the other.
    expect((await command('POST', `/bookings/${bookingId}/review`, RATINGS, traveller.token)).status).toBe('SUCCESS');
    const together = await read(`/bookings/${bookingId}/reviews`, traveller.token);
    expect(together.host).toMatchObject({ id: hostReviewId, authorId: host.id });
    expect(together.traveller).toMatchObject({ authorId: traveller.id, cleanliness: 5 });
    expect((await read(`/bookings/${bookingId}/reviews`, host.token)).traveller).toMatchObject({
      authorId: traveller.id,
    });

    // Any signed-in account reads the traveller's published guest reviews; without a sign-in it is refused.
    expect(await read(`/accounts/${traveller.id}/guest-reviews`, stranger.token)).toEqual([
      {
        id: hostReviewId,
        bookingId,
        authorId: host.id,
        rating: 4,
        comment: COMMENT,
        appreciation: null,
        createdAt: expect.any(String),
      },
    ]);
    expect((await request('GET', `/accounts/${traveller.id}/guest-reviews`)).status).toBe(401);
  });

  it('a host review waits for the traveller or the window, and two sent at once give one review', async () => {
    await start(0);
    const host = await account('reviews-host-4@example.com', ['host']);
    const traveller = await account('reviews-traveller-4@example.com', ['traveller']);
    const listingId = await listing(host.token);
    const alone = await book(traveller.token, listingId, day(1), day(3));
    const raced = await book(traveller.token, await listing(host.token), day(1), day(3));
    await app.stop();

    await start(4);
    const hostReview = await command('POST', `/bookings/${alone}/guest-review`, GUEST, host.token);
    expect(hostReview.status).toBe('SUCCESS');
    // Not yet published: the traveller reads none of it, and no account reads it on the traveller's guest reviews.
    expect(await read(`/accounts/${traveller.id}/guest-reviews`, host.token)).toEqual([]);
    expect((await read(`/bookings/${alone}/reviews`, traveller.token)).host).toBeNull();

    const [first, second] = await Promise.all([
      request('POST', `/bookings/${raced}/guest-review`, GUEST, host.token).then(async r =>
        settled(((await r.json()) as { operationId: string }).operationId, host.token),
      ),
      request('POST', `/bookings/${raced}/guest-review`, GUEST, host.token).then(async r =>
        settled(((await r.json()) as { operationId: string }).operationId, host.token),
      ),
    ]);
    expect([first.status, second.status].sort()).toEqual(['ERROR', 'SUCCESS']);
    const kept = await read(`/bookings/${raced}/reviews`, host.token);
    expect(kept.host).toMatchObject({ authorId: host.id });
    await app.stop();

    // On day +20 the window has closed: the review waiting alone is published.
    await start(20);
    const published = await read<{ id: string }[]>(`/accounts/${traveller.id}/guest-reviews`, host.token);
    expect(published.map(each => each.id)).toContain(hostReview.result!.id);
    expect((await read(`/bookings/${alone}/reviews`, traveller.token)).host).toMatchObject({
      id: hostReview.result!.id,
    });
  });
});

describe('Accounts → Reviews', () => {
  it('a traveller made through the API is found by the id its sign-up was answered with, and reads the guest reviews of their stays', async () => {
    await start(0);
    const host = await account('reviews-accounts-host-2@example.com', ['host']);
    const email = 'reviews-accounts-traveller-2@example.com';
    const created = await request('POST', '/accounts', { email, password: 'a-long-password', roles: ['traveller'] });
    const createdId = (await settled(((await created.json()) as { operationId: string }).operationId))
      .result as unknown as string;
    const token = (
      (await (await request('POST', '/accounts/login', { email, password: 'a-long-password' })).json()) as {
        token: string;
      }
    ).token;
    expect((await read('/accounts/me', token)).id).toBe(createdId);
    const bookingId = await book(token, await listing(host.token), day(1), day(3));
    await app.stop();

    await start(4);
    expect(
      (await command('POST', `/bookings/${bookingId}/guest-review`, { rating: 4, comment: COMMENT }, host.token))
        .status,
    ).toBe('SUCCESS');
    expect(
      (
        await command(
          'POST',
          `/bookings/${bookingId}/review`,
          { cleanliness: 5, accuracy: 4, communication: 5, comment: COMMENT },
          token,
        )
      ).status,
    ).toBe('SUCCESS');
    const found = await read(`/accounts/${createdId}/guest-reviews`, host.token);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ bookingId, authorId: host.id, rating: 4 });
  });
});

describe('Listings → Reviews', () => {
  it('a listing made through the API is found by the id it was answered with, and its host reviews the guest of its stays', async () => {
    await start(0);
    const host = await account('reviews-listings-host-2@example.com', ['host']);
    const traveller = await account('reviews-listings-traveller-2@example.com', ['traveller']);
    const listingId = await listing(host.token);
    const bookingId = await book(traveller.token, listingId, day(1), day(3));
    await app.stop();

    await start(4);
    expect(
      (await command('POST', `/bookings/${bookingId}/guest-review`, { rating: 3, comment: COMMENT }, host.token))
        .status,
    ).toBe('SUCCESS');
    const travellerReview = await command(
      'POST',
      `/bookings/${bookingId}/review`,
      { cleanliness: 5, accuracy: 4, communication: 5, comment: COMMENT },
      traveller.token,
    );
    expect(travellerReview.status).toBe('SUCCESS');
    const found = await read(`/listings/${listingId}/reviews`);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ id: travellerReview.result!.id, bookingId, authorId: traveller.id });
  });
});
